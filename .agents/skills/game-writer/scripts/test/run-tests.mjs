// run-tests.mjs - regression test suite for game-writer CLI detectors.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from '../lib/util.mjs';
import { lintAll } from '../cmd/lint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const slopFixture = readJson(join(HERE, 'fixtures', 'slop-screenshots.json'));
const cleanFixture = readJson(join(HERE, 'fixtures', 'clean-game-copy.json'));

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error(`TEST FAIL: ${msg}`);
    failed++;
  } else {
    console.log(`TEST PASS: ${msg}`);
  }
}

// 1. Recall test: every expected AI-slop item must trigger its exact rule ID
const slopItems = slopFixture.items.map((x) => ({ ...x, where: x.id }));
const slopRes = lintAll(slopItems, { release: true });

for (const it of slopItems) {
  if (!it.expectRule) continue;
  const hit = slopRes.problems.find((p) => p.where === it.id && p.id === it.expectRule);
  assert(
    !!hit,
    `slop[${it.id}] ("${it.text}") triggered ${it.expectRule}` +
      (hit ? '' : ` (got: ${slopRes.problems.filter((p) => p.where === it.id).map((p) => p.id).join(', ') || 'none'})`),
  );
}

// 2. Precision test: clean game-native copy must have 0 FAILs and 0 WARNs
const cleanItems = cleanFixture.items.map((x) => ({ ...x, where: x.id }));
const cleanRes = lintAll(cleanItems, { release: true });

const cleanFails = cleanRes.problems.filter((p) => p.level === 'FAIL');
const cleanWarns = cleanRes.problems.filter((p) => p.level === 'WARN');

assert(
  cleanFails.length === 0,
  `clean fixture has 0 FAILs` + (cleanFails.length ? ` (got: ${cleanFails.map((p) => `${p.where}:${p.id}`).join(', ')})` : ''),
);
assert(
  cleanWarns.length === 0,
  `clean fixture has 0 WARNs` + (cleanWarns.length ? ` (got: ${cleanWarns.map((p) => `${p.where}:${p.id}`).join(', ')})` : ''),
);

if (failed > 0) {
  console.error(`\nSUMMARY: ${failed} test(s) FAILED.`);
  process.exit(1);
}
console.log(`\nSUMMARY: ALL tests PASSED (${slopItems.filter((x) => x.expectRule).length} slop recalls + 0 false positives on ${cleanItems.length} clean lines).`);
