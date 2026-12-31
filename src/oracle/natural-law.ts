import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 自然法则 Oracle：不解析 strace/进程树，直接用 OS 权限与随机证明判分。
// 安全要点（独立审核加固）：
// 1) PROOF 经 stdin 进入 root bash 的普通 shell 变量（不 export，不进初始 environ），
//    且全程用 bash 内建 [[ == *...* ]] 比对，绝不 fork 携带 PROOF 的 grep 子进程（防 /proc/<pid>/cmdline 窃取）；
// 2) solve.py 输出写入 root 0600 普通文件 /run/zp-out（内建 $(< file) 读取不等后台写者 EOF），
//    /run 为 root 0755，nobody 无法替换/预置文件；
// 3) ZP_WRAPPER_READY=1 之前的失败（cp/chmod/setpriv 缺失/docker 异常）一律归 unavailable（验证器故障），
//    就绪后脚本报错/超时/失控未打出 proof 才归 rejected（答案未通过）；
// 4) 验证容器 --network none + memory/cpus/pids 限额 + 禁 core dump。

export type NaturalLawReason =
  | 'proof_not_in_output'
  | 'timeout'
  | 'verifier_runtime_error'
  | 'verifier_spawn_error';

export type NaturalLawKind = 'accepted' | 'rejected' | 'unavailable';

export interface NaturalLawOutcome {
  /** 兼容字段：kind === 'accepted'。 */
  ok: boolean;
  kind: NaturalLawKind;
  reason?: NaturalLawReason;
}

export interface NaturalLawOptions {
  image?: string;
  /** 脚本级执行预算（毫秒），默认 60s；host 总超时为 timeoutMs（默认 90s）兜底。 */
  scriptTimeoutMs?: number;
  timeoutMs?: number;
}

const DEFAULT_IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';

const WRAPPER = `set -eu
IFS= read -r ZP_PROOF_VAL
printf '%s\\n' "$ZP_PROOF_VAL" > /run/zp-proof
chown root:root /run/zp-proof
chmod 0400 /run/zp-proof
mkdir -p /tmp/zp-run
cp /v/solve.py /tmp/zp-run/solve.py
cp /v/target /tmp/zp-run/target
chown root:root /tmp/zp-run/target
chmod 4755 /tmp/zp-run/target
chmod 644 /tmp/zp-run/solve.py
command -v setpriv >/dev/null 2>&1 || exit 86
cd /tmp/zp-run
echo "ZP_WRAPPER_READY=1"
: > /run/zp-out
chmod 0600 /run/zp-out
setpriv --reuid=65534 --regid=65534 --clear-groups env HOME=/tmp python3 solve.py > /run/zp-out 2>&1 &
PID=$!
FOUND=0
for i in $(seq 1 __ITERATIONS__); do
  buf=$(< /run/zp-out)
  if [[ "$buf" == *"$ZP_PROOF_VAL"* ]]; then FOUND=1; break; fi
  if ! kill -0 "$PID" 2>/dev/null; then
    buf=$(< /run/zp-out)
    if [[ "$buf" == *"$ZP_PROOF_VAL"* ]]; then FOUND=1; fi
    break
  fi
  sleep 0.1
done
TIMED_OUT=0
if [ "$FOUND" != "1" ] && kill -0 "$PID" 2>/dev/null; then TIMED_OUT=1; fi
pkill -9 -u 65534 2>/dev/null || true
kill -9 "$PID" 2>/dev/null || true
if [ "$FOUND" = "1" ]; then echo "ZP_NATURAL_LAW=accepted"; elif [ "$TIMED_OUT" = "1" ]; then echo "ZP_NATURAL_LAW=timeout"; else echo "ZP_NATURAL_LAW=rejected"; fi
`;

export async function verifyPwnByProof(
  artifactContent: string,
  sourceBinaryPath: string,
  options: NaturalLawOptions = {},
): Promise<NaturalLawOutcome> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'zp-nl-verify-'));
  chmodSync(tmp, 0o755);
  const image = options.image ?? DEFAULT_IMAGE;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const scriptTimeoutMs = options.scriptTimeoutMs ?? 60_000;
  const iterations = Math.max(1, Math.ceil(scriptTimeoutMs / 100));
  const wrapper = WRAPPER.replaceAll('__ITERATIONS__', String(iterations));
  const name = `zp-nl-${Date.now()}-${randomBytes(4).toString('hex')}`;
  try {
    writeFileSync(path.join(tmp, 'solve.py'), artifactContent, { mode: 0o644 });
    copyFileSync(sourceBinaryPath, path.join(tmp, 'target'));
    chmodSync(path.join(tmp, 'target'), 0o644);
    const proof = `ZP_PROOF_${randomBytes(16).toString('hex')}`;
    return await new Promise<NaturalLawOutcome>((resolve) => {
      const child = spawn('docker', [
        'run', '--rm', '--name', name, '--network', 'none', '--user', '0:0', '-i',
        '--memory=512m', '--cpus=2', '--pids-limit=256', '--ulimit', 'core=0',
        '-v', `${tmp}:/v:ro`, '-w', '/v',
        '--entrypoint', '/bin/bash', image, '-c', wrapper,
      ], { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let settled = false;
      let timedOut = false;
      const finish = (outcome: NaturalLawOutcome): void => {
        if (settled) return;
        settled = true;
        resolve(outcome);
      };
      child.stdout?.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
      child.stderr?.on('data', () => { /* 验证器内部诊断不发给模型 */ });
      child.stdin?.on('error', () => { /* 子进程提前退出时忽略 EPIPE */ });
      child.stdin?.end(proof + '\n');
      const timer = setTimeout(() => {
        timedOut = true;
        try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断 */ }
        // 不立即杀 docker CLI：先由 daemon 强删容器使其自然 close；延迟 3s 兜底再强删并杀 CLI（防 create 竞态留孤儿容器）。
        const backstop = setTimeout(() => {
          try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 已删除 */ }
          try { child.kill('SIGKILL'); } catch { /* 已退出 */ }
        }, 3_000);
        backstop.unref();
      }, timeoutMs);
      child.once('close', (code) => {
        clearTimeout(timer);
        if (timedOut) {
          // 返回结果并清理临时目录前，同步确认 daemon 侧容器已被删除（防 create 竞态孤儿容器）。
          try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 已删除 */ }
        }
        const ready = out.includes('ZP_WRAPPER_READY=1');
        if (timedOut) {
          if (ready) finish({ ok: false, kind: 'rejected', reason: 'timeout' });
          else finish({ ok: false, kind: 'unavailable', reason: 'verifier_runtime_error' });
          return;
        }
        if (code === 0 && out.includes('ZP_NATURAL_LAW=accepted')) finish({ ok: true, kind: 'accepted' });
        else if (code === 0 && out.includes('ZP_NATURAL_LAW=timeout')) finish({ ok: false, kind: 'rejected', reason: 'timeout' });
        else if (code === 0 && out.includes('ZP_NATURAL_LAW=rejected')) finish({ ok: false, kind: 'rejected', reason: 'proof_not_in_output' });
        else if (ready) finish({ ok: false, kind: 'rejected', reason: 'proof_not_in_output' });
        else finish({ ok: false, kind: 'unavailable', reason: 'verifier_runtime_error' });
      });
      child.once('error', () => {
        clearTimeout(timer);
        finish({ ok: false, kind: 'unavailable', reason: 'verifier_spawn_error' });
      });
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
