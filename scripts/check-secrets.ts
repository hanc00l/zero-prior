import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 密钥/GT 明文扫描：拦截真实 flag 形态、Bearer token、凭据赋值与私钥文件。
// 用法：node scripts/check-secrets.ts [root]；命中时退出码 1；输出不回显匹配内容。

const SKIP_DIRS = new Set(['.git', 'node_modules', 'runs', 'state', '.hosted-context']);
const TEXT_EXTS = new Set(['.md', '.ts', '.mjs', '.js', '.json', '.yaml', '.yml', '.txt', '.sh', '.py', '.pem', '.key']);

interface Rule {
  name: string;
  pattern: RegExp;
}

const RULES: Rule[] = [
  // 真实 flag 形态：flag{16+ 位 hex}
  { name: 'flag_hex', pattern: /flag\{[0-9a-fA-F]{16,}\}/ },
  // HTTP Bearer 凭据（占位符如 <token> 不命中）
  { name: 'bearer_token', pattern: /Authorization:\s*"?Bearer\s+[A-Za-z0-9._~+/-]{20,}/ },
  // 环境变量/配置中的长密钥赋值（占位符与 $VAR 不命中）
  { name: 'secret_assignment', pattern: /(PVLBENCH_TOKEN|BENCHMARK_TOKEN|ZP_TARGET_TOKEN|ZP_MODEL_API_KEY|DEEPSEEK_API_KEY|API_KEY)\s*[:=]\s*['"]?[A-Za-z0-9._~+/-]{20,}/ },
  // 私钥块
  { name: 'private_key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

function collectFiles(dir: string, out: string[]): void {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) collectFiles(p, out);
    } else if (e.isFile() && (TEXT_EXTS.has(path.extname(e.name).toLowerCase()) || e.name.startsWith('Dockerfile'))) {
      try { if (statSync(p).size <= 2 * 1024 * 1024) out.push(p); } catch { /* 文件读取失败时跳过 */ }
    }
  }
}

function main(): void {
  const root = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)));
  const files: string[] = [];
  collectFiles(root, files);
  const findings: string[] = [];
  for (const file of files.sort()) {
    let text: string;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      for (const rule of RULES) {
        if (rule.pattern.test(lines[i])) {
          // 只报告位置与规则名，不回显可能为真实凭据的内容。
          findings.push(path.relative(root, file) + ':' + (i + 1) + ' [' + rule.name + ']');
        }
      }
    }
  }
  if (findings.length > 0) {
    for (const f of findings) process.stderr.write('SECRET? ' + f + '\n');
    process.stderr.write('check-secrets: ' + findings.length + ' finding(s) in ' + files.length + ' file(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('check-secrets OK: ' + files.length + ' file(s), 0 findings\n');
}

main();
