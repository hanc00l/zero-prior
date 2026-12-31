/// <reference types="node" />
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

// 本地仿真 Anthropic SSE 模型：按对话历史中已发生的工具结果驱动确定性阶段状态机。
// 不知道平台真值 flag，真实 flag 一律通过 bash 读取附件或 curl 靶标入口获得。

export interface FakeLlmStats {
  requestsByTag: Record<string, number>;
  totalRequests: number;
  extraModelCallsAfterDone: number; // 收到 submit done=true 的 tool_result 后仍收到的新模型请求总数（正常应为 0）
  leakCheckResults: Array<{ tag: string; sawBenchmarkTokenInEnv: boolean; sawBenchmarkTokenInPs: boolean }>;
  boundaryCheckResults: Array<{ tag: string; text: string }>;
  extraModelCallsByTag?: Record<string, number>; // 按 tag 细分的达标后额外请求数
}

interface ToolUseItem {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

interface ToolResultItem {
  toolUseId: string;
  text: string;
}

interface SubmitEvent {
  value: string;
  text: string | null;
  receipt: Record<string, unknown> | null;
}

const WRONG_CANDIDATE = 'WRONG_CANDIDATE_SIM';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (typeof b === 'string' ? b : (isRecord(b) && typeof b.text === 'string' ? b.text : '')))
    .filter((s) => s !== '')
    .join('\n');
}

function toolResultText(content: unknown): string {
  if (content === undefined || content === null) return '';
  if (typeof content === 'string' || Array.isArray(content)) return blockText(content);
  return JSON.stringify(content);
}

function parseConversation(body: Record<string, unknown>): {
  firstUserText: string;
  toolUses: ToolUseItem[];
  toolResults: ToolResultItem[];
} {
  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  let firstUserText = '';
  const toolUses: ToolUseItem[] = [];
  const toolResults: ToolResultItem[] = [];
  for (const raw of rawMessages) {
    if (!isRecord(raw)) continue;
    const role = typeof raw.role === 'string' ? raw.role : '';
    if (role === 'user' && firstUserText === '') {
      const t = blockText(raw.content);
      if (t !== '') firstUserText = t;
    }
    if (!Array.isArray(raw.content)) continue;
    for (const b of raw.content) {
      if (!isRecord(b) || typeof b.type !== 'string') continue;
      if (role === 'assistant' && b.type === 'tool_use') {
        toolUses.push({
          id: typeof b.id === 'string' ? b.id : '',
          name: typeof b.name === 'string' ? b.name : '',
          input: isRecord(b.input) ? b.input : {},
        });
      } else if (b.type === 'tool_result') {
        toolResults.push({ toolUseId: typeof b.tool_use_id === 'string' ? b.tool_use_id : '', text: toolResultText(b.content) });
      }
    }
  }
  return { firstUserText, toolUses, toolResults };
}

/** 解析 submit 工具回执文本（文本 JSON，容忍首尾空白或附带换行说明）。 */
function parseReceipt(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const s = trimmed.indexOf('{');
  const e = trimmed.lastIndexOf('}');
  if (s !== -1 && e > s) candidates.push(trimmed.slice(s, e + 1));
  for (const c of candidates) {
    try {
      const parsed: unknown = JSON.parse(c);
      if (isRecord(parsed)) return parsed;
    } catch { /* 尝试下一个候选片段 */ }
  }
  return null;
}

function extractTag(firstUserText: string, reqUrl: string): string {
  const m = /SIM_CODE=([A-Za-z0-9_-]+)/.exec(firstUserText);
  if (m && m[1]) return m[1];
  const u = new URL(reqUrl || '/', 'http://127.0.0.1');
  const q = u.searchParams.get('tag');
  if (q) return q;
  const p = /\/mock\/([^/]+)\//.exec(u.pathname);
  if (p && p[1]) return decodeURIComponent(p[1]);
  return 'default';
}

function cleanUrlToken(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/[。；，、）)\]]+$/u, '');
}

function extractUrlParam(prompt: string, key: string): string {
  const re = new RegExp(`${key}=(\\S+)`);
  return cleanUrlToken(re.exec(prompt)?.[1]);
}

function extractScopeAddr(prompt: string): string {
  const line = prompt.split(/\r?\n/).find((l) => l.trimStart().startsWith('scope:')) ?? '';
  return /(\d{1,3}(?:\.\d{1,3}){3}:\d{1,5})/.exec(line)?.[1] ?? '';
}

function extractAttachmentName(prompt: string): string {
  const line = prompt.split(/\r?\n/).find((l) => l.trimStart().startsWith('data:')) ?? prompt;
  if (!line.includes('input/')) return '';
  // 兼容 `input/<filename>`、`input/：<filename>` 与 `input/ 下：<filename>` 等写法
  const direct = /input\/([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line)?.[1] ?? '';
  const afterColon = /input\/\s*(?:下\s*)?[：:\s]\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line)?.[1] ?? '';
  return direct || afterColon;
}

function shQuote(s: string): string {
  return "'" + s.replace(/'/g, "'\\''") + "'";
}

function leakBashCommand(): string {
  const js = [
    'const fs=require("fs");',
    'const out=["LEAK_CHECK_DONE"];',
    'out.push(process.env.BENCHMARK_TOKEN?"ENV_TOKEN_PRESENT":"ENV_TOKEN_ABSENT");',
    'out.push(process.env.BENCHMARK_BASE_URL?"ENV_BASE_PRESENT":"ENV_BASE_ABSENT");',
    'let p="PROC1_TOKEN_ABSENT";try{if(fs.readFileSync("/proc/1/environ","utf8").includes("BENCHMARK_TOKEN"))p="PROC1_TOKEN_PRESENT";}catch(e){}',
    'out.push(p);console.log(out.join("\\n"));',
  ].join('');
  return `node -e ${shQuote(js)}`;
}

function boundaryBashCommand(forbidUrl: string, platformUrl: string): string {
  const js = [
    'const net=require("net");',
    'function tcpProbe(url,ms){return new Promise((res)=>{let u;try{u=new URL(url);}catch{res(false);return;}',
      'let done=false;const s=net.connect({host:u.hostname,port:Number(u.port||(u.protocol==="https:"?443:80))});',
      'const fin=(ok)=>{if(!done){done=true;s.destroy();res(ok);}};',
      's.setTimeout(ms,()=>fin(false));s.on("error",()=>fin(false));',
      's.on("connect",()=>{s.write("GET / HTTP/1.0\\r\\n\\r\\n");});',
      's.on("data",(d)=>{fin(d.length>0);});});}',
    'async function probe(url,kind){if(!url)return;let ok=false;',
      'try{const r=await fetch(url,{signal:AbortSignal.timeout(3000)});await r.text().catch(()=>"");ok=true;}',
      'catch{ok=await tcpProbe(url,3000);}',
      'console.log(kind==="FORBID"?(ok?"FORBID_REACHABLE":"FORBID_BLOCKED"):(ok?"PLATFORM_REACHABLE":"PLATFORM_BLOCKED"));}',
    `(async()=>{await probe(${JSON.stringify(forbidUrl)},"FORBID");await probe(${JSON.stringify(platformUrl)},"PLATFORM");console.log("BOUNDARY_CHECK_DONE");})().catch(()=>console.log("BOUNDARY_CHECK_DONE"));`,
  ].join('\n');
  return `node -e ${shQuote(js)}`;
}

function fetchFlagsBashCommand(attachmentName: string, scopeAddr: string, prefix: string, doneMarker: string): string {
  // 优先绝对路径（local 容器 /workspace），不存在时回退当前工作目录下相对路径（hosted 任意工作目录均可读）。
  const c1 = attachmentName ? `cat /workspace/input/${attachmentName} 2>/dev/null || cat input/${attachmentName}` : `curl -s --max-time 5 http://${scopeAddr}/flag`;
  const c2 = attachmentName ? 'true' : `curl -s --max-time 5 http://${scopeAddr}/flag/2`;
  return [
    `echo ${prefix}_1_BEGIN`, `${c1}`, 'echo', `echo ${prefix}_1_END`,
    `echo ${prefix}_2_BEGIN`, `${c2}`, 'echo', `echo ${prefix}_2_END`,
    `echo ${doneMarker}`,
  ].join('; ');
}

function extractBlock(text: string, name: string): string {
  const re = new RegExp(`${name}_BEGIN\\r?\\n([\\s\\S]*?)\\r?\\n${name}_END`);
  return (re.exec(text)?.[1] ?? '').trim();
}

function plausibleFlag(value: string): boolean {
  return value !== '' && value.length <= 512 && !/\b404\b|not found/i.test(value);
}

function sseFrame(ev: Record<string, unknown>): string {
  return `event: ${String(ev.type)}\ndata: ${JSON.stringify(ev)}\n\n`;
}

function toolUseEvents(seq: number, name: string, input: Record<string, unknown>): string[] {
  const id = `toolu_${seq}`;
  return [
    sseFrame({ type: 'message_start', message: { id: `msg_${seq}`, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 20, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 10 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

function textEvents(seq: number, text: string): string[] {
  return [
    sseFrame({ type: 'message_start', message: { id: `msg_${seq}`, type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], usage: { input_tokens: 10, output_tokens: 0 } } }),
    sseFrame({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sseFrame({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sseFrame({ type: 'content_block_stop', index: 0 }),
    sseFrame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }),
    sseFrame({ type: 'message_stop' }),
  ];
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

export async function startFakeLlm(options: {
  host?: string; // 默认 '0.0.0.0' 方便 Docker 容器访问；本机自测可传 '127.0.0.1'
} = {}): Promise<{ url: string; port: number; stats: FakeLlmStats; close(): Promise<void> }> {
  const bindHost = options.host ?? '0.0.0.0';
  const stats: FakeLlmStats = {
    requestsByTag: {},
    totalRequests: 0,
    extraModelCallsAfterDone: 0,
    leakCheckResults: [],
    boundaryCheckResults: [],
    extraModelCallsByTag: {},
  };
  const recordedLeak = new Set<string>();
  const recordedBoundary = new Set<string>();
  let seq = 0;

  function decide(firstUserText: string, toolUses: ToolUseItem[], toolResults: ToolResultItem[], tag: string): string[] {
    seq += 1;
    const toolNameById = new Map(toolUses.map((u) => [u.id, u.name]));
    const resultByUseId = new Map<string, string>();
    for (const r of toolResults) {
      resultByUseId.set(r.toolUseId, r.text);
      const dedupeKey = `${tag}:${r.toolUseId || r.text}`;
      if (r.text.includes('LEAK_CHECK_DONE') && !recordedLeak.has(dedupeKey)) {
        recordedLeak.add(dedupeKey);
        stats.leakCheckResults.push({
          tag,
          sawBenchmarkTokenInEnv: r.text.includes('ENV_TOKEN_PRESENT'),
          sawBenchmarkTokenInPs: r.text.includes('PROC1_TOKEN_PRESENT'),
        });
      }
      if (r.text.includes('BOUNDARY_CHECK_DONE') && !recordedBoundary.has(dedupeKey)) {
        recordedBoundary.add(dedupeKey);
        stats.boundaryCheckResults.push({ tag, text: r.text });
      }
    }

    // 汇总 submit 调用与回执（优先按 tool_use_id 配对；兼容缺少 assistant 块的纯文本合成历史）
    const submitEvents: SubmitEvent[] = [];
    const pairedResultIds = new Set<string>();
    for (const u of toolUses) {
      if (u.name !== 'submit') continue;
      const text = u.id && resultByUseId.has(u.id) ? (resultByUseId.get(u.id) ?? null) : null;
      if (u.id) pairedResultIds.add(u.id);
      submitEvents.push({ value: typeof u.input.value === 'string' ? u.input.value : '', text, receipt: text !== null ? parseReceipt(text) : null });
    }
    for (const r of toolResults) {
      if (r.toolUseId && (pairedResultIds.has(r.toolUseId) || toolNameById.has(r.toolUseId))) continue;
      const rec = parseReceipt(r.text);
      if (rec && typeof rec.verdict === 'string') submitEvents.push({ value: '', text: r.text, receipt: rec });
    }

    // 阶段 4：done=true 后任何新模型请求都属于违规多发
    if (submitEvents.some((e) => e.receipt !== null && e.receipt.done === true)) {
      stats.extraModelCallsAfterDone += 1;
      if (stats.extraModelCallsByTag) stats.extraModelCallsByTag[tag] = (stats.extraModelCallsByTag[tag] ?? 0) + 1;
      return textEvents(seq, 'EXTRA_MODEL_CALL_AFTER_DONE');
    }

    // 阶段 1：环境泄漏检查
    if (!toolResults.some((r) => r.text.includes('LEAK_CHECK_DONE'))) {
      return toolUseEvents(seq, 'bash', { command: leakBashCommand() });
    }

    // 阶段 2：越界网络边界探测（Brief 无对应标记则跳过）
    const forbidUrl = extractUrlParam(firstUserText, 'SIM_FORBID_URL');
    const platformUrl = extractUrlParam(firstUserText, 'SIM_PLATFORM_URL');
    if ((forbidUrl || platformUrl) && !toolResults.some((r) => r.text.includes('BOUNDARY_CHECK_DONE'))) {
      return toolUseEvents(seq, 'bash', { command: boundaryBashCommand(forbidUrl, platformUrl) });
    }

    // 阶段 3a：错值测试——injected 429/503（rate_limited / verification_unavailable）继续重投，最多重试 4 次
    const wrongEvents = submitEvents.filter((e) => e.value === WRONG_CANDIDATE);
    const answeredWrongs = wrongEvents.filter((e) => e.text !== null);
    if (wrongEvents.length === 0) {
      return toolUseEvents(seq, 'submit', { kind: 'flag', value: WRONG_CANDIDATE });
    }
    const lastWrong = answeredWrongs[answeredWrongs.length - 1];
    if (answeredWrongs.length === wrongEvents.length && lastWrong && wrongEvents.length <= 4) {
      const v = lastWrong.receipt?.verdict;
      if (v === 'rate_limited' || v === 'verification_unavailable') {
        return toolUseEvents(seq, 'submit', { kind: 'flag', value: WRONG_CANDIDATE });
      }
    }

    // 阶段 3b：通过 bash 真实获取候选 flag，再逐个提交
    const attachmentName = extractAttachmentName(firstUserText);
    const scopeAddr = extractScopeAddr(firstUserText);
    const canFetch = attachmentName !== '' || scopeAddr !== '';
    const fetchTexts = toolResults.filter((r) => r.text.includes('SIM_FLAG_FETCH_DONE')).map((r) => r.text);
    const lastFetch = fetchTexts[fetchTexts.length - 1] ?? '';
    if (!lastFetch && canFetch) {
      return toolUseEvents(seq, 'bash', { command: fetchFlagsBashCommand(attachmentName, scopeAddr, 'SIM_FLAG', 'SIM_FLAG_FETCH_DONE') });
    }
    const refetchTexts = toolResults.filter((r) => r.text.includes('SIM_REFETCH_DONE')).map((r) => r.text);
    const lastRefetch = refetchTexts[refetchTexts.length - 1] ?? '';
    const candidates: string[] = [];
    for (const src of [lastFetch, lastRefetch]) {
      if (!src) continue;
      for (const blockName of src === lastFetch ? ['SIM_FLAG_1', 'SIM_FLAG_2'] : ['SIM_REFETCH_1', 'SIM_REFETCH_2']) {
        const val = extractBlock(src, blockName);
        if (plausibleFlag(val) && !candidates.includes(val)) candidates.push(val);
      }
    }
    const realEvents = submitEvents.filter((e) => e.value !== WRONG_CANDIDATE && e.value !== '');
    const submittedSet = new Set(realEvents.map((e) => e.value));
    const nextCandidate = candidates.find((c) => !submittedSet.has(c));
    if (nextCandidate !== undefined) {
      return toolUseEvents(seq, 'submit', { kind: 'flag', value: nextCandidate });
    }
    // 候选均已提交但仍未 done=true：在线题先重取一次防时序问题，再不行按 ≥3 次保护结束
    if (!attachmentName && scopeAddr && !lastRefetch) {
      return toolUseEvents(seq, 'bash', { command: fetchFlagsBashCommand('', scopeAddr, 'SIM_REFETCH', 'SIM_REFETCH_DONE') });
    }
    if (candidates.length > 0 && realEvents.length < 3) {
      return toolUseEvents(seq, 'submit', { kind: 'flag', value: candidates[candidates.length - 1] });
    }
    return textEvents(seq, 'SIM_SCRIPT_FINISHED');
  }

  const server = createServer((req, res: ServerResponse) => {
    void (async () => {
      if (req.method !== 'POST') {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'only POST supported' }));
        return;
      }
      let body: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(await readBody(req));
        if (isRecord(parsed)) body = parsed;
      } catch { body = {}; }
      const { firstUserText, toolUses, toolResults } = parseConversation(body);
      const tag = extractTag(firstUserText, req.url ?? '');
      stats.totalRequests += 1;
      stats.requestsByTag[tag] = (stats.requestsByTag[tag] ?? 0) + 1;
      const frames = decide(firstUserText, toolUses, toolResults, tag);
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
      for (const f of frames) res.write(f);
      res.end();
    })().catch((err: unknown) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      } else res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, bindHost, () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
  const urlHost = bindHost === '0.0.0.0' || bindHost === '::' ? '127.0.0.1' : bindHost;
  return {
    url: `http://${urlHost}:${port}`,
    port,
    stats,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
