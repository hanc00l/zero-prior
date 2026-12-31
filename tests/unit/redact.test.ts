import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedactor } from '../../src/contract/redact.ts';

// 凭据脱敏纯函数（2026-12-31 用户明确指示：runs/ 内 flag/业务原值保持不脱敏，以后保持；只保护 key/token）。

test('阳性：普通文本与 flag 原值原样保留；JSON 字符串脱敏 key 后仍可解析', () => {
  const r = createRedactor({ secrets: ['sk-secret-key-123456'] });
  assert.equal(r('hello world'), 'hello world');
  const fakeFlag = 'flag{' + '0123456789abcdef' + '0123456789abcdef' + '}';
  const json = JSON.stringify({ text: '结果 ' + fakeFlag + ' 已找到', key: 'sk-secret-key-123456' });
  const cleaned = r(json);
  const parsed = JSON.parse(cleaned);
  assert.equal(parsed.text.includes(fakeFlag), true, 'flag 原值按用户指令保留不脱敏');
  assert.equal(cleaned.includes('sk-secret-key-123456'), false, '模型 key 必须脱敏');
});

test('阴性：凭据 secret（含 JSON 转义形式）被替换，短 secret 不误伤普通文本', () => {
  const secretWithQuote = 'ab"cd-secret-999';
  const r = createRedactor({ secrets: [secretWithQuote, 'short'] });
  const text = 'raw=' + secretWithQuote + ' json=' + JSON.stringify({ s: secretWithQuote }) + ' short-word';
  const out = r(text);
  assert.equal(out.includes('cd-secret-999'), false);
  assert.match(out, /short-word/);
});
