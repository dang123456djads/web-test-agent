'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parsePlan, evaluate, render, CHECKS } = require('../00.js');

const PLAN = ['## A. Nhóm', '- [x] **A1** (Bạn) Một', '- [ ] **A2** (Claude; sau: A1; kiểm: c) Hai', '- [ ] **A3** (Bạn; sau: A2; tuỳ chọn) Ba'].join('\n');

test('the real plan parses and uses only known checks', () => {
  const steps = parsePlan(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'KE-HOACH.md'), 'utf-8'));
  assert.ok(steps.length > 20);
  for (const s of steps) if (s.check) assert.ok(CHECKS[s.check], `${s.id}: ${s.check}`);
});

test('a check decides, not the tick', () => {
  const ticked = parsePlan(PLAN.replace('- [ ] **A2**', '- [x] **A2**'));
  assert.equal(evaluate(ticked, { c: () => ({ done: false, count: 0, total: 3 }) })[1].state, 'todo');
  const steps = evaluate(parsePlan(PLAN), { c: () => ({ done: false, count: 1, total: 3 }) });
  assert.equal(steps[1].state, 'doing');
  assert.deepEqual(steps[2].waiting, ['A2']);
  assert.match(render(steps, true), /Hai {2}→ 1\/3/);
});

test('mistakes in the plan are reported', () => {
  assert.throws(() => parsePlan(PLAN.replace('sau: A2', 'sau: A9')), /A9/);
  assert.throws(() => parsePlan(PLAN.replace('**A3**', '**A1**')), /trùng/);
  assert.throws(() => parsePlan('- [v] **A1** (Bạn) Một'), /không đọc được/);
});
