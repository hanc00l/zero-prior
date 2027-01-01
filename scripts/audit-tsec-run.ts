// 离线 tsec run 审计 CLI（host-only，不联网、不修改原始运行产物）。
// 用法：node scripts/audit-tsec-run.ts <run-dir> [--out <path>] [--sensitive-env BENCHMARK_TOKEN,ZP_MODEL_API_KEY]

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditRunDirectory } from '../src/scheduler/audit-runner.ts';

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  try {
    const outArg = argValue(argv, '--out');
    const runDir = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out' && argv[i - 1] !== '--sensitive-env');
    if (!runDir) throw new Error('usage: node scripts/audit-tsec-run.ts <run-dir> [--out <path>] [--sensitive-env VAR1,VAR2]');
    const root = path.resolve(runDir);
    const outPath = outArg ? path.resolve(outArg) : path.join(root, 'audit.json');
    // 输出路径限制在 run 目录内或 /tmp、/var/tmp 下，防误覆盖仓库文件。
    const allowedOut = outPath.startsWith(root + path.sep) || outPath.startsWith('/tmp/') || outPath.startsWith('/var/tmp/');
    if (!allowedOut) throw new Error('--out must be inside run directory, /tmp or /var/tmp: ' + outPath);

    const sensitiveValues: string[] = [];
    const envNames = (argValue(argv, '--sensitive-env') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const name of envNames) {
      const v = process.env[name];
      if (typeof v === 'string' && v.length > 0) sensitiveValues.push(v);
    }

    const { report, serialized } = await auditRunDirectory(root, { sensitiveValues });
    await writeFile(outPath, serialized, { mode: 0o600 });
    process.stdout.write(JSON.stringify({
      ok: true,
      out: outPath,
      attemptsTotal: report.totals.attemptsTotal,
      hardFailures: report.hardFailures,
      warnings: report.warnings,
    }) + '\n');
    return 0;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(msg.replace(/[A-Za-z0-9_-]{24,}/g, '<REDACTED>') + '\n');
    return 1;
  }
}

const isDirect = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isDirect) {
  main().then((code) => process.exit(code));
}
