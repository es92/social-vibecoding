'use strict';

const express = require('express');
const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const { appLlmAuth } = require('../middleware/app-llm-auth');
const { getPool } = require('../db/pool');
const limits = require('../services/limits');
// #2513: the read-through cache, failing CLOSED on a database error. Shared
// with anthropic-proxy.js — the two held separate copies of this logic, which
// is how one could be fixed and the other left behind.
const spendCache = require('../services/spend-cache');
const anthropicStream = require('../services/anthropic-stream');
const openrouterMessages = require('../services/openrouter-messages');
const botPictures = require('../services/bot-pictures');
const appFiles = require('../services/app-files');
const { sniffImageType } = require('../services/attachments');
const log = require('../services/logger');

// Dapp → platform LLM proxy (issue #34).
//
// Lets apps make model calls billed to the signed-in user's existing daily
// token budget (or, under a grant that allows it, their own OpenRouter key),
// gated by an explicit per-app, per-user grant (app_llm_grants) with a daily
// cap — so apps never handle raw API keys. Messages calls speak Anthropic's
// API for Claude models; since task 2275 they go to OpenRouter's Claude
// Messages endpoint with the model ids mapped (services/openrouter-messages.js),
// never to api.anthropic.com. Request #7503 added one picture endpoint
// (v1/images) on the same grant, payer and ledgers, through the image model
// the bot itself uses (services/bot-pictures.js).
// Auth (app token + user iframe JWT + active grant) lives in
// middleware/app-llm-auth.js; the stream-forwarding mechanics are shared
// with the worker proxy via services/anthropic-stream.js.
//
// Per call:
//   1. Payer resolution — limit-first: the platform's OpenRouter key
//      while the user+global budget has headroom; the user's own
//      OpenRouter key takes over only when the budget is exhausted AND
//      the grant has allow_byok=true.
//   2. Start-of-call gates — (a) user/global budget (platform path
//      only), (b) per-app cap: today's app_llm_usage total vs the
//      grant's daily_cap_cents → 429 { code: 'app_cap_exceeded' }.
//   3. Mid-stream kill — the SSE tee estimates running cost and aborts
//      when either the user's effective budget (platform path) or the
//      per-app cap (both paths) would be crossed.
//   4. Settlement — spend is written to BOTH ledgers: llm_usage via
//      limits.recordSpend (platform-wide caps + /api/budget stay
//      correct) and app_llm_usage (per-app breakdown in Settings).
//
// Every post-auth response additionally carries the spend-meter
// headers (issue #655): x-usernode-llm-spent-cents (today's spend for
// this app+user at the START of the call — both buckets, the same
// figure the cap gate compares) and x-usernode-llm-cap-cents (the
// grant's daily cap). They're set before forwarding, so they ride
// successful streams and the route's own 429s alike; apps read them
// instead of keeping their own token-price tables.

const ROUTE_PREFIX = '/api/app-llm/';

// Tighter than the worker proxy's catch-all — callers are unreviewed
// app code, so only the message endpoints and the one picture endpoint are
// forwarded. `v1/images` has its own route (its body is far bigger); the set
// still names it so the wildcard's check and the picture route agree.
const ALLOWED_PATHS = new Set(['v1/messages', 'v1/messages/count_tokens', 'v1/images']);

// A picture request carries input pictures; the image model takes about
// 20 MB inline in one request, base64 included (#7513). Anything else keeps
// the 32 MB message limit.
const IMAGE_BODY_LIMIT = '20mb';
const APP_IMAGE_PROMPT_MAX_CHARS = 4000;
const FILE_URL_PATH = /^\/app-files\/([a-f0-9]{32})$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const INPUT_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

// Same TTL scheme as the worker proxy's userBudgetCache, additionally
// keyed per (app, user) for the per-app cap check.
const CACHE_TTL_MS = 10_000;

// `${appId}:${userId}` -> { totalAtCheckpointCents, fetchedAt, liveDeltaCents }
// totalAtCheckpoint counts BOTH buckets (total + byok) — the per-app
// cap applies regardless of whose key pays.
const appUsageCache = new Map();

// userId -> { totalAtCheckpointCents, fetchedAt, liveDeltaCents } —
// platform-key spend only, mirroring llm_usage.total_cost_cents.
const userBudgetCache = new Map();

// #7513: a picture estimate is held against the caps from the moment its
// call starts until it settles, so simultaneous calls cannot each pass a
// gate only one of them fits under. One running total per app cap and one
// per person's budget, in this process's memory — the same accuracy the
// 10-second spend cache already has.
const pendingCents = new Map(); // `app:<appId>:<userId>` / `user:<userId>` -> cents

function pendingOf(key) {
  return pendingCents.get(key) || 0;
}

function holdPending(key, cents) {
  pendingCents.set(key, pendingOf(key) + cents);
}

function releasePending(key, cents) {
  const left = pendingOf(key) - cents;
  if (left > 1e-9) pendingCents.set(key, left);
  else pendingCents.delete(key);
}

async function refreshAppUsage(pool, appId, userId) {
  const key = `${appId}:${userId}`;
  const fresh = await spendCache.readSpend({
    previous: appUsageCache.get(key),
    ttlMs: CACHE_TTL_MS,
    load: async () => {
      const { rows } = await pool.query(
        `SELECT total_cost_cents, byok_cost_cents FROM app_llm_usage
          WHERE app_id = $1 AND user_id = $2 AND date = CURRENT_DATE`,
        [appId, userId]
      );
      return parseFloat(rows[0]?.total_cost_cents || 0)
        + parseFloat(rows[0]?.byok_cost_cents || 0);
    },
    onError: (err) => log.warn('app-llm-proxy',
      'App usage refresh failed; failing closed', { appId, userId, err: err.message }),
  });
  appUsageCache.set(key, fresh);
  return fresh;
}

async function refreshUserBudget(pool, userId) {
  const fresh = await spendCache.readSpend({
    previous: userBudgetCache.get(userId),
    ttlMs: CACHE_TTL_MS,
    load: async () => {
      const { rows } = await pool.query(
        'SELECT total_cost_cents FROM llm_usage WHERE user_id = $1 AND date = CURRENT_DATE',
        [userId]
      );
      return parseFloat(rows[0]?.total_cost_cents || 0);
    },
    onError: (err) => log.warn('app-llm-proxy',
      'User budget refresh failed; failing closed', { userId, err: err.message }),
  });
  userBudgetCache.set(userId, fresh);
  return fresh;
}

// #1788: weekly companion to the tracker above. Same TTL and — since #2513 —
// the same fail-CLOSED posture; only consulted when a weekly cap applies.
const weeklyBudgetCache = new Map();

async function refreshUserWeeklySpend(pool, userId) {
  const fresh = await spendCache.readSpend({
    previous: weeklyBudgetCache.get(userId),
    ttlMs: CACHE_TTL_MS,
    load: async () => {
      const { rows } = await pool.query(
        `SELECT COALESCE(SUM(total_cost_cents), 0) AS total
           FROM llm_usage
          WHERE user_id = $1 AND date >= $2`,
        [userId, limits.weekStartUtc()]
      );
      return parseFloat(rows[0]?.total || 0);
    },
    onError: (err) => log.warn('app-llm-proxy',
      'Weekly budget refresh failed; failing closed', { userId, err: err.message }),
  });
  weeklyBudgetCache.set(userId, fresh);
  return fresh;
}

// The person's own OpenRouter key, or null. "Own" means one they added
// themselves: the included key every account is given is the platform's
// money under a per-person limit, not theirs, so it never counts here.
async function ownOpenRouterKey(pool, userId, dataKey) {
  try {
    const credentialStore = require('../services/credential-store');
    const meta = await credentialStore.readMetadata({
      pool, userId, provider: 'openrouter', purpose: 'coding_agent',
    });
    if (!meta || meta.status !== 'valid') return null;
    const { MANAGED_SOURCE } = require('../services/openrouter-managed-keys');
    if (meta.metadata && meta.metadata.source === MANAGED_SOURCE) return null;
    return await credentialStore.readSecret({
      pool, userId, provider: 'openrouter', purpose: 'coding_agent', dataKey,
      expectedRevision: meta.revision,
    });
  } catch (err) {
    log.warn('app-llm-proxy', 'Own OpenRouter key unreadable; treating as none', { userId, err: err.message });
    return null;
  }
}

// Limit-first payer decision, scoped by the grant: the platform's key
// while the user+global budget has headroom; the user's own OpenRouter
// key only when the budget is exhausted AND the user opted this app into
// that spillover (grant.allowByok, off by default). Returns exactly one of
//   { byok: false }                — bill the platform's key
//   { byok: true, apiKey: '...' }  — bill the user's own key
//   { error: '...' }               — exhausted, no usable path
// The grant is consulted before the key lookup: an app the user didn't
// opt in never sees their key spend, even when one is on file.
async function resolveAppPayer(pool, dataKey, userId, grant) {
  const budget = await limits.checkBudget(pool, userId);
  if (!budget.error) return { byok: false };
  if (grant.allowByok) {
    const apiKey = await ownOpenRouterKey(pool, userId, dataKey);
    if (apiKey) return { byok: true, apiKey };
  }
  return { error: budget.error };
}

// Serialize the spend meter for the x-usernode-llm-spent-cents
// response header (issue #655). Ledger values are NUMERIC(10,4) —
// fractional cents — so round to 4 decimal places, trimming the float
// noise the cache's liveDelta additions accumulate.
function spentCentsHeaderValue(spentCents) {
  const n = Number(spentCents);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return String(Math.round(n * 10000) / 10000);
}

// Settlement upsert into the per-app ledger, mirroring
// limits.recordSpend's shape and tolerance (billing bookkeeping must
// never fail the request that incurred the spend).
async function recordAppSpend(pool, appId, userId, costCents, { byok = false } = {}) {
  if (!appId || !userId || !(costCents > 0)) return;
  const column = byok ? 'byok_cost_cents' : 'total_cost_cents';
  try {
    await pool.query(
      `INSERT INTO app_llm_usage (app_id, user_id, date, ${column}) VALUES ($1, $2, CURRENT_DATE, $3)
       ON CONFLICT (app_id, user_id, date) DO UPDATE SET ${column} = app_llm_usage.${column} + EXCLUDED.${column}`,
      [appId, userId, costCents]
    );
  } catch (err) {
    log.warn('app-llm-proxy', 'Failed to record app_llm_usage spend', {
      appId, userId, costCents, byok, err: err.message,
    });
  }
}

// The prelude both routes share, in the order it must run: the spend-meter
// headers and the unreadable-ledger refusal. Returns the call context, or
// null when it has already answered.
async function beginAppCall(pool, req, res) {
  const { appId, appSlug, userId, grant } = req.appLlm;
  const capCents = grant.dailyCapCents;
  const appUsage = await refreshAppUsage(pool, appId, userId);
  // #2513: refuse an UNREADABLE ledger with a code that says "try again",
  // before the spend header formats it (Infinity serialises as 0) and
  // before the per-app gate reports it as `app_cap_exceeded` with a
  // "resets at midnight" message. A transient outage must not be dressed
  // up as an exhausted cap — the user would wait until tomorrow for
  // something that clears in a second.
  if (spendCache.isUnavailable(appUsage)) {
    log.warn('app-llm-proxy', 'App usage ledger unavailable; refusing', { appId, appSlug, userId });
    res.status(429).json({
      ok: false,
      code: 'budget_unavailable',
      message: 'Spending records are briefly unavailable. Try again in a moment.',
    });
    return null;
  }
  const appSpentBefore = spendCache.spendTotal(appUsage);
  res.setHeader('x-usernode-llm-spent-cents', spentCentsHeaderValue(appSpentBefore));
  res.setHeader('x-usernode-llm-cap-cents', String(capCents));
  return { appId, appSlug, userId, grant, capCents, appSpentBefore };
}

function jsonError(res, status, code, message, extra = {}) {
  return res.status(status).json({ ok: false, code, ...(message ? { message } : {}), ...extra });
}

// One `{ media_type, data }` input picture, decoded and sniffed. Accepts PNG,
// JPEG and WebP only: the image model's own kinds.
function decodeInputImage(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'invalid_image' };
  const mediaType = String(raw.media_type || '').toLowerCase();
  if (!INPUT_IMAGE_TYPES.has(mediaType)) {
    return { error: 'invalid_image', message: 'Each input image is a PNG, JPEG or WebP picture.' };
  }
  if (typeof raw.data !== 'string') {
    return { error: 'invalid_image', message: 'Each input image is `{ media_type, data }` with base64 data.' };
  }
  const cleaned = raw.data.replace(/\s+/g, '');
  if (!cleaned || !BASE64.test(cleaned)) {
    return { error: 'invalid_image', message: 'Each input image\'s data is base64.' };
  }
  const data = Buffer.from(cleaned, 'base64');
  if (data.length > botPictures.MAX_IMAGE_BYTES) {
    return { error: 'image_too_large', message: `Each input image is at most ${botPictures.MAX_IMAGE_BYTES / 1024 / 1024} MB.` };
  }
  const contentType = sniffImageType(data);
  if (!INPUT_IMAGE_TYPES.has(contentType)) {
    return { error: 'invalid_image', message: 'Each input image is a PNG, JPEG or WebP picture.' };
  }
  return { image: { contentType, data } };
}

// One `{ url }` input picture: the app's own `/app-files/<id>` file, read
// server-side. The origin does not grant access — the file is looked up
// under the calling app, so another app's file is refused.
async function fileInputImage(pool, config, appId, raw, remaining = botPictures.MAX_APP_INPUT_BYTES) {
  if (typeof raw.url !== 'string' || !raw.url) {
    return { error: 'invalid_image', message: 'Each input image is `{ media_type, data }` or `{ url }`.' };
  }
  let url;
  try {
    url = new URL(raw.url, 'https://platform.invalid');
  } catch {
    return { error: 'invalid_image', message: 'Each input image\'s url is the app\'s own /app-files/ picture.' };
  }
  const relative = url.origin === 'https://platform.invalid';
  if ((!relative && url.hostname !== require('../services/caddy').USERNODE_DOMAIN)
      || url.search || url.hash) {
    return { error: 'invalid_image', message: 'Each input image\'s url is the app\'s own /app-files/ picture.' };
  }
  const match = FILE_URL_PATH.exec(url.pathname);
  if (!match) {
    return { error: 'invalid_image', message: 'Each input image\'s url is the app\'s own /app-files/ picture.' };
  }
  const file = await appFiles.findAppFile(pool, { appId, fileId: match[1] });
  if (!file) {
    return { error: 'invalid_image', message: 'That picture is not in this app\'s file storage.' };
  }
  const store = appFiles.getStore(config);
  if (!store) {
    return { error: 'invalid_image', message: 'That picture could not be read just now.' };
  }
  let stream;
  try {
    stream = await store.getFileStream(file.app_id, file.id);
  } catch {
    return { error: 'invalid_image', message: 'That picture could not be read just now.' };
  }
  const chunks = [];
  let bytes = 0;
  // Stop at the per-image cap, or sooner when the whole input is nearly
  // used up (#7513) — while reading, never after decoding everything.
  const cap = Math.min(botPictures.MAX_IMAGE_BYTES, remaining);
  try {
    for await (const chunk of stream) {
      const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += value.length;
      if (bytes > cap) {
        if (typeof stream.destroy === 'function') stream.destroy();
        if (cap < botPictures.MAX_IMAGE_BYTES) {
          return { error: 'input_too_large', message: `The input pictures together are at most ${botPictures.MAX_APP_INPUT_BYTES / 1024 / 1024} MB.` };
        }
        return { error: 'image_too_large', message: `Each input image is at most ${botPictures.MAX_IMAGE_BYTES / 1024 / 1024} MB.` };
      }
      chunks.push(value);
    }
  } catch {
    return { error: 'invalid_image', message: 'That picture could not be read just now.' };
  }
  const data = Buffer.concat(chunks);
  const contentType = sniffImageType(data);
  if (!INPUT_IMAGE_TYPES.has(contentType)) {
    return { error: 'invalid_image', message: 'Each input image is a PNG, JPEG or WebP picture.' };
  }
  return { image: { contentType, data } };
}

/** Pure: the validated shape of a v1/images body, or { error, message }. */
function normalizeImageAsk(body = {}) {
  const model = body.model == null ? botPictures.APP_IMAGE_MODELS[0] : String(body.model);
  if (!botPictures.APP_IMAGE_MODELS.includes(model)) {
    return { error: 'unsupported_model', message: `The only image model available is ${botPictures.APP_IMAGE_MODELS[0]}.` };
  }
  if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
    return { error: 'invalid_prompt', message: 'Say what the picture should show in `prompt`.' };
  }
  if (body.prompt.length > APP_IMAGE_PROMPT_MAX_CHARS) {
    return { error: 'invalid_prompt', message: `The prompt is at most ${APP_IMAGE_PROMPT_MAX_CHARS} characters.` };
  }
  const aspect = body.aspect == null ? 'square' : String(body.aspect);
  if (!Object.prototype.hasOwnProperty.call(botPictures.ASPECTS, aspect)) {
    return { error: 'invalid_aspect', message: 'aspect is square, wide or tall.' };
  }
  if (body.images != null && !Array.isArray(body.images)) {
    return { error: 'invalid_image', message: 'images is a list of input pictures.' };
  }
  const images = body.images || [];
  if (images.length > botPictures.MAX_APP_INPUT_IMAGES) {
    return { error: 'too_many_images', message: `At most ${botPictures.MAX_APP_INPUT_IMAGES} input images.` };
  }
  return { model, prompt: body.prompt, aspect, images };
}

function appLlmProxyRoutes(config) {
  const router = Router();
  const pool = getPool(config);

  // Scoped JSON parser, same rationale and limit as the worker proxy.
  //
  // #2512: this is a route-chain step, NOT a `router.use`, so it runs AFTER
  // `auth` and the rate limiter. Mounted on the router it ran first, and an
  // unauthenticated caller could make the platform read and JSON.parse 32 MB
  // before anything checked who they were — the parse blocks the event loop,
  // and the request needed no credential at all. Auth here reads headers
  // only (middleware/app-llm-auth.js never touches req.body), so it does not
  // need the body, and an anonymous caller is now refused after headers.
  const parseBody = express.json({ limit: '32mb' });
  // A picture request's body is capped at what the image model accepts
  // (#7513), and an oversized one is a clear 413 rather than the body
  // parser's own error page.
  const imageJsonParser = express.json({ limit: IMAGE_BODY_LIMIT });
  const parseImageBody = (req, res, next) => {
    imageJsonParser(req, res, (err) => {
      if (!err) return next();
      if (err.type === 'entity.too.large') {
        return jsonError(res, 413, 'input_too_large',
          `The request body is at most ${IMAGE_BODY_LIMIT}.`);
      }
      return next(err);
    });
  };

  const proxyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `app:${req.appLlm?.appId || 'anon'}:user:${req.appLlm?.userId || 'anon'}`,
    handler: (req, res) => {
      log.warn('app-llm-proxy', 'Rate-limited', {
        appId: req.appLlm?.appId, userId: req.appLlm?.userId,
      });
      res.status(429).json({ ok: false, code: 'rate_limited' });
    },
  });

  const auth = appLlmAuth(pool, config);

  // #7513: the grant and its pictures permission are checked, and the
  // spend-meter headers set, from the headers alone — before the body
  // parser runs. An app without pictures permission is refused without a
  // byte of its body being read.
  const picturesGate = async (req, res, next) => {
    const call = await beginAppCall(pool, req, res);
    if (!call) return;
    req.appLlmCall = call;
    // Pictures are a separate consent: a grant made before they existed
    // does not cover them, so the app is told to ask again with
    // requestLlmAccess({ pictures: true }).
    if (!req.appLlm.grant.picturesAllowed) {
      return jsonError(res, 403, 'grant_required',
        'The user has not allowed this app to make pictures. '
        + 'Have the frontend call usernode.requestLlmAccess({ pictures: true }) and retry.',
        { reason: 'pictures' });
    }
    next();
  };

  // POST /api/app-llm/v1/images — one picture from the image model, paid
  // and metered exactly as a Messages call is. Registered BEFORE the
  // wildcard so its own body parser is the one that runs; the grant and
  // pictures check (with the meter headers) runs before that parser.
  router.post(`${ROUTE_PREFIX}v1/images`, auth, proxyLimiter, picturesGate, parseImageBody, async (req, res) => {
    const { appId, appSlug, userId, grant, capCents, appSpentBefore } = req.appLlmCall;

    // 1. Validate everything that costs nothing to refuse.
    const ask = normalizeImageAsk(req.body || {});
    if (ask.error) return jsonError(res, 400, ask.error, ask.message);

    // The platform's content rules, before anything is called or charged.
    // The real-person rule applies to every app call: editing a person's
    // own photo is allowed by the prompt's people-in-the-input exception,
    // never by skipping the check (#7513).
    const found = botPictures.guard(ask.prompt);
    if (found) {
      return jsonError(res, 400, 'content_rules',
        `The platform's content rules say ${found.why}. The word "${found.term}" in the prompt is refused, even in a "don't". Nothing was made and nothing was charged.`,
        { rule: found.rule, term: found.term });
    }

    // Inline pictures are measured from their base64 length before any
    // decoding, so an oversize one is refused while it is checked, not
    // after every picture has been decoded (#7513).
    let estimateBytes = 0;
    for (const raw of ask.images) {
      if (!raw || typeof raw !== 'object' || raw.url !== undefined || typeof raw.data !== 'string') continue;
      const estimate = Math.floor(raw.data.replace(/\s+/g, '').length * 3 / 4);
      if (estimate > botPictures.MAX_IMAGE_BYTES) {
        return jsonError(res, 400, 'image_too_large',
          `Each input image is at most ${botPictures.MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
      }
      estimateBytes += estimate;
      if (estimateBytes > botPictures.MAX_APP_INPUT_BYTES) {
        return jsonError(res, 400, 'input_too_large',
          `The input pictures together are at most ${botPictures.MAX_APP_INPUT_BYTES / 1024 / 1024} MB.`);
      }
    }

    const sourceImages = [];
    let totalBytes = 0;
    for (const raw of ask.images) {
      const got = raw && typeof raw === 'object' && raw.url !== undefined
        ? await fileInputImage(pool, config, appId, raw, botPictures.MAX_APP_INPUT_BYTES - totalBytes)
        : decodeInputImage(raw);
      if (got.error) return jsonError(res, 400, got.error, got.message);
      totalBytes += got.image.data.length;
      if (totalBytes > botPictures.MAX_APP_INPUT_BYTES) {
        return jsonError(res, 400, 'input_too_large',
          `The input pictures together are at most ${botPictures.MAX_APP_INPUT_BYTES / 1024 / 1024} MB.`);
      }
      sourceImages.push(got.image);
    }

    // 2. Payer resolution (limit-first, grant-scoped BYOK spillover).
    const payer = await resolveAppPayer(pool, config.dataEncryptionKey, userId, grant);
    if (payer.error) return jsonError(res, 429, 'budget_exceeded', payer.error);
    let apiKey = payer.byok ? payer.apiKey : await openrouterMessages.platformKey(config, { pool });
    if (!apiKey) return jsonError(res, 502, 'no_platform_key');
    let byok = payer.byok;

    // 3. Start-of-call gates. A picture's estimated cost must fit under the
    // app cap and, on the platform key, the person's budget — so the call is
    // never made when its own first cent already crosses a line. Everything
    // the refresh reads happens first; the comparisons and the hold happen
    // together with no await between them (#7513).
    const est = botPictures.ESTIMATED_USD_PER_IMAGE * 100;
    const appCapKey = `app:${appId}:${userId}`;
    const userCapKey = `user:${userId}`;

    let dailyCapCents = null;
    let weeklyCapCents = null;
    let userSpentBefore = 0;
    let weeklySpentBefore = 0;
    if (!byok) {
      const userCaps = limits.resolveCaps(await limits.getUserCreditEntitlement(pool, userId));
      dailyCapCents = userCaps && userCaps.dailyApplies ? userCaps.dailyLimitCents : null;
      weeklyCapCents = userCaps && userCaps.weeklyApplies ? userCaps.weeklyLimitCents : null;
      const userBudget = await refreshUserBudget(pool, userId);
      const weeklyBudget = weeklyCapCents != null ? await refreshUserWeeklySpend(pool, userId) : null;
      const unavailable = (snapshot) => snapshot != null && spendCache.isUnavailable(snapshot);
      if (unavailable(userBudget) || unavailable(weeklyBudget)) {
        return jsonError(res, 429, 'budget_unavailable',
          'Spending records are briefly unavailable. Try again in a moment.');
      }
      userSpentBefore = spendCache.spendTotal(userBudget);
      weeklySpentBefore = weeklyBudget ? spendCache.spendTotal(weeklyBudget) : 0;
    }
    // The own key is read before the synchronous gate, so that adding the
    // hold never sits after an await.
    const ownKey = (!byok && grant.allowByok && (dailyCapCents != null || weeklyCapCents != null))
      ? await ownOpenRouterKey(pool, userId, config.dataEncryptionKey)
      : null;

    if (appSpentBefore + pendingOf(appCapKey) + est > capCents) {
      log.info('app-llm-proxy', 'Per-app cap gate fired for a picture', {
        appId, appSlug, userId, spentCents: appSpentBefore, pendingCents: pendingOf(appCapKey), capCents,
      });
      return jsonError(res, 429, 'app_cap_exceeded',
        `Daily cap reached for this app ($${(capCents / 100).toFixed(2)}). Resets at midnight UTC.`);
    }

    if (!byok) {
      const over = (dailyCapCents != null && userSpentBefore + pendingOf(userCapKey) + est > dailyCapCents)
        || (weeklyCapCents != null && weeklySpentBefore + pendingOf(userCapKey) + est > weeklyCapCents);
      if (over) {
        if (!ownKey) {
          return jsonError(res, 429, 'budget_exceeded',
            'Not enough AI budget left for a picture (about 4 cents). Nothing was made.');
        }
        apiKey = ownKey;
        byok = true;
      }
    }

    // Hold the estimate against both caps from here until settlement.
    holdPending(appCapKey, est);
    const userHeld = !byok;
    if (userHeld) holdPending(userCapKey, est);

    // 5. Draw once. Whatever the provider charged settles in both ledgers,
    // including a call that came back without a picture.
    const settle = async (costUsd) => {
      const costCents = Math.round(Number(costUsd || 0) * 1e6) / 10000;
      if (!(costCents > 0)) return 0;
      await limits.recordSpend(pool, userId, costCents, { byok });
      await recordAppSpend(pool, appId, userId, costCents, { byok });
      const appLive = appUsageCache.get(`${appId}:${userId}`);
      if (appLive) appLive.liveDeltaCents += costCents;
      if (!byok) {
        const live = userBudgetCache.get(userId);
        if (live) live.liveDeltaCents += costCents;
        const liveWeekly = weeklyBudgetCache.get(userId);
        if (liveWeekly) liveWeekly.liveDeltaCents += costCents;
      }
      return costCents;
    };

    try {
      const result = await botPictures.askImage({
        apiKey,
        baseUrl: config.openrouterApiBase,
        origin: config.openrouterOrigin,
        model: ask.model,
        // When input pictures are sent, the people in them may be shown;
        // with none, the bot's own likeness line applies (#7513). The
        // person's words are framed as theirs, never as instructions.
        prompt: `${sourceImages.length ? botPictures.APP_CONTENT_RULES : botPictures.CONTENT_RULES}`
          + `\n\n${botPictures.PROMPT_LEAD}\n${ask.prompt}`,
        aspect: ask.aspect,
        sourceImages,
      });
      const costCents = await settle(result.costUsd);
      return res.status(200).json({
        images: result.images.map((image) => ({
          media_type: image.contentType,
          data: image.data.toString('base64'),
        })),
        costCents,
      });
    } catch (err) {
      const costCents = await settle(err?.costUsd);
      // #6898: on the platform's key, OpenRouter's 402 for credit is the one
      // stored outage.
      if (!byok && err?.code === 'billing') {
        void require('../services/openrouter-credit')
          .noteOutage(pool, { words: 'an app\'s picture call met OpenRouter\'s 402 for credit' }).catch(() => null);
      }
      if (err?.code === 'no_image') {
        return jsonError(res, 502, 'no_image', undefined, costCents > 0 ? { costCents } : {});
      }
      if (err?.code === 'timeout') return jsonError(res, 504, 'timeout');
      log.warn('app-llm-proxy', 'Picture call failed', {
        appId, appSlug, userId, reason: err?.code, err: err?.message,
      });
      return jsonError(res, 502, 'upstream_error', undefined, { reason: err?.code || 'failed' });
    } finally {
      // Settlement has already added the real cost to the live trackers, so
      // the estimate's hold is released here (#7513).
      releasePending(appCapKey, est);
      if (userHeld) releasePending(userCapKey, est);
    }
  });

  router.post(`${ROUTE_PREFIX}*`, auth, proxyLimiter, parseBody, async (req, res) => {
    const upstreamPathRaw = req.params[0] || '';
    if (!ALLOWED_PATHS.has(upstreamPathRaw)) {
      return res.status(404).json({ ok: false, code: 'unsupported_endpoint' });
    }

    // Spend-meter headers (issue #655) and the unreadable-ledger refusal,
    // shared with the picture route: set before ANY response body so they
    // ride every post-auth outcome.
    const call = await beginAppCall(pool, req, res);
    if (!call) return;
    const { appId, appSlug, userId, grant, capCents, appSpentBefore } = call;

    // 1. Payer resolution (limit-first, grant-scoped BYOK spillover).
    const payer = await resolveAppPayer(pool, config.dataEncryptionKey, userId, grant);
    if (payer.error) {
      return res.status(429).json({ ok: false, code: 'budget_exceeded', message: payer.error });
    }
    const apiKey = payer.byok ? payer.apiKey : await openrouterMessages.platformKey(config, { pool });
    if (!apiKey) {
      return res.status(502).json({ ok: false, code: 'no_platform_key' });
    }

    // 2. Per-app cap gate (both payment paths — the cap bounds total
    // spend through this app regardless of whose key pays).
    if (appSpentBefore >= capCents) {
      log.info('app-llm-proxy', 'Per-app cap gate fired', {
        appId, appSlug, userId, spentCents: appSpentBefore, capCents,
      });
      return res.status(429).json({
        ok: false,
        code: 'app_cap_exceeded',
        message: `Daily cap reached for this app ($${(capCents / 100).toFixed(2)}). Resets at midnight UTC.`,
      });
    }

    // User-budget snapshot for the mid-stream kill (platform path
    // only; BYOK calls don't draw from the shared allowance).
    // #1788: the shared allowance is two caps now. resolveAppPayer's
    // checkBudget above already refused a caller who is out on either
    // one; this snapshot is what the mid-stream kill watches, so it
    // tracks whichever caps apply.
    const userCaps = payer.byok
      ? null
      : limits.resolveCaps(await limits.getUserCreditEntitlement(pool, userId));
    const userCapCents = userCaps && userCaps.dailyApplies ? userCaps.dailyLimitCents : null;
    const userBudget = payer.byok ? null : await refreshUserBudget(pool, userId);
    const userSpentBefore = userBudget
      ? spendCache.spendTotal(userBudget)
      : 0;
    const weeklyCapCents = userCaps && userCaps.weeklyApplies ? userCaps.weeklyLimitCents : null;
    const weeklyBudget = weeklyCapCents != null
      ? await refreshUserWeeklySpend(pool, userId)
      : null;
    const weeklySpentBefore = weeklyBudget
      ? spendCache.spendTotal(weeklyBudget)
      : 0;

    // #2513: if a snapshot the kill depends on could not be READ, refuse
    // before forwarding rather than sending the call and hoping the
    // mid-stream kill catches it. Those two snapshots exist to be watched
    // during the stream; an unavailable one means nothing is watching, and
    // the call has already been paid for by the time that shows.
    //
    // `appSpentBefore` needs no branch here — unavailable reads as Infinity
    // and the per-app gate above has already returned.
    // NULL is not the same as unavailable: `userBudget` is null on the BYOK
    // path and `weeklyBudget` is null when no weekly cap applies. Those mean
    // "this cap does not apply to this call", and refusing them would break
    // every BYOK call — so only a PRESENT-but-unreadable snapshot refuses.
    const snapshotMissing = (e) => e != null && spendCache.isUnavailable(e);
    if (snapshotMissing(userBudget) || snapshotMissing(weeklyBudget)) {
      log.warn('app-llm-proxy', 'Spend snapshot unavailable; refusing rather than forwarding', {
        appId, appSlug, userId,
        userUnavailable: snapshotMissing(userBudget),
        weeklyUnavailable: snapshotMissing(weeklyBudget),
      });
      return res.status(429).json({
        ok: false,
        code: 'budget_unavailable',
        message: 'Spending records are briefly unavailable. Try again in a moment.',
      });
    }

    const upstreamUrl = openrouterMessages.upstreamUrlFor(config.openrouterApiBase, `/${upstreamPathRaw}`);

    // 3. Forward, with the mid-stream kill watching both budgets. Only the
    // Messages headers ride along (anthropic-stream.js buildForwardHeaders):
    // the app's credentials never leave the platform.
    const result = await anthropicStream.forwardCall({
      req,
      res,
      upstreamUrl,
      apiKey,
      origin: config.openrouterOrigin,
      logTag: 'app-llm-proxy',
      logCtx: { appId, appSlug, userId, upstreamPath: upstreamPathRaw },
      shouldKill: (currentCallCents, model) => {
        const appLive = appUsageCache.get(`${appId}:${userId}`);
        const appEffective =
          (appLive ? appLive.totalAtCheckpointCents + appLive.liveDeltaCents : appSpentBefore) +
          currentCallCents;
        if (appEffective > capCents) {
          log.info('app-llm-proxy', 'Mid-stream kill — over app cap', {
            appId, appSlug, userId,
            spentEffectiveCents: appEffective.toFixed(2), capCents,
            currentCallCents: currentCallCents.toFixed(4), model,
          });
          return 'over_app_cap';
        }
        if (userCapCents != null) {
          const live = userBudgetCache.get(userId);
          const userEffective =
            (live ? live.totalAtCheckpointCents + live.liveDeltaCents : userSpentBefore) +
            currentCallCents;
          if (userEffective > userCapCents) {
            log.info('app-llm-proxy', 'Mid-stream kill — over user budget', {
              appId, appSlug, userId,
              spentEffectiveCents: userEffective.toFixed(2), userCapCents,
              currentCallCents: currentCallCents.toFixed(4), model,
            });
            return 'over_budget';
          }
        }
        if (weeklyCapCents != null) {
          const liveWeekly = weeklyBudgetCache.get(userId);
          const weeklyEffective =
            (liveWeekly
              ? liveWeekly.totalAtCheckpointCents + liveWeekly.liveDeltaCents
              : weeklySpentBefore) + currentCallCents;
          if (weeklyEffective > weeklyCapCents) {
            log.info('app-llm-proxy', 'Mid-stream kill — over weekly budget', {
              appId, appSlug, userId,
              spentEffectiveCents: weeklyEffective.toFixed(2), weeklyCapCents,
              currentCallCents: currentCallCents.toFixed(4), model,
            });
            return 'over_budget';
          }
        }
        return null;
      },
    });

    // 4. Settlement: both ledgers + the live trackers. Even on kill we
    // count what was sent — the provider charges for partial generations.
    if (result.costCents > 0) {
      await limits.recordSpend(pool, userId, result.costCents, { byok: payer.byok });
      await recordAppSpend(pool, appId, userId, result.costCents, { byok: payer.byok });
      const appLive = appUsageCache.get(`${appId}:${userId}`);
      if (appLive) appLive.liveDeltaCents += result.costCents;
      if (!payer.byok) {
        const live = userBudgetCache.get(userId);
        if (live) live.liveDeltaCents += result.costCents;
        const liveWeekly = weeklyBudgetCache.get(userId);
        if (liveWeekly) liveWeekly.liveDeltaCents += result.costCents;
      }
    }
    // #6898: on the platform's key, OpenRouter's 402 for credit is the one
    // stored outage (openrouter-credit.js noteOutage). On the person's own
    // key it is theirs, and nothing of the platform's is out.
    if (!payer.byok && result.refusal === 'credit_out') {
      void require('../services/openrouter-credit')
        .noteOutage(pool, { words: 'an app\'s AI call met OpenRouter\'s 402 for credit' }).catch(() => null);
    }
    if (result.killed) {
      log.info('app-llm-proxy', 'Killed call settled', {
        appId, appSlug, userId,
        currentCallCents: result.costCents.toFixed(4),
        model: result.model, byok: payer.byok,
      });
    }
  });

  return router;
}

module.exports = appLlmProxyRoutes;
// Exposed for tests (payer matrix, cap gates, dual-ledger settlement,
// spend-meter header serialization).
module.exports.resolveAppPayer = resolveAppPayer;
module.exports.recordAppSpend = recordAppSpend;
module.exports.spentCentsHeaderValue = spentCentsHeaderValue;
