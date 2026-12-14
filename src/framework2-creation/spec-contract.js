'use strict';

const access = require('./access');
const { tokenize, MAX_SPEC_HTML_CHARS } = require('../services/spec-html');

const paragraph = access.POLICY + ' Non-members cannot read or write entries.';

function invalid(stage, source) {
  return { ok: false, blocked: access.BLOCKED, error: access.BLOCKED,
    conflict: { stage, source, reason: 'contract_shape' } };
}

// Find the actual closing tag, ignoring examples in comments, screen templates
// and nested sections. Do not serialize the document or alter the screen bytes.
function composeHtml(html) {
  const sections = [];
  let end = null;
  let existing = null;
  let technical = false;
  const tokens = tokenize(html, { offsets: true });
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'open' && token.name === 'p' && sections.length === 1 && sections[0]) {
      const text = tokens[i + 1];
      const close = tokens[i + 2];
      if (text?.type === 'text' && [access.POLICY, paragraph].includes(text.text.trim())
          && close?.type === 'close' && close.name === 'p') {
        // A revision may retain the previous writer's exact paragraph.
        // Never ignore a claim by matching just its prefix or a model tag.
        existing = { start: token.offset, end: close.offset };
      }
    }
    if (token.name !== 'section') continue;
    if (token.type === 'open') {
      if (token.selfClosing) return null;
      const tab = token.attrs['data-spec-tab']?.toLowerCase();
      if (tab && sections.length) return null;
      if (tab === 'tech' || tab === 'technical') {
        if (end === null || technical) return null;
        technical = true;
      }
      sections.push(tab === 'user');
    } else if (token.type === 'close') {
      if (!sections.length) return null;
      if (sections.pop()) {
        if (sections.length || end !== null) return null;
        end = token.offset;
      }
    }
  }
  if (sections.length || end === null) return null;
  const result = existing
    ? html.slice(0, existing.start) + '<p>' + paragraph + html.slice(existing.end)
    : html.slice(0, end) + '<p>' + paragraph + '</p>' + html.slice(end);
  return result.length <= MAX_SPEC_HTML_CHARS ? result : null;
}

function composeMarkdown(markdown) {
  const lines = markdown.split('\n');
  let fence = null;
  let user = -1;
  let tech = lines.length;
  let existing = -1;
  let comment = false;
  for (const [i, line] of lines.entries()) {
    if (fence) {
      if (fence.test(line)) fence = null;
      continue;
    }
    if (comment || line.includes('<!--')) {
      comment = line.lastIndexOf('-->') < line.lastIndexOf('<!--') || !line.includes('-->');
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = new RegExp('^ {0,3}' + open[1][0] + '{' + open[1].length + ',}\\s*$');
      continue;
    }
    if (/^##[ \t]+user[- ]facing changes\b/i.test(line)) {
      if (user !== -1 || tech < lines.length) return null;
      user = i;
    }
    if (/^##[ \t]+technical implementation\b/i.test(line)) {
      if (tech < lines.length || user === -1) return null;
      tech = i;
    }
    if (user >= 0 && i < tech && [access.POLICY, paragraph].includes(line.trimEnd())) existing = i;
  }
  if (comment || fence || user === -1) return null;
  if (existing >= 0) lines[existing] = paragraph;
  else lines.splice(tech, 0, '', paragraph, '');
  return lines.join('\n').trim();
}

// Fresh drafts and revisions only. Re-read the complete document through the
// same parser that publishes it. Never use a model tag to skip validation.
function compose(stage, draft, readSpec) {
  if (!draft.ok) return draft;
  const { specMd, specHtml } = draft;
  const source = specHtml ? 'html' : 'markdown';
  const conflict = access.specConflict(stage, specMd, specHtml);
  if (conflict) return { ok: false, blocked: access.BLOCKED, error: access.BLOCKED, conflict };
  const document = specHtml ? composeHtml(specHtml) : composeMarkdown(specMd);
  if (!document) return invalid(stage, source);
  const result = readSpec(document);
  if (!result.ok || (specHtml && result.specHtml !== document)
      || result.specMd.split(access.POLICY).length !== 2 || !result.specMd.includes(paragraph)) {
    return invalid(stage, source);
  }
  return result;
}

// The approved pair is immutable. Older drafts without the platform paragraph
// keep their existing validation. A new pair must describe the same document.
function checkSaved(stage, markdown, html, readSpec) {
  const conflict = access.specConflict(stage, markdown, html);
  if (conflict || (!markdown?.includes(paragraph) && !html?.includes(paragraph))) return conflict;
  const parsed = html && readSpec(html);
  if (markdown?.split(access.POLICY).length !== 2 || !markdown.includes(paragraph)
      || (html && (!parsed.ok || parsed.specHtml !== html || parsed.specMd !== markdown || composeHtml(html) !== html))
      || (!html && composeMarkdown(markdown) !== markdown)) {
    return invalid(stage, html ? 'html' : 'markdown').conflict;
  }
  return null;
}

// Contract 2. The preset and decision are validated by the caller. Text
// diagnostics may guide review but never decide what the database permits.
const SHAPE_ERROR = 'contract_shape';
function shapeFailure(stage, source) {
  return { ok: false, error: SHAPE_ERROR, conflict: { stage, source, reason: SHAPE_ERROR } };
}

function sharedSpec(stage, draft) {
  if (!draft.ok) return draft.conflict?.reason === SHAPE_ERROR ? shapeFailure(stage, draft.conflict.source) : draft;
  const { specMd, specHtml } = draft;
  const source = specHtml ? 'html' : 'markdown';
  const invalidShape = () => shapeFailure(stage, source);
  const advisory = access.specConflict(stage, specMd, specHtml);
  let markdown, html;
  if (specHtml) {
    // A plain person-authored article may not have the writer's tabs.
    // Add a user section only to a complete article without any tabs.
    if (!/<\/article>$/i.test(specHtml)) return invalidShape();
    const hasTabs = tokenize(specHtml).some(token => token.type === 'open'
      && token.name === 'section' && token.attrs['data-spec-tab']);
    const doc = hasTabs ? specHtml : specHtml.replace(/<\/article>$/i,
      '<section data-spec-tab="user"></section></article>');
    html = composeHtml(doc);
    if (!html) return invalidShape();
    const normalized = require('../services/spec-html').normalizeSpecOutput(html);
    if (normalized.html !== html) return invalidShape();
    markdown = normalized.markdown;
  } else {
    if (!specMd?.trim()) return invalidShape();
    // A person can post plain Markdown without either standard heading.
    const doc = /^##[ \t]+user[- ]facing changes\b/im.test(specMd) ? specMd
      : specMd.replace(/^(# [^\n]+(?:\n|$))?/, (_, title) => (title || '') + '\n## User-facing changes\n\n');
    markdown = composeMarkdown(doc.trim());
  }
  if (!markdown || markdown.split(paragraph).length !== 2) return invalidShape();
  return { ...draft, specMd: markdown, ...(html ? { specHtml: html } : {}),
    ...(advisory ? { advisory: access.diagnostic(advisory) } : {}) };
}

module.exports = { SHAPE_ERROR, sharedSpec, compose, checkSaved, invalid, paragraph };
