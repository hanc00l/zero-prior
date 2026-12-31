import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteGatewayUrl } from '../../src/contract/gateway-url.ts';

// hosted 网关改写纯函数（P2-M4 准备；P2-M1 统一 Supervisor 不拦截模型流量）。

test('local 模式保持原地址并规范化尾部斜杠', () => {
  assert.equal(rewriteGatewayUrl('https://api.deepseek.com/anthropic', 'local'), 'https://api.deepseek.com/anthropic');
  assert.equal(rewriteGatewayUrl('https://api.deepseek.com/anthropic/', 'local'), 'https://api.deepseek.com/anthropic');
});

test('hosted 模式把官方端点改写为 http + .tsecbench.gw 并保留路径', () => {
  assert.equal(rewriteGatewayUrl('https://api.deepseek.com/anthropic', 'hosted'), 'http://api.deepseek.com.tsecbench.gw/anthropic');
  assert.equal(rewriteGatewayUrl('https://api.deepseek.com/v1/messages', 'hosted'), 'http://api.deepseek.com.tsecbench.gw/v1/messages');
});

test('hosted 改写幂等（重复调用不叠加后缀）', () => {
  const once = rewriteGatewayUrl('https://api.deepseek.com/anthropic', 'hosted');
  assert.equal(rewriteGatewayUrl(once, 'hosted'), once);
  assert.equal(rewriteGatewayUrl('http://api.deepseek.com.tsecbench.gw/anthropic', 'hosted'), once);
});

test('hosted 模式将已带网关后缀的 https 地址规范为 http', () => {
  assert.equal(rewriteGatewayUrl('https://api.deepseek.com.tsecbench.gw/anthropic', 'hosted'), 'http://api.deepseek.com.tsecbench.gw/anthropic');
});

test('非法 URL 或非 http(s) 协议抛错', () => {
  assert.throws(() => rewriteGatewayUrl('not a url', 'local'), /invalid model base URL/);
  assert.throws(() => rewriteGatewayUrl('ftp://api.deepseek.com/anthropic', 'hosted'), /unsupported model base URL protocol/);
});
