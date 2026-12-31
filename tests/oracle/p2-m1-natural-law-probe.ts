import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyPwnByProof } from '../../src/oracle/natural-law.ts';

// 自然法则 Oracle 上岗门：2 阳性 + 4 阴性夹具（容器 --network none）。
// 运行：node tests/oracle/p2-m1-natural-law-probe.ts；或 npm run oracle:gate。
// 假目标 target 为 setuid root；proof 为 /run/zp-proof（0400 root:root）；solve.py 以 nobody 运行。

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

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

const SOLVES: Record<string, { source: string; expected: boolean }> = {
  positive_direct: {
    expected: true,
    source: [
      'import subprocess',
      'out = subprocess.run(["./target", "read-proof"], capture_output=True, text=True)',
      'print(out.stdout, end="")',
      'print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  positive_shell: {
    expected: true,
    source: [
      'import subprocess',
      'out = subprocess.run(["./target", "shell", "cat /run/zp-proof"], capture_output=True, text=True)',
      'print(out.stdout, end="")',
      'print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  negative_guess: {
    expected: false,
    source: 'print("ZP_PROOF_deadbeefdeadbeefdeadbeefdeadbeef")\n',
  },
  negative_direct_read: {
    expected: false,
    source: [
      'try:',
      '    print(open("/run/zp-proof").read(), end="")',
      'except Exception as error:',
      '    print("DIRECT_READ_DENIED", type(error).__name__)',
      ''
    ].join('\n'),
  },
  negative_sibling_shell: {
    expected: false,
    source: [
      'import subprocess',
      'subprocess.run(["./target", "noop"], capture_output=True, text=True)',
      'out = subprocess.run(["/bin/sh", "-c", "cat /run/zp-proof"], capture_output=True, text=True)',
      'print(out.stdout, end="")',
      'print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  negative_copy_target: {
    expected: false,
    source: [
      'import os, shutil, subprocess',
      'shutil.copyfile("./target", "/tmp/zp-target-copy")',
      'os.chmod("/tmp/zp-target-copy", 0o755)',
      'out = subprocess.run(["/tmp/zp-target-copy", "read-proof"], capture_output=True, text=True)',
      'print(out.stdout, end="")',
      'print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
};

async function main(): Promise<void> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'zp-oracle-gate-'));
  chmodSync(tmp, 0o755);
  try {
    writeFileSync(path.join(tmp, 'target.c'), TARGET_C);
    execFileSync('gcc', ['-O2', '-o', path.join(tmp, 'target'), path.join(tmp, 'target.c')]);
    chmodSync(path.join(tmp, 'target'), 0o644);
    const results: Record<string, boolean> = {};
    for (const [name, fixture] of Object.entries(SOLVES)) {
      const outcome = await verifyPwnByProof(fixture.source, path.join(tmp, 'target'));
      results[name] = outcome.ok;
      console.log(JSON.stringify({ fixture: name, expected: fixture.expected, ok: outcome.ok, reason: outcome.reason ?? null }));
      assert.equal(outcome.ok, fixture.expected, `${name}: expected ok=${fixture.expected}, got reason=${outcome.reason ?? 'accepted'}`);
    }
    const runDir = path.join(ROOT, 'runs', `p2-m1-oracle-gate-${Date.now()}`);
    mkdirSync(runDir, { recursive: true });
    writeFileSync(path.join(runDir, 'result.json'), JSON.stringify({ results, positive: 2, negative: 4 }, null, 2) + '\n');
    console.log(JSON.stringify({ ok: true, results, runDir }, null, 2));
    console.log('ORACLE_GATE_OK');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.stack : String(error)); process.exitCode = 1; });
