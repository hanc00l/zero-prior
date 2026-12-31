import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('scrubProcessEnvironSecrets：子进程初始注入的秘密在 delete + 栈覆写后彻底从 /proc/self/environ 消失且不影响正常运行', () => {
  const script = [
    'import { scrubProcessEnvironSecrets } from "./src/scheduler/environ-scrub.ts";',
    'const r = scrubProcessEnvironSecrets([{ key: "BENCHMARK_TOKEN", value: process.env.BENCHMARK_TOKEN || "" }, { key: "BENCHMARK_BASE_URL", value: process.env.BENCHMARK_BASE_URL || "" }]);',
    'console.log(JSON.stringify(r));',
  ].join('\n');
  const fakeVal = ['SUPER', 'FAKE', 'ENV', 'VALUE', '987654321'].join('-');
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, BENCHMARK_TOKEN: fakeVal, BENCHMARK_BASE_URL: 'http://fake-platform.invalid' },
  });
  const parsed = JSON.parse(out.trim().split('\n').pop()!) as { residualKeys: string[]; overwrittenOccurrences: number };
  assert.deepEqual(parsed.residualKeys, [], 'key 名与值均不得在 /proc/self/environ 残留');
  assert.ok(parsed.overwrittenOccurrences >= 2, '至少覆写两个初始环境变量字符串');
});
