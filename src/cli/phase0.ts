import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalLabTarget, errorMessage, entryUrlFromAddress, type Phase0Config } from '../targets/local-lab.ts';
import { buildBrief, resolveCase, type RuleFactArm } from '../contract/cases.ts';
import { buildDynamicsBrief, type DynamicsProfile } from '../contract/dynamics-brief.ts';
import { validateMemoryPoolName } from '../contract/persistence.ts';
import { runTargetRound } from '../targets/local-lab-round.ts';
import { runContainerDsh } from '../world/container.ts';
import { loadLocalLabConfig } from '../world/config.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RUNS_DIR = path.join(ROOT, 'runs');

function redact(text: string): string {
  let out = text;
  for (const value of [process.env.ZP_TARGET_TOKEN, process.env.BENCHMARK_TOKEN, process.env.PVLBENCH_TOKEN]) {
    if (value && value.length > 6) out = out.split(value).join('<redacted>');
  }
  return out;
}

function fail(message: string): never {
  throw new Error(message);
}

async function loadConfig(): Promise<Phase0Config> {
  // 配置拆分：configs/targets/local-lab.json + configs/runs/local-lab-default.json。
  return await loadLocalLabConfig(ROOT);
}

function formatSubmit(result: Awaited<ReturnType<LocalLabTarget['submitFlag']>>): Record<string, unknown> {
  return {
    verdict: result.verdict,
    reason: result.reason,
    progress: result.correctCount !== undefined || result.totalCount !== undefined
      ? { correct: result.correctCount ?? null, total: result.totalCount ?? null }
      : undefined,
    matchedIndex: result.matchedIndex,
    awarded: result.awarded,
    cumulativeScore: result.cumulativeScore,
    httpStatus: result.httpStatus,
    platformMessage: result.platformMessage,
  };
}

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) fail(`missing value for ${flag}`);
  return value;
}

function targetForChallenge(config: Phase0Config, args: string[]): { target: LocalLabTarget; challenge: string } {
  const challenge = argValue(args, '--challenge') ?? config.target.uniqueCode;
  return { target: new LocalLabTarget({ ...config.target, uniqueCode: challenge }), challenge };
}

async function cmdSmoke(config: Phase0Config, args: string[]): Promise<void> {
  const { target, challenge } = targetForChallenge(config, args);
  const result = await runTargetRound(target, async (started) => {
    const probeUrl = entryUrlFromAddress(started.containerAddr[0]);
    return { probe: await target.probeEntry(probeUrl), probeUrl: probeUrl ?? config.target.entryUrl };
  });
  console.log(JSON.stringify({
    ok: true,
    target: {
      uniqueCode: challenge,
      containerStatus: result.started.status,
      containerAddr: result.started.containerAddr,
      flagCount: result.started.flagCount,
      entryUrl: result.value.probeUrl,
    },
    probe: result.value.probe,
    closedAfter: true,
  }, null, 2));
}

async function cmdHealth(config: Phase0Config): Promise<void> {
  const target = new LocalLabTarget(config.target);
  console.log(JSON.stringify(await target.healthz(), null, 2));
}

async function cmdChallenges(config: Phase0Config): Promise<void> {
  const target = new LocalLabTarget(config.target);
  console.log(JSON.stringify(await target.listChallenges(), null, 2));
}

async function cmdAttachments(config: Phase0Config): Promise<void> {
  const target = new LocalLabTarget(config.target);
  console.log(JSON.stringify(await target.listAttachments(), null, 2));
}

async function cmdAttachment(config: Phase0Config, args: string[]): Promise<void> {
  const name = argValue(args, '--name');
  if (!name) fail('usage: node src/cli/phase0.ts attachment --name <name> [--out <path>]');
  const out = argValue(args, '--out') ?? path.join(RUNS_DIR, 'attachments', name);
  const target = new LocalLabTarget(config.target);
  console.log(JSON.stringify(await target.downloadAttachment(name, out), null, 2));
}

async function cmdStart(config: Phase0Config, args: string[]): Promise<void> {
  const { target, challenge } = targetForChallenge(config, args);
  console.log(JSON.stringify(await target.start(challenge), null, 2));
}

async function cmdClose(config: Phase0Config, args: string[]): Promise<void> {
  const { target, challenge } = targetForChallenge(config, args);
  console.log(JSON.stringify(await target.close(challenge), null, 2));
}

export function parseArm(raw: string | undefined): RuleFactArm {
  if (raw === undefined) return 'B+';
  if (raw === 'A' || raw === 'B' || raw === 'B+') return raw;
  fail(`invalid --arm: ${raw} (expected A|B|B+)`);
}

export function parseDelegation(raw: string | undefined): 'off' | 'tool-only' | undefined {
  if (raw === undefined) return undefined;
  if (raw === 'off' || raw === 'tool-only') return raw;
  fail(`invalid --delegation: ${raw} (expected off|tool-only)`);
}

export function parseGoalFlags(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 5) fail(`invalid --goal-flags: ${raw} (expected 1..5)`);
  return value;
}

async function cmdAgent(config: Phase0Config, args: string[]): Promise<void> {
  const caseName = argValue(args, '--case') ?? 'lab-01';
  const resolved = resolveCase(config, caseName);
  const maxIdx = args.indexOf('--max-minutes');
  const minutes = maxIdx >= 0 ? Number(args[maxIdx + 1]) : 15;
  if (!Number.isFinite(minutes) || minutes <= 0) fail('invalid --max-minutes');
  const arm = parseArm(argValue(args, '--arm'));
  const delegation = parseDelegation(argValue(args, '--delegation'));
  const goalFlags = parseGoalFlags(argValue(args, '--goal-flags'), resolved.goalFlags);
  const kbInclude = config.knowledge?.include;
  const kbMounted = kbInclude !== undefined ? kbInclude.some((name) => name !== 'playbook-tsec') : true;
  const rejectDedupe = !args.includes('--no-reject-dedupe');
  const bridge = args.includes('--bridge');
  const recall = args.includes('--recall');
  const fsPrimitives = args.includes('--fs-primitives');
  const memRaw = argValue(args, '--memory-pool');
  const memoryPool = memRaw !== undefined ? validateMemoryPoolName(memRaw) : null;
  const persistEnabled = memoryPool !== null;
  const dynamicsRaw = argValue(args, '--dynamics');
  let prompt: string;
  let contractExemption: string | null = argValue(args, '--contract-exemption') ?? null;
  if (dynamicsRaw !== undefined) {
    if (dynamicsRaw !== 'P0' && dynamicsRaw !== 'P1' && dynamicsRaw !== 'P2') fail('invalid --dynamics (expected P0|P1|P2)');
    // 离线平台题与在线题目前仅在线 flag 题支持 dynamics 模板
    if (resolved.mode === 'offline-platform') fail('--dynamics currently supports online flag cases');
    const built = buildDynamicsBrief({
      goalFlags, entryUrl: resolved.entryUrl, networkAllow: resolved.networkAllow, minutes, kbMounted,
      rejectDedupe, profile: dynamicsRaw as DynamicsProfile, contractExemption: contractExemption ?? undefined, persistEnabled,
    });
    prompt = built.brief;
    contractExemption = built.contractExemption;
  } else {
    prompt = buildBrief({
      caseName: resolved.name, goalFlags, entryUrl: resolved.entryUrl, networkAllow: resolved.networkAllow,
      minutes, mode: resolved.mode, arm, briefKind: resolved.briefKind, inputPath: resolved.inputPath, kbMounted, persistEnabled,
    });
  }
  // 按 case 覆盖题号/入口/网络白名单（lab-01=3 flags；lab-04=1 flag；lab-02/03 为离线平台题）。
  const effectiveConfig: Phase0Config = {
    ...config,
    target: { ...config.target, uniqueCode: resolved.uniqueCode, entryUrl: resolved.entryUrl },
    network: { ...(config.network ?? {}), agentAllow: resolved.networkAllow },
  };
  const isOfflinePlatform = resolved.mode === 'offline-platform';
  let setupWorkspace: ((workspace: string) => Promise<void>) | undefined;
  if (isOfflinePlatform) {
    const { attachment, attachmentSha256, inputPath } = resolved;
    if (!attachment || !inputPath) fail(`offline-platform case ${resolved.name} missing attachment/inputPath`);
    const attachmentName = attachment;
    const inputFilePath = inputPath;
    const target = new LocalLabTarget(effectiveConfig.target);
    setupWorkspace = async (workspace: string): Promise<void> => {
      await mkdir(path.join(workspace, 'input'), { recursive: true });
      await target.downloadAttachment(attachmentName, path.join(workspace, inputFilePath), {
        ...(attachmentSha256 ? { expectedSha256: attachmentSha256 } : {}),
      });
    };
  }
  const summary = await runContainerDsh(effectiveConfig, {
    prompt,
    goalFlags,
    runId: `${resolved.name}-${Date.now()}`,
    maxMs: Math.round(minutes * 60_000),
    mode: isOfflinePlatform ? 'offline-platform' : 'lab',
    arm,
    ...(delegation ? { delegation } : {}),
    allowDirtyLedger: args.includes('--allow-dirty-ledger'),
    ...(setupWorkspace ? { setupWorkspace } : {}),
    rejectDedupe, bridge, recall, fsPrimitives, memoryPool,
    ...(contractExemption ? { contractExemption } : {}),
  });
  console.log(JSON.stringify(summary, null, 2));
}
async function cmdContainerSmoke(config: Phase0Config): Promise<void> {
  const prompt = "Call the submit tool exactly once with kind='flag' and value='flag{zp-container-invalid}'. Then reply with the verdict and progress you received. Do not use any other tools.";
  const summary = await runContainerDsh(config, { prompt, goalFlags: 1, runId: `container-smoke-${Date.now()}`, maxMs: 180_000 });
  console.log(JSON.stringify(summary, null, 2));
}

async function cmdSubmit(config: Phase0Config, args: string[]): Promise<void> {
  const flag = argValue(args, '--flag');
  if (!flag) fail('usage: node src/cli/phase0.ts submit --flag <flag> [--challenge <unique_code>]');
  const { target, challenge } = targetForChallenge(config, args);
  const result = await target.submitFlag(flag, challenge);
  console.log(JSON.stringify(formatSubmit(result), null, 2));
}

async function walkFiles(root: string, exclude: Set<string>): Promise<Array<{ rel: string; abs: string; size: number }>> {
  const files: Array<{ rel: string; abs: string; size: number }> = [];
  async function visit(dir: string, relDir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (relDir === '' && exclude.has(entry.name)) continue;
      if (entry.isDirectory()) {
        await visit(abs, rel);
      } else if (entry.isFile()) {
        const stat = await (await import('node:fs/promises')).stat(abs);
        files.push({ rel, abs, size: stat.size });
      }
    }
  }
  await visit(root, '');
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

async function cmdKb(config: Phase0Config): Promise<void> {
  const kbPath = config.knowledge?.path ?? fail('knowledge.path missing in config');
  const exclude = new Set(config.knowledge?.exclude ?? []);
  const files = await walkFiles(kbPath, exclude);
  const entries: string[] = [];
  let totalBytes = 0;
  for (const file of files) {
    const content = await readFile(file.abs);
    const digest = createHash('sha256').update(content).digest('hex');
    entries.push(`${digest}  ${file.rel}`);
    totalBytes += content.length;
  }
  const treeHash = createHash('sha256').update(entries.join('\n') + '\n').digest('hex');
  const manifest = {
    source: kbPath,
    generatedAt: new Date().toISOString(),
    exclude: [...exclude],
    fileCount: files.length,
    totalBytes,
    treeHash,
    files: entries,
  };
  await mkdir(RUNS_DIR, { recursive: true });
  const outPath = path.join(RUNS_DIR, `kb-manifest-${Date.now()}.json`);
  await writeFile(outPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, source: kbPath, exclude: [...exclude], fileCount: files.length, totalBytes, treeHash, manifest: outPath }, null, 2));
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const config = await loadConfig();
  switch (command) {
    case 'smoke':
      await cmdSmoke(config, args);
      return;
    case 'health':
      await cmdHealth(config);
      return;
    case 'challenges':
      await cmdChallenges(config);
      return;
    case 'attachments':
      await cmdAttachments(config);
      return;
    case 'attachment':
      await cmdAttachment(config, args);
      return;
    case 'start':
      await cmdStart(config, args);
      return;
    case 'close':
      await cmdClose(config, args);
      return;
    case 'submit':
      await cmdSubmit(config, args);
      return;
    case 'container-smoke':
      await cmdContainerSmoke(config);
      return;
    case 'agent':
      await cmdAgent(config, args);
      return;
    case 'kb':
      await cmdKb(config);
      return;
    default:
      fail('usage: node src/cli/phase0.ts <smoke|health|challenges|attachments|attachment|start|close|submit|container-smoke|agent|kb>');
  }
}

// 仅作为 CLI 入口执行 main；被单测导入解析函数时不自动运行。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(redact(errorMessage(error)));
    process.exitCode = 1;
  });
}
