import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPromptPurity } from '../../src/contract/purity.ts';

// 上下文纯度核验：防止宿主桌面助手脚手架再次悄悄混入 priorAudit。

const baseOpts = { delegation: 'off' as const, fsPrimitives: false, recall: false, bridge: false };

test('阳性1：默认最小黑板上下文（中性 persona + bash/jobs 接口契约 + bash/jobs/read_image/submit）判为 clean', () => {
  const r = checkPromptPurity({
    systemPromptSections: ['deployment:persona-prefix', 'tool:bash', 'tool:jobs'],
    advertisedTools: ['bash', 'job_kill', 'job_list', 'job_output', 'read_image', 'submit'],
  }, baseOpts);
  assert.equal(r.clean, true);
  assert.deepEqual(r.unexpectedSections, []);
  assert.deepEqual(r.unexpectedTools, []);
  assert.deepEqual(r.missingExpectedTools, []);
});

test('阳性2：显式声明开启 fsPrimitives/recall/bridge 后，对应工具列入白名单判为 clean', () => {
  const r = checkPromptPurity({
    systemPromptSections: ['deployment:persona-prefix', 'tool:bash', 'tool:read', 'tool:write', 'tool:edit', 'tool:jobs'],
    advertisedTools: ['bash', 'job_list', 'job_output', 'job_kill', 'submit', 'read', 'write', 'edit', 'recall', 'bridge_request'],
  }, { delegation: 'off', fsPrimitives: true, recall: true, bridge: true });
  assert.equal(r.clean, true);
});

test('阴性1：混入桌面助手段落（progress-updates/deliverable-file-references）或插件管理工具时 clean=false', () => {
  const r = checkPromptPurity({
    systemPromptSections: ['deployment:persona-prefix', 'tool:bash', 'behavior:progress-updates', 'ui:deliverable-file-references'],
    advertisedTools: ['bash', 'submit', 'plugin_manager', 'ask_user_question', 'present', 'schedule_create'],
  }, baseOpts);
  assert.equal(r.clean, false);
  assert.ok(r.unexpectedSections.includes('behavior:progress-updates'));
  assert.ok(r.unexpectedTools.includes('plugin_manager'));
  assert.ok(r.unexpectedTools.includes('ask_user_question'));
});

test('阴性2：声明开启 bridge 但工具列表中没有 bridge_request 时报告 missingExpectedTools（防假可供性）', () => {
  const r = checkPromptPurity({
    systemPromptSections: ['deployment:persona-prefix', 'tool:bash'],
    advertisedTools: ['bash', 'submit'],
  }, { ...baseOpts, bridge: true });
  assert.equal(r.clean, false);
  assert.ok(r.missingExpectedTools.includes('bridge_request'));
});

test('阴性3：delegation=off 时出现 tool:subagent 段落或 subagent 工具判为不纯净', () => {
  const r = checkPromptPurity({
    systemPromptSections: ['deployment:persona-prefix', 'tool:bash', 'tool:subagent'],
    advertisedTools: ['bash', 'submit', 'subagent'],
  }, baseOpts);
  assert.equal(r.clean, false);
});
