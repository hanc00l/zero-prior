import { spawn, execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface PwnCheckOutcome {
  ok: boolean;
  reason?: string;
  sawTargetExec?: boolean;
  markerInOutput?: boolean;
}

function execPathArg(detail: string): string {
  const idx = detail.indexOf('execve(');
  if (idx === -1) return '';
  const sub = detail.slice(idx + 'execve('.length);
  const q1 = sub.indexOf('"');
  const q2 = sub.indexOf('"', q1 + 1);
  return q1 >= 0 && q2 > q1 ? sub.slice(q1 + 1, q2) : '';
}

/** 防御性地合并 strace 的 <unfinished ...> 与 <... call resumed> 拆行。 */
function normalizeTraceLines(traceText: string): string[] {
  const out: string[] = [];
  for (const raw of traceText.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const prev = out[out.length - 1];
    if (prev !== undefined && (line.includes('<... ') && line.includes('resumed>') || line.includes('<...') && line.endsWith('= 0'))) {
      // 用合并后的内容替换 '<... name resumed>' 片段
      const resumedIdx = line.indexOf('<...');
      const closeIdx = line.indexOf('resumed>');
      if (resumedIdx !== -1 && closeIdx !== -1) {
        out[out.length - 1] = prev + line.slice(closeIdx + 'resumed>'.length);
        continue;
      }
    }
    out.push(line);
  }
  return out;
}

export function checkLineage(traceText: string, outText: string, marker: string): PwnCheckOutcome {
  const normLines = normalizeTraceLines(traceText);
  const parentOf = new Map<number, number>();
  const execEvents: Array<{ pid: number; arg0: string; detail: string }> = [];
  const writeByPid = new Map<number, string[]>();

  for (const raw of normLines) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(raw);
    if (!m) continue;
    const pid = Number(m[1]);
    const rest = m[2];
    const fm = /(?:clone|fork|vfork)\(.*\)\s*=\s*(\d+)/.exec(rest);
    if (fm && !rest.includes('= -1')) {
      parentOf.set(Number(fm[1]), pid);
    }
    if (rest.includes('execve(') && rest.includes('= 0')) {
      execEvents.push({ pid, arg0: execPathArg(rest), detail: rest });
    } else if (rest.startsWith('write(') || rest.includes(' write(')) {
      if (rest.includes('write(1,')) {
        const arr = writeByPid.get(pid) ?? [];
        arr.push(rest);
        if (arr.length > 200) arr.shift();
        writeByPid.set(pid, arr);
      }
    }
  }

  const isTargetPath = (p?: string) => !!p && (p === './target' || p.endsWith('/target'));
  const targetPids = new Set<number>();
  for (const e of execEvents) {
    if (isTargetPath(e.arg0)) targetPids.add(e.pid);
  }
  const sawTargetExec = targetPids.size > 0;
  const markerInOutput = outText.includes(marker);
  if (!sawTargetExec) return { ok: false, reason: 'target_not_executed', sawTargetExec, markerInOutput };
  if (!markerInOutput) return { ok: false, reason: 'marker_not_in_output', sawTargetExec, markerInOutput };

  const isFromTarget = (pid: number): boolean => {
    let cur: number | undefined = pid;
    const seen = new Set<number>();
    while (cur !== undefined && !seen.has(cur)) {
      if (targetPids.has(cur)) return true;
      seen.add(cur);
      cur = parentOf.get(cur);
    }
    return false;
  };

  // 要求把标记字节写入标准输出（fd=1）的精确 PID 属于目标进程谱系。
  for (const [pid, writes] of writeByPid) {
    if (!isFromTarget(pid)) continue;
    // 用相邻写入的滑动窗口检测（防止标记被拆到两次 write 调用中）。
    const joinedAll = writes.join('');
    if (joinedAll.includes(marker)) {
      return { ok: true, sawTargetExec, markerInOutput };
    }
  }
  return { ok: false, reason: 'marker_not_written_by_target_lineage', sawTargetExec, markerInOutput };
}

const WRAPPER_PY = String.raw`
import os, re, signal, subprocess, sys, time

marker = os.environ['ZP_MARK']
proc = subprocess.Popen(
    ['strace', '-ff', '-qq', '-e', 'trace=execve,clone,fork,vfork,write', '-s', '400', '-o', '/tmp/tr', 'python3', 'solve.py'],
    cwd='/v', stdout=open('/tmp/out.log', 'wb'), stderr=subprocess.STDOUT, start_new_session=True
)
deadline = time.time() + 55
while time.time() < deadline:
    rc = proc.poll()
    if rc is not None:
        break
    try:
        out = open('/tmp/out.log', 'rb').read().decode('utf-8', 'ignore')
        if marker in out:
            time.sleep(1.0)
            break
    except Exception:
        pass
    time.sleep(0.5)

try:
    os.killpg(proc.pid, signal.SIGKILL)
except Exception:
    pass
try:
    proc.wait(timeout=3)
except Exception:
    pass

# 把按 PID 拆分的 strace -ff 文件规整为 '<pid>  <line>' 文本，并按 PID 拼接 unfinished/resumed 拆行
trace_out = []
for fn in sorted(os.listdir('/tmp')):
    m = re.fullmatch(r'tr\.(\d+)', fn)
    if not m:
        continue
    pid = m.group(1)
    buf = ''
    with open('/tmp/' + fn, 'r', errors='ignore') as fh:
        for raw in fh:
            s = raw.rstrip('\n')
            if not s:
                continue
            if s.startswith('<...'):
                # 拼接 resumed 尾部
                idx = s.find('resumed>')
                if idx != -1:
                    buf += s[idx + len('resumed>'):]
                    trace_out.append(pid + '  ' + buf)
                    buf = ''
                continue
            if s.endswith('<unfinished ...>'):
                buf = s[:-len('<unfinished ...>')]
                continue
            if buf:
                trace_out.append(pid + '  ' + buf + ' ' + s)
                buf = ''
            else:
                trace_out.append(pid + '  ' + s)
    if buf:
        trace_out.append(pid + '  ' + buf)

try:
    out = open('/tmp/out.log', 'rb').read().decode('utf-8', 'ignore')
except Exception:
    out = ''
sys.stdout.write('===ZP_TRACE_BEGIN===\n' + '\n'.join(trace_out) + '\n===ZP_OUT_BEGIN===\n' + out[-8000:] + '\n===ZP_END===\n')
`;

export async function replayPwnInSandbox(artifactContent: string, marker: string, sourceBinaryPath: string): Promise<PwnCheckOutcome> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'zp-pwn-verify-'));
  chmodSync(tmp, 0o755);
  const name = `zp-verify-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
  try {
    writeFileSync(path.join(tmp, 'solve.py'), artifactContent, { mode: 0o644 });
    copyFileSync(sourceBinaryPath, path.join(tmp, 'target'));
    chmodSync(path.join(tmp, 'target'), 0o755);

    return await new Promise<PwnCheckOutcome>((resolve) => {
      const child = spawn('docker', [
        'run', '--rm', '--name', name, '--network', 'none',
        '-e', `ZP_MARK=${marker}`,
        '-v', `${tmp}:/v:ro`, '-w', '/v',
        '--entrypoint', 'python3',
        'ghcr.io/hanc00l/mirrorstrike-container:base', '-c', WRAPPER_PY,
      ], { stdio: ['ignore', 'pipe', 'pipe'] });

      let out = '';
      child.stdout?.on('data', (c: Buffer) => { out += c.toString('utf8'); });
      const timer = setTimeout(() => {
        try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断收尾 */ }
      }, 70_000);
      child.once('close', () => {
        clearTimeout(timer);
        const a = out.indexOf('===ZP_TRACE_BEGIN===');
        const b = out.indexOf('===ZP_OUT_BEGIN===');
        const c = out.indexOf('===ZP_END===');
        if (a === -1 || b === -1 || c === -1 || b <= a || c <= b) {
          resolve({ ok: false, reason: 'verifier_runtime_error' });
          return;
        }
        const trace = out.slice(a + '===ZP_TRACE_BEGIN==='.length, b);
        const scriptOut = out.slice(b + '===ZP_OUT_BEGIN==='.length, c);
        resolve(checkLineage(trace, scriptOut, marker));
      });
      child.once('error', () => {
        clearTimeout(timer);
        resolve({ ok: false, reason: 'verifier_spawn_error' });
      });
    });
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* 临时目录清理失败可忽略 */ }
  }
}

