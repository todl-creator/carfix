'use strict';

/**
 * Plays every off-script call (test/sweep/scenarios.js) with Claude switched
 * on, using the ANTHROPIC_API_KEY in .env, and reports what broke, how fast
 * Claude answered, and what the calls cost. Sarvam is not used (text only).
 *
 *   npm run sweep                       all scenarios
 *   npm run sweep -- en-haggle hi-      only ids that start with these
 *   SWEEP_MAX_USD=1 npm run sweep       stop once Claude spend passes $1 (default $3)
 *   SWEEP_VERBOSE=1 npm run sweep       print every call's turns, not only the failed ones
 *
 * This spends real Claude credit: all the calls together cost about $0.85 (12 Dec 2026).
 */

process.env.SARVAM_API_KEY = '';
process.env.LOG_TURNS = 'false';
process.env.DAILY_AI_CALL_LIMIT = '100000';
process.env.DAILY_AI_CALLS_PER_VISITOR = '100000';

const config = require('../server/config');
const call = require('../server/call');
const brain = require('../server/brain');
const budget = require('../server/budget');
const { scenarios } = require('../test/sweep/scenarios');
const { runScenario } = require('../test/sweep/run');

// Claude Opus 5.5, US$ per million tokens. Cache writes are 1.25x input.
const PRICE = { input: 4, cacheRead: 0.2, cacheWrite: 5, output: 20 };
const usd = (t) => Object.entries(PRICE).reduce((sum, [k, p]) => sum + ((t[k] || 0) * p) / 1e6, 0);

async function main() {
  if (!config.claudeEnabled) {
    console.error('Set ANTHROPIC_API_KEY in .env first: this sweep is about Claude.');
    process.exit(1);
  }
  const key = await brain.checkKey();
  if (key !== 'ok') {
    console.error(key === 'key_rejected'
      ? 'Anthropic rejected the key in .env (401). Make a new key in the Claude Console and put it in ANTHROPIC_API_KEY.'
      : 'Could not reach Anthropic. Check the internet connection and try again.');
    process.exit(1);
  }
  const maxUsd = Number(process.env.SWEEP_MAX_USD) || 3;
  const only = process.argv.slice(2);
  const list = only.length ? scenarios.filter((s) => only.some((p) => s.id.startsWith(p))) : scenarios;
  console.log(`Playing ${list.length} calls with ${config.claudeModel} (effort ${config.claudeEffort}); stops at $${maxUsd}.\n`);

  const totals = {};
  const ms = [];
  const failed = [];
  let played = 0;
  for (const sc of list) {
    const r = await runScenario(call, sc);
    played += 1;
    for (const [k, v] of Object.entries(r.tokens)) totals[k] = (totals[k] || 0) + v;
    ms.push(...r.claudeMs);
    const cost = usd(r.tokens);
    if (r.problems.length) {
      failed.push(r);
      console.log(`✗ ${sc.id}  ($${cost.toFixed(3)})`);
      for (const p of r.problems) console.log(`    - ${p}`);
      for (const t of r.turns) console.log(`      > ${t.said.slice(0, 80)}\n        [${t.step}, ${t.ms} ms] ${String(t.reply).slice(0, 220)}`);
    } else {
      console.log(`✓ ${sc.id}  ($${cost.toFixed(3)})`);
      if (process.env.SWEEP_VERBOSE) for (const t of r.turns) console.log(`      > ${t.said.slice(0, 80)}\n        [${t.step}, ${t.ms} ms] ${String(t.reply).slice(0, 220)}`);
    }
    if (budget.status().brain !== 'on') {
      console.log(`\nStopped: Claude is ${budget.status().brain}, so the rest would only test the rules.`);
      break;
    }
    if (usd(totals) > maxUsd) {
      console.log(`\nStopped: Claude spend passed $${maxUsd}.`);
      break;
    }
  }

  ms.sort((a, b) => a - b);
  const pct = (p) => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(p * ms.length))] : 0);
  const spent = usd(totals);
  console.log(`\n${played - failed.length}/${played} calls clean.`);
  console.log(`Claude turns: ${ms.length}; reply time median ${pct(0.5)} ms, 90th percentile ${pct(0.9)} ms, slowest ${ms[ms.length - 1] || 0} ms.`);
  console.log(`Tokens: ${JSON.stringify(totals)}`);
  console.log(`Claude cost: $${spent.toFixed(2)} for ${played} calls, about $${(spent / Math.max(1, played)).toFixed(3)} a call.`);
  process.exit(failed.length ? 1 : 0);
}

main();
