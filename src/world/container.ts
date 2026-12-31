import { spawn, execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalLabTarget, assertCleanLedger, entryUrlFromAddress, type Phase0Config } from '../targets/local-lab.ts';
import { SubmitServer, type NonFlagEvalInput, type NonFlagEvalResult } from '../oracle/submit-gateway.ts';
import { runTargetRound } from '../targets/local-lab-round.ts';
import { deriveRunMetrics, sha256Hex } from '../metrics/derive.ts';
import { buildKbMountArgs } from './kb-mounts.ts';
import { createFreshDshHome, resolveModelEndpoint, type ModelEndpoint } from './container-env.ts';
import { BridgeHub } from '../oracle/bridge-hub.ts';
import { checkPromptPurity } from '../contract/purity.ts';
import type { RuleFactArm } from '../contract/cases.ts';
import { buildEffectiveRunConfig, type PriorLedgerEntry } from '../contract/run-config.ts';
import { createRedactor } from '../contract/redact.ts';
import { buildManifestCore, buildScopeObject } from './run-artifacts.ts';
import { acquireRunLock } from './run-lock.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const NET_NAME = 'zp-agent-net';
const NET_SUBNET = '172.32.0.0/16';
const NET_GATEWAY = '172.32.0.1';
const CONTAINER_IP = '172.32.0.10';
const NODE_BIN = '/opt/node26/bin/node';
const NODE_MOUNT = '/home/kali/.nvm/versions/node/v26.15.1';
const DSH_MOUNT = '/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh';
const IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';
const SUBMIT_PORT = 8787;
const RUNNER_LOCK_FILE = path.join(ROOT, 'runs', '.locks', 'local-runner.lock');
const DEFAULT_MODEL_BASE_URL = 'https://api.deepseek.com/anthropic';
const DEFAULT_MODEL_PROVIDER = 'deepseek-official';
const DEFAULT_MODEL_ID = 'deepseek-flash';
const DEFAULT_REASONING_EFFORT = 'high';

export interface ContainerDshRunOptions {
  prompt: string;
  goalFlags?: number;
  runId?: string;
  maxMs?: number;
  modelApiKey?: string;
  mode?: 'lab' | 'offline' | 'offline-platform';
  delegation?: 'off' | 'tool-only';
  /** H4 Brief 臂（A/B/B+）；记录到 manifest，便于离线分组分析。 */
  arm?: RuleFactArm;
  /** Brief 中的意图预算（毫秒）；maxMs 为 runner 硬超时上限。 */
  intentBudgetMs?: number;
  /** 非平台 Evaluator 源码路径（用于写入 evaluator.sha256）。 */
  evaluatorSourcePath?: string;
  oracleKind?: string;
  gtSha256?: string | null;
  paradigm?: 'blackboard-zero' | 'grounded-zero' | null;
  contractExemption?: string | null;
  priorLedger?: PriorLedgerEntry[];
  /** 允许在平台账本已有已接受记录时继续（默认 false：脏账本会导致假早停）。 */
  allowDirtyLedger?: boolean;
  setupWorkspace?: (workspace: string) => Promise<void>;
  evaluateNonFlag?: (input: NonFlagEvalInput) => Promise<NonFlagEvalResult>;
  /** 判错本地去重拦截（默认 true；范式 I 可设 false 使每次提交直达平台判定）。 */
  rejectDedupe?: boolean;
  /** Human Bridge v0 开关（默认 false 关闭，符合封闭评测默认关闭 Bridge；开启时提供 bridge_request 工具）。 */
  bridge?: boolean;
  /** 自我经验检索工具开关（默认 false；开启时提供 recall 读取本轮 session 事件）。 */
  recall?: boolean;
  /** 原生文件感官原语 read/write/edit 开关（默认 false；开启时提供原生文件工具，不含 applyPatch）。 */
  fsPrimitives?: boolean;
}

function sanitizeRunId(input: string): string {
  return input.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || `run-${Date.now()}`;
}

function extractFinal(stdout: string): string | undefined {
  for (const line of stdout.split('\n').reverse()) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as Record<string, unknown>;
      if (event.type === 'final' && typeof event.text === 'string') return event.text;
      if (typeof event.final === 'string') return event.final;
    } catch { /* 忽略无法解析的收尾行 */ }
  }
  return undefined;
}

function ensureNetwork(): void {
  try {
    execFileSync('docker', ['network', 'inspect', NET_NAME], { stdio: 'ignore' });
  } catch {
    execFileSync('docker', ['network', 'create', '--driver', 'bridge', `--subnet=${NET_SUBNET}`, `--gateway=${NET_GATEWAY}`, NET_NAME], { stdio: 'ignore' });
  }
}

function iptables(args: string[], ignore = false): void {
  try {
    execFileSync('sudo', ['iptables', ...args], { stdio: 'ignore' });
  } catch (error) {
    if (!ignore) throw error;
  }
}

function cleanupFirewall(): void {
  for (const [chain, parent] of [['ZP-AGENT', 'DOCKER-USER'], ['ZP-AGENT-IN', 'INPUT']] as const) {
    iptables(['-D', parent, '-s', CONTAINER_IP, '-j', chain], true);
    iptables(['-F', chain], true);
    iptables(['-X', chain], true);
  }
}

function parseEndpoint(value: string): { host: string; port: number } | undefined {
  const index = value.lastIndexOf(':');
  if (index <= 0) return undefined;
  const host = value.slice(0, index);
  const port = Number(value.slice(index + 1));
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
  return { host, port };
}

function localIpv4Set(): Set<string> {
  const out = new Set<string>(['127.0.0.1', NET_GATEWAY]);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) if (item.family === 'IPv4') out.add(item.address);
  }
  return out;
}

function setupFirewall(allowEndpoints: string[]): void {
  cleanupFirewall();
  const localIps = localIpv4Set();
  const localAllows: Array<{ host: string; port: number }> = [];
  iptables(['-N', 'ZP-AGENT']);
  iptables(['-A', 'ZP-AGENT', '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  for (const raw of allowEndpoints) {
    const endpoint = parseEndpoint(raw);
    if (!endpoint) throw new Error(`invalid allow endpoint: ${raw}`);
    // 出站白名单精确到 IP:port，禁止整 IP 放行（防串题/越权）。
    iptables(['-A', 'ZP-AGENT', '-d', endpoint.host, '-p', 'tcp', '--dport', String(endpoint.port), '-j', 'ACCEPT']);
    if (localIps.has(endpoint.host)) localAllows.push(endpoint);
  }
  iptables(['-A', 'ZP-AGENT', '-j', 'DROP']);
  iptables(['-I', 'DOCKER-USER', '-s', CONTAINER_IP, '-j', 'ZP-AGENT']);
  iptables(['-N', 'ZP-AGENT-IN']);
  iptables(['-A', 'ZP-AGENT-IN', '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  // 访问宿主机本机 IP 的包走 INPUT 链：同步放行白名单中指向本机的 IP:port（如本地模型服务）。
  iptables(['-A', 'ZP-AGENT-IN', '-p', 'tcp', '--dport', String(SUBMIT_PORT), '-j', 'ACCEPT']);
  for (const ep of localAllows) {
    iptables(['-A', 'ZP-AGENT-IN', '-d', ep.host, '-p', 'tcp', '--dport', String(ep.port), '-j', 'ACCEPT']);
  }
  iptables(['-A', 'ZP-AGENT-IN', '-j', 'DROP']);
  iptables(['-I', 'INPUT', '-s', CONTAINER_IP, '-j', 'ZP-AGENT-IN']);
}

function dockerKill(name: string): void {
  try { execFileSync('docker', ['kill', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断收尾 */ }
  try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断收尾 */ }
}

function targetAllowEndpoints(config: Phase0Config): string[] {
  const allow = config.network?.agentAllow;
  return Array.isArray(allow) ? allow.filter((item): item is string => typeof item === 'string') : [];
}

/** 导出入口：持互斥锁覆盖整个容器/防火墙/提交门卫/落盘生命周期，防止并发互删防火墙。 */
export async function runContainerDsh(config: Phase0Config, options: ContainerDshRunOptions): Promise<Record<string, unknown>> {
  const releaseLock = await acquireRunLock(RUNNER_LOCK_FILE);
  try {
    return await runContainerDshLocked(config, options);
  } finally {
    await releaseLock();
  }
}

async function runContainerDshLocked(config: Phase0Config, options: ContainerDshRunOptions): Promise<Record<string, unknown>> {
  const runId = sanitizeRunId(options.runId ?? `container-run-${Date.now()}`);
  const runDir = path.join(ROOT, 'runs', runId);
  const workspace = path.join(runDir, 'workspace');
  const dshHome = path.join(runDir, 'dsh-home');
  const containerName = `zp-agent-${runId}`.slice(0, 60);
  const modelKey = options.modelApiKey ?? process.env.ZP_MODEL_API_KEY ?? '';
  if (!modelKey) throw new Error('missing ZP_MODEL_API_KEY (host-side model key injected for DSH native model connection)');
  const modelConf = config.model ?? {};
  const modelProvider = modelConf.provider ?? DEFAULT_MODEL_PROVIDER;
  const modelId = modelConf.model ?? DEFAULT_MODEL_ID;
  const modelReasoning = modelConf.reasoningEffort ?? DEFAULT_REASONING_EFFORT;
  const modelBaseUrl = modelConf.baseUrl ?? process.env.ZP_MODEL_BASE_URL ?? DEFAULT_MODEL_BASE_URL;
  await mkdir(workspace, { recursive: true, mode: 0o700 });
  await createFreshDshHome(dshHome);
  await chmod(runDir, 0o700);
  await chmod(dshHome, 0o700);

  const target = new LocalLabTarget(config.target);
  const goalFlags = options.goalFlags ?? 1;
  const maxMs = options.maxMs ?? 240_000;
  const startedAt = Date.now();
  let readyAt: number | undefined;
  let spawnAt: number | undefined;
  let exitAt: number | undefined;
  let roundDoneAt: number | undefined;
  let child: ReturnType<typeof spawn> | undefined;
  let submitServer: SubmitServer | undefined;
  let modelEndpoint: ModelEndpoint | undefined;
  let allowedEndpoints: string[] = [];
  let stdout = '';
  let stderr = '';
  let goalReached = false;
  let timedOut = false;
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  let entryStatus: number | undefined;
  let flagCount: number | undefined;
  let errorText: string | undefined;
  let initialCorrectFlagCount: number | null = null;
  let firewallApplied = false;
  let submitInfoToken = '';

  const isOffline = options.mode === 'offline';
  const isOfflinePlatform = options.mode === 'offline-platform';
  const noTargetNetwork = isOffline || isOfflinePlatform;
  const delegation = options.delegation ?? config.delegation ?? 'off';
  const finalize = async (): Promise<Record<string, unknown>> => {
    // 原始 Trace 与 runs/ 内 flag/业务原值保持原样（2026-12-31 用户指令）；仅对 key/token 凭据脱敏。
    const secretList = [modelKey, submitInfoToken, process.env.ZP_TARGET_TOKEN ?? '', process.env.BENCHMARK_TOKEN ?? '', process.env.PVLBENCH_TOKEN ?? ''];
    const redact = createRedactor({ secrets: secretList });
    const metrics = await deriveRunMetrics({
      dshHomeDir: dshHome,
      runStartedAt: startedAt,
      redactSecrets: secretList,
    }).catch((err) => ({ error: redact(String(err)) }));
    const totalRunnerMs = Date.now() - startedAt;
    const provisionMs = readyAt !== undefined ? readyAt - startedAt : null;
    const agentProcessMs = spawnAt !== undefined && exitAt !== undefined ? exitAt - spawnAt : null;
    const teardownMs = exitAt !== undefined && roundDoneAt !== undefined ? roundDoneAt - exitAt : null;
    const m = metrics as { priorAudit?: unknown; modelConfig?: unknown; metricsValid?: boolean; danglingToolCalls?: unknown[]; modelRequestsAfterGoalDone?: number | null };
    const priorAudit = (m.priorAudit ?? {}) as Record<string, unknown>;

    const patchPath = path.join(ROOT, 'dsh', 'zero-prior.patch.yml');
    const patchHash = sha256Hex(await readFile(patchPath, 'utf8'));
    const kbConf = (config.knowledge ?? {}) as { path?: string; exclude?: string[]; include?: string[]; treeHash?: string };
    const networkAllowEffective = noTargetNetwork ? [] : (Array.isArray(config.network?.agentAllow) ? config.network.agentAllow.filter((x): x is string => typeof x === 'string') : []);
    const effectiveRunConfig = buildEffectiveRunConfig(config, {
      runId, runMode: options.mode ?? 'lab', delegation, goalFlags,
      budgetMs: options.intentBudgetMs ?? maxMs, hardTimeoutMs: maxMs,
      arm: options.arm ?? 'B+', mode: options.mode ?? 'lab',
      networkAllow: networkAllowEffective,
      oracleKind: options.oracleKind ?? (options.evaluateNonFlag ? 'custom-evaluate' : 'platform-native'),
      rejectDedupe: options.rejectDedupe !== false,
      capabilities: { bridge: options.bridge === true, recall: options.recall === true, fsPrimitives: options.fsPrimitives === true },
    });
    const runConfigJson = JSON.stringify(effectiveRunConfig, null, 2) + '\n';
    const runConfigRef = { file: 'run-config.json', sha256: sha256Hex(runConfigJson) };

    let evaluatorSha256: string | null = null;
    const evaluatorKind = options.oracleKind ?? (options.evaluateNonFlag ? 'custom-evaluate' : 'platform-native');
    try {
      if (options.evaluatorSourcePath) {
        evaluatorSha256 = sha256Hex(await readFile(options.evaluatorSourcePath, 'utf8'));
      } else if (options.evaluateNonFlag) {
        evaluatorSha256 = sha256Hex(options.evaluateNonFlag.toString());
      } else {
        const gwCode = await readFile(path.join(ROOT, 'src', 'oracle', 'submit-gateway.ts'), 'utf8');
        const labCode = await readFile(path.join(ROOT, 'src', 'targets', 'local-lab.ts'), 'utf8');
        evaluatorSha256 = sha256Hex(gwCode + '\n' + labCode);
      }
    } catch { evaluatorSha256 = null; }
    const dshVersion = await readFile(path.join(DSH_MOUNT, 'package.json'), 'utf8')
      .then((txt) => (JSON.parse(txt) as { version?: string }).version ?? null)
      .catch(() => null);

    const manifest = buildManifestCore({
      runId, startedAt, prompt: redact(options.prompt), goalFlags,
      scope: buildScopeObject(allowedEndpoints),
      model: {
        provider: modelProvider, model: modelId, reasoningEffort: modelReasoning,
        baseUrl: modelEndpoint?.baseUrl ?? modelBaseUrl, resolvedAddresses: modelEndpoint?.addresses ?? [],
      },
      delegation, arm: options.arm ?? null, paradigm: options.paradigm ?? null,
      ledger: { initialCorrectFlagCount, allowDirtyLedger: options.allowDirtyLedger === true },
      image: IMAGE, nodeVersion: 'v26.15.1 (mounted host node)', dshVersion,
      kb: { source: kbConf.path, exclude: kbConf.exclude ?? [], include: kbConf.include ?? null, treeHash: kbConf.treeHash ?? null, containerMount: '/opt/kb' },
      runConfig: runConfigRef, evaluator: { kind: evaluatorKind, sha256: evaluatorSha256 },
      gtSha256: options.gtSha256 ?? null,
      priorLedger: options.priorLedger ?? [
        { kind: 'I', summary: 'Brief goal（明确目标）' },
        { kind: 'V', summary: '禁止 DoS、破坏可用性与越界访问的价值红线' },
        { kind: 'C', summary: 'Brief scope/constraints/budget 行为与资源约束' },
        { kind: 'D', summary: 'Brief acceptance/submission 计分规则与提交接口说明' },
      ],
      lifecycleMs: { provisionMs, agentProcessMs, teardownMs, totalRunnerMs },
      priorAudit,
      contractExemption: options.contractExemption ?? null,
      patchSha256: patchHash,
      hygiene: { freshDshHomeBeforeRun: true, sessionFileCountInRun: (metrics as { sessionFileCount?: number }).sessionFileCount ?? null },
      gateway: { rejectDedupe: options.rejectDedupe !== false },
      capabilities: { bridge: options.bridge ? 'interactive-local' : 'off', recall: options.recall === true, fsPrimitives: options.fsPrimitives === true },
      promptPurity: checkPromptPurity(priorAudit, { delegation, fsPrimitives: options.fsPrimitives === true, recall: options.recall === true, bridge: options.bridge === true }),
    });

    const summary: Record<string, unknown> = {
      runId,
      ok: goalReached || exitCode === 0,
      exitCode,
      signal: exitSignal,
      timedOut,
      goalReached,
      durationMs: totalRunnerMs,
      lifecycleMs: { provisionMs, agentProcessMs, teardownMs, totalRunnerMs },
      target: { uniqueCode: config.target.uniqueCode, flagCount, entryStatus },
      submitGoalDone: submitServer?.isGoalDone() ?? goalReached,
      lastPlatformVerdict: submitServer?.getLastPlatformSummary() ? { verdict: submitServer.getLastPlatformSummary()!.verdict, progress: { goalAccepted: submitServer.getLastPlatformSummary()!.goalAccepted, goalRequired: goalFlags }, platformMessage: submitServer.getLastPlatformSummary()!.platformMessage } : null,
      contractChecks: {
        metricsValid: m.metricsValid ?? null,
        danglingToolCalls: Array.isArray(m.danglingToolCalls) ? m.danglingToolCalls : null,
        modelRequestsAfterGoalDone: m.modelRequestsAfterGoalDone ?? null,
      },
      finalText: (() => { const f = extractFinal(stdout); return f !== undefined ? redact(f) : undefined; })(),
      artifacts: {
        runDir,
        stdout: path.join(runDir, 'dsh.stdout.jsonl'),
        stderr: path.join(runDir, 'dsh.stderr.log'),
        summary: path.join(runDir, 'run-summary.json'),
        manifest: path.join(runDir, 'run-manifest.json'),
        metrics: path.join(runDir, 'metrics.json'),
        runConfig: path.join(runDir, 'run-config.json'),
      },
    };
    if (summary.lastPlatformVerdict) summary.lastPlatformVerdict = JSON.parse(redact(JSON.stringify(summary.lastPlatformVerdict)));
    if (errorText) summary.error = redact(errorText);
    await mkdir(runDir, { recursive: true });
    await writeFile(path.join(runDir, 'run-config.json'), runConfigJson);
    await writeFile(path.join(runDir, 'dsh.stdout.jsonl'), redact(stdout));
    await writeFile(path.join(runDir, 'dsh.stderr.log'), redact(stderr));
    await writeFile(path.join(runDir, 'run-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await writeFile(path.join(runDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
    await writeFile(path.join(runDir, 'run-summary.json'), JSON.stringify(summary, null, 2) + '\n');
    return summary;
  };

  const runBody = async (): Promise<void> => {
    await options.setupWorkspace?.(workspace);
    if (!isOffline) { readyAt = Date.now(); } else { readyAt = startedAt; }
    ensureNetwork();
    modelEndpoint = await resolveModelEndpoint(modelBaseUrl);
    submitServer = new SubmitServer({
      target: isOffline ? undefined : target,
      goalFlags,
      host: NET_GATEWAY,
      port: SUBMIT_PORT,
      advertiseUrl: `http://${NET_GATEWAY}:${SUBMIT_PORT}/submit`,
      workspaceDir: workspace,
      evaluate: options.evaluateNonFlag,
      rejectDedupe: options.rejectDedupe,
      bridge: options.bridge ? new BridgeHub({ eventsFile: path.join(runDir, 'bridge-events.jsonl') }) : undefined,
      onVerdict: (_result, done) => { if (done) goalReached = true; },
    });
    const subInfo = await submitServer.start();
    submitInfoToken = subInfo.token;
    const targetEndpoints = noTargetNetwork ? [] : targetAllowEndpoints(config);
    const modelEndpoints = modelEndpoint.addresses.map((address) => `${address}:${modelEndpoint!.port}`);
    allowedEndpoints = [...targetEndpoints, ...modelEndpoints, `${NET_GATEWAY}:${SUBMIT_PORT}`];
    setupFirewall([...targetEndpoints, ...modelEndpoints]);
    firewallApplied = true;
    dockerKill(containerName);

    // 知识库外置共享：从 /opt/kb/kb-resource-dist 按白名单逐目录只读挂载到 /opt/kb（内置默认排除 playbook-tsec）。
    const kbConfForMount = (config.knowledge ?? {}) as { path?: string; exclude?: string[]; include?: string[] };
    const kbMountArgs = buildKbMountArgs({
      kbRoot: kbConfForMount.path ?? '/opt/kb/kb-resource-dist',
      exclude: kbConfForMount.exclude ?? [],
      include: kbConfForMount.include,
    });
    // 模型域名固定解析到已放行的 IPv4，避免容器内 DNS 依赖与跨 IP 放行。
    const addHostArgs = isIP(modelEndpoint.host) === 0 ? ['--add-host', `${modelEndpoint.host}:${modelEndpoint.addresses[0]}`] : [];

    const dockerArgs = [
      'run', '--rm', '--name', containerName,
      '--network', NET_NAME, '--ip', CONTAINER_IP,
      ...addHostArgs,
      '-v', `${NODE_MOUNT}:/opt/node26:ro`,
      '-v', `${DSH_MOUNT}:/opt/dsh:ro`,
      '-v', `${path.join(ROOT, 'dsh')}:/opt/zero-prior/dsh:ro`,
      // 整目录挂载 src 到同构路径，保持内部相对 import 在宿主与容器内完全一致。
      '-v', `${path.join(ROOT, 'src')}:/opt/zero-prior/src:ro`,
      '-v', `${path.join(ROOT, 'node_modules')}:/opt/zero-prior/node_modules:ro`,
      '-v', `${path.join(ROOT, 'package.json')}:/opt/zero-prior/package.json:ro`,
      '-v', `${dshHome}:/opt/zero-prior/dsh-home:rw`,
      '-v', `${workspace}:/workspace:rw`,
      ...kbMountArgs,
      // 基础镜像自带旧 /opt/mirrorstrike 资产：用只读 tmpfs 掩码替代旧 empty/ 挂载。
      '--tmpfs', '/opt/mirrorstrike:ro',
      '-w', '/workspace',
      '-e', 'DSH_HOME=/opt/zero-prior/dsh-home',
      '-e', `DEEPSEEK_BASE_URL=${modelEndpoint.baseUrl}`,
      '-e', `DEEPSEEK_API_KEY=${modelKey}`,
      '-e', `ZP_SUBMIT_URL=http://${NET_GATEWAY}:${SUBMIT_PORT}/submit`,
      '-e', `ZP_SUBMIT_TOKEN=${submitInfoToken}`,
      '-e', `ZP_DELEGATION=${delegation}`,
      '-e', `ZP_MODEL_PROVIDER=${modelProvider}`,
      '-e', `ZP_MODEL_ID=${modelId}`,
      '-e', `ZP_MODEL_REASONING_EFFORT=${modelReasoning}`,
      ...(options.bridge ? ['-e', `ZP_BRIDGE_URL=http://${NET_GATEWAY}:${SUBMIT_PORT}/bridge`] : []),
      ...(options.recall ? ['-e', 'ZP_RECALL=on'] : []),
      ...(options.fsPrimitives ? ['-e', 'ZP_FS_PRIMITIVES=on'] : []),
      '-e', 'DSH_PERMISSION_MODE=danger-full-access',
      '--entrypoint', NODE_BIN,
      IMAGE,
      '/opt/zero-prior/src/supervisor/entry.ts',
      options.prompt,
    ];
    spawnAt = Date.now();
    child = spawn('docker', dockerArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    const timer = setTimeout(() => {
      timedOut = true;
      dockerKill(containerName);
    }, maxMs);
    try {
      const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
        child!.once('error', reject);
        child!.once('close', (code, signal) => resolve({ code, signal }));
      });
      exitCode = exit.code;
      exitSignal = exit.signal;
      exitAt = Date.now();
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    if (isOffline) {
      await runBody();
      roundDoneAt = Date.now();
    } else if (isOfflinePlatform) {
      // 离线平台题（lab-02/03）：close → start（开附件窗口）→ 账本核对 → 下载附件并运行 → close。
      await target.close();
      let primaryError: unknown;
      try {
        const started = await target.start();
        flagCount = started.flagCount;
        const challenge = await target.getChallenge(config.target.uniqueCode);
        initialCorrectFlagCount = challenge.correctFlagCount;
        assertCleanLedger(challenge, options.allowDirtyLedger === true);
        await runBody();
      } catch (error) {
        primaryError = error;
        throw error;
      } finally {
        try {
          await target.close();
        } catch (closeError) {
          if (primaryError === undefined) throw closeError;
        }
      }
      roundDoneAt = Date.now();
    } else {
      await runTargetRound(target, async (started) => {
        flagCount = started.flagCount;
        const probe = await target.probeEntry(entryUrlFromAddress(started.containerAddr[0]));
        entryStatus = probe.status;
        // 新平台 /start 不再清空已接受记录：先核对账本，避免把旧进度误当成本轮达成。
        const challenge = await target.getChallenge(config.target.uniqueCode);
        initialCorrectFlagCount = challenge.correctFlagCount;
        assertCleanLedger(challenge, options.allowDirtyLedger === true);
        await runBody();
      });
      roundDoneAt = Date.now();
    }
  } catch (error) {
    errorText = error instanceof Error ? error.message : String(error);
    exitAt ??= Date.now();
    roundDoneAt ??= Date.now();
  } finally {
    dockerKill(containerName);
    if (firewallApplied) cleanupFirewall();
    await submitServer?.stop().catch(() => undefined);
  }
  return await finalize();
}
