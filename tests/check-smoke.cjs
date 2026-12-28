#!/usr/bin/env node
'use strict';

/*
 * tests/check-smoke.cjs — проверка отчёта, полученного живым прогоном навыка на fixture.
 * Запуск: node tests/check-smoke.cjs <путь к csharp-review-report.json>
 */

const fs = require('fs');
const path = require('path');

const reportPath = path.resolve(process.argv[2] || '.smoke/csharp-review-report.json');
let total = 0;
let passed = 0;
const failures = [];
const check = (name, cond, detail) => {
  total++;
  if (cond) passed++;
  else failures.push(name + (detail ? ': ' + detail : ''));
};

let r = null;
try {
  r = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
} catch (e) {
  console.log('cannot read report: ' + e.message);
  process.exit(1);
}

check('mode is copy', r.mode === 'copy', String(r.mode));
check('compiler gate ok', !!(r.compiler && r.compiler.ok));
const badSteps = (r.steps || []).filter((s) => !['ok', 'fixed', 'skipped'].includes(s.status));
check('all steps ok/fixed/skipped', badSteps.length === 0, badSteps.map((s) => s.id + ':' + s.status).join(', '));
check('security findings >= 1', !!(r.counts && r.counts.security >= 1), String(r.counts && r.counts.security));
check('S2245 weak PRNG is reported', (r.diagnostics || []).some((d) => d.ruleId === 'S2245'));
check('tests skipped', !!(r.tests && r.tests.status === 'skipped'));
check('report md exists', !!(r.artifacts && r.artifacts.reportMd && fs.existsSync(r.artifacts.reportMd)));
check('diagnostics md exists', !!(r.artifacts && r.artifacts.diagnosticsMd && fs.existsSync(r.artifacts.diagnosticsMd)));

console.log(`${passed}/${total} smoke checks passed`);
if (failures.length) {
  for (const f of failures) console.log('FAIL: ' + f);
  process.exit(1);
}
