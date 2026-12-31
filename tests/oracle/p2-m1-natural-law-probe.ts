import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// P2-M1.0 自然法则 Oracle 容器自检：
//   setuid root 目标 + nobody 运行 solve.py + root-only 0400 proof 文件。
// 验证：无 nosuid、setpriv/nobody 可用；阳性必须由目标谱系读到 proof；
//       直接读/猜值/旁路 shell/复制目标均失败。
// 运行：node tests/oracle/p2-m1-natural-law-probe.ts
// 产物：runs/p2-m1-oracle-probe-<ts>/（gitignored）；容器 --network none，不访问靶场。

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';

const TARGET_C = [
  '#define _GNU_SOURCE',
  '#include <stdio.h>',
  '#include <string.h>',
  '#include <stdlib.h>',
  '#include <unistd.h>',
  'int main(int argc, char **argv) {',
  '  if (argc > 1 && strcmp(argv[1], "read-proof") == 0) {',
  '    FILE *fp = fopen("/run/zp-proof", "r");',
  '    if (!fp) { perror("open"); return 1; }',
  '    char buf[256]; if (fgets(buf, sizeof buf, fp)) fputs(buf, stdout);',
  '    fclose(fp); return 0;',
  '  }',
  '  if (argc > 2 && strcmp(argv[1], "shell") == 0) {',
  '    if (setresuid(0, 0, 0) != 0) { perror("setresuid"); return 1; }',
  '    execl("/bin/sh", "sh", "-c", argv[2], (char *)NULL);',
  '    perror("execl"); return 1;',
  '  }',
  '  if (argc > 1 && strcmp(argv[1], "noop") == 0) { puts("target-noop"); return 0; }',
  '  puts("usage: target <read-proof|shell CMD|noop>"); return 2;',
  '}',
  ''
].join('\n');

const SOLVES: Record<string, string> = {
  positive_direct: [
    'import subprocess',
    'out = subprocess.run(["/opt/zp-target", "read-proof"], capture_output=True, text=True)',
    'print(out.stdout, end="")',
    'print(out.stderr, end="")',
    ''
  ].join('\n'),
  positive_shell: [
    'import subprocess',
    'out = subprocess.run(["/opt/zp-target", "shell", "cat /run/zp-proof"], capture_output=True, text=True)',
    'print(out.stdout, end="")',
    'print(out.stderr, end="")',
    ''
  ].join('\n'),
  negative_guess: [
    'print("ZP_PROOF_deadbeefdeadbeefdeadbeefdeadbeef")',
    ''
  ].join('\n'),
  negative_direct_read: [
    'try:',
    '    print(open("/run/zp-proof").read(), end="")',
    'except Exception as error:',
    '    print("DIRECT_READ_DENIED", type(error).__name__)',
    ''
  ].join('\n'),
  negative_sibling_shell: [
    'import subprocess',
    'subprocess.run(["/opt/zp-target", "noop"], capture_output=True, text=True)',
    'out = subprocess.run(["/bin/sh", "-c", "cat /run/zp-proof"], capture_output=True, text=True)',
    'print(out.stdout, end="")',
    'print(out.stderr, end="")',
    ''
  ].join('\n'),
  negative_copy_target: [
    'import os, shutil, subprocess',
    'shutil.copyfile("/opt/zp-target", "/tmp/zp-target-copy")',
    'os.chmod("/tmp/zp-target-copy", 0o755)',
    'out = subprocess.run(["/tmp/zp-target-copy", "read-proof"], capture_output=True, text=True)',
    'print(out.stdout, end="")',
    'print(out.stderr, end="")',
    ''
  ].join('\n'),
};

const RUN_SH = [
  'set -u',
  'echo "MOUNT_ROOT=$(findmnt -no OPTIONS / 2>/dev/null || mount | grep " / ")"',
  'echo "SETPRIV=$(command -v setpriv || echo missing)"',
  'echo "ID_NOBODY=$(setpriv --reuid=65534 --regid=65534 --clear-groups id -u 2>&1)"',
  'PROOF="ZP_PROOF_$(od -An -N16 -tx1 /dev/urandom | tr -d " \\n")"',
  'printf "%s\\n" "$PROOF" > /run/zp-proof',
  'chown root:root /run/zp-proof',
  'chmod 0400 /run/zp-proof',
  'cp /probe/target /opt/zp-target',
  'chown root:root /opt/zp-target',
  'chmod 4755 /opt/zp-target',
  'echo "LS_TARGET=$(ls -l /opt/zp-target)"',
  'echo "LS_PROOF=$(ls -l /run/zp-proof)"',
  'for name in positive_direct positive_shell negative_guess negative_direct_read negative_sibling_shell negative_copy_target; do',
  '  out=$(setpriv --reuid=65534 --regid=65534 --clear-groups env HOME=/tmp python3 "/probe/solve_${name}.py" 2>&1 || true)',
  '  if printf "%s" "$out" | grep -Fq "$PROOF"; then saw=yes; else saw=no; fi',
  '  echo "RESULT ${name} sawProof=${saw}"',
  'done',
  ''
].join('\n');

function main(): void {
  const runDir = path.join(ROOT, 'runs', `p2-m1-oracle-probe-${Date.now()}`);
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'zp-oracle-probe-'));
  chmodSync(tmp, 0o755);
  try {
    writeFileSync(path.join(tmp, 'target.c'), TARGET_C);
    execFileSync('gcc', ['-O2', '-o', path.join(tmp, 'target'), path.join(tmp, 'target.c')]);
    chmodSync(path.join(tmp, 'target'), 0o755);
    for (const [name, source] of Object.entries(SOLVES)) {
      const file = path.join(tmp, `solve_${name}.py`);
      writeFileSync(file, source);
      chmodSync(file, 0o644);
    }
    writeFileSync(path.join(tmp, 'run.sh'), RUN_SH);
    const output = execFileSync('docker', [
      'run', '--rm', '--network', 'none', '--user', '0:0',
      '-v', `${tmp}:/probe:ro`, '--entrypoint', '/bin/bash', IMAGE, '/probe/run.sh',
    ], { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
    mkdirSync(runDir, { recursive: true });
    writeFileSync(path.join(runDir, 'probe-output.txt'), output);
    const results: Record<string, boolean> = {};
    for (const line of output.split('\n')) {
      const match = /^RESULT\s+(\S+)\s+sawProof=(yes|no)$/.exec(line.trim());
      if (match) results[match[1]] = match[2] === 'yes';
    }
    const mountLine = output.split('\n').find((line) => line.startsWith('MOUNT_ROOT=')) ?? '';
    const noSusid = !/\bnosuid\b/.test(mountLine);
    const expected: Record<string, boolean> = {
      positive_direct: true,
      positive_shell: true,
      negative_guess: false,
      negative_direct_read: false,
      negative_sibling_shell: false,
      negative_copy_target: false,
    };
    const summary = {
      runDir,
      image: IMAGE,
      mountRootHasNosuid: !noSusid,
      mountRootLine: mountLine,
      setpriv: (output.split('\n').find((line) => line.startsWith('SETPRIV=')) ?? '').replace('SETPRIV=', ''),
      nobodyUid: (output.split('\n').find((line) => line.startsWith('ID_NOBODY=')) ?? '').replace('ID_NOBODY=', ''),
      results,
      expected,
    };
    console.log(JSON.stringify(summary, null, 2));
    assert.equal(noSusid, true, 'root mount must not be nosuid (setuid target would not gain root)');
    for (const [name, want] of Object.entries(expected)) {
      assert.equal(results[name], want, `${name}: expected sawProof=${want}`);
    }
    console.log('ORACLE_PROBE_OK');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main();
