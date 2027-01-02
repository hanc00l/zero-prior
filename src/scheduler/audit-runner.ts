// tsec run 审计 IO 层：读取 run 目录、解压 zstd 会话轨迹、扫描元数据泄漏并调用纯函数汇总。
// 脱敏红线：token/key/flag 原值只留在内存比对，绝不出现在返回的 report 或 serialized 中。

import { readFile, readdir, stat } from 'node:fs/promises';
import { zstdDecompressSync } from 'node:zlib';
import path from 'node:path';
import { buildAuditReport, collectAcceptedValues } from './audit.ts';
import type { AuditAttemptSource, AuditRunResult, MetadataFinding, MetadataFindingKind } from './audit-types.ts';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** 序列化并做最后兜底检查：一旦输出含任一 forbidden 原值立即抛错，绝不放行。 */
export function serializeAuditReport(report: unknown, forbiddenValues: readonly string[] = []): string {
  const text = JSON.stringify(report, null, 2) + '\n';
  for (const raw of forbiddenValues) {
    if (raw && raw.length >= 4 && text.includes(raw)) {
      throw new Error('audit redaction check failed: sensitive value detected in serialized report');
    }
  }
  return text;
}

async function existsFile(p: string): Promise<boolean> {
  try { return (await stat(p)).isFile(); } catch { return false; }
}

async function readRawSafe(p: string): Promise<string | null> {
  try { return await readFile(p, 'utf8'); } catch { return null; }
}

function parseJsonOrNull(text: string | null): Record<string, unknown> | null {
  if (text === null || !text.trim()) return null;
  try { const v = JSON.parse(text) as unknown; return isRecord(v) ? v : null; } catch { return null; }
}

function countSubstr(text: string, needle: string): number {
  if (!needle) return 0;
  let count = 0; let idx = 0;
  while ((idx = text.indexOf(needle, idx)) !== -1) { count += 1; idx += needle.length; }
  return count;
}

function scanMetadataText(
  relFile: string,
  text: string,
  sensitiveValues: readonly string[],
  acceptedFlags: readonly string[],
): MetadataFinding[] {
  const out: MetadataFinding[] = [];
  const push = (kind: MetadataFindingKind, count: number) => { if (count > 0) out.push({ file: relFile, kind, count }); };
  let svHits = 0;
  for (const s of sensitiveValues) if (s && s.length >= 6) svHits += countSubstr(text, s);
  push('sensitive_value', svHits);
  push('token_pattern', (text.match(/Bearer\s+[A-Za-z0-9._-]{20,}|gho_[A-Za-z0-9]{20,}/g) ?? []).length);
  push('key_pattern', (text.match(/\bsk-[A-Za-z0-9]{20,}\b/g) ?? []).length);
  let flagHits = 0;
  for (const f of acceptedFlags) if (f.length >= 8) flagHits += countSubstr(text, f);
  push('flag_value', flagHits);
  return out;
}

async function collectSessionFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await collectSessionFiles(p)));
    else if (e.isFile() && (e.name.endsWith('.jsonl.zstd') || e.name.endsWith('.jsonl'))) out.push(p);
  }
  return out.sort();
}

function readTraceEventsFromText(text: string): { events: unknown[]; parseErrors: number } {
  const events: unknown[] = [];
  let parseErrors = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line) as unknown); } catch { parseErrors += 1; }
  }
  return { events, parseErrors };
}

async function loadAttemptTrace(attemptDir: string): Promise<{ events: unknown[]; parseErrors: number }> {
  const files = await collectSessionFiles(path.join(attemptDir, 'dsh-home', 'sessions'));
  const events: unknown[] = [];
  let parseErrors = 0;
  for (const f of files) {
    try {
      const buf = await readFile(f);
      const text = f.endsWith('.zstd') ? zstdDecompressSync(buf).toString('utf8') : buf.toString('utf8');
      const parsed = readTraceEventsFromText(text);
      events.push(...parsed.events);
      parseErrors += parsed.parseErrors;
    } catch {
      // 损坏/无法解压的轨迹文件记解析错误，绝不静默忽略后冒充通过。
      parseErrors += 1;
    }
  }
  return { events, parseErrors };
}

async function loadEventTimes(runDir: string): Promise<Map<string, { startIso?: string; endIso?: string }>> {
  const map = new Map<string, { startIso?: string; endIso?: string }>();
  const text = await readRawSafe(path.join(runDir, 'scheduler-events.jsonl'));
  if (!text) return map;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line) as unknown;
      if (!isRecord(ev)) continue;
      const code = typeof ev.uniqueCode === 'string' ? ev.uniqueCode : '';
      const att = typeof ev.attempt === 'number' ? ev.attempt : 0;
      const at = typeof ev.at === 'string' ? ev.at : '';
      if (!code || !at) continue;
      const key = code + '#' + att;
      const cur = map.get(key) ?? {};
      if (ev.type === 'attempt_start') cur.startIso = at;
      if (ev.type === 'attempt_end') cur.endIso = at;
      map.set(key, cur);
    } catch { /* 跳过非 JSON 行 */ }
  }
  return map;
}

async function listAttemptDirs(runDir: string): Promise<Array<{ uniqueCode: string; attempt: number; dir: string }>> {
  const out: Array<{ uniqueCode: string; attempt: number; dir: string }> = [];
  let top;
  try { top = await readdir(runDir, { withFileTypes: true }); } catch { return out; }
  for (const e of top) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const sub = await readdir(path.join(runDir, e.name), { withFileTypes: true }).catch(() => []);
    for (const s of sub) {
      if (!s.isDirectory() || !/^attempt-\d+$/.test(s.name)) continue;
      const n = Number(s.name.slice('attempt-'.length));
      out.push({ uniqueCode: e.name, attempt: n, dir: path.join(runDir, e.name, s.name) });
    }
  }
  return out.sort((a, b) => a.uniqueCode.localeCompare(b.uniqueCode) || a.attempt - b.attempt);
}

export async function auditRunDirectory(
  runDir: string,
  options: { sensitiveValues?: string[] } = {},
): Promise<AuditRunResult> {
  const root = path.resolve(runDir);
  if (!(await stat(root)).isDirectory()) throw new Error('run directory not found: ' + root);
  const sensitiveValues = (options.sensitiveValues ?? []).filter((s) => typeof s === 'string' && s.length > 0);
  const runSummary = parseJsonOrNull(await readRawSafe(path.join(root, 'summary.json')));
  const times = await loadEventTimes(root);
  const attemptDirs = await listAttemptDirs(root);

  const sources: AuditAttemptSource[] = [];
  const attemptRawFiles: Array<{ uniqueCode: string; attempt: number; files: Array<[string, string]> }> = [];
  for (const item of attemptDirs) {
    const asRaw = await readRawSafe(path.join(item.dir, 'attempt-summary.json'));
    const manRaw = await readRawSafe(path.join(item.dir, 'run-manifest.json'));
    const metRaw = await readRawSafe(path.join(item.dir, 'metrics.json'));
    const cfgRaw = await readRawSafe(path.join(item.dir, 'run-config.json'));
    const manifest = parseJsonOrNull(manRaw);
    let attemptSummary = parseJsonOrNull(asRaw);
    if (!attemptSummary && manifest && isRecord(manifest.tsec)) {
      // 运行中途退出未写 attempt-summary 时，用 manifest.tsec 兜底并注明。
      const t = manifest.tsec;
      attemptSummary = {
        uniqueCode: item.uniqueCode, attempt: item.attempt, status: 'incomplete_no_summary', goalReached: false,
        initialCorrect: t.initialCorrect, finalCorrect: t.finalCorrect, totalFlagCount: t.totalFlagCount,
        closeOk: false, leakedEnv: true, promptPurityClean: manifest.promptPurity,
      };
    }
    const trace = await loadAttemptTrace(item.dir);
    const tKey = item.uniqueCode + '#' + item.attempt;
    const tPair = times.get(tKey) ?? {};
    sources.push({
      uniqueCode: item.uniqueCode, attempt: item.attempt,
      attemptSummary, manifest, metrics: parseJsonOrNull(metRaw),
      traceEvents: trace.events, traceParseErrors: trace.parseErrors,
      startIso: tPair.startIso ?? null, endIso: tPair.endIso ?? null,
    });
    const files: Array<[string, string]> = [];
    if (asRaw !== null) files.push(['attempt-summary.json', asRaw]);
    if (manRaw !== null) files.push(['run-manifest.json', manRaw]);
    if (metRaw !== null) files.push(['metrics.json', metRaw]);
    if (cfgRaw !== null) files.push(['run-config.json', cfgRaw]);
    attemptRawFiles.push({ uniqueCode: item.uniqueCode, attempt: item.attempt, files });
  }

  // 先在内存中收集平台已确认 flag 原值用于扫描元数据泄漏（不写入输出）。
  const acceptedFlags = collectAcceptedValues(sources);
  for (const bundle of attemptRawFiles) {
    const src = sources.find((s) => s.uniqueCode === bundle.uniqueCode && s.attempt === bundle.attempt);
    if (!src) continue;
    const findings: MetadataFinding[] = [];
    for (const [name, text] of bundle.files) findings.push(...scanMetadataText(name, text, sensitiveValues, acceptedFlags));
    src.metadataFindings = findings;
  }

  const extraMetadataFindings: MetadataFinding[] = [];
  for (const topName of ['summary.json', 'run-config.json', 'scheduler-events.jsonl']) {
    const text = await readRawSafe(path.join(root, topName));
    if (text !== null) extraMetadataFindings.push(...scanMetadataText(topName, text, sensitiveValues, acceptedFlags));
  }

  const report = buildAuditReport(sources, runSummary, { extraMetadataFindings, sensitiveValues });
  const serialized = serializeAuditReport(report, [...sensitiveValues, ...acceptedFlags]);
  return { report, serialized };
}
