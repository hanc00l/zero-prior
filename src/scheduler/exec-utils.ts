// 执行后端共用子进程流式落盘与超时终止辅助（避免 stdout/stderr 大量输出占用内存）。

import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';

export interface SpawnCaptureOptions {
  command: string;
  args: string[];
  cwd?: string;
  env: NodeJS.ProcessEnv;
  maxMs: number;
  stdoutFile: string;
  stderrFile: string;
  detached?: boolean;
  signal?: AbortSignal;
  onKill?: (child: ChildProcess) => void;
}

export interface SpawnCaptureResult {
  exitCode: number | null;
  timedOut: boolean;
  error?: string;
  tailOut: string;
  durationMs: number;
}

export function killProcessGroupBestEffort(pid: number | undefined): void {
  if (!pid) return;
  try { process.kill(-pid, 'SIGKILL'); } catch { /* 组可能已退出 */ }
  try { process.kill(pid, 'SIGKILL'); } catch { /* 进程可能已退出 */ }
}

export async function runSpawnCapture(options: SpawnCaptureOptions): Promise<SpawnCaptureResult> {
  const startedAt = Date.now();
  const outStream = createWriteStream(options.stdoutFile, { flags: 'w' });
  const errStream = createWriteStream(options.stderrFile, { flags: 'w' });
  const outDone = finished(outStream).catch(() => undefined);
  const errDone = finished(errStream).catch(() => undefined);
  let tailOut = '';
  let timedOut = false;
  let childError: string | undefined;

  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: options.detached === true,
  });
  child.stdout?.on('data', (chunk: Buffer) => {
    tailOut = (tailOut + chunk.toString('utf8')).slice(-32768);
    outStream.write(chunk);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    errStream.write(chunk);
  });

  const killAll = () => {
    if (options.onKill) { try { options.onKill(child); } catch { /* 尽力终止 */ } }
    if (options.detached) killProcessGroupBestEffort(child.pid);
    else { try { child.kill('SIGKILL'); } catch { /* 已退出 */ } }
  };
  const timer = setTimeout(() => { timedOut = true; killAll(); }, options.maxMs);
  const onAbort = () => { timedOut = true; killAll(); };
  if (options.signal) {
    if (options.signal.aborted) onAbort();
    else options.signal.addEventListener('abort', onAbort, { once: true });
  }

  const exit = await new Promise<{ code: number | null }>((resolve) => {
    let done = false;
    const finishOnce = (code: number | null) => { if (!done) { done = true; resolve({ code }); } };
    child.once('error', (err) => { childError = err.message; finishOnce(null); });
    child.once('close', (code) => finishOnce(code));
  });
  clearTimeout(timer);
  options.signal?.removeEventListener('abort', onAbort);
  // 若主进程退出但管道未关（罕见孤儿句柄），强制关闭写流。
  outStream.end();
  errStream.end();
  await Promise.race([Promise.all([outDone, errDone]), new Promise((r) => setTimeout(r, 2000))]);
  return { exitCode: exit.code, timedOut, error: childError, tailOut, durationMs: Date.now() - startedAt };
}

