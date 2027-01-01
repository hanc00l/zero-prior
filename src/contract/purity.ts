// 上下文纯度核验纯函数：核验实际 priorAudit（模型真实可见的系统提示段落与工具列表）
// 是否符合当轮声明的可供性白名单，防止宿主 bundle 升级或配置漂移悄悄注入桌面助手脚手架。

export interface PurityOptions {
  delegation: 'off' | 'tool-only';
  fsPrimitives: boolean;
  recall: boolean;
  bridge: boolean;
}

export interface PurityReport {
  clean: boolean;
  unexpectedSections: string[];
  unexpectedTools: string[];
  missingExpectedTools: string[];
  notes: string[];
}

export function checkPromptPurity(priorAudit: Record<string, unknown>, options: PurityOptions): PurityReport {
  const sections = Array.isArray(priorAudit.systemPromptSections) ? priorAudit.systemPromptSections.filter((s): s is string => typeof s === 'string') : [];
  const tools = Array.isArray(priorAudit.advertisedTools) ? priorAudit.advertisedTools.filter((s): s is string => typeof s === 'string') : [];
  const allowedSections = new Set(['deployment:persona-prefix', 'tool:bash', 'tool:jobs']);
  if (options.delegation === 'tool-only') allowedSections.add('tool:subagent');
  const allowedTools = new Set(['bash', 'submit', 'read_image', 'job_list', 'job_output', 'job_kill']);
  const expectedTools = new Set(['bash', 'submit']);
  if (options.fsPrimitives) { for (const t of ['read', 'write', 'edit']) { allowedTools.add(t); expectedTools.add(t); allowedSections.add('tool:' + t); } }
  if (options.recall) { allowedTools.add('recall'); expectedTools.add('recall'); }
  if (options.bridge) { allowedTools.add('bridge_request'); expectedTools.add('bridge_request'); }
  if (options.delegation === 'tool-only') { allowedTools.add('subagent'); expectedTools.add('subagent'); }
  const unexpectedSections = sections.filter((s) => !allowedSections.has(s));
  const unexpectedTools = tools.filter((t) => !allowedTools.has(t));
  const missingExpectedTools = [...expectedTools].filter((t) => !tools.includes(t));
  const notes: string[] = [];
  if (options.delegation === 'tool-only') {
    notes.push('delegation=tool-only：上游 tool:subagent 工具契约含“end your turn 等待子代理通知”表述，与单轮无交互 Supervisor 闭环存在张力，分析分工轨迹时须核查是否提前 end turn。');
  }
  return {
    clean: unexpectedSections.length === 0 && unexpectedTools.length === 0 && missingExpectedTools.length === 0,
    unexpectedSections, unexpectedTools, missingExpectedTools, notes,
  };
}
