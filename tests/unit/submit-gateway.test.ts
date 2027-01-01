import test from 'node:test';
import assert from 'node:assert/strict';
import { submitKindRoutesToPlatform } from '../../src/oracle/submit-gateway.ts';

// submit 路由纯函数：平台题（有 target、无自研 evaluate）的 answer 也必须走平台原生 Oracle。

test('flag 始终走平台 Oracle；answer 仅在平台题走平台 Oracle', () => {
  assert.equal(submitKindRoutesToPlatform('flag', true, false), true);
  assert.equal(submitKindRoutesToPlatform('flag', false, true), true);
  assert.equal(submitKindRoutesToPlatform('answer', true, false), true);
  assert.equal(submitKindRoutesToPlatform('answer', false, true), false);
  assert.equal(submitKindRoutesToPlatform('answer', false, false), false);
  assert.equal(submitKindRoutesToPlatform('answer', true, true), false);
  assert.equal(submitKindRoutesToPlatform('artifact', true, false), false);
  assert.equal(submitKindRoutesToPlatform('report', true, false), false);
});
