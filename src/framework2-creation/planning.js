'use strict';

const { randomUUID } = require('node:crypto');
const { guidance, conflicts, POLICY, statement, productChoice } = require('./access');

const { VERSION } = require('./eligibility');

// Only the server creates an access question. Preserve the product choices
// parsed by the planner without carrying through any model-supplied metadata.
function productQuestions(questions) {
  return questions.map(({ question, answers }) => ({ question, answers }));
}

const CLARIFY = 'What should the app do with entries that every member can read and change?';

function clarification(questions) {
  const choice = questions.map(q => productChoice(q.question)).find(Boolean);
  if (choice) return choice;
  // Keep short product blockers as open questions. Never forward model
  // answers or a suggested default, even for an apparently harmless prompt.
  const short = questions.find(q => !conflicts(q.question)
    && /^(?:which|what) [a-z-]{2,32}\?$/i.test(q.question)
    && !/access|role|member|owner|user|people|person|privacy|admin|visibility|audience/i.test(q.question));
  return { question: short?.question || CLARIFY, answers: [] };
}

function followup(context, parsed) {
  if (!context || !parsed || context.version === VERSION) return parsed;
  if (parsed.action === 'ask') {
    const { question, answers } = clarification([{ question: parsed.reply }]);
    return { ...parsed, reply: question, answers };
  }
  if (!conflicts(parsed.reply, parsed.summary, parsed.title)) return parsed;
  return { ...parsed, reply: POLICY, summary: null, title: null };
}

function prepare(context, plan) {
  if (!context || !plan) return plan;
  const structured = context.version === VERSION;
  const clean = text => !conflicts(text);
  const bullets = structured ? plan.bullets : plan.bullets.filter(clean);
  const product = structured ? productQuestions(plan.questions) : plan.questions.map(q => productChoice(q.question)).filter(Boolean).slice(0, 1);
  // The first slot is a required decision, outside the model's answer
  // vocabulary. Only a fresh, positive tap sends this revision's identifier.
  const solo = context.audience === 'solo';
  const question = {
    ...(structured ? { contractVersion: VERSION, preset: 'members' } : {}),
    accessId: 'members:' + randomUUID(),
    solo,
    question: statement(solo),
    answers: ['Change my request', 'Use shared data'],
  };
  return {
    ...plan,
    bullets: bullets.length ? bullets : ['Build the requested features with shared entries.'],
    questions: [question, ...product],
    assumptions: structured ? plan.assumptions || [] : (plan.assumptions || []).filter(clean),
    buildNote: structured ? plan.buildNote : (plan.buildNote || '').split('\n').filter(clean).join('\n') || 'Build the agreed features with shared data.',
  };
}

function verdict(context, parsed) {
  if (!context) return parsed;
  if (parsed.verdict === 'question') {
    if (context.version === VERSION) return parsed;
    // Both the thread renderer and the DM prefer the nested pair over the
    // top-level question. Emit a single canonical representation for both.
    const q = clarification(parsed.plan?.questions || [parsed]);
    return { ...parsed, plan: null, question: q.question, questionDefault: null, questionAnswers: q.answers };
  }
  if (parsed.verdict !== 'ready') return parsed;
  const plan = prepare(context, { bullets: parsed.plan?.bullets || parsed.assumptions || [],
    questions: parsed.plan?.questions || [], buildNote: parsed.buildNote, assumptions: parsed.assumptions });
  return { ...parsed, plan, buildNote: plan.buildNote, assumptions: plan.assumptions };
}

// The transport allows one consent token in addition to two product
// choices. Only accepts() and the stored plan can authorize a build.
function planAnswers(answers) {
  if (!Array.isArray(answers)) return [];
  return answers.slice(0, /^members:[a-f0-9-]{36}$/.test(answers[0]) ? 3 : 2);
}

function accepts(questions, answers) {
  const id = questions?.[0]?.accessId;
  const structured = questions?.[0]?.contractVersion === VERSION;
  return typeof id === 'string' && /^members:[a-f0-9-]{36}$/.test(id) && answers?.[0] === id
    && questions[0].question === statement(questions[0].solo)
    && questions[0].answers?.[1] === 'Use shared data'
    && Array.isArray(answers) && answers.length <= questions.length && questions.length <= (structured ? 3 : 2)
    && (!structured || (questions[0].preset === 'members' && questions[0].answers.length === 2
      && questions[0].answers[0] === 'Change my request'))
    && questions.slice(1).every((q, i) => {
      if (structured) return !q.accessId && !q.preset && !q.contractVersion
        && Array.isArray(q.answers) && q.answers.length >= 2
        && (!answers[i + 1] || q.answers.includes(answers[i + 1]));
      const safe = productChoice(q.question);
      return safe && Array.isArray(q.answers) && safe.answers.length === q.answers.length && safe.answers.every((a, j) => q.answers[j] === a)
        && (!answers[i + 1] || safe.answers.includes(answers[i + 1]));
    });
}

function approved(plan, context) {
  if (context?.version === VERSION && (plan?.questions?.[0]?.contractVersion !== VERSION
      || plan?.access?.version !== VERSION || plan.access.preset !== 'members')) return false;
  return !!plan?.accessDecision && accepts(plan.questions, [plan.accessDecision]);
}

module.exports = { prepare, verdict, planAnswers, accepts, approved, guidance, followup };
