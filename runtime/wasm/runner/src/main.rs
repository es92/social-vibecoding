//! The Wasm runner: runs app modules for previews, each app database's in a
//! process of its own, and builds them from source.
//!
//!   GET  /health        200 (a request without a pass); 503 until an app process has started
//!   POST /_wasm/build   bearer WASM_RUNNER_TOKEN, a gzip tar: the module, or 422 with the reason
//!   POST /_wasm/setup   bearer + a `setup` pass: the module's top-level code once, queries allowed
//!   anything else       with x-usernode-pass: the app's request
//!
//! This process never runs an app's code. It checks passes, fetches and
//! compiles modules, answers the apps' host calls (queries, outside calls,
//! files, tokens) and keeps every secret. Each app database's requests run
//! in its own process (`wasm-runner --worker`, worker.rs), locked down
//! (lockdown.rs) and started by workers.rs. A request runs in a warm
//! instance of its app (warm.rs), or in a fresh one when its app's warm
//! instances are all busy or with WASM_WARM=0.
//!
//! See ../README.md for the contract and configuration.

mod bundle;
mod calls;
mod config;
mod cpus;
mod data;
mod engine;
mod fetch;
mod identity;
mod ipc;
mod lane;
mod lockdown;
mod modules;
mod requests;
mod streams;
mod warm;
mod worker;
mod workers;

use anyhow::{Context, Result};
use bytes::Bytes;
use http_body_util::{BodyExt, Full, Limited};
use hyper::header::{HeaderName, HeaderValue};
use hyper::{Method, Request, Response, StatusCode};
use serde_json::{json, Map, Value};
use streams::Body;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};
use wasm_common::log;
use wasm_common::pass::{now_s, Pass, PassKey, Scope};

const MAX_REQUEST_BODY: usize = 10 << 20;
const MAX_SOURCE: usize = 20 << 20;

struct State {
    cfg: config::Config,
    passes: PassKey,
    engine_id: String,
    modules: modules::Store,
    builder: bundle::Builder,
    workers: Arc<workers::Pool>,
    data: Arc<data::DataClient>,
    fetcher: Arc<fetch::Fetcher>,
    identity: Arc<identity::Identity>,
    /// Request numbers at the data service.
    rid: AtomicU64,
    /// Run numbers between this process and the apps' processes.
    runs: AtomicU64,
    warm: warm::Pool<WarmHandle>,
    requests: requests::RequestLog,
    /// Live updates: the event streams the runner keeps open (streams.rs).
    streams: Arc<streams::Streams>,
}

/// A warm instance: the app's process that holds it, and its number there.
#[derive(Clone)]
struct WarmHandle {
    worker: Arc<workers::Worker>,
    inst: u64,
}
impl WarmHandle {
    fn retire(&self) {
        self.worker.retire(self.inst);
    }
}

type Res = Response<Body>;

/// A whole answer's body.
fn full(body: impl Into<Bytes>) -> Body {
    Full::new(body.into()).boxed_unsync()
}

fn reply(status: StatusCode, content_type: &str, body: impl Into<Bytes>) -> Res {
    Response::builder().status(status).header("content-type", content_type).body(full(body)).unwrap()
}
fn json_reply(status: StatusCode, v: Value) -> Res {
    reply(status, "application/json; charset=utf-8", v.to_string())
}
fn refuse(status: StatusCode, why: &str) -> Res {
    json_reply(status, json!({ "error": why }))
}
/// Why the app's process could not take a request: the answer's status and its words.
fn refusal(r: &workers::Refused) -> (StatusCode, String) {
    match r {
        workers::Refused::Full => (StatusCode::SERVICE_UNAVAILABLE, "the runner has no room for another app right now".to_string()),
        workers::Refused::Busy => (StatusCode::SERVICE_UNAVAILABLE, "the app has too many requests in progress on this runner".to_string()),
        workers::Refused::Failed(why) => (StatusCode::BAD_GATEWAY, why.clone()),
    }
}

/// The answer when the request's app has no process for it now.
fn refused(r: workers::Refused) -> Res {
    let (status, why) = refusal(&r);
    let mut res = refuse(status, &why);
    if status == StatusCode::SERVICE_UNAVAILABLE {
        res.headers_mut().insert("retry-after", HeaderValue::from_static("1"));
    }
    res
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--worker") {
        worker::main(args.get(2).map(String::as_str).unwrap_or("{}"));
    }
    lockdown::front();
    let cfg = config::Config::from_env()?;
    // The runner's own lines (a line per request among them) in batches; app processes write at once.
    if !cfg.log_every.is_zero() {
        log::batch(cfg.log_every);
    }
    // Before any thread or app process exists: they all inherit it (cpus.rs).
    let cpus = cpus::limit(cfg.cpus);
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(cfg.workers).enable_all().build()?;
    rt.block_on(serve(cfg, cpus))
}

/// The plugin compiled once for this runner's engine, in a file every app
/// process maps (its code pages shared between them): its path and id.
fn compile_plugin(engine: &wasmtime::Engine, cfg: &config::Config) -> Result<(std::path::PathBuf, String)> {
    let t = Instant::now();
    let bytes = std::fs::read(&cfg.plugin).with_context(|| format!("reading the plugin {}", cfg.plugin.display()))?;
    let engine_id = wasm_common::sha256_hex(&bytes)[..16].to_string();
    let compiled = engine.precompile_module(&bytes).map_err(|e| anyhow::anyhow!("compiling the plugin: {e:?}"))?;
    let dir = cfg.build_dir.join("wasm-engine");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(format!("plugin-{engine_id}.cwasm"));
    let tmp = tempfile::NamedTempFile::new_in(&dir)?;
    std::fs::write(tmp.path(), &compiled)?;
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(tmp.path(), std::fs::Permissions::from_mode(0o444))?;
    }
    tmp.persist(&path)?;
    log::info("plugin compiled", json!({ "engine": engine_id, "ms": t.elapsed().as_secs_f64() * 1e3, "bytes": compiled.len() }));
    Ok((path, engine_id))
}

async fn serve(cfg: config::Config, cpus: Option<Vec<usize>>) -> Result<()> {
    let passes = PassKey::from_base64(&cfg.pass_pubkey)?;
    let engine = engine::compiler()?;
    let (plugin_compiled, engine_id) = compile_plugin(&engine, &cfg)?;
    let modules = modules::Store::new(engine, engine_id.clone(), cfg.module_url.clone(), cfg.runner_token.clone(), cfg.module_cache_bytes)?;
    let builder = bundle::Builder::new(
        cfg.guest_dir.clone(),
        cfg.plugin.clone(),
        cfg.javy.clone(),
        cfg.esbuild.clone(),
        cfg.build_dir.clone(),
        cfg.build_timeout,
        engine_id.clone(),
        cfg.build_concurrency,
    )?;
    if cfg.jwt_public_key.is_none() {
        log::warn("USERNODE_JWT_PUBLIC_KEY is not set: every request reaches the app signed out", json!({}));
    }
    if !lockdown::ENFORCED {
        log::warn("this system has no lockdown for app processes (Linux only): for development only", json!({}));
    }
    let identity = Arc::new(identity::Identity::new(cfg.jwt_public_key.clone(), cfg.guest_jwt_public_key.clone())?);
    let fetcher = fetch::Fetcher::new(cfg.fetch_allow_private, cfg.fetch_timeout, cfg.fetch_extra_ca.as_deref())?;
    if cfg.fetch_extra_ca.is_some() {
        log::warn("WASM_FETCH_EXTRA_CA is set: apps' outside calls trust an extra certificate authority (tests only)", json!({}));
    }
    let data = Arc::new(data::DataClient::new(cfg.data_addr.clone()));
    // Request numbers start at random, so two runners never share one at the data service.
    let rid0 = (std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos() as u64) ^ ((std::process::id() as u64) << 40);
    let port = cfg.port;
    // An app's process holds its requests and its warm instances.
    let slots = (cfg.app_max_requests + 8) as u32;
    let workers = workers::Pool::new(workers::Config {
        exe: std::env::current_exe().context("this program's path")?,
        args: worker::Args {
            plugin: plugin_compiled,
            epoch_ms: cfg.epoch.as_millis() as u64,
            memory: cfg.memory_bytes,
            slots,
            slow_after_ms: cfg.slow_after.as_millis() as u64,
            cpu_share: cfg.app_cpu_share,
            parent: std::process::id(),
            trap: cfg.seccomp_trap,
            hooks: cfg.test_hooks,
        },
        max: cfg.apps_max,
        idle: cfg.app_idle,
        spares: cfg.spares,
        max_requests: cfg.app_max_requests,
        modules_each: 4,
        start_timeout: Duration::from_secs(10),
    });
    let started = json!({
        "port": port, "engine": engine_id, "workers": cfg.workers, "test_hooks": cfg.test_hooks, "module_url": cfg.module_url.is_some(),
        "warm": cfg.warm, "warm_budget_mb": cfg.warm_budget_bytes >> 20, "apps_max": cfg.apps_max, "spares": cfg.spares, "locked_down": lockdown::ENFORCED, "cpus": cpus,
    });
    let warm = warm::Pool::new(warm::Config { recycle_after: cfg.warm.max(1), idle: cfg.warm_idle, max: cfg.warm_max, per_module: cfg.warm_per_module, budget: cfg.warm_budget_bytes });
    let requests = requests::RequestLog::new(cfg.log_requests, cfg.log_slow_ms, cfg.log_summary);
    let streams = streams::Streams::new(streams::Config {
        max: cfg.streams_max,
        per_app: cfg.streams_per_app,
        heartbeat: cfg.stream_heartbeat,
        max_age: cfg.stream_max_age,
        // As live-updates.js batches: writes close together are one event.
        batch: Duration::from_millis(100),
    });
    let state = Arc::new(State { cfg, passes, engine_id, modules, builder, workers, data, fetcher, identity, rid: AtomicU64::new(rid0), runs: AtomicU64::new(0), warm, requests, streams });
    {
        let st = state.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(st.requests.every).await;
                st.requests.flush();
            }
        });
    }
    if state.cfg.warm > 0 {
        let st = state.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                for h in st.warm.reap(Instant::now()) {
                    h.retire();
                }
            }
        });
    }

    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    log::info("runner listening", started);
    loop {
        let (sock, peer) = match listener.accept().await {
            Ok(x) => x,
            Err(e) => {
                log::warn("accept failed", json!({ "error": e.to_string() }));
                tokio::time::sleep(Duration::from_millis(50)).await;
                continue;
            }
        };
        let _ = sock.set_nodelay(true);
        let state = state.clone();
        tokio::spawn(async move {
            let svc = hyper::service::service_fn(move |req| {
                let state = state.clone();
                async move { Ok::<_, std::convert::Infallible>(route(state, req, peer).await) }
            });
            let _ = hyper::server::conn::http1::Builder::new().serve_connection(hyper_util::rt::TokioIo::new(sock), svc).await;
        });
    }
}

async fn route(state: Arc<State>, req: Request<hyper::body::Incoming>, peer: SocketAddr) -> Res {
    let path = req.uri().path();
    let has_pass = req.headers().contains_key("x-usernode-pass");
    match (req.method(), path) {
        (&Method::GET, "/health") if !has_pass => {
            let (n, bytes) = state.modules.stats();
            let (warm, busy, warm_bytes) = state.warm.counts();
            let (apps, spares, requests) = state.workers.counts();
            let ok = state.workers.healthy();
            json_reply(
                if ok { StatusCode::OK } else { StatusCode::SERVICE_UNAVAILABLE },
                json!({
                    "ok": ok, "engine": state.engine_id, "modules": n, "module_bytes": bytes, "warm": warm, "warm_busy": busy, "warm_mb": warm_bytes >> 20, "streams": state.streams.count(),
                    "apps": apps, "spares": spares, "requests": requests, "locked_down": lockdown::ENFORCED,
                }),
            )
        }
        (&Method::POST, "/_wasm/build") => build(state, req).await,
        (&Method::POST, "/_wasm/setup") => setup(state, req).await,
        (_, p) if p.starts_with("/_wasm/") => refuse(StatusCode::NOT_FOUND, "no such runner endpoint"),
        _ => app_request(state, req, peer).await,
    }
}

fn bearer_ok(state: &State, req: &Request<hyper::body::Incoming>) -> bool {
    let got = req.headers().get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
    // Compared as digests, so the time taken says nothing about the token.
    let a = ring::digest::digest(&ring::digest::SHA256, got.as_bytes());
    let b = ring::digest::digest(&ring::digest::SHA256, state.cfg.runner_token.as_bytes());
    a.as_ref().iter().zip(b.as_ref()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

async fn body_of(req: Request<hyper::body::Incoming>, limit: usize) -> Result<Bytes, Res> {
    match Limited::new(req.into_body(), limit).collect().await {
        Ok(b) => Ok(b.to_bytes()),
        Err(e) if e.downcast_ref::<http_body_util::LengthLimitError>().is_some() => Err(refuse(StatusCode::PAYLOAD_TOO_LARGE, "the body is too large")),
        Err(_) => Err(refuse(StatusCode::BAD_REQUEST, "the body could not be read")),
    }
}

/// The most a stylesheet sent beside the source may be.
const MAX_STYLESHEET: usize = 2 << 20;

/// `x-wasm-stylesheet-length`, if sent: 1 to 2 MiB.
fn stylesheet_length(headers: &hyper::HeaderMap) -> Result<Option<usize>, String> {
    let Some(v) = headers.get("x-wasm-stylesheet-length") else { return Ok(None) };
    let n: usize = v.to_str().ok().and_then(|s| s.trim().parse().ok()).ok_or("x-wasm-stylesheet-length is not a number")?;
    if n == 0 || n > MAX_STYLESHEET {
        return Err(format!("x-wasm-stylesheet-length must be 1 to {MAX_STYLESHEET} bytes"));
    }
    Ok(Some(n))
}

fn round(ms: f64) -> f64 {
    (ms * 10.0).round() / 10.0
}
fn short(sha: &str) -> &str {
    &sha[..sha.len().min(12)]
}

// ---------------------------------------------------------------- build

async fn build(state: Arc<State>, req: Request<hyper::body::Incoming>) -> Res {
    if !bearer_ok(&state, &req) {
        return refuse(StatusCode::UNAUTHORIZED, "the runner token is required");
    }
    // `x-wasm-stylesheet-length: N`: the body is N bytes of the built
    // stylesheet, then the gzip tar. The runner puts it at public/tailwind.css.
    let css_len = match stylesheet_length(req.headers()) {
        Ok(n) => n,
        Err(why) => return refuse(StatusCode::UNPROCESSABLE_ENTITY, &why),
    };
    let mut body = match body_of(req, MAX_SOURCE + css_len.unwrap_or(0)).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let stylesheet = match css_len {
        Some(n) if body.len() <= n => return refuse(StatusCode::UNPROCESSABLE_ENTITY, "the body is shorter than x-wasm-stylesheet-length and a source"),
        Some(n) => Some(body.split_to(n)),
        None => None,
    };
    let source_bytes = body.len();
    match state.builder.build(body, stylesheet, &state.modules).await {
        Ok(b) => {
            log::info(
                "built",
                json!({ "mod": b.sha, "ms": round(b.ms), "bytes": b.wasm.len(), "bundle_bytes": b.bundle_bytes, "files_bytes": b.files_bytes, "source_bytes": source_bytes }),
            );
            Response::builder()
                .status(StatusCode::OK)
                .header("content-type", "application/wasm")
                .header("x-module-sha256", &b.sha)
                .header("x-build-ms", format!("{:.0}", b.ms))
                .header("x-bundle-bytes", b.bundle_bytes.to_string())
                .header("x-files-bytes", b.files_bytes.to_string())
                .body(full(b.wasm))
                .unwrap()
        }
        Err(bundle::BuildError::Refused(why)) => {
            log::info("build refused", json!({ "reason": why, "source_bytes": source_bytes }));
            refuse(StatusCode::UNPROCESSABLE_ENTITY, &why)
        }
        Err(bundle::BuildError::Failed(why)) => {
            log::error("build failed", json!({ "error": why }));
            refuse(StatusCode::INTERNAL_SERVER_ERROR, &why)
        }
    }
}

// ---------------------------------------------------------------- the app's environment

/// What the app finds in process.env: the platform's names, as a container gets them.
fn app_env(state: &State, pass: &Pass) -> Map<String, Value> {
    let mut env = Map::new();
    if let Some(extra) = &pass.env {
        for (k, v) in extra {
            let ok = !k.is_empty() && k.len() <= 64 && k.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_') && v.len() <= 4096;
            if ok {
                env.insert(k.clone(), Value::String(v.clone()));
            }
        }
    }
    env.entry("USERNODE_ENV").or_insert_with(|| Value::String(state.cfg.app_env.clone()));
    env.insert("USERNODE_APP_ID".into(), Value::String(pass.app.to_string()));
    env.insert("PORT".into(), Value::String("3000".into()));
    env.insert("DATABASE_URL".into(), Value::String(format!("postgres://data-service/{}", pass.db)));
    if let Some(p) = &state.identity.user_pem {
        env.insert("USERNODE_JWT_PUBLIC_KEY".into(), Value::String(p.clone()));
    }
    if let Some(p) = &state.identity.guest_pem {
        env.insert("USERNODE_GUEST_JWT_PUBLIC_KEY".into(), Value::String(p.clone()));
    }
    env
}

fn pass_of(state: &State, req: &Request<hyper::body::Incoming>, scope: Scope) -> Result<(Pass, String), String> {
    let raw = req.headers().get("x-usernode-pass").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let pass = state.passes.verify(&raw, now_s()).map_err(|e| e.to_string())?;
    if pass.scope != scope {
        return Err(format!("pass refused: its scope is not {}", if scope == Scope::Req { "req" } else { "setup" }));
    }
    Ok((pass, raw))
}

/// A 'Q' frame payload: 'Q' + JSON head + "\n" + the body.
fn request_frame(head: &Value, body: &[u8]) -> Vec<u8> {
    let h = head.to_string();
    let mut f = Vec::with_capacity(2 + h.len() + body.len());
    f.push(b'Q');
    f.extend_from_slice(h.as_bytes());
    f.push(b'\n');
    f.extend_from_slice(body);
    f
}

fn tenant_of(pass: &Pass) -> workers::Tenant {
    workers::Tenant { app: pass.app, db: pass.db.clone() }
}

// ---------------------------------------------------------------- setup

async fn setup(state: Arc<State>, req: Request<hyper::body::Incoming>) -> Res {
    if !bearer_ok(&state, &req) {
        return refuse(StatusCode::UNAUTHORIZED, "the runner token is required");
    }
    let (pass, raw) = match pass_of(&state, &req, Scope::Setup) {
        Ok(p) => p,
        Err(e) => return refuse(StatusCode::BAD_GATEWAY, &e),
    };
    let module = match state.modules.get(&pass.module).await {
        Ok(m) => m,
        Err(e) => return refuse(StatusCode::BAD_GATEWAY, &e.to_string()),
    };
    let worker = match state.workers.for_tenant(&tenant_of(&pass)).await {
        Ok(w) => w,
        Err(r) => return refused(r),
    };
    worker.ensure(&module);
    let t0 = Instant::now();
    let head = json!({ "m": "SETUP", "u": "/", "h": [], "env": app_env(&state, &pass), "setup": true });
    let calls = Box::new(calls::Calls::new(
        raw,
        state.rid.fetch_add(1, Relaxed),
        None,
        state.data.clone(),
        state.fetcher.clone(),
        state.identity.clone(),
        module.files.clone(),
        t0 + state.cfg.setup_timeout,
    ));
    let id = state.runs.fetch_add(1, Relaxed) + 1;
    let run = json!({ "mod": module.sha, "cpu_ms": state.cfg.setup_cpu_limit.as_millis() as u64, "memory": state.cfg.memory_bytes });
    let (mut reply_rx, done_rx) = worker.start(id, &run, &request_frame(&head, &[]), calls, module.files.clone());
    let done = match tokio::time::timeout(state.cfg.setup_timeout, done_rx).await {
        Ok(Ok(d)) => d,
        Ok(Err(_)) => return refuse(StatusCode::INTERNAL_SERVER_ERROR, "the setup run failed"),
        Err(_) => {
            worker.cancel(id);
            return json_reply(StatusCode::OK, json!({ "ok": false, "statements": null, "ms": round(t0.elapsed().as_secs_f64() * 1e3), "error": "the setup run took too long" }));
        }
    };
    let ms = round(t0.elapsed().as_secs_f64() * 1e3);
    // The answer, when there is one, came before the end.
    let said: Option<Value> = reply_rx.try_recv().ok().and_then(|r| serde_json::from_slice(&r.body).ok());
    let error = done.ended.error.clone().or_else(|| said.as_ref().and_then(|v| v.get("error")).and_then(|e| e.as_str()).map(str::to_string));
    let ok = error.is_none() && said.as_ref().and_then(|v| v.get("ok")).and_then(Value::as_bool).unwrap_or(false);
    let statements = done.calls.as_ref().map(|c| c.queries).unwrap_or(0);
    let console: String = done.ended.stderr.chars().take(4000).collect();
    log::info(
        "setup",
        json!({ "app": pass.app, "ses": pass.ses, "mod": short(&pass.module), "worker": worker.seq, "ok": ok, "statements": statements, "ms": ms, "error": error, "console": console }),
    );
    let mut v = json!({ "ok": ok, "statements": statements, "ms": ms });
    if let Some(e) = error {
        v["error"] = Value::String(e);
    }
    if !console.is_empty() {
        v["log"] = Value::String(console);
    }
    json_reply(StatusCode::OK, v)
}

// ---------------------------------------------------------------- the app's requests

fn query_param(query: &str, name: &str) -> Option<String> {
    query.split('&').find_map(|kv| {
        let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
        (k == name).then(|| percent_decode(&v.replace('+', " ")))
    })
}
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn valid_op(op: &str) -> bool {
    !op.is_empty() && op.len() <= 128 && op.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b':'))
}

const HOP_BY_HOP: &[&str] = &["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "content-length"];
const RUNNER_ONLY: &[&str] = &["x-usernode-pass", "x-usernode-op", "x-usernode-test", "x-usernode-resend"];

/// The test hook a request carries, when hooks are on (WASM_TEST_HOOKS=1)
/// and it is not the gate's resend (`x-usernode-resend`): the runner that
/// takes over a request after another died never kills itself too.
fn test_hook(headers: &hyper::HeaderMap, hooks: bool) -> Option<&str> {
    if !hooks || headers.contains_key("x-usernode-resend") {
        return None;
    }
    headers.get("x-usernode-test").and_then(|v| v.to_str().ok())
}

/// The kill-after-commit hook: the runner exits once a write has committed.
fn kill_after_commit(headers: &hyper::HeaderMap, hooks: bool) -> bool {
    test_hook(headers, hooks) == Some("kill-after-commit")
}

/// The hooks an app's process answers (worker.rs): to end, or to try what its lockdown refuses.
const PROCESS_HOOKS: &[&str] = &["exit-process", "forbidden-open", "forbidden-read-runner", "forbidden-socket", "forbidden-ptrace"];

async fn app_request(state: Arc<State>, req: Request<hyper::body::Incoming>, peer: SocketAddr) -> Res {
    let t0 = Instant::now();
    let (pass, raw) = match pass_of(&state, &req, Scope::Req) {
        Ok(p) => p,
        Err(e) => {
            log::warn("request refused", json!({ "reason": e, "path": req.uri().path() }));
            return refuse(StatusCode::BAD_GATEWAY, &e);
        }
    };
    let module = match state.modules.get(&pass.module).await {
        Ok(m) => m,
        Err(e) => {
            log::warn("request refused", json!({ "app": pass.app, "ses": pass.ses, "reason": e.to_string() }));
            return refuse(StatusCode::BAD_GATEWAY, &e.to_string());
        }
    };
    let worker = match state.workers.for_tenant(&tenant_of(&pass)).await {
        Ok(w) => w,
        Err(r) => {
            // Its own reason: a busy app is not one whose process failed.
            log::warn("request refused", json!({ "app": pass.app, "ses": pass.ses, "reason": refusal(&r).1 }));
            return refused(r);
        }
    };
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let query = req.uri().query().unwrap_or("").to_string();
    let url = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_else(|| "/".into());
    let headers = req.headers();

    // Who is asking: the token the app itself would read (?token= first, then the header).
    let token = query_param(&query, "token").filter(|t| !t.is_empty()).or_else(|| headers.get("x-usernode-token").and_then(|v| v.to_str().ok()).map(str::to_string));
    let claims = token.as_deref().and_then(|t| state.identity.check_request(t, pass.app));
    let user_id = claims.as_ref().and_then(|c| c.get("id")).cloned();
    let op = headers.get("x-usernode-op").and_then(|v| v.to_str().ok()).filter(|o| valid_op(o)).map(str::to_string);
    let kill = kill_after_commit(headers, state.cfg.test_hooks);
    let process_hook = test_hook(headers, state.cfg.test_hooks).filter(|h| PROCESS_HOOKS.contains(h)).map(str::to_string);
    let ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| peer.ip().to_string());
    let hs: Vec<(String, String)> = headers
        .iter()
        .filter(|(k, _)| !RUNNER_ONLY.contains(&k.as_str()))
        .map(|(k, v)| (k.as_str().to_string(), String::from_utf8_lossy(v.as_bytes()).into_owned()))
        .collect();
    let body = match body_of(req, MAX_REQUEST_BODY).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    worker.ensure(&module);

    // A warm instance of this app, or a fresh one (all busy, or WASM_WARM=0).
    let mut warm_id: Option<u64> = None;
    if state.cfg.warm > 0 {
        let key = warm::Key::new(&pass.module, pass.app, &pass.db, &pass.env);
        match state.warm.take(&key, Instant::now()) {
            warm::Take::Warm(id, h) if Arc::ptr_eq(&h.worker, &worker) && !h.worker.is_gone() => warm_id = Some(id),
            warm::Take::Warm(id, h) => {
                // Its process is gone: this request runs fresh.
                state.warm.remove(id);
                h.retire();
            }
            warm::Take::New(id, evicted) => {
                for h in evicted {
                    h.retire();
                }
                state.warm.attach(id, WarmHandle { worker: worker.clone(), inst: id });
                warm_id = Some(id);
            }
            warm::Take::Fresh => {}
        }
    }

    let mut head = json!({ "m": method.as_str(), "u": url, "h": hs, "ip": ip, "env": app_env(&state, &pass), "warm": warm_id.is_some() });
    if let (Some(t), Some(c)) = (&token, &claims) {
        head["tok"] = Value::String(t.clone());
        head["claims"] = c.clone();
        head["alg"] = Value::String("RS256".into());
    }
    let mut calls = Box::new(calls::Calls::new(
        raw,
        state.rid.fetch_add(1, Relaxed),
        op,
        state.data.clone(),
        state.fetcher.clone(),
        state.identity.clone(),
        module.files.clone(),
        t0 + state.cfg.request_timeout,
    ));
    calls.kill_after_commit = kill;
    let log_base = json!({
        "app": pass.app, "ses": pass.ses, "mod": short(&pass.module), "m": method.as_str(), "path": path, "user": user_id, "worker": worker.seq,
    });
    let id = state.runs.fetch_add(1, Relaxed) + 1;
    let run = json!({ "mod": module.sha, "cpu_ms": state.cfg.cpu_limit.as_millis() as u64, "memory": state.cfg.memory_bytes, "warm": warm_id, "test": process_hook });
    let (reply_rx, done_rx) = worker.start(id, &run, &request_frame(&head, &body), calls, module.files.clone());

    let r = match tokio::time::timeout(state.cfg.request_timeout, reply_rx).await {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => {
            // The run ended without an answer: say why.
            let done = match tokio::time::timeout(Duration::from_secs(5), done_rx).await {
                Ok(Ok(d)) => Some(d),
                _ => None,
            };
            let why = done.as_ref().and_then(|d| d.ended.error.clone()).unwrap_or_else(|| "the app finished without answering".into());
            if let Some(d) = &done {
                state.requests.record(log_base, t0.elapsed().as_secs_f64() * 1e3, None, d, warm_id);
            }
            finish_warm(&state, warm_id, done.as_ref());
            return refuse(StatusCode::INTERNAL_SERVER_ERROR, &why);
        }
        Err(_) => {
            worker.cancel(id);
            if let Some(id) = warm_id {
                if let Some(gone) = state.warm.remove(id) {
                    gone.retire();
                }
            }
            log::warn("request timed out", json!({ "app": pass.app, "ses": pass.ses, "path": path, "worker": worker.seq }));
            return refuse(StatusCode::GATEWAY_TIMEOUT, "the app did not answer in time");
        }
    };
    // The run goes on after its answer (work after the response): its end is logged then.
    {
        let state = state.clone();
        let worker = worker.clone();
        let status = r.status;
        tokio::spawn(async move {
            let done = match tokio::time::timeout(state.cfg.request_timeout, done_rx).await {
                Ok(Ok(d)) => Some(d),
                Ok(Err(_)) => None,
                Err(_) => {
                    worker.cancel(id);
                    None
                }
            };
            if let Some(d) = &done {
                state.requests.record(log_base, t0.elapsed().as_secs_f64() * 1e3, Some(status), d, warm_id);
            }
            finish_warm(&state, warm_id, done.as_ref());
        });
    }
    let status = StatusCode::from_u16(r.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let mut res = Response::builder().status(status);
    for (k, v) in &r.headers {
        let lk = k.to_ascii_lowercase();
        if HOP_BY_HOP.contains(&lk.as_str()) {
            continue;
        }
        if let (Ok(n), Ok(v)) = (HeaderName::from_bytes(lk.as_bytes()), HeaderValue::from_str(v)) {
            res = res.header(n, v);
        }
    }
    // Live updates (streams.rs): a write announces itself to the app
    // database's open streams, and an event stream is kept open.
    let db = (pass.app, pass.db.clone());
    if streams::is_announced_write(&method, &path, r.status) {
        state.streams.changed(&db);
    }
    if streams::is_event_stream(&method, r.status, &r.headers) {
        if let Some(body) = state.streams.open(db, r.body.clone()) {
            return res.body(body).unwrap_or_else(|_| refuse(StatusCode::INTERNAL_SERVER_ERROR, "the app's answer was not valid HTTP"));
        }
    }
    let body = if method == Method::HEAD || status == StatusCode::NO_CONTENT || status == StatusCode::NOT_MODIFIED { Bytes::new() } else { r.body };
    res.body(full(body)).unwrap_or_else(|_| refuse(StatusCode::INTERNAL_SERVER_ERROR, "the app's answer was not valid HTTP"))
}

/// A warm request is over: its instance is free again if it is sound and
/// under its line (it is never collected, only let go), else let go; and
/// the least recently used go while the warm instances are over budget.
fn finish_warm(state: &State, warm_id: Option<u64>, done: Option<&workers::Done>) {
    let Some(id) = warm_id else { return };
    let sound = done.is_some_and(|d| d.ended.error.is_none() && !d.ended.discard && d.ended.memory < state.cfg.warm_memory_bytes);
    let memory = done.map_or(0, |d| d.ended.memory);
    for gone in state.warm.give_back(id, sound, memory, Instant::now()) {
        gone.retire();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hooks_never_on_a_resend() {
        let mut h = hyper::HeaderMap::new();
        h.insert("x-usernode-test", "kill-after-commit".parse().unwrap());
        assert!(kill_after_commit(&h, true));
        assert!(!kill_after_commit(&h, false), "only with WASM_TEST_HOOKS=1");
        h.insert("x-usernode-resend", "1".parse().unwrap());
        assert!(!kill_after_commit(&h, true), "never on the gate's resend");
        let mut other = hyper::HeaderMap::new();
        other.insert("x-usernode-test", "something-else".parse().unwrap());
        assert!(!kill_after_commit(&other, true));
        assert!(RUNNER_ONLY.contains(&"x-usernode-resend"), "the app never sees it");
        let mut p = hyper::HeaderMap::new();
        p.insert("x-usernode-test", "forbidden-open".parse().unwrap());
        assert_eq!(test_hook(&p, true), Some("forbidden-open"));
        assert_eq!(test_hook(&p, false), None);
    }

    #[test]
    fn stylesheet_lengths() {
        let mut h = hyper::HeaderMap::new();
        assert_eq!(stylesheet_length(&h), Ok(None));
        h.insert("x-wasm-stylesheet-length", "15389".parse().unwrap());
        assert_eq!(stylesheet_length(&h), Ok(Some(15389)));
        for bad in ["0", "-1", "abc", "2097153"] {
            h.insert("x-wasm-stylesheet-length", bad.parse().unwrap());
            assert!(stylesheet_length(&h).is_err(), "{bad}");
        }
        h.insert("x-wasm-stylesheet-length", "2097152".parse().unwrap());
        assert_eq!(stylesheet_length(&h), Ok(Some(2 << 20)));
    }

    #[test]
    fn query_and_ops() {
        assert_eq!(query_param("a=1&token=x%2By&b=2", "token").as_deref(), Some("x+y"));
        assert_eq!(query_param("token=a+b", "token").as_deref(), Some("a b"));
        assert_eq!(query_param("a=1", "token"), None);
        assert_eq!(percent_decode("%zz%41"), "%zzA");
        assert!(valid_op("op_123-abc.def:1"));
        assert!(!valid_op(""));
        assert!(!valid_op("a b"));
        assert!(!valid_op(&"x".repeat(129)));
    }
}
