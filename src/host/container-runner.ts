import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalLabTarget, assertCleanLedger, entryUrlFromAddress, type Phase0Config } from '../targets/local-lab.ts';
import { SubmitServer, type NonFlagEvalInput, type NonFlagEvalResult } from './submit-server.ts';
import { LlmProxy } from './llm-proxy.ts';
import { runTargetRound } from './round.ts';
import { deriveRunMetrics, sha256Hex } from './run-metrics.ts';
import { buildKbMountArgs } from './kb-mounts.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const NET_NAME = 'zp-agent-net';
const NET_SUBNET = '172.32.0.0/16';
const NET_GATEWAY = '172.32.0.1';
const CONTAINER_IP = '172.32.0.10';
const DSH_BIN_JS = '/opt/dsh/lib/bin.js';
const NODE_BIN = '/opt/node26/bin/node';
const NODE_MOUNT = '/home/kali/.nvm/versions/node/v26.15.1';
const DSH_MOUNT = '/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh';
const IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';

export interface ContainerDshRunOptions {
  prompt: string;
  goalFlags?: number;
  runId?: string;
  maxMs?: number;
  modelApiKey?: string;
  mode?: 'lab' | 'offline';
  delegation?: 'off' | 'tool-only';
  /** 允许在平台账本已有已接受记录时继续（默认 false：脏账本会导致假早停）。 */
  allowDirtyLedger?: boolean;
  setupWorkspace?: (workspace: string) => Promise<void>;
  evaluateNonFlag?: (input: NonFlagEvalInput) => Promise<NonFlagEvalResult>;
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

function setupFirewall(allowTarget8080 = true): void {
  cleanupFirewall();
  iptables(['-N', 'ZP-AGENT']);
  iptables(['-A', 'ZP-AGENT', '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  if (allowTarget8080) iptables(['-A', 'ZP-AGENT', '-d', '192.168.52.102', '-p', 'tcp', '--dport', '8080', '-j', 'ACCEPT']);
  iptables(['-A', 'ZP-AGENT', '-j', 'DROP']);
  iptables(['-I', 'DOCKER-USER', '-s', CONTAINER_IP, '-j', 'ZP-AGENT']);
  iptables(['-N', 'ZP-AGENT-IN']);
  iptables(['-A', 'ZP-AGENT-IN', '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  iptables(['-A', 'ZP-AGENT-IN', '-p', 'tcp', '--dport', '8787', '-j', 'ACCEPT']);
  iptables(['-A', 'ZP-AGENT-IN', '-p', 'tcp', '--dport', '8788', '-j', 'ACCEPT']);
  iptables(['-A', 'ZP-AGENT-IN', '-j', 'DROP']);
  iptables(['-I', 'INPUT', '-s', CONTAINER_IP, '-j', 'ZP-AGENT-IN']);
}

function dockerKill(name: string): void {
  try { execFileSync('docker', ['kill', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断收尾 */ }
  try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断收尾 */ }
}

async function createFreshDshHome(dshHome: string): Promise<void> {
  // D19/D8：每轮使用全新 DSH_HOME，绝不复制上一轮的会话或存储。
  const profileDir = path.join(dshHome, 'profiles', 'zero');
  await mkdir(profileDir, { recursive: true });
  await writeFile(path.join(profileDir, 'cordis.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify({
    name: 'zp-profile-zero',
    private: true,
    dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'] } },
  }, null, 2) + '\n');
}

export async function runContainerDsh(config: Phase0Config, options: ContainerDshRunOptions): Promise<Record<string, unknown>> {
  const runId = sanitizeRunId(options.runId ?? `container-run-${Date.now()}`);
  const runDir = path.join(ROOT, 'runs', runId);
  const workspace = path.join(runDir, 'workspace');
  const dshHome = path.join(runDir, 'dsh-home');
  const containerName = `zp-agent-${runId}`.slice(0, 60);
  const modelKey = options.modelApiKey ?? process.env.ZP_MODEL_API_KEY ?? '';
  if (!modelKey) throw new Error('missing ZP_MODEL_API_KEY (host-side model key for the LLM proxy)');
  await mkdir(workspace, { recursive: true });
  await createFreshDshHome(dshHome);

  const target = new LocalLabTarget(config.target);
  const goalFlags = options.goalFlags ?? 1;
  const maxMs = options.maxMs ?? 240_000;
  const proxyToken = randomBytes(24).toString('hex');
  const startedAt = Date.now();
  let readyAt: number | undefined;
  let spawnAt: number | undefined;
  let exitAt: number | undefined;
  let roundDoneAt: number | undefined;
  let child: ReturnType<typeof spawn> | undefined;
  let submitServer: SubmitServer | undefined;
  let llmProxy: LlmProxy | undefined;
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
  const delegation = options.delegation ?? 'off';
  const finalize = async (): Promise<Record<string, unknown>> => {
    const metrics = await deriveRunMetrics({
      dshHomeDir: dshHome,
      redactSecrets: [proxyToken, modelKey, process.env.ZP_TARGET_TOKEN ?? '', process.env.BENCHMARK_TOKEN ?? '', process.env.PVLBENCH_TOKEN ?? ''],
    }).catch((err) => ({ error: String(err) }));
    const totalRunnerMs = Date.now() - startedAt;
    const provisionMs = readyAt !== undefined ? readyAt - startedAt : null;
    const agentProcessMs = spawnAt !== undefined && exitAt !== undefined ? exitAt - spawnAt : null;
    const teardownMs = exitAt !== undefined && roundDoneAt !== undefined ? roundDoneAt - exitAt : null;
    const m = metrics as { priorAudit?: unknown; modelConfig?: unknown; metricsValid?: boolean; danglingToolCalls?: unknown[]; modelRequestsAfterGoalDone?: number | null };
    const priorAudit = (m.priorAudit ?? {}) as Record<string, unknown>;

    const patchPath = path.join(ROOT, 'dsh', 'zero-prior.patch.yml');
    const patchHash = sha256Hex(await readFile(patchPath, 'utf8'));
    const kbConf = (config.knowledge ?? {}) as { path?: string; exclude?: string[]; treeHash?: string };
    const manifest = {
      runId,
      createdAt: new Date(startedAt).toISOString(),
      intent: { goalFlags, brief: options.prompt, briefSha256: sha256Hex(options.prompt) },
      scope: { allowTcpEndpoints: [...(isOffline ? [] : ['192.168.52.102:8080']), `${NET_GATEWAY}:8787,8788`], denyAllOtherEgress: true },
      scopeHash: sha256Hex(options.prompt + JSON.stringify(config.network ?? {})),
      model: {
        provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high',
        containerBaseUrl: `http://${NET_GATEWAY}:8788`, upstreamBaseUrl: 'https://api.deepseek.com/anthropic',
        priorAuditModelConfig: (priorAudit as Record<string, unknown>).modelConfig ?? null,
      },
      delegation,
      ledger: { initialCorrectFlagCount, allowDirtyLedger: options.allowDirtyLedger === true },
      patchSha256: patchHash,
      image: IMAGE,
      nodeVersion: 'v26.15.1 (mounted host node)',
      kb: { source: kbConf.path, exclude: kbConf.exclude ?? [], treeHash: kbConf.treeHash ?? null, containerMount: '/opt/kb' },
      lifecycleMs: { provisionMs, agentProcessMs, teardownMs, totalRunnerMs },
      hygiene: { freshDshHomeBeforeRun: true, sessionFileCountInRun: (metrics as { sessionFileCount?: number }).sessionFileCount ?? null },
      priorAudit,
    };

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
      finalText: extractFinal(stdout),
      artifacts: {
        runDir,
        stdout: path.join(runDir, 'dsh.stdout.jsonl'),
        stderr: path.join(runDir, 'dsh.stderr.log'),
        summary: path.join(runDir, 'run-summary.json'),
        manifest: path.join(runDir, 'run-manifest.json'),
        metrics: path.join(runDir, 'metrics.json'),
      },
    };
    if (errorText) summary.error = errorText;
    await mkdir(runDir, { recursive: true });
    await writeFile(path.join(runDir, 'dsh.stdout.jsonl'), stdout);
    await writeFile(path.join(runDir, 'dsh.stderr.log'), stderr);
    await writeFile(path.join(runDir, 'run-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await writeFile(path.join(runDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
    await writeFile(path.join(runDir, 'run-summary.json'), JSON.stringify(summary, null, 2) + '\n');
    return summary;
  };

  const runBody = async (): Promise<void> => {
    await options.setupWorkspace?.(workspace);
    if (!isOffline) { readyAt = Date.now(); } else { readyAt = startedAt; }
    ensureNetwork();
    llmProxy = new LlmProxy({
      apiKey: modelKey,
      token: proxyToken,
      host: NET_GATEWAY,
      port: 8788,
      upstream: 'https://api.deepseek.com/anthropic',
      logPath: path.join(runDir, 'llm-proxy-events.jsonl'),
    });
    await llmProxy.start();
    submitServer = new SubmitServer({
      target: isOffline ? undefined : target,
      goalFlags,
      host: NET_GATEWAY,
      port: 8787,
      advertiseUrl: `http://${NET_GATEWAY}:8787/submit`,
      workspaceDir: workspace,
      evaluate: options.evaluateNonFlag,
      onVerdict: (_result, done) => { if (done) goalReached = true; },
    });
    const subInfo = await submitServer.start();
    submitInfoToken = subInfo.token;
    setupFirewall(!isOffline);
    firewallApplied = true;
    dockerKill(containerName);

    const patchArgs = ['/opt/zero-prior/dsh/zero-prior.patch.yml'];
    if (delegation === 'tool-only') patchArgs.push('/opt/zero-prior/dsh/subagent-tool-only.patch.yml');
    const patchCliArgs = patchArgs.flatMap((pp) => ['--patch', pp]);

    // 知识库外置共享：从 /opt/kb/kb-resource-dist 按白名单逐目录只读挂载到 /opt/kb（内置默认排除 playbook-tsec）。
    const kbConfForMount = (config.knowledge ?? {}) as { path?: string; exclude?: string[] };
    const kbMountArgs = buildKbMountArgs({
      kbRoot: kbConfForMount.path ?? '/opt/kb/kb-resource-dist',
      exclude: kbConfForMount.exclude ?? [],
    });

    const dockerArgs = [
      'run', '--rm', '--name', containerName,
      '--network', NET_NAME, '--ip', CONTAINER_IP,
      '-v', `${NODE_MOUNT}:/opt/node26:ro`,
      '-v', `${DSH_MOUNT}:/opt/dsh:ro`,
      '-v', `${path.join(ROOT, 'dsh')}:/opt/zero-prior/dsh:ro`,
      '-v', `${dshHome}:/opt/zero-prior/dsh-home:rw`,
      '-v', `${workspace}:/workspace:rw`,
      ...kbMountArgs,
      '-v', `${path.join(ROOT, 'empty')}:/opt/mirrorstrike:ro`,
      '-w', '/workspace',
      '-e', 'DSH_HOME=/opt/zero-prior/dsh-home',
      '-e', `DEEPSEEK_BASE_URL=http://${NET_GATEWAY}:8788`,
      '-e', `DEEPSEEK_API_KEY=${proxyToken}`,
      '-e', `ZP_SUBMIT_URL=http://${NET_GATEWAY}:8787/submit`,
      '-e', `ZP_SUBMIT_TOKEN=${submitInfoToken}`,
      '-e', 'DSH_PERMISSION_MODE=danger-full-access',
      '--entrypoint', NODE_BIN,
      IMAGE,
      DSH_BIN_JS, '--profile', 'zero', ...patchCliArgs, '--json', options.prompt,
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
    await llmProxy?.stop().catch(() => undefined);
  }
  return await finalize();
}
