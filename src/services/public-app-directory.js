'use strict';

// The public app-directory projection shared by the anonymous public API and
// the versioned app-facing API. Keeping the query and serializer here means a
// hosted app cannot see a different visibility set, contributor definition,
// or field shape from the directory people see on Homeroom itself.

const { productionHostname } = require('./caddy');
const { loadContributors, shapeContributor } = require('./contributors');
const { APP_CATEGORIES } = require('./app-manifest');
const { signinEnabled } = require('./edge-gate');
const { FLAGGED_STATES } = require('./discovery-curation');
const { governanceFromRow } = require('../workflow/rules/governance-gate.ts');
const { matchPreset } = require('./governance-rules');

// Apps that do not currently have a usable deployment never appear in the
// public directory. View-private and self-hosted rows are filtered in SQL too.
const HIDDEN_APP_STATUSES = ['error', 'creating', 'awaiting_secrets'];

// dapp.json's one-line description, as the guest Discover card shows it.
// Longer text is the project's own business; the card has two lines.
const DESCRIPTION_MAX = 200;

// The same rule as listPublicApps' WHERE clause, for a single app row that
// carries self_hosted, moderation_suspended_at, view_visibility and status.
// A per-slug public read uses it so it answers for exactly the apps the
// directory lists, and no others, with one exception: an app an admin
// flagged (services/discovery-curation.js) is left out of the list but still
// answers by slug. A flag takes an app out of Discover, not off the web.
function isPublicDirectoryApp(app) {
  return Boolean(app)
    && !app.self_hosted
    && app.moderation_suspended_at == null
    && app.view_visibility === 'public'
    && !HIDDEN_APP_STATUSES.includes(app.status);
}

// Whether a visitor with no account can use the app, read off the two
// probes (services/shell-probe.js). An app that answers a visitor with no
// credential at all works for anyone. Where the app-host sign-in half is on,
// every public app also has guests (services/edge-gate.js, "Guests (P15)"),
// so an app that answers a guest's token works too. Anything not positively
// classified fails safe to "needs an account".
function guestReady(row, guestsOn = signinEnabled()) {
  if (row.anon_shell === 'public') return true;
  return Boolean(guestsOn) && row.guest_shell === 'public';
}

function descriptionOf(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > DESCRIPTION_MAX ? `${text.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…` : text;
}

// A change's title as a visitor with no account may read it: what its pull
// request is called, unless that is the placeholder a change wears before
// anyone names it, "<username>'s changes" (services/pr-metadata.js), which
// would put a person's name on a page that shows none.
const PLACEHOLDER_TITLE = /^.+'s changes$/;
const CHANGE_TITLE_MAX = 120;

function publicChangeTitle(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || PLACEHOLDER_TITLE.test(text)) return null;
  return text.length > CHANGE_TITLE_MAX ? `${text.slice(0, CHANGE_TITLE_MAX - 1).trimEnd()}…` : text;
}

function categoryOf(raw) {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return APP_CATEGORIES.includes(key) ? key : null;
}

// The kind the directory sorts an app under (#6585). A kind its group chose
// in dapp.json wins; `other` and a missing line are not a choice, so the kind
// worked out from the name and description stands in (services/app-category.js),
// and only an app with neither stays `other` (or null).
function directoryCategory(raw, inferred) {
  const chosen = categoryOf(raw);
  if (chosen && chosen !== 'other') return chosen;
  return categoryOf(inferred) || chosen;
}

// WHO SAYS YES, by name, for the strip that says how a project works
// (frontend/src/features/guest/guest-data.ts howPoints): one of the four
// presets (services/governance-rules.js PRESET_KEYS), or 'custom' for a
// project with rules of its own. Read off the apps row as the project's own
// page reads it (services/governance.js describeApproval): a project still
// on the two columns is Group vote on the default rule and its own
// otherwise. You or the group with no creator left (apps.created_by is ON
// DELETE SET NULL) is Group vote too, the only half of it that can pass.
// The name only: never the rules, the groups or who is in them.
function approvalRuleOf(app) {
  const gov = governanceFromRow(app);
  if (!gov.rules) {
    return gov.approverPolicy === 'anyone' && gov.approvalsRequired == null ? 'group_vote' : 'custom';
  }
  const preset = gov.rules.preset || matchPreset(gov.rules.rules);
  if (preset === 'you_or_the_group' && app.has_creator === false) return 'group_vote';
  return preset || 'custom';
}

function shapeApp(app, contributorRows, includeWallets) {
  return {
    id: app.id,
    name: app.name,
    slug: app.slug,
    status: app.status,
    collab_visibility: app.collab_visibility,
    view_visibility: app.view_visibility,
    approval_rule: approvalRuleOf(app),
    created_at: app.created_at,
    last_deploy_at: app.last_deploy_at,
    // Home-card presentation fields. The icon path is relative to the
    // platform origin; app servers also receive USERNODE_PLATFORM_ORIGIN.
    icon_emoji: app.icon_emoji || null,
    icon_url: app.icon_image_id ? `/app-icons/${app.icon_image_id}` : null,
    active_users: parseInt(app.active_users, 10) || 0,
    // Anything not positively classified public fails safe to login-gated.
    requires_login: app.anon_shell !== 'public',
    // Use the returned URL rather than reconstructing a host from the slug.
    url: `https://${productionHostname(app.slug)}`,
    contributors: (contributorRows || []).map((row) =>
      shapeContributor(row, includeWallets)
    ),
    // The guest Discover's card (frontend/src/features/guest): what the
    // project says it is, the kind of app it is, whether the platform
    // features it, its colour and the picture its group chose for its card,
    // how many people are in its community and how many of its changes are
    // up for a vote, how many of its changes the group voted in and the
    // last of them. Everything here is what a signed-in non-member already
    // reads on Discover and the project's own pages.
    description: descriptionOf(app.description),
    category: directoryCategory(app.category, app.inferred_category),
    featured: Boolean(app.featured),
    featured_order: app.featured_order == null ? null : Number(app.featured_order),
    icon_color: app.icon_color || null,
    illustration_url: app.illustration_id ? `/app-illustrations/${app.illustration_id}` : null,
    illustration_dark_url: app.illustration_id && app.illustration_dark_id
      ? `/app-illustrations/${app.illustration_dark_id}` : null,
    // The card's animated preview, a short silent loop that plays over the
    // picture (frontend/src/features/guest/card-preview.tsx), only ever with
    // a picture under it.
    preview_url: app.illustration_id && app.preview_id ? `/app-previews/${app.preview_id}` : null,
    member_count: parseInt(app.member_count, 10) || 0,
    open_votes: parseInt(app.open_votes, 10) || 0,
    merged_count: parseInt(app.merged_count, 10) || 0,
    // How many of them went live in the last seven days: what a card says
    // instead of a count too small to read as busy.
    merged_week: parseInt(app.merged_week, 10) || 0,
    last_merged_at: app.last_merged_at || null,
    latest_change: publicChangeTitle(app.latest_change_title),
    // Whether "Try it" can open the app for somebody with no account
    // (guestReady). `requires_login` above keeps its own meaning: no
    // credential of any kind.
    guest_ready: guestReady(app),
    // How many times it was played or opened, one per person per day, and
    // how many accounts hearted it (services/app-popularity.js).
    plays: parseInt(app.plays, 10) || 0,
    hearts: parseInt(app.hearts, 10) || 0,
  };
}

async function listPublicApps(pool, { includeWallets = true, slug = null } = {}) {
  // HEARTS AND PLAYS (services/app-popularity.js says what each is): a play
  // is one person on one day, from app_activity for somebody signed in and
  // from app_visitor_plays for a visitor; an account that is not a person
  // (users.is_synthetic) plays and hearts nothing. summaryFor there counts
  // one app the same way.
  // The active-users join mirrors the authed home list's sticky 10-day rule:
  // a user counts iff they ever spent >= 60s on the app on a single day AND
  // visited within 10 days. One query returns one row per app. `slug`
  // narrows it to one app (the guest project page's overview), under the
  // same WHERE clause as the list, less the flag: the list (the guest
  // Discover, the app-facing directory, the sitemap) leaves flagged apps
  // out, and the one app asked for by slug answers flagged or not.
  const { rows: apps } = await pool.query(
    `SELECT a.id, a.name, a.slug, a.status, a.collab_visibility,
              a.view_visibility, a.created_at, a.last_deploy_at,
              a.approver_policy, a.approvals_required, a.governance_rules,
              (a.created_by IS NOT NULL) AS has_creator,
              a.icon_emoji, a.icon_image_id, a.icon_color, a.anon_shell, a.guest_shell,
              a.manifest_snapshot->>'description' AS description,
              a.manifest_snapshot->>'category' AS category,
              ic.category AS inferred_category,
              (fa.app_id IS NOT NULL) AS featured, fa.sort_order AS featured_order,
              CASE WHEN a.featured_illustration IS NOT NULL THEN ill.id END AS illustration_id,
              CASE WHEN a.featured_illustration IS NOT NULL THEN ill.dark_id END AS illustration_dark_id,
              CASE WHEN a.featured_illustration IS NOT NULL THEN ill.preview_id END AS preview_id,
              COALESCE(cmc.cnt, 0) AS member_count,
              COALESCE(dev.open_votes, 0) AS open_votes,
              COALESCE(dev.merged_count, 0) AS merged_count,
              COALESCE(dev.merged_week, 0) AS merged_week,
              dev.last_merged_at, lc.title AS latest_change_title,
              COALESCE(au.cnt, 0) AS active_users,
              (COALESCE(member_plays.cnt, 0) + COALESCE(visitor_plays.cnt, 0)) AS plays,
              COALESCE(hearts.cnt, 0) AS hearts
         FROM apps a
         LEFT JOIN (
           SELECT aa.app_id, COUNT(*) AS cnt
             FROM app_activity aa
             JOIN users pu ON pu.id = aa.user_id
            WHERE pu.is_synthetic IS NOT TRUE
            GROUP BY aa.app_id
         ) member_plays ON member_plays.app_id = a.id
         LEFT JOIN (
           SELECT app_id, SUM(plays) AS cnt FROM app_visitor_plays GROUP BY app_id
         ) visitor_plays ON visitor_plays.app_id = a.id
         LEFT JOIN (
           SELECT ah.app_id, COUNT(*) AS cnt
             FROM app_hearts ah
             JOIN users hu ON hu.id = ah.user_id
            WHERE hu.is_synthetic IS NOT TRUE
            GROUP BY ah.app_id
         ) hearts ON hearts.app_id = a.id
         LEFT JOIN (
           SELECT a1.app_id, COUNT(DISTINCT a1.user_id) AS cnt
           FROM app_activity a1
           WHERE a1.date >= CURRENT_DATE - 10
             AND EXISTS (
               SELECT 1 FROM app_activity a2
               WHERE a2.app_id = a1.app_id
                 AND a2.user_id = a1.user_id
                 AND a2.seconds_spent >= 60
             )
           GROUP BY a1.app_id
         ) au ON au.app_id = a.id
         LEFT JOIN app_inferred_categories ic
                ON ic.app_id = a.id
               AND ic.source_description = COALESCE(a.manifest_snapshot->>'description', '')
         LEFT JOIN featured_apps fa ON fa.app_id = a.id
         LEFT JOIN app_illustrations ill ON ill.app_id = a.id
         LEFT JOIN (
           SELECT community_id, COUNT(*) AS cnt FROM community_members GROUP BY community_id
         ) cmc ON cmc.community_id = a.community_id
         LEFT JOIN (
           SELECT app_id,
                  COUNT(*) FILTER (WHERE status IN ('promoted', 'merging')) AS open_votes,
                  COUNT(*) FILTER (WHERE status = 'merged' AND live_at IS NOT NULL) AS merged_count,
                  COUNT(*) FILTER (WHERE status = 'merged' AND live_at IS NOT NULL
                                     AND COALESCE(merged_at, created_at) >= NOW() - INTERVAL '7 days') AS merged_week,
                  MAX(COALESCE(merged_at, created_at)) FILTER (WHERE status = 'merged' AND live_at IS NOT NULL)
                    AS last_merged_at
             FROM chat_sessions
            GROUP BY app_id
         ) dev ON dev.app_id = a.id
         LEFT JOIN LATERAL (
           SELECT COALESCE(cs.pr_title, cs.session_title) AS title
             FROM chat_sessions cs
            WHERE cs.app_id = a.id AND cs.status = 'merged' AND cs.live_at IS NOT NULL
            ORDER BY COALESCE(cs.merged_at, cs.created_at) DESC, cs.id DESC
            LIMIT 1
         ) lc ON TRUE
        WHERE NOT a.self_hosted
          AND a.moderation_suspended_at IS NULL
          AND a.view_visibility = 'public'
          AND a.status <> ALL($1::text[])
          AND ($2::text IS NULL OR a.slug = $2)
          AND ($2::text IS NOT NULL OR a.directory_review_status <> ALL($3::text[]))
        ORDER BY COALESCE(au.cnt, 0) DESC,
                 a.last_deploy_at DESC NULLS LAST, a.created_at DESC`,
    [HIDDEN_APP_STATUSES, slug, FLAGGED_STATES]
  );

  const byApp = await loadContributors(pool, apps.map((app) => app.id));

  return apps.map((app) => shapeApp(app, byApp.get(app.id), includeWallets));
}

// The signed-out landing's two figures (frontend/src/features/auth/story.tsx,
// "This month"): how many changes went live across the public directory in
// the last 30 days, and how many people made them. The same apps as the
// list's WHERE clause above and the same "went live" rule as its merged
// counts, so the hero cannot count a change the cards under it would not.
// A person is counted once however many changes they made or apps they made
// them in; an account that is not a person (users.is_synthetic) is not.
async function publicMonthActivity(pool) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS changes,
            COUNT(DISTINCT cs.user_id) FILTER (WHERE u.is_synthetic IS NOT TRUE)::int AS contributors
       FROM chat_sessions cs
       JOIN apps a ON a.id = cs.app_id
       LEFT JOIN users u ON u.id = cs.user_id
      WHERE cs.status = 'merged' AND cs.live_at IS NOT NULL
        AND COALESCE(cs.merged_at, cs.created_at) >= NOW() - INTERVAL '30 days'
        AND NOT a.self_hosted
        AND a.moderation_suspended_at IS NULL
        AND a.view_visibility = 'public'
        AND a.status <> ALL($1::text[])
        AND a.directory_review_status <> ALL($2::text[])`,
    [HIDDEN_APP_STATUSES, FLAGGED_STATES]
  );
  const row = rows[0] || {};
  return {
    changes: Number(row.changes) || 0,
    contributors: Number(row.contributors) || 0,
  };
}

module.exports = {
  approvalRuleOf,
  listPublicApps,
  publicMonthActivity,
  isPublicDirectoryApp,
  guestReady,
  descriptionOf,
  publicChangeTitle,
  categoryOf,
  directoryCategory,
  HIDDEN_APP_STATUSES,
};
