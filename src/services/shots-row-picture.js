'use strict';

// ONE ROW PICTURE PER CHANGE (1 Dec 2026).
//
// A change's row in the Workshop's list and in the Homeroom bot tab (and so
// the shut cards' decks of pictures) leads with a picture from its verified
// before & after shots, drawn 64 x 40 CSS px. The two lists chose it each
// their own way: the Workshop took the first change's close-up only when
// both sides' close-ups were at least 120 x 40 (AppView._shotsCropReadable),
// else the whole screen; the bot tab always took the whole screen. Either
// way a small change (a 38 x 38 pencil button) was a whole page shrunk to
// 64 x 40, and a wide short close-up was cut to its middle.
//
// Now the picture is made once, here, and both lists read it:
//
//   anchor  the first declared change's OWN element on the after side, as
//           the shots agent framed it: its frame on the run's after screen
//           (shots-diff.screensFor `frames[].a`), else its element shot's
//           recorded place (`focus_rect`), in that screen's CSS px. Never
//           the areas that differ (`regions`): they take in differences
//           the change did not make.
//   crop    rowCrop below: the frame padded, widened to the row's 1.6:1
//           shape, never smaller than 200 x 125 CSS px, inside the screen.
//           A TALL frame (padded, narrower than 1.6:1) is not widened to
//           hold all of it: the box keeps its padded width and is anchored
//           at the element's top, so the row shows its head up close. A
//           wide frame over half the screen, a frame over 80% of the
//           screen both ways, or none, is the whole screen, cover-cropped
//           to 1.6:1 as the rows drew it before.
//   pixels  cut from the device-density after still (shots-density.js) when
//           the run kept one, so it is sharp: 192 x 120 px WebP, the light
//           screen and, where the run took a dark one, the dark.
//   stored  as one more size of that after screen's artifact
//           (shot_artifacts.row_*), served at `?size=row` by the same shots
//           route and access rule as `?size=thumb` (routes/shots.js).
//
// WHEN. A background pass (the `shots-row-pictures` clock, every minute)
// looks at the newest verified changes whose after screens it has not looked
// at yet, a few at a time. A change verified now gets its picture within
// about a minute; the changes verified before this existed are taken in the
// same way, newest first, without holding up boot or any request. Until a
// change has one, both lists draw what they drew before. The pass marks every
// after screen of a run it looked at (row_made_at), copy or not, so it never
// looks at the same run twice.

const crypto = require('node:crypto');
const log = require('./logger');
const mediaStore = require('./media-store');

// The row's slot is 64 x 40 CSS px; 192 x 120 is that at 3x.
const ROW_WIDTH = 192;
const ROW_HEIGHT = 120;
const RATIO = ROW_WIDTH / ROW_HEIGHT; // 1.6
// Room around the element: 30% of its size on each side, at least 16 CSS px.
const PAD_SHARE = 0.3;
const PAD_MIN = 16;
// The least of the screen a picture shows, so a 38 px button is shown with
// what is around it rather than blown up on its own.
const MIN_WIDTH = 200;
const MIN_HEIGHT = 125;
// A wide element over half the screen is the screen; a tall one is shown
// from its top instead.
const WHOLE_SHARE = 0.5;
// An element over this share of the screen in BOTH directions is the screen
// whatever its shape.
const COVER_SHARE = 0.8;
const QUALITY = 82;
const WEBP = 'image/webp';
// Runs looked at per pass.
const BATCH = 8;

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

// A frame as [x, y, w, h] in CSS px, from either shape a run records:
// `[x, y, w, h]` (screens' frames) or `{ x, y, w, h }` (focus_rect).
function frameOf(value) {
  const box = Array.isArray(value) ? value.slice(0, 4)
    : value && typeof value === 'object' ? [value.x, value.y, value.w, value.h] : null;
  if (!box || box.length !== 4 || !box.every(finite)) return null;
  const [x, y, w, h] = box;
  return x >= 0 && y >= 0 && w > 0 && h > 0 ? [x, y, w, h] : null;
}

// The whole screen in the row's shape: the largest 1.6:1 box, centred, as
// object-fit: cover drew it.
function wholeCrop(width, height) {
  let w = width;
  let h = w / RATIO;
  if (h > height) { h = height; w = h * RATIO; }
  return {
    x: Math.round((width - w) / 2), y: Math.round((height - h) / 2),
    w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)), whole: true,
  };
}

/**
 * Pure: the part of a screen `screen.width` x `screen.height` CSS px that a
 * change's row picture shows, around its element's frame `[x, y, w, h]` (CSS
 * px on that screen) or null. `{ x, y, w, h, whole }` in whole CSS px, in the
 * row's 1.6:1 shape wherever the screen is big enough to hold it; null for a
 * screen with no size.
 */
function rowCrop(frame, screen) {
  const width = Number(screen?.width);
  const height = Number(screen?.height);
  if (!(width > 0 && height > 0)) return null;
  const own = frameOf(frame);
  // The part of the frame on the screen.
  const box = own ? (() => {
    const x0 = Math.min(Math.max(own[0], 0), width);
    const y0 = Math.min(Math.max(own[1], 0), height);
    const x1 = Math.min(Math.max(own[0] + own[2], 0), width);
    const y1 = Math.min(Math.max(own[1] + own[3], 0), height);
    return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
  })() : null;
  if (!box) return wholeCrop(width, height);
  const [fx, fy, fw, fh] = box;
  if (fw > COVER_SHARE * width && fh > COVER_SHARE * height) return wholeCrop(width, height);
  const padX = Math.max(PAD_MIN, fw * PAD_SHARE);
  const padY = Math.max(PAD_MIN, fh * PAD_SHARE);
  let w = Math.max(fw + 2 * padX, MIN_WIDTH);
  let h = Math.max(fh + 2 * padY, MIN_HEIGHT);
  // Tall: widening it to hold the whole element would shrink a column to a
  // sliver of a page (#7335's cards column became the whole screen). Keep
  // the padded width and show the element's top, with the same room above
  // it as beside it.
  const tall = w / h < RATIO;
  if (!tall && fw * fh > WHOLE_SHARE * width * height) return wholeCrop(width, height);
  h = w / RATIO;
  // A screen too small for it: the largest box of that shape it holds.
  const fit = Math.min(1, width / w, height / h);
  w *= fit;
  h *= fit;
  const cx = fx + fw / 2;
  const top = tall ? fy - Math.min(padX, padY) : fy + fh / 2 - h / 2;
  const x = Math.min(Math.max(cx - w / 2, 0), width - w);
  const y = Math.min(Math.max(top, 0), height - h);
  const rx = Math.max(0, Math.round(x));
  const ry = Math.max(0, Math.round(y));
  return {
    x: rx, y: ry,
    w: Math.max(1, Math.min(width - rx, Math.round(w))),
    h: Math.max(1, Math.min(height - ry, Math.round(h))),
    whole: false,
  };
}

/**
 * Pure: which after screen a run's row picture is made from, and the frame
 * it is cut around. `stories` the run's declared changes in order (its
 * intent), `artifacts` its published stills, `screens` its comparison's
 * screens. The first declared change with a light after screen, on its first
 * screen size (the Workshop's own choice of which change and screen leads,
 * AppView._workshopVisuals): `{ light, dark, frame, cssWidth }` or null.
 */
function choose({ stories, artifacts, screens }) {
  const list = Array.isArray(artifacts) ? artifacts : [];
  const find = (storyId, viewport, variant, theme) => list.find((a) => a && a.story_id === storyId
    && a.viewport === viewport && a.side === 'head' && a.variant === variant && a.media === 'png'
    && (a.theme || 'light') === theme);
  for (const story of Array.isArray(stories) ? stories : []) {
    const viewport = Array.isArray(story?.viewports) && story.viewports[0] ? story.viewports[0] : null;
    const name = viewport && typeof viewport === 'object' ? viewport.name : viewport;
    if (!story?.id || typeof name !== 'string') continue;
    const light = find(story.id, name, 'context', 'light');
    if (!light) continue;
    const screen = (Array.isArray(screens) ? screens : []).find((s) => s && s.viewport === name
      && Array.isArray(s.frames) && s.frames.some((f) => f && f.story === story.id && frameOf(f.a)));
    let frame = null;
    let frameWidth = null;
    if (screen) {
      frame = frameOf(screen.frames.find((f) => f && f.story === story.id && frameOf(f.a)).a);
      frameWidth = Number(screen.widthAfter) > 0 ? Number(screen.widthAfter) : Number(screen.width) > 0 ? Number(screen.width) : null;
    } else {
      const element = find(story.id, name, 'focus', 'light');
      frame = element ? frameOf(element.focus_rect) : null;
    }
    const declaredWidth = viewport && typeof viewport === 'object' && Number(viewport.width) > 0 ? Number(viewport.width) : null;
    return {
      light,
      dark: find(story.id, name, 'context', 'dark'),
      frame,
      // The CSS width the frame is measured in: the comparison's after
      // width, else the declared screen's, else the 1x still's own.
      frameWidth: frameWidth || declaredWidth || Number(light.width) || null,
      declaredWidth,
    };
  }
  return null;
}

// One copy, from one still's PNG bytes: the crop in that still's CSS px,
// scaled to its own pixels. `cssWidth` the screen's CSS width (its pixels
// over its density).
async function cutRow(png, { frame, frameWidth, cssWidth }) {
  const sharp = require('sharp');
  const meta = await sharp(png).metadata();
  const pxW = Number(meta.width) || 0;
  const pxH = Number(meta.height) || 0;
  if (!pxW || !pxH) return null;
  const k = cssWidth > 0 ? pxW / cssWidth : 1;
  const css = { width: pxW / k, height: pxH / k };
  // The frame was measured on a screen `frameWidth` wide; this still may be
  // drawn at another (a dark screen taken at another size).
  const scale = frameWidth > 0 ? css.width / frameWidth : 1;
  const own = frame ? frame.map((v) => v * scale) : null;
  const rect = rowCrop(own, css);
  if (!rect) return null;
  const left = Math.max(0, Math.min(pxW - 1, Math.round(rect.x * k)));
  const top = Math.max(0, Math.min(pxH - 1, Math.round(rect.y * k)));
  const width = Math.max(1, Math.min(pxW - left, Math.round(rect.w * k)));
  const height = Math.max(1, Math.min(pxH - top, Math.round(rect.h * k)));
  const { data, info } = await sharp(png)
    .extract({ left, top, width, height })
    .resize({ width: ROW_WIDTH, height: ROW_HEIGHT, fit: 'cover', position: 'centre' })
    .webp({ quality: QUALITY })
    .toBuffer({ resolveWithObject: true });
  return {
    data, width: info.width, height: info.height, bytes: data.length, contentType: WEBP,
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
    rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
  };
}

const ARTIFACT_COLUMNS = `id, story_id, viewport, side, variant, media, theme, width, height, density,
  dense_width, object_key, dense_object_key, focus_rect`;

/**
 * Make one run's row picture (light, and dark where it has one), store it
 * beside its after screen and mark every after screen of the run looked at.
 * Resolves `{ made: n }`; a run with nothing to cut from makes none and is
 * still marked, and so is one whose still could not be read or cut (its rows
 * keep the picture they drew before). Only a failure to store is thrown: the
 * run is then looked at again by a later pass.
 */
async function makeForRun(pool, run, { store = mediaStore.getStore() } = {}) {
  const { rows: artifacts } = await pool.query(
    `SELECT ${ARTIFACT_COLUMNS} FROM shot_artifacts WHERE run_id = $1 AND media = 'png' AND variant IN ('context', 'focus')`,
    [run.id]);
  const stories = Array.isArray(run.intent?.stories) ? run.intent.stories : [];
  const picked = choose({ stories, artifacts, screens: run.hard_verdict?.screens });
  const copies = [];
  if (picked && store) {
    for (const still of [picked.light, picked.dark].filter(Boolean)) {
      try {
        const dense = !!still.dense_object_key;
        const png = await mediaStore.bytes(store, still, { key: dense ? 'dense_object_key' : 'object_key' });
        // The still's CSS width: its 1x copy's pixels (a dense still's 1x
        // copy is CSS px), else the declared screen's.
        const cssWidth = Number(still.width) > 0 && (dense || !picked.declaredWidth)
          ? Number(still.width) : picked.declaredWidth || Number(still.width);
        const copy = await cutRow(png, { frame: picked.frame, frameWidth: picked.frameWidth, cssWidth });
        if (copy) copies.push({ id: still.id, copy });
      } catch (err) {
        // The row then draws what it drew before; the pass does not try it
        // again, so a still it cannot read never holds up the others.
        log.warn('shots', 'Row picture could not be made', { runId: run.id, artifactId: still.id, err: err.message });
      }
    }
  }
  const client = typeof pool.connect === 'function' ? await pool.connect() : null;
  const db = client || pool;
  try {
    await db.query('BEGIN');
    for (const { id, copy } of copies) {
      await mediaStore.put(db, store, copy.data, copy.contentType);
      await db.query(
        `UPDATE shot_artifacts
            SET row_object_key = $2, row_width = $3, row_height = $4, row_bytes = $5, row_sha256 = $6,
                row_content_type = $7, row_rect = $8::jsonb, row_made_at = NOW()
          WHERE id = $1`,
        [id, mediaStore.objectKey(copy.data), copy.width, copy.height, copy.bytes, copy.sha256,
          copy.contentType, JSON.stringify(copy.rect)]);
    }
    await db.query(
      `UPDATE shot_artifacts SET row_made_at = NOW()
        WHERE run_id = $1 AND row_made_at IS NULL AND side = 'head' AND variant = 'context' AND media = 'png'`,
      [run.id]);
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client?.release();
  }
  return { made: copies.length };
}

// The verified changes' current runs whose after screens no pass has looked
// at, newest first.
const PENDING_SQL = `
  SELECT r.id, r.intent, r.hard_verdict
    FROM chat_sessions s
    JOIN shot_runs r ON r.id = s.shots_run_id AND r.state = 'verified'
   WHERE s.shots_state = 'verified'
     AND EXISTS (SELECT 1 FROM shot_artifacts a
                  WHERE a.run_id = r.id AND a.row_made_at IS NULL
                    AND a.side = 'head' AND a.variant = 'context' AND a.media = 'png')
   ORDER BY r.completed_at DESC NULLS LAST, r.id
   LIMIT $1`;

/**
 * One pass of the `shots-row-pictures` clock: up to `limit` runs. A run that
 * fails is logged and left for a later pass; the others go on.
 */
async function sweep(pool, { limit = BATCH, store = mediaStore.getStore() } = {}) {
  if (!store) return { looked: 0, made: 0, failed: 0, skipped: 'no_store' };
  const { rows } = await pool.query(PENDING_SQL, [limit]);
  let made = 0;
  let failed = 0;
  for (const run of rows) {
    try {
      made += (await makeForRun(pool, run, { store })).made;
    } catch (err) {
      failed += 1;
      log.warn('shots', 'Row picture pass failed for a run', { runId: run.id, err: err.message });
    }
  }
  return { looked: rows.length, made, failed };
}

module.exports = {
  ROW_WIDTH, ROW_HEIGHT, RATIO, PAD_SHARE, PAD_MIN, MIN_WIDTH, MIN_HEIGHT, WHOLE_SHARE, COVER_SHARE, BATCH,
  rowCrop, choose, cutRow, makeForRun, sweep,
};
