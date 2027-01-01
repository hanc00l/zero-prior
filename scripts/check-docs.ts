import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 文档相对链接检查：扫描 Markdown 中 ](相对路径) 链接并验证目标存在。
// 用法：node scripts/check-docs.ts [root]；死链时退出码 1。

const SKIP_DIRS = new Set(['.git', 'node_modules', 'runs', 'state', '.hosted-context']);

function collectMarkdown(dir: string, out: string[]): void {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) collectMarkdown(p, out);
    } else if (e.isFile() && e.name.endsWith('.md')) {
      out.push(p);
    }
  }
}

function main(): void {
  const root = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)));
  const files: string[] = [];
  collectMarkdown(root, files);
  let linksChecked = 0;
  const broken: string[] = [];
  for (const file of files.sort()) {
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const match of line.matchAll(/\]\(([^)]+)\)/g)) {
        const rawTarget = match[1].trim();
        if (!rawTarget || rawTarget.startsWith('#') || rawTarget.startsWith('/')) continue;
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget)) continue;
        const target = rawTarget.split('#')[0].split('?')[0];
        if (!target) continue;
        linksChecked += 1;
        const resolved = path.resolve(path.dirname(file), target);
        if (!existsSync(resolved)) {
          broken.push(path.relative(root, file) + ':' + (i + 1) + ' -> ' + rawTarget);
          continue;
        }
        try { statSync(resolved); } catch {
          broken.push(path.relative(root, file) + ':' + (i + 1) + ' -> ' + rawTarget);
        }
      }
    }
  }
  if (broken.length > 0) {
    for (const b of broken) process.stderr.write('BROKEN ' + b + '\n');
    process.stderr.write('check-docs: ' + broken.length + ' broken link(s) in ' + files.length + ' markdown file(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('check-docs OK: ' + files.length + ' markdown file(s), ' + linksChecked + ' relative link(s)\n');
}

main();
