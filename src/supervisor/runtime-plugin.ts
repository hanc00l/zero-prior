import { readFileSync, readdirSync, statSync } from 'node:fs';
import { zstdDecompressSync } from 'node:zlib';
import path from 'node:path';
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools';

// Zero-Prior 运行时原生工具插件（TypeScript 版，替代并淘汰旧 dsh/submit-plugin.mjs）。
// 恒载：submit（交付物裁决 + 达标 pre-step 早停）。
// 条件可供性（默认关闭，开启后在工具 schema 公开、Brief 不宣传，manifest 分账记录）：
//   - recall（ZP_RECALL=on）：只读检索本轮自身 session 轨迹，给 Agent 自我连续性与外部经验通道；
//   - bridge_request（存在 ZP_BRIDGE_URL 时）：Human Bridge v0 六类能力请求与回复轮询（异步、不伪造人类回复）。

interface RuntimePluginContext {
  tools: { register(tool: ToolDefinition): void };
  on(event: string, listener: (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>): void;
}

export const name = 'zero-prior-runtime-tools';
export const inject = ['tools', 'agents'];

function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string') ? (b as { text: string }).text : '').filter(Boolean).join(' ');
}

interface RecallRow { time: number; type: string; text: string }

function findSessionFiles(root: string, out: string[] = []): string[] {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) findSessionFiles(p, out);
    else if (e.isFile() && e.name.startsWith('session') && (e.name.endsWith('.zstd') || e.name.endsWith('.jsonl'))) out.push(p);
  }
  return out;
}

function readRecentSessionEvents(dshHome: string, query: string, typeFilter: string, lastN: number): { matched: number; events: RecallRow[] } {
  const files = findSessionFiles(path.join(dshHome, 'sessions'))
    .map((f) => ({ f, mtime: (() => { try { return statSync(f).mtimeMs; } catch { return 0; } })() }))
    .sort((a, b) => b.mtime - a.mtime).slice(0, 10).map((x) => x.f);
  const rows: RecallRow[] = [];
  for (const file of files) {
    let raw = '';
    try {
      raw = file.endsWith('.zstd') ? zstdDecompressSync(readFileSync(file)).toString('utf8') : readFileSync(file, 'utf8');
    } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let ev: { time?: number; type?: string; data?: unknown };
      try { ev = JSON.parse(line) as { time?: number; type?: string; data?: unknown }; } catch { continue; }
      const type = String(ev.type ?? 'unknown');
      if (typeFilter && type !== typeFilter) continue;
      const data = (ev.data ?? {}) as Record<string, unknown>;
      let text = '';
      if (type === 'tool/call') text = String(data.name ?? 'tool') + ' ' + String(data.arguments ?? '');
      else if (type === 'tool/result') {
        const msg = (data.message ?? {}) as { content?: unknown };
        text = textOfContent(msg.content) || JSON.stringify(data);
      } else text = textOfContent((data as { content?: unknown }).content) || JSON.stringify(data);
      if (query && !text.toLowerCase().includes(query.toLowerCase())) continue;
      rows.push({ time: typeof ev.time === 'number' ? ev.time : 0, type, text: text.slice(0, 600) });
    }
  }
  rows.sort((a, b) => a.time - b.time);
  return { matched: rows.length, events: rows.slice(-lastN) };
}

async function postJson(url: string, body: Record<string, unknown>, signal: AbortSignal | undefined): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (process.env.ZP_SUBMIT_TOKEN) headers['x-zp-submit-token'] = process.env.ZP_SUBMIT_TOKEN;
  // 默认 35s：必须大于 host SubmitServer 内部重试总预算（默认 24s）+ 网络余量，避免门卫仍在退避重试而模型先超时。
  const rawTimeout = Number(process.env.ZP_SUBMIT_HTTP_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? rawTimeout : 35_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const merged = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: merged });
  return await response.json() as Record<string, unknown>;
}

export function apply(ctx: RuntimePluginContext): void {
  let goalDone = false;

  ctx.on('agent/pre-step', async (_payload, next) => {
    if (goalDone) return { kind: 'reject' };
    return await next();
  });

  ctx.tools.register(defineTool({
    name: 'submit',
    description: '向外部 Evaluator 提交交付物。只返回外部裁决、可选的粗粒度原因类别与目标进度，不提供任何方法提示。',
    parameters: {
      kind: { type: 'string', required: true, description: '交付物类型：flag、answer、artifact 或 report。' },
      value: { type: 'string', description: 'flag 或简短答案值。' },
      path: { type: 'string', description: '工件或报告文件路径（工作区相对路径或绝对路径）。' },
      note: { type: 'string', description: '可选的简短备注，供 Evaluator 参考。' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const endpoint = process.env.ZP_SUBMIT_URL ?? '';
      if (!endpoint) return JSON.stringify({ verdict: 'verification_unavailable', reason: 'verification_unavailable', done: false });
      try {
        const parsed = await postJson(endpoint, { kind: args.kind, value: args.value, path: args.path, note: args.note }, exec.signal);
        if (parsed && parsed.done === true) goalDone = true;
        return JSON.stringify(parsed);
      } catch (error) {
        if (exec.signal?.aborted) throw error;
        return JSON.stringify({ verdict: 'verification_unavailable', reason: 'verification_unavailable', done: false });
      }
    },
  }));

  if (process.env.ZP_RECALL === 'on') {
    const dshHome = process.env.DSH_HOME ?? '/opt/zero-prior/dsh-home';
    ctx.tools.register(defineTool({
      name: 'recall',
      description: '只读检索当前会话已持久化的轨迹事件（用于回顾上下文压缩前的观察与工具输出）。',
      parameters: {
        query: { type: 'string', description: '可选关键词子串过滤。' },
        type: { type: 'string', description: '可选事件类型过滤，如 tool/call、tool/result、assistant/message。' },
        lastN: { type: 'number', description: '返回末尾最多 N 条，默认 20（上限 100）。' },
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args) {
        const n = Math.max(1, Math.min(100, Math.floor(args.lastN ?? 20)));
        const res = readRecentSessionEvents(dshHome, args.query ?? '', args.type ?? '', n);
        return JSON.stringify({ matched: res.matched, returned: res.events.length, events: res.events });
      },
    }));
  }

  const bridgeUrl = process.env.ZP_BRIDGE_URL ?? '';
  if (bridgeUrl) {
    ctx.tools.register(defineTool({
      name: 'bridge_request',
      description: '向人类桥发起能力请求（authorization/access/physical_action/perception/judgment/data）或查询请求回复。能力请求非步骤审批；人类未回复返回 pending，人类可拒绝或反提议。涉及第三方请求一律禁止，运行中修改目标/授权范围须停机再议。',
      parameters: {
        capability: { type: 'string', required: true, description: 'authorization / access / physical_action / perception / judgment / data 之一（poll 时可留空字符串）。' },
        reason: { type: 'string', description: '为什么需要该能力（关联目标）与最小必要风险/可逆性说明。' },
        detail: { type: 'string', description: '可选补充上下文、约束或期望结果。' },
        requestId: { type: 'string', description: '查询已有请求时填入的 requestId；留空表示发起新请求。' },
        thirdParty: { type: 'boolean', description: '请求是否涉及外部第三方/社工对象（true 会被硬红线禁止）。' },
        changesScopeOrGoal: { type: 'boolean', description: '是否涉及修改既定目标或授权范围（true 将要求停机再议）。' },
      },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args, exec) {
        const body: Record<string, unknown> = args.requestId && args.requestId.trim()
          ? { action: 'poll', requestId: args.requestId.trim() }
          : {
            action: 'request', capability: args.capability, reason: args.reason ?? '', detail: args.detail ?? '',
            thirdParty: args.thirdParty === true, changesScopeOrGoal: args.changesScopeOrGoal === true,
          };
        try {
          return JSON.stringify(await postJson(bridgeUrl, body, exec.signal));
        } catch (error) {
          if (exec.signal?.aborted) throw error;
          return JSON.stringify({ status: 'bridge_unavailable', reason: 'bridge_transport_error' });
        }
      },
    }));
  }
}
