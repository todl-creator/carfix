'use strict';

// Off-script calls (test/sweep/scenarios.js), played with the built-in rules
// only: what a caller gets when Claude is off, slow, or out of credit. Every
// reply must be in the caller's script with no template leaks, and each
// scenario must end where it should. `npm run sweep` plays the same calls with
// Claude switched on.
const test = require('node:test');
const assert = require('node:assert/strict');
const { call } = require('./helpers');
const { scenarios } = require('./sweep/scenarios');
const { runScenario } = require('./sweep/run');

for (const sc of scenarios) {
  test(`off-script: ${sc.id}`, async () => {
    const r = await runScenario(call, sc, { checkExpectations: !sc.claudeOnly });
    const transcript = r.turns.map((t) => `  > ${t.said}\n    [${t.step}] ${t.reply}`).join('\n');
    assert.deepEqual(r.problems, [], `\n${transcript}`);
  });
}
