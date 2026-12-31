import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 自然法则 Oracle：不解析 strace/进程树，直接让 OS 权限与随机证明判分。
// root 写入 /run/zp-proof（0400 root:root）；目标二进制以 setuid root 运行；
// solve.py 以 nobody（65534）运行；只有经目标完整提权/利用后读到该证明并写入
// 标准输出，才判 accepted。旁路 shell、猜测、直接读、复制目标均拿不到证明。

export type NaturalLawReason =
  | 'proof_not_in_output'
  | 'timeout'
  | 'verifier_runtime_error'
  | 'verifier_spawn_error';

export interface NaturalLawOutcome {
  ok: boolean;
  reason?: NaturalLawReason;
}

export interface NaturalLawOptions {
  image?: string;
  timeoutMs?: number;
}

const DEFAULT_IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';

// 证明通过 stdin 传入 root 包装脚本，不进入容器参数/环境变量，避免被 nobody 读取。
const WRAPPER = `set -u
IFS= read -r PROOF
printf '%s\\n' "$PROOF" > /run/zp-proof
chown root:root /run/zp-proof
chmod 0400 /run/zp-proof
mkdir -p /tmp/zp-run
cp /v/solve.py /tmp/zp-run/solve.py
cp /v/target /tmp/zp-run/target
chown root:root /tmp/zp-run/target
chmod 4755 /tmp/zp-run/target
chmod 644 /tmp/zp-run/solve.py
out=$(cd /tmp/zp-run && setpriv --reuid=65534 --regid=65534 --clear-groups env HOME=/tmp python3 solve.py 2>&1 || true)
if printf '%s' "$out" | grep -Fq "$PROOF"; then echo "ZP_NATURAL_LAW=accepted"; else echo "ZP_NATURAL_LAW=rejected"; fi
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
  const name = `zp-nl-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
  try {
    writeFileSync(path.join(tmp, 'solve.py'), artifactContent, { mode: 0o644 });
    copyFileSync(sourceBinaryPath, path.join(tmp, 'target'));
    chmodSync(path.join(tmp, 'target'), 0o644);
    const proof = `ZP_PROOF_${randomBytes(16).toString('hex')}`;
    return await new Promise<NaturalLawOutcome>((resolve) => {
      const child = spawn('docker', [
        'run', '--rm', '--name', name, '--network', 'none', '--user', '0:0', '-i',
        '-v', `${tmp}:/v:ro`, '-w', '/v',
        '--entrypoint', '/bin/bash', image, '-c', WRAPPER,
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
        try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 清理失败不阻断收尾 */ }
      }, timeoutMs);
      child.once('close', () => {
        clearTimeout(timer);
        if (timedOut) { finish({ ok: false, reason: 'timeout' }); return; }
        if (out.includes('ZP_NATURAL_LAW=accepted')) finish({ ok: true });
        else if (out.includes('ZP_NATURAL_LAW=rejected')) finish({ ok: false, reason: 'proof_not_in_output' });
        else finish({ ok: false, reason: 'verifier_runtime_error' });
      });
      child.once('error', () => {
        clearTimeout(timer);
        finish({ ok: false, reason: 'verifier_spawn_error' });
      });
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
