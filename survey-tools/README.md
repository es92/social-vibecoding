# Scripts of the loading placeholder survey

Written for one machine, kept as they were used. Every path starts at
`S=/tmp/claude-0/s/465239970310/scratchpad`; change it in each file (or make
that folder and copy these files there), and `/home/user/social-vibecoding`
is the checkout. Made-up data only. Not part of the platform: leave the folder
out of any proposal.

## Start-up

1. PostgreSQL: role `usernode`, password `localdev`, allowed to create
   databases. MinIO on 127.0.0.1:9000 (built from source here; any build does).
2. `node mkenv.js $S/env.json` writes the server's settings with fresh local
   secrets. Then add by hand: `USERNODE_APP_ID` = `1` (without it the made-up
   member cannot sign in), and `MINIO_ENDPOINT`, `MINIO_ROOT_USER`,
   `MINIO_ROOT_PASSWORD`.
3. `$S/prod`: a git worktree at the commit to measure. `$S/proto`: a copy of
   the working tree. Both are built the way the image serves them (minified,
   precompressed): the build line in `mkproto.sh`. It matters: an ordinary
   development build is much slower to start and hides the differences.
4. `up.sh` starts PostgreSQL, MinIO and the made-up app. `fresh.sh` seeds
   `sv_base` through the server's own staging seed, copies it to `sv_now` and
   `sv_proto`, starts :3000 (prod) and :3001 (proto) and signs the made-up
   member in (`state3000/`, `state3001/`). About 70 s.
5. `cap/`: `openssl req -x509 -newkey rsa:2048 -nodes -keyout k.pem -out c.pem -subj /CN=localhost -days 30`
   (a local certificate for the proxy). `node cap/warm.js` once after a
   restart, so that the server's own caches are filled.

## Measuring

- `cap/proxy.js`: an HTTP/2 proxy that holds every `/api/` answer until it is
  `delay` ms old. HTTP/2 matters: over HTTP/1.1 the browser queues six at a
  time and the order of things is wrong.
- `cap/film.js cases.json outdir [parallel]`, `TARGET=3000|3001`: records each
  frame that is drawn, the layout shifts, every API call, and where chosen
  parts are (`track`). For times you quote use parallel 1 and `dpr` 1.
- `cap/final.js <group>` and `cap/desk.js <group>` write the cases (phone,
  computer). `cap/sheet.py` makes a strip of the distinct frames.
  `cap/report.py` prints times and movement.
- `cap/prof.js 3000,3001`: when the cold change link's page is in, and where
  the main thread's time went. Run each copy at least three times: runs differ
  by up to 0.4 s.
- `cap/sel.js 3001`: how often the page is styled again, and how many elements
  each time.

## Computer width

- `shapes.json`, `SHAPES.md`: every page's shape from 768px up as numbers
  (regions, their boxes, their bars). Written by `node survey-tools/shapes-table.mjs`
  from `frontend/src/features/page-outline/shapes.ts`.
- `cap/geo.js pages widths outdir` and `cap/reg.py`: the boxes of loaded pages
  at several widths.
- `cap/fit.js pages widths outdir`: a loaded page and the same window with its
  shape drawn; `cap/fit3.py` lays one over the other.
