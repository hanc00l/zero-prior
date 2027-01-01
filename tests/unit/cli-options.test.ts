import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArm, parseDelegation, parseGoalFlags } from '../../src/cli/phase0.ts';

// CLI 参数纯函数（M2a/M2c）：H4 臂、delegation 与 lab-01 5 flags 覆盖。

test('parseArm 接受 A/B/B+ 并默认 B+，非法值抛错', () => {
  assert.equal(parseArm(undefined), 'B+');
  assert.equal(parseArm('A'), 'A');
  assert.equal(parseArm('B'), 'B');
  assert.equal(parseArm('B+'), 'B+');
  assert.throws(() => parseArm('C'), /invalid --arm/);
});

test('parseDelegation 接受 off/tool-only，未传返回 undefined，非法值抛错', () => {
  assert.equal(parseDelegation(undefined), undefined);
  assert.equal(parseDelegation('off'), 'off');
  assert.equal(parseDelegation('tool-only'), 'tool-only');
  assert.throws(() => parseDelegation('always'), /invalid --delegation/);
});

test('parseGoalFlags 覆盖 1..5，未传回退默认，非法值抛错', () => {
  assert.equal(parseGoalFlags(undefined, 3), 3);
  assert.equal(parseGoalFlags('5', 3), 5);
  assert.equal(parseGoalFlags('1', 3), 1);
  assert.throws(() => parseGoalFlags('0', 3), /invalid --goal-flags/);
  assert.throws(() => parseGoalFlags('6', 3), /invalid --goal-flags/);
  assert.throws(() => parseGoalFlags('x', 3), /invalid --goal-flags/);
});
