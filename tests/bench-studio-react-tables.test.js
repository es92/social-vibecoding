'use strict';

// The App bench studio's React tables (v2) first versions
// (services/bench/studio.js HOSTS): a launch's `framework`, the brief keys
// and starter rule, the first commit a brief-made v2 project starts from
// (services/bench/scaffold.js), and the creation context and Build it
// answers its trials plan and build with (services/bench/runner.js), read
// from the rules the live first version uses
// (framework2-creation/eligibility.js). The live build's side is in
// tests/homeroom-bot-live.test.js ("…and their bench trials").

const test = require('node:test');
const assert = require('node:assert/strict');

const creation = require('../src/framework2-creation/eligibility');
const planning = require('../src/framework2-creation/planning');
const studio = require('../src/services/bench/studio');
const scaffold = require('../src/services/bench/scaffold');
const runner = require('../src/services/bench/runner');
const bot = require('../src/services/homeroom-bot');

const V2 = { id: 7, slug: 'app-bench-v2', framework: 2, tables_starter: 'react-vite', self_hosted: false };
const V1 = { id: 6, slug: 'app-bench-v1', framework: 1, tables_starter: null, self_hosted: false };

test('a brief-made React tables project records today\'s versions, and nothing else does', () => {
  assert.deepEqual(creation.briefVersions(V2), {
    creation_variant: creation.VARIANT, creation_contract_version: creation.VERSION,
    guidance_version: creation.RECOVERY_GUIDE, spec_format_version: creation.COMPACT_SPEC,
  });
  assert.equal(creation.briefVersions(V2, { fromDesign: true }).spec_format_version, null);
  const none = { creation_variant: null, creation_contract_version: null, guidance_version: null, spec_format_version: null };
  assert.deepEqual(creation.briefVersions(V1), none);
  assert.deepEqual(creation.briefVersions(null), none);
});

test('a brief-made React tables project\'s context and build flags are what the stored record resolves to', () => {
  const context = creation.briefContext(V2);
  assert.deepEqual(context, { variant: creation.VARIANT, version: creation.VERSION, reactGuide: true, compactSpec: true, audience: 'solo' });
  assert.equal(creation.briefContext(V1), null);
  assert.equal(creation.briefContext(null), null);
  // The record resolveStored reads gives the same guide and spec.
  const row = { ...creation.briefVersions(V2), framework: 2, tables_starter: 'react-vite' };
  assert.equal(creation.usesReactGuide(row), true);
  assert.equal(creation.usesCompactSpec(row), true);
  assert.deepEqual(creation.buildFlags(context, { firstVersion: true }),
    { memberAccess: true, structuredAccess: true, reactGuide: true, compactSpec: true });
  assert.deepEqual(creation.buildFlags(context), { memberAccess: true });
  assert.deepEqual(creation.buildFlags({ ...context, version: 1 }, { firstVersion: true }), { memberAccess: true });
  assert.deepEqual(creation.buildFlags(null, { firstVersion: true }), {});
});

test('a launch builds framework 1 unless it asks for React tables', () => {
  const base = { capUsd: 5 };
  assert.equal(studio.validateLaunch(base).framework, 1);
  assert.equal(studio.validateLaunch({ ...base, framework: 2 }).framework, 2);
  assert.equal(studio.validateLaunch({ ...base, framework: '2' }).framework, 2);
  for (const framework of [0, 3, 'react']) {
    const out = studio.validateLaunch({ ...base, framework });
    assert.equal(out.ok, false);
    assert.equal(out.status, 400);
  }
  assert.deepEqual([...studio.HOSTS.keys()], [1, 2]);
  assert.equal(studio.HOSTS.get(1).key, studio.HOST_KEY);
  assert.notEqual(studio.HOSTS.get(2).key, studio.HOST_KEY);
});

test('a brief as a React tables project is a task of its own, and a v1 brief keeps its key', () => {
  const v1 = studio.studioKey('Ear Trainer', 'Practise intervals');
  assert.equal(studio.studioKey('Ear Trainer', 'Practise intervals', null, 1), v1);
  assert.notEqual(studio.studioKey('Ear Trainer', 'Practise intervals', null, 2), v1);
  assert.equal(studio.studioKey('Ear Trainer', 'Practise intervals', 'empty', 2), studio.studioKey('Ear Trainer', 'Practise intervals', null, 2));
});

test('a React tables brief starts from the default starter only', async () => {
  const game = await studio.resolveBriefs(null, { briefs: [{ name: 'Blocks', brief: 'Stack the blocks', template: 'game-blocks' }] }, { framework: 2 });
  assert.equal(game.ok, false);
  assert.equal(game.status, 400);
  const plain = await studio.resolveBriefs(null, { briefs: [{ name: 'Chores', brief: 'Share the chores' }] }, { framework: 2 });
  assert.ok(plain.ok, plain.error);
  assert.equal(plain.items[0].key, studio.studioKey('Chores', 'Share the chores', plain.items[0].template, 2));
  const v1 = await studio.resolveBriefs(null, { briefs: [{ name: 'Blocks', brief: 'Stack the blocks', template: 'game-blocks' }] });
  assert.ok(v1.ok, v1.error);
});

test('a React tables host\'s first commit is the v2 starter a brief-made project gets, with the recovery files', () => {
  const input = { appName: 'Chore Wheel', template: 'empty' };
  const files = scaffold.filesFor({ input, app: V2 });
  const file = (name) => files.find((f) => f.path === name);
  const manifest = JSON.parse(file('dapp.json').content);
  assert.equal(manifest.name, 'Chore Wheel');
  assert.equal(manifest.frontend.starter, 'react-vite');
  assert.ok(file('src/tables.ts'));
  assert.ok(file('.gitignore'));
  // app-creator.js creationStarter: the same files from the same row.
  const made = require('../src/framework2/starter').starterFiles(
    scaffold.filesFor({ input, app: V1 }), 'Chore Wheel');
  require('../src/framework2-creation/starter').addRecovery(made);
  assert.deepEqual(files.map((f) => f.path), made.map((f) => f.path));
  assert.equal(file('src/routes/example.tsx').content, made.find((f) => f.path === 'src/routes/example.tsx').content);
  // A v1 host's is unchanged.
  assert.deepEqual(scaffold.filesFor({ input, app: V1 }), scaffold.filesFor({ input }));
  assert.equal(scaffold.filesFor({ input }).some((f) => f.path === 'src/tables.ts'), false);
});

test('a React tables trial plans with the brief-made context and confirms shared data as Build it does', () => {
  assert.deepEqual(runner.creationContext(V2), creation.briefContext(V2));
  assert.equal(runner.creationContext(V1), null);
  const plan = planning.prepare(runner.creationContext(V2), {
    bullets: ['Spin the wheel'], questions: [{ question: 'Colours?', answers: ['Warm', 'Cool'] }], assumptions: [], buildNote: '',
  });
  const answers = runner.buildItAnswers(plan.questions);
  assert.deepEqual(answers, ['Use shared data']);
  const chosen = bot.choicesFrom(plan.questions, answers);
  assert.equal(chosen[0].answer, 'Use shared data');
  assert.equal(chosen[1].answer, 'Warm');
  // A plan with no access question takes the suggested answers, as before.
  assert.deepEqual(runner.buildItAnswers([{ question: 'Colours?', answers: ['Warm', 'Cool'] }]), []);
  assert.deepEqual(runner.buildItAnswers(null), []);
});
