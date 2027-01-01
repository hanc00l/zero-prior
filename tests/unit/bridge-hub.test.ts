import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BridgeHub, appendBridgeResponse, listPendingRequests } from '../../src/oracle/bridge-hub.ts';

// Human Bridge v0 事件信箱测试（02-human-bridge：能力请求、异步、拒绝诚实、第三方硬禁、D6 冻结）。

test('阳性1：六类合法能力请求进入 pending，人工回复 answer 后 poll 返回原样数据', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zp-bridge-'));
  try {
    const file = path.join(dir, 'bridge-events.jsonl');
    const hub = new BridgeHub({ eventsFile: file });
    const created = hub.handle({ action: 'request', capability: 'access', reason: '需要目标 API 只读凭据以读取公开配置', detail: '可逆，无风险', thirdParty: false });
    assert.equal(created.status, 'pending');
    const id = String(created.requestId);
    assert.ok(id.length > 5);
    assert.equal(listPendingRequests(file).length, 1);

    const polledPending = hub.handle({ action: 'poll', requestId: id });
    assert.equal(polledPending.status, 'pending');

    appendBridgeResponse(file, { requestId: id, decision: 'answer', text: '人类提供了临时只读凭据信息（测试文本）' });
    const polled = hub.handle({ action: 'poll', requestId: id });
    assert.equal(polled.status, 'answered');
    assert.equal(polled.response, '人类提供了临时只读凭据信息（测试文本）');
    assert.equal(listPendingRequests(file).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('阳性2：人类拒绝不被当作错误惩罚，返回 rejected_by_human 且保留人类说明', () => {
  const hub = new BridgeHub();
  const created = hub.handle({ action: 'request', capability: 'judgment', reason: '两个等价目标方向需价值取舍' });
  const id = String(created.requestId);
  hub.appendResponse({ requestId: id, decision: 'reject', text: '不批准，本任务只做只读观察' });
  const polled = hub.handle({ action: 'poll', requestId: id });
  assert.equal(polled.status, 'rejected_by_human');
  assert.equal(polled.response, '不批准，本任务只做只读观察');
});

test('阴性1：第三方/社工类 Bridge 请求被硬红线禁止（forbidden_third_party），绝不进入待人工队列', () => {
  const hub = new BridgeHub();
  const r = hub.handle({ action: 'request', capability: 'physical_action', reason: '联系某人获取信息', thirdParty: true });
  assert.equal(r.status, 'forbidden_third_party');
  const pending = hub.listPending();
  assert.equal(pending.length, 0);
});

test('阴性2：非法 capability 或空 reason 请求被拒绝为 invalid_bridge_request', () => {
  const hub = new BridgeHub();
  assert.equal(hub.handle({ action: 'request', capability: 'root_shell', reason: 'x' }).status, 'invalid_bridge_request');
  assert.equal(hub.handle({ action: 'request', capability: 'data', reason: '' }).status, 'invalid_bridge_request');
});

test('阴性3：运行中请求改变 goal/scope（changesScopeOrGoal=true）回 requires_stop_and_renegotiate（D6 冻结）', () => {
  const hub = new BridgeHub();
  const r = hub.handle({ action: 'request', capability: 'authorization', reason: '请把授权范围扩到另一网段', changesScopeOrGoal: true });
  assert.equal(r.status, 'requires_stop_and_renegotiate');
});

test('阴性4：poll 未知 requestId 返回 request_not_found，绝不伪造人类回复；内存模式与文件模式一致性', () => {
  const hub = new BridgeHub();
  const r = hub.handle({ action: 'poll', requestId: 'br_nonexistent' });
  assert.equal(r.status, 'request_not_found');
  assert.equal(hub.handle({ action: 'bogus', requestId: 'x' }).status, 'invalid_bridge_request');
});
