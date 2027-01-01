import { readFileSync } from 'node:fs';
import path from 'node:path';
import { summarizeRuns, type RunRecordInput } from '../src/metrics/summarize.ts';

// Report-as-Code：从 run 目录列表汇总原始指标，禁止手抄数字进报告。
// 用法：node scripts/aggregate-runs.ts <runDir1> [runDir2 ...]
//   或  node scripts/aggregate-runs.ts --dirs-file <每行一个目录的文件>

function loadRecord(dir: string): RunRecordInput {
  const summary = JSON.parse(readFileSync(path.join(dir, 'run-summary.json'), 'utf8'));
  const metrics = JSON.parse(readFileSync(path.join(dir, 'metrics.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(path.join(dir, 'run-manifest.json'), 'utf8'));
  return { dir, summary, metrics, manifest };
}

function main(): void {
  const args = process.argv.slice(2);
  let dirs: string[] = [];
  if (args[0] === '--dirs-file' && args[1]) {
    dirs = readFileSync(args[1], 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  } else {
    dirs = args.filter((s) => !s.startsWith('--'));
  }
  if (dirs.length === 0) throw new Error('usage: node scripts/aggregate-runs.ts <runDir...> | --dirs-file <file>');
  const rows = dirs.map(loadRecord);
  process.stdout.write(JSON.stringify(summarizeRuns(rows), null, 2) + '\n');
}

main();
