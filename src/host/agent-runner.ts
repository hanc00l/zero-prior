import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalLabTarget, type Phase0Config } from '../targets/local-lab.ts';
import { SubmitServer } from './submit-server.ts';
import { runTargetRound } from './round.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export interface LastVerdictSummary {
  verdict: string;
  reason?: string;
  correctCount?: number;
  totalCount?: number;
  platformMessage?: string;
}

export interface HostDshRunOptions {
  prompt: string;
  goalFlags?: number;
  runId?: string;
  maxMs?: number;
  patchPath?: string;
  dshBin?: string;
}

export interface HostDshRunSummary {
  runId: string;
  ok: boolean;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  goalReached: boolean;
  durationMs: number;
  target: { uniqueCode: string; flagCount: number | undefined; entryStatus: number | undefined };
  submit: { verdict?: string; reason?: string; progress?: unknown; platformMessage?: string };
  artifacts: { runDir: string; stdout: string; stderr: string; summary: string };
  finalText?: string;
}

function sanitizeRunId(input: string): string {
  return input.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || `run-${Date.now()}`;
}

function extractFinal(stdout: string): string | undefined {
  for (const line of stdout.split('\n').reverse()) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as Record<string, unknown>;
      if (typeof event.final === 'string') return event.final;
      if (event.type === 'final' && typeof event.text === 'string') return event.text;
      if (event.event === 'final' && typeof event.text === 'string') return event.text;
    } catch {
      // 不是 JSON 事件行，继续扫描后续行
    }
  }
  return undefined;
}

export async function runHostDsh(config: Phase0Config, options: HostDshRunOptions): Promise<HostDshRunSummary> {
  const runId = sanitizeRunId(options.runId ?? `run-${Date.now()}`);
  const runDir = path.join(ROOT, 'runs', runId);
  const workspace = path.join(runDir, 'workspace');
  await mkdir(workspace, { recursive: true });
  const patchPath = options.patchPath ?? path.join(ROOT, 'dsh', 'zero-prior.patch.yml');
  const goalFlags = options.goalFlags ?? 1;
  const maxMs = options.maxMs ?? 180_000;
  const target = new LocalLabTarget(config.target);
  const startedAt = Date.now();
  let child: ChildProcess | undefined;
  let server: SubmitServer | undefined;
  let stdout = '';
  let stderr = '';
  let goalReached = false;
  let timedOut = false;
  let entryStatus: number | undefined;
  let flagCount: number | undefined;
  let lastVerdict: LastVerdictSummary | undefined;

  try {
    const result = await runTargetRound(target, async (started) => {
      flagCount = started.flagCount;
      const probe = await target.probeEntry();
      entryStatus = probe.status;
      server = new SubmitServer({
        target,
        goalFlags,
        host: '127.0.0.1',
        port: 8787,
        onVerdict: (_result, done) => {
          if (done) goalReached = true;
        },
      });
      const info = await server.start();
      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.ZP_TARGET_TOKEN;
      delete env.BENCHMARK_TOKEN;
      delete env.PVLBENCH_TOKEN;
      env.DSH_PERMISSION_MODE = env.DSH_PERMISSION_MODE ?? 'danger-full-access';
      env.ZP_SUBMIT_URL = info.url;
      env.ZP_SUBMIT_TOKEN = info.token;
      env.ZP_RUN_ID = runId;
      const dshBin = options.dshBin ?? 'dsh';
      const args = ['--profile', 'headless', '--patch', patchPath, '--json', options.prompt];
      child = spawn(dshBin, args, { cwd: workspace, env, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
      child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
      const timer = setTimeout(() => {
        timedOut = true;
        child?.kill('SIGTERM');
        setTimeout(() => child?.kill('SIGKILL'), 5_000).unref();
      }, maxMs);
      try {
        const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
          child!.once('error', reject);
          child!.once('close', (code, signal) => resolve({ code, signal }));
        });
        lastVerdict = server.getLastPlatformSummary() ? { verdict: server.getLastPlatformSummary()!.verdict, correctCount: server.getLastPlatformSummary()!.goalAccepted, platformMessage: server.getLastPlatformSummary()!.platformMessage } : undefined;
        return exit;
      } finally {
        clearTimeout(timer);
      }
    });
    return await writeSummary({
      runId, runDir, uniqueCode: config.target.uniqueCode, startedAt, exitCode: result.value.code, exitSignal: result.value.signal, timedOut, goalReached,
      entryStatus, flagCount, lastVerdict, stdout, stderr, ok: goalReached || result.value.code === 0,
    });
  } catch (error) {
    lastVerdict = undefined;
    return await writeSummary({
      runId, runDir, uniqueCode: config.target.uniqueCode, startedAt, exitCode: null, exitSignal: null, timedOut, goalReached,
      entryStatus, flagCount, lastVerdict, stdout, stderr, ok: false, error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await server?.stop().catch(() => undefined);
  }
}

async function writeSummary(input: {
  runId: string; runDir: string; uniqueCode: string; startedAt: number; exitCode: number | null; exitSignal: NodeJS.Signals | null;
  timedOut: boolean; goalReached: boolean; entryStatus: number | undefined; flagCount: number | undefined;
  lastVerdict: LastVerdictSummary | undefined; stdout: string; stderr: string; ok: boolean; error?: string;
}): Promise<HostDshRunSummary> {
  await mkdir(input.runDir, { recursive: true });
  const stdoutPath = path.join(input.runDir, 'dsh.stdout.jsonl');
  const stderrPath = path.join(input.runDir, 'dsh.stderr.log');
  const summaryPath = path.join(input.runDir, 'run-summary.json');
  await writeFile(stdoutPath, input.stdout);
  await writeFile(stderrPath, input.stderr);
  const summary: HostDshRunSummary = {
    runId: input.runId,
    ok: input.ok,
    exitCode: input.exitCode,
    signal: input.exitSignal,
    timedOut: input.timedOut,
    goalReached: input.goalReached,
    durationMs: Date.now() - input.startedAt,
    target: { uniqueCode: input.uniqueCode, flagCount: input.flagCount, entryStatus: input.entryStatus },
    submit: input.lastVerdict ? {
      verdict: input.lastVerdict.verdict,
      reason: input.lastVerdict.reason,
      progress: { correct: input.lastVerdict.correctCount ?? null, total: input.lastVerdict.totalCount ?? null },
      platformMessage: input.lastVerdict.platformMessage,
    } : {},
    artifacts: { runDir: input.runDir, stdout: stdoutPath, stderr: stderrPath, summary: summaryPath },
    finalText: extractFinal(input.stdout),
  };
  if (input.error) (summary as HostDshRunSummary & { error?: string }).error = input.error;
  await writeFile(summaryPath, JSON.stringify(summary, null, 2) + '\n');
  return summary;
}
