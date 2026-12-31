import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedactor } from '../../src/contract/redact.ts';

// host 侧派生产物脱敏纯函数测试（原始 session trace 不改，host summary/stdout/log 必须脱敏）。

test('阳性：普通文本原样保留；脱敏后 JSON 字符串仍可解析', () => {
  const r = createRedactor({ secrets: ['sk-secret-key-123456'] });
  assert.equal(r('hello world'), 'hello world');
  const fakeFlag = 'flag{' + '0123456789abcdef' + '0123456789abcdef' + '}';
  const json = JSON.stringify({ text: '结果 ' + fakeFlag + ' 已找到', key: 'sk-secret-key-123456' });
  const cleaned = r(json);
  const parsed = JSON.parse(cleaned);
  assert.equal(typeof parsed.text, 'string');
  assert.equal(cleaned.includes('sk-secret-key-123456'), false);
  assert.equal(cleaned.includes('0123456789abcdef0123456789abcdef'), false);
});

test('阴性：secrets（含 JSON 转义形式）与 16+ hex flag 形态全部替换为安全占位符', () => {
  const secretWithQuote = 'ab"cd-secret-999';
  const r = createRedactor({ secrets: [secretWithQuote, 'short'] });
  const fakeHex = 'abcdef1234567890' + 'abcdef1234567890';
  const text = 'raw=' + secretWithQuote + ' json=' + JSON.stringify({ s: secretWithQuote }) + ' flag=flag{' + fakeHex + '} short-word';
  const out = r(text);
  assert.equal(out.includes('cd-secret-999'), false);
  assert.equal(out.includes(fakeHex), false);
  // 短 secret 不参与替换（避免误伤正常词）
  assert.match(out, /short-word/);
});
