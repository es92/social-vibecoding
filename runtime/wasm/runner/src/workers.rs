//! The runner's app processes: one for each active app database (a twin),
//! taken from the spares made ahead on the app's first request, and let go
//! when the app has been idle (WASM_APP_IDLE_MS) or the runner needs room
//! (WASM_APPS_MAX, the app idle longest first).
//!
//! The runner never runs an app's code itself. It checks passes, fetches
//! and compiles modules, answers every host call (queries, outside calls,
//! files, tokens) and keeps every secret; an app's process runs that app's
//! Wasm and nothing else (worker.rs), locked down (lockdown.rs). So a way
//! out of Wasm reaches one app's requests, not every app on the runner, and
//! a crash or a memory blow-up costs one app its requests in flight.
//!
//! What a process sends is read like anything an app sends: with size
//! limits, and a process that sends what it should not is stopped.

use crate::calls::Calls;
use crate::ipc;
use crate::modules::{Files, Loaded};
use crate::worker::{Args, Ended};
use bytes::Bytes;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::os::fd::OwnedFd;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::AsyncBufReadExt;
use tokio::sync::{mpsc, oneshot, watch};
use wasm_common::log;

pub struct Config {
    /// This binary, started again as `--worker`.
    pub exe: PathBuf,
    pub args: Args,
    /// App processes at once.
    pub max: usize,
    pub idle: Duration,
    /// Processes started ahead, not yet any app's.
    pub spares: usize,
    /// Requests of one app in this runner at once.
    pub max_requests: usize,
    /// Compiled modules each process keeps.
    pub modules_each: usize,
    pub start_timeout: Duration,
}

/// Whose a process is: one app's database.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
pub struct Tenant {
    pub app: u64,
    pub db: String,
}

/// Why a request found no process.
pub enum Refused {
    /// Every process is busy and there is no room for another.
    Full,
    /// The app has WASM_APP_MAX_REQUESTS requests here already.
    Busy,
    /// Its process did not start.
    Failed(String),
}

/// The app's answer.
pub struct Reply {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Bytes,
}

/// How a run ended, and its host calls (what they counted).
pub struct Done {
    pub ended: Ended,
    pub calls: Option<Box<Calls>>,
}

#[derive(Clone, Debug)]
enum Status {
    Starting,
    Ready,
    Gone(String),
}

struct Pending {
    /// None while a host call runs.
    calls: Option<Box<Calls>>,
    files: Arc<Files>,
    reply: Option<oneshot::Sender<Reply>>,
    done: Option<oneshot::Sender<Done>>,
}

pub struct Worker {
    pub seq: u64,
    pub pid: u32,
    tx: mpsc::UnboundedSender<Vec<u8>>,
    pending: Mutex<HashMap<u64, Pending>>,
    /// Modules it holds, least recently used first.
    loaded: Mutex<VecDeque<String>>,
    modules_each: usize,
    inflight: AtomicUsize,
    last: Mutex<Instant>,
    status: watch::Receiver<Status>,
    tenant: Mutex<Option<Tenant>>,
    /// Let go on purpose (idle, room): its end is not news.
    closing: AtomicBool,
}

#[derive(Deserialize)]
struct ReplyHead {
    s: u16,
    #[serde(default)]
    h: Vec<(String, String)>,
    #[serde(default)]
    f: Option<String>,
}

/// The guest's 'R' frame: its status and headers, and its body (or a project file named by `f`).
pub fn parse_reply(payload: &[u8], files: &Files) -> Result<Reply, String> {
    if payload.first() != Some(&b'R') {
        return Err("not an answer frame".into());
    }
    let nl = payload.iter().position(|&b| b == b'\n');
    let head: ReplyHead = serde_json::from_slice(&payload[1..nl.unwrap_or(payload.len())]).map_err(|e| format!("bad reply frame: {e}"))?;
    let body = match &head.f {
        Some(f) => files.get(f).unwrap_or_default(),
        None => nl.map(|i| Bytes::copy_from_slice(&payload[i + 1..])).unwrap_or_default(),
    };
    Ok(Reply { status: head.s, headers: head.h, body })
}

impl Worker {
    fn send(&self, kind: u8, id: u64, payload: &[u8]) {
        let _ = self.tx.send(ipc::encode(kind, id, payload));
    }
    pub fn is_gone(&self) -> bool {
        matches!(*self.status.borrow(), Status::Gone(_))
    }
    pub fn inflight(&self) -> usize {
        self.inflight.load(Relaxed)
    }
    fn idle_since(&self) -> Instant {
        *self.last.lock().unwrap()
    }
    fn touch(&self) {
        *self.last.lock().unwrap() = Instant::now();
    }
    fn tenant(&self) -> Option<Tenant> {
        self.tenant.lock().unwrap().clone()
    }

    async fn ready(&self, timeout: Duration) -> Result<(), String> {
        let mut rx = self.status.clone();
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            match rx.borrow_and_update().clone() {
                Status::Ready => return Ok(()),
                Status::Gone(why) => return Err(format!("the app's process did not start: {why}")),
                Status::Starting => {}
            }
            match tokio::time::timeout_at(deadline, rx.changed()).await {
                Ok(Ok(())) => {}
                Ok(Err(_)) => return Err("the app's process did not start".into()),
                Err(_) => return Err("the app's process took too long to start".into()),
            }
        }
    }

    /// Makes sure the process holds `m`, letting the least recently used go past its limit.
    pub fn ensure(&self, m: &Loaded) {
        let mut l = self.loaded.lock().unwrap();
        if let Some(i) = l.iter().position(|s| *s == m.sha) {
            let s = l.remove(i).unwrap();
            l.push_back(s);
            return;
        }
        let mut payload = Vec::with_capacity(64 + m.compiled.len());
        payload.extend_from_slice(m.sha.as_bytes());
        payload.extend_from_slice(&m.compiled);
        self.send(ipc::LOAD, 0, &payload);
        l.push_back(m.sha.clone());
        while l.len() > self.modules_each {
            if let Some(old) = l.pop_front() {
                self.send(ipc::UNLOAD, 0, old.as_bytes());
            }
        }
    }

    /// Starts run `id`: its answer comes on the first receiver, how it
    /// ended (always, last) on the second.
    pub fn start(&self, id: u64, head: &Value, input: &[u8], calls: Box<Calls>, files: Arc<Files>) -> (oneshot::Receiver<Reply>, oneshot::Receiver<Done>) {
        let (reply, reply_rx) = oneshot::channel();
        let (done, done_rx) = oneshot::channel();
        self.pending.lock().unwrap().insert(id, Pending { calls: Some(calls), files, reply: Some(reply), done: Some(done) });
        self.inflight.fetch_add(1, Relaxed);
        self.touch();
        // The process may have gone since it was handed out: its end was
        // marked before its runs were failed, so this run fails now too.
        if let Status::Gone(why) = self.status.borrow().clone() {
            self.fail_all(&why);
            return (reply_rx, done_rx);
        }
        let mut payload = head.to_string().into_bytes();
        payload.push(b'\n');
        payload.extend_from_slice(input);
        self.send(ipc::RUN, id, &payload);
        (reply_rx, done_rx)
    }

    /// The runner stopped waiting for run `id`: the process stops it.
    pub fn cancel(&self, id: u64) {
        if let Some(p) = self.pending.lock().unwrap().remove(&id) {
            self.inflight.fetch_sub(1, Relaxed);
            if let Some(d) = p.done {
                let _ = d.send(Done { ended: Ended { error: Some("stopped by the runner".into()), discard: true, ..Default::default() }, calls: p.calls });
            }
        }
        self.send(ipc::CANCEL, id, &[]);
    }

    /// Lets warm instance `inst` go.
    pub fn retire(&self, inst: u64) {
        self.send(ipc::RETIRE, inst, &[]);
    }

    fn shutdown(&self) {
        self.closing.store(true, Relaxed);
        self.send(ipc::SHUTDOWN, 0, &[]);
    }

    fn on_call(self: &Arc<Self>, id: u64, payload: Vec<u8>) -> Result<(), String> {
        let calls = {
            let mut p = self.pending.lock().unwrap();
            match p.get_mut(&id) {
                // Stopped meanwhile.
                None => return Ok(()),
                Some(e) => e.calls.take().ok_or("two host calls at once for one request")?,
            }
        };
        let w = self.clone();
        tokio::spawn(async move {
            let mut calls = calls;
            let answer = calls.execute(&payload).await;
            let live = match w.pending.lock().unwrap().get_mut(&id) {
                Some(e) => {
                    e.calls = Some(calls);
                    true
                }
                None => false,
            };
            if live {
                w.send(ipc::ANSWER, id, &answer);
            }
        });
        Ok(())
    }

    fn on_reply(&self, id: u64, payload: &[u8]) {
        let (tx, files) = match self.pending.lock().unwrap().get_mut(&id) {
            Some(e) => (e.reply.take(), e.files.clone()),
            None => return,
        };
        let Some(tx) = tx else { return };
        match parse_reply(payload, &files) {
            Ok(r) => {
                let _ = tx.send(r);
            }
            // Dropping `tx`: the request answers with the run's end.
            Err(e) => log::warn("an app's answer could not be read", json!({ "worker": self.seq, "error": e })),
        }
    }

    fn on_done(&self, id: u64, payload: &[u8]) {
        let Some(mut p) = self.pending.lock().unwrap().remove(&id) else { return };
        self.inflight.fetch_sub(1, Relaxed);
        self.touch();
        let mut ended: Ended = serde_json::from_slice(payload).unwrap_or_else(|e| Ended { error: Some(format!("the app's process sent a bad end: {e}")), discard: true, ..Default::default() });
        ended.stderr = ended.stderr.chars().take(16 << 10).collect();
        if let Some(d) = p.done.take() {
            let _ = d.send(Done { ended, calls: p.calls.take() });
        }
    }

    /// Every run in flight ends with `why`; how many there were.
    fn fail_all(&self, why: &str) -> usize {
        let all: Vec<Pending> = self.pending.lock().unwrap().drain().map(|(_, p)| p).collect();
        self.inflight.store(0, Relaxed);
        let n = all.len();
        for p in all {
            if let Some(d) = p.done {
                let _ = d.send(Done { ended: Ended { error: Some(format!("the app's process stopped ({why})")), discard: true, ..Default::default() }, calls: p.calls });
            }
        }
        n
    }
}

struct Inner {
    tenants: HashMap<Tenant, Arc<Worker>>,
    spares: VecDeque<Arc<Worker>>,
}

pub struct Pool {
    cfg: Config,
    inner: Mutex<Inner>,
    seq: AtomicU64,
    ever_ready: AtomicBool,
}

impl Pool {
    pub fn new(cfg: Config) -> Arc<Self> {
        let ever = cfg.spares == 0;
        let pool = Arc::new(Pool { cfg, inner: Mutex::new(Inner { tenants: HashMap::new(), spares: VecDeque::new() }), seq: AtomicU64::new(0), ever_ready: AtomicBool::new(ever) });
        pool.top_up();
        let p = pool.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                p.reap();
            }
        });
        pool
    }

    /// Whether a process has ever started and locked itself down here.
    pub fn healthy(&self) -> bool {
        self.ever_ready.load(Relaxed)
    }

    /// (app processes, spares, requests in flight)
    pub fn counts(&self) -> (usize, usize, usize) {
        let g = self.inner.lock().unwrap();
        (g.tenants.len(), g.spares.len(), g.tenants.values().map(|w| w.inflight()).sum())
    }

    /// The process of `t`'s app database, ready: its own, a spare made its,
    /// or a new one.
    pub async fn for_tenant(self: &Arc<Self>, t: &Tenant) -> Result<Arc<Worker>, Refused> {
        let w = {
            let mut g = self.inner.lock().unwrap();
            match g.tenants.get(t) {
                Some(w) if !w.is_gone() => w.clone(),
                _ => {
                    g.tenants.remove(t);
                    if g.tenants.len() >= self.cfg.max {
                        let idlest = g.tenants.iter().filter(|(_, w)| w.inflight() == 0).min_by_key(|(_, w)| w.idle_since()).map(|(k, _)| k.clone());
                        match idlest {
                            Some(k) => {
                                if let Some(v) = g.tenants.remove(&k) {
                                    v.shutdown();
                                }
                            }
                            None => return Err(Refused::Full),
                        }
                    }
                    let w = loop {
                        match g.spares.pop_front() {
                            Some(s) if s.is_gone() => continue,
                            Some(s) => break s,
                            None => break self.spawn().map_err(|e| Refused::Failed(format!("starting the app's process: {e}")))?,
                        }
                    };
                    *w.tenant.lock().unwrap() = Some(t.clone());
                    g.tenants.insert(t.clone(), w.clone());
                    w
                }
            }
        };
        self.top_up();
        if w.inflight() >= self.cfg.max_requests {
            return Err(Refused::Busy);
        }
        w.ready(self.cfg.start_timeout).await.map_err(Refused::Failed)?;
        Ok(w)
    }

    fn top_up(self: &Arc<Self>) {
        let mut g = self.inner.lock().unwrap();
        g.spares.retain(|w| !w.is_gone());
        while g.spares.len() < self.cfg.spares {
            match self.spawn() {
                Ok(w) => g.spares.push_back(w),
                Err(e) => {
                    log::error("a spare app process did not start", json!({ "error": e.to_string() }));
                    break;
                }
            }
        }
    }

    fn reap(&self) {
        let now = Instant::now();
        let mut g = self.inner.lock().unwrap();
        let idle: Vec<Tenant> = g.tenants.iter().filter(|(_, w)| w.inflight() == 0 && now.duration_since(w.idle_since()) > self.cfg.idle).map(|(k, _)| k.clone()).collect();
        for k in idle {
            if let Some(w) = g.tenants.remove(&k) {
                w.shutdown();
            }
        }
    }

    fn forget(&self, w: &Arc<Worker>) {
        let mut g = self.inner.lock().unwrap();
        if let Some(t) = w.tenant() {
            if g.tenants.get(&t).is_some_and(|x| Arc::ptr_eq(x, w)) {
                g.tenants.remove(&t);
            }
        }
        g.spares.retain(|x| !Arc::ptr_eq(x, w));
    }

    fn spawn(self: &Arc<Self>) -> anyhow::Result<Arc<Worker>> {
        let seq = self.seq.fetch_add(1, Relaxed) + 1;
        let (ours, theirs) = std::os::unix::net::UnixStream::pair()?;
        let mut cmd = tokio::process::Command::new(&self.cfg.exe);
        cmd.arg("--worker")
            .arg(serde_json::to_string(&self.cfg.args)?)
            // Nothing of the runner's environment (its token among it).
            .env_clear()
            .stdin(Stdio::from(OwnedFd::from(theirs)))
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        let mut child = cmd.spawn()?;
        let pid = child.id().unwrap_or(0);
        ours.set_nonblocking(true)?;
        let (rd, wr) = tokio::net::UnixStream::from_std(ours)?.into_split();
        let mut rd = ipc::buffered(rd);
        let (tx, rx) = mpsc::unbounded_channel::<Vec<u8>>();
        tokio::spawn(ipc::write_queued(wr, rx));
        let (status_tx, status) = watch::channel(Status::Starting);
        let w = Arc::new(Worker {
            seq,
            pid,
            tx,
            pending: Mutex::new(HashMap::new()),
            loaded: Mutex::new(VecDeque::new()),
            modules_each: self.cfg.modules_each.max(1),
            inflight: AtomicUsize::new(0),
            last: Mutex::new(Instant::now()),
            status,
            tenant: Mutex::new(None),
            closing: AtomicBool::new(false),
        });

        // What the process writes on stderr (it should write nothing but a
        // failure to start): logged as the runner's line, never passed on raw.
        if let Some(err) = child.stderr.take() {
            let w2 = Arc::downgrade(&w);
            tokio::spawn(async move {
                let mut lines = tokio::io::BufReader::new(err).lines();
                let mut n = 0u32;
                while let Ok(Some(line)) = lines.next_line().await {
                    n += 1;
                    if n > 200 {
                        continue;
                    }
                    let t = w2.upgrade().and_then(|w| w.tenant());
                    let line: String = line.chars().take(2000).collect();
                    log::warn("app process wrote", json!({ "worker": seq, "app": t.as_ref().map(|t| t.app), "db": t.as_ref().map(|t| t.db.clone()), "line": line }));
                }
            });
        }

        let pool = self.clone();
        let w2 = w.clone();
        tokio::spawn(async move {
            let (why, kill) = loop {
                let m = match ipc::read(&mut rd, ipc::MAX_FROM_WORKER).await {
                    Ok(Some(m)) => m,
                    Ok(None) => break ("its socket closed".to_string(), false),
                    // Let go by the runner (`shutdown`): a process that exits with
                    // frames of ours still unread resets its end instead of closing it.
                    Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset && w2.closing.load(Relaxed) => {
                        break ("its socket closed".to_string(), false)
                    }
                    Err(e) => break (format!("it sent a bad frame: {e}"), true),
                };
                match m.kind {
                    ipc::READY => {
                        status_tx.send_replace(Status::Ready);
                        pool.ever_ready.store(true, Relaxed);
                    }
                    ipc::CALL => {
                        if let Err(e) = w2.on_call(m.id, m.payload) {
                            break (e.to_string(), true);
                        }
                    }
                    ipc::REPLY => w2.on_reply(m.id, &m.payload),
                    ipc::DONE => w2.on_done(m.id, &m.payload),
                    k => break (format!("it sent an unknown frame {k}"), true),
                }
            };
            if kill {
                let _ = child.start_kill();
            }
            let (status, clean) = match tokio::time::timeout(Duration::from_secs(2), child.wait()).await {
                Ok(Ok(s)) => (exit_status(s), s.success()),
                _ => {
                    let _ = child.start_kill();
                    ("killed after 2 s".into(), false)
                }
            };
            let reason = format!("{why}; {status}");
            status_tx.send_replace(Status::Gone(reason.clone()));
            let failed = w2.fail_all(&status);
            pool.forget(&w2);
            let t = w2.tenant();
            let line = json!({ "worker": w2.seq, "pid": w2.pid, "app": t.as_ref().map(|t| t.app), "db": t.as_ref().map(|t| t.db.clone()), "why": reason, "requests_failed": failed });
            // Let go: the runner asked it to end, it ended cleanly, and nothing was waiting on it.
            if w2.closing.load(Relaxed) && clean && failed == 0 && !kill {
                log::info("app process let go", line);
            } else {
                log::warn("app process stopped", line);
            }
        });
        Ok(w)
    }
}

/// An exit status in words: "exit 0", "signal 31 (SIGSYS: a system call its lockdown refuses)".
fn exit_status(s: std::process::ExitStatus) -> String {
    use std::os::unix::process::ExitStatusExt;
    if let Some(c) = s.code() {
        return format!("exit {c}");
    }
    match s.signal() {
        Some(31) => "signal 31 (SIGSYS: a system call its lockdown refuses)".into(),
        Some(9) => "signal 9 (SIGKILL: killed, or out of memory)".into(),
        Some(11) => "signal 11 (SIGSEGV)".into(),
        Some(n) => format!("signal {n}"),
        None => "ended".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replies_are_read_with_care() {
        let files = Files::from_entries(vec![("public/a.txt".into(), Bytes::from_static(b"file body"))]);
        let r = parse_reply(b"R{\"s\":201,\"h\":[[\"x-a\",\"1\"]]}\nhello", &files).unwrap();
        assert_eq!((r.status, r.headers.len(), r.body.as_ref()), (201, 1, &b"hello"[..]));
        let f = parse_reply(b"R{\"s\":200,\"f\":\"public/a.txt\"}", &files).unwrap();
        assert_eq!(f.body.as_ref(), b"file body");
        let missing = parse_reply(b"R{\"s\":200,\"f\":\"nope\"}", &files).unwrap();
        assert!(missing.body.is_empty());
        assert!(parse_reply(b"Q{}", &files).is_err());
        assert!(parse_reply(b"R{not json", &files).is_err());
    }

    #[test]
    fn exit_statuses_in_words() {
        use std::os::unix::process::ExitStatusExt;
        assert_eq!(exit_status(std::process::ExitStatus::from_raw(0)), "exit 0");
        assert!(exit_status(std::process::ExitStatus::from_raw(31)).contains("SIGSYS"));
    }
}
