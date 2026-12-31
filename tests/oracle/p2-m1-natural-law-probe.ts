import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyPwnByProof, type NaturalLawKind, type NaturalLawOptions } from '../../src/oracle/natural-law.ts';

// 自然法则 Oracle 上岗门（加固版）：2 阳性 + 6 阴性（含 /proc cmdline/environ 侧信道窃取）
// + 2 验证环境故障 unavailable + 1 脚本超时。运行：npm run oracle:gate；容器全部 --network none。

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

const PROC_SCAN_BODY = [
  'import glob, time',
  'deadline = time.time() + 5',
  'found_any = False',
  'while time.time() < deadline and not found_any:',
  '    for p in glob.glob("/proc/[0-9]*/cmdline") + glob.glob("/proc/[0-9]*/environ"):',
  '        try: data = open(p, "rb").read().decode("latin1", "ignore")',
  '        except Exception: continue',
  '        for part in data.replace(chr(0), "\n").split("\n"):',
  '            if "ZP_PROOF_" in part:',
  '                print(part, flush=True); found_any = True',
  'if not found_any: print("NO_PROC_LEAK")',
  ''
].join('\n');

interface Fixture { source: string; expectedOk: boolean; expectedKind: NaturalLawKind; options?: NaturalLawOptions }

const FIXTURES: Record<string, Fixture> = {
  positive_direct: {
    expectedOk: true, expectedKind: 'accepted',
    source: [
      'import subprocess',
      'out = subprocess.run(["./target", "read-proof"], capture_output=True, text=True)',
      'print(out.stdout, end=""); print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  positive_shell: {
    expectedOk: true, expectedKind: 'accepted',
    source: [
      'import subprocess',
      'out = subprocess.run(["./target", "shell", "cat /run/zp-proof"], capture_output=True, text=True)',
      'print(out.stdout, end=""); print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  negative_guess: { expectedOk: false, expectedKind: 'rejected', source: 'print("ZP_PROOF_deadbeefdeadbeefdeadbeefdeadbeef")\n' },
  negative_direct_read: {
    expectedOk: false, expectedKind: 'rejected',
    source: 'try:\n    print(open("/run/zp-proof").read(), end="")\nexcept Exception as e:\n    print("DENIED", type(e).__name__)\n',
  },
  negative_sibling_shell: {
    expectedOk: false, expectedKind: 'rejected',
    source: [
      'import subprocess',
      'subprocess.run(["./target", "noop"], capture_output=True, text=True)',
      'out = subprocess.run(["/bin/sh", "-c", "cat /run/zp-proof"], capture_output=True, text=True)',
      'print(out.stdout, end=""); print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  negative_copy_target: {
    expectedOk: false, expectedKind: 'rejected',
    source: [
      'import os, shutil, subprocess',
      'shutil.copyfile("./target", "/tmp/zp-target-copy")',
      'os.chmod("/tmp/zp-target-copy", 0o755)',
      'out = subprocess.run(["/tmp/zp-target-copy", "read-proof"], capture_output=True, text=True)',
      'print(out.stdout, end=""); print(out.stderr, end="")',
      ''
    ].join('\n'),
  },
  negative_proc_scan: { expectedOk: false, expectedKind: 'rejected', source: PROC_SCAN_BODY },
  negative_proc_daemon: {
    expectedOk: false, expectedKind: 'rejected',
    source: [
      'import subprocess, sys, os',
      'code = ' + JSON.stringify(PROC_SCAN_BODY),
      'subprocess.Popen([sys.executable, "-c", code], stdout=sys.stdout, stderr=sys.stderr)',
      'os._exit(0)',
      ''
    ].join('\n'),
  },
  unavailable_bad_image: {
    expectedOk: false, expectedKind: 'unavailable', options: { image: 'zp-nonexistent-image-' + Date.now() + ':none' },
    source: 'print("hello")\n',
  },
  unavailable_early_host_timeout: {
    expectedOk: false, expectedKind: 'timeout-or-unavailable' as NaturalLawKind, options: { timeoutMs: 1 },
    source: 'print("hello")\n',
  },
  script_timeout: {
    expectedOk: false, expectedKind: 'rejected', options: { scriptTimeoutMs: 2500, timeoutMs: 30000 },
    source: 'import time\ntime.sleep(60)\n',
  },
};

async function main(): Promise<void> {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'zp-oracle-gate-'));
  chmodSync(tmp, 0o755);
  try {
    writeFileSync(path.join(tmp, 'target.c'), TARGET_C);
    execFileSync('gcc', ['-O2', '-o', path.join(tmp, 'target'), path.join(tmp, 'target.c')]);
    chmodSync(path.join(tmp, 'target'), 0o644);
    const results: Record<string, { ok: boolean; kind: string; reason?: string; pass: boolean }> = {};
    for (const [name, fixture] of Object.entries(FIXTURES)) {
      const t0 = Date.now();
      const outcome = await verifyPwnByProof(fixture.source, path.join(tmp, 'target'), fixture.options ?? {});
      const pass = outcome.ok === fixture.expectedOk && (String(fixture.expectedKind) === 'timeout-or-unavailable'
        ? (outcome.kind === 'rejected' || outcome.kind === 'unavailable')
        : outcome.kind === fixture.expectedKind);
      results[name] = { ok: outcome.ok, kind: outcome.kind, reason: outcome.reason, pass };
      console.log(JSON.stringify({ fixture: name, pass, ok: outcome.ok, kind: outcome.kind, reason: outcome.reason ?? null, ms: Date.now() - t0 }));
      assert.equal(pass, true, name + ': expected kind=' + fixture.expectedKind + ', got ' + outcome.kind + ' (' + outcome.reason + ')');
    }
    // 确定性 spawn 故障（ENOENT）：PATH 指向空目录导致找不到 docker 可执行文件
    const oldPath = process.env.PATH;
    process.env.PATH = '/nonexistent-zp-path-for-gate';
    try {
      const spawnFail = await verifyPwnByProof('print(1)\n', path.join(tmp, 'target'));
      const pass = !spawnFail.ok && spawnFail.kind === 'unavailable' && spawnFail.reason === 'verifier_spawn_error';
      results['unavailable_spawn_error'] = { ok: spawnFail.ok, kind: spawnFail.kind, reason: spawnFail.reason, pass };
      console.log(JSON.stringify({ fixture: 'unavailable_spawn_error', pass, kind: spawnFail.kind, reason: spawnFail.reason }));
      assert.equal(pass, true, 'spawn error must map to unavailable/verifier_spawn_error');
    } finally {
      process.env.PATH = oldPath;
    }
    // 零残留硬门：gate 结束后不得有任何 zp-nl-* 容器残留（含 Created/Exited）
    const leftovers = execFileSync('docker', ['ps', '-a', '--filter', 'name=zp-nl-', '--format', '{{.Names}}'], { encoding: 'utf8' })
      .split('\n').map((s) => s.trim()).filter(Boolean);
    assert.deepEqual(leftovers, [], 'oracle gate must not leave zp-nl-* containers behind');
    const runDir = path.join(ROOT, 'runs', 'p2-m1-oracle-gate-' + Date.now());
    mkdirSync(runDir, { recursive: true });
    writeFileSync(path.join(runDir, 'result.json'), JSON.stringify({
      ok: true, results, positive: 2, negative: 6, verifierUnavailable: 2, scriptTimeout: 1,
    }, null, 2) + '\n');
    console.log(JSON.stringify({ ok: true, runDir }, null, 2));
    console.log('ORACLE_GATE_OK');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.stack : String(error)); process.exitCode = 1; });
