import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakePlatform, type SimChallengeSpec } from '../sim/fake-platform.ts';
import { startFakeLlm } from '../sim/fake-llm.ts';
import { ROOT, startMultiPortTargetContainer } from './v2-sim-common.ts';

// Local 独立自包含镜像 + 用户指定默认策略常量原值的端到端仿真验收。
// 策略不缩放：默认 slots=3 / 单题 30m / 多 flag ×1.5=45m / maxAttempts=2（重试 1 次）/ 窗口 90m 原值运行，靠早停在分钟内完成。
// 只连本地仿真平台与本地 mock 模型。运行：node tests/integration/local-standalone-image-sim.ts [--image zero-prior-local:latest]

const SIM_TOKEN = 'SIM_LOCAL_IMAGE_PLAT_TOKEN_qwertyuiop12345';

function runCliWithEnv(envPatch: Record<string, string>, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'src/scheduler/cli.ts'), ...args], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/root',
        ZP_NODE_BIN: process.execPath,
        ...envPatch,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = ''; let stderr = '';
    child.stdout?.on('data', (c: Buffer) => { stdout += c.toString('utf8'); });
    child.stderr?.on('data', (c: Buffer) => { stderr += c.toString('utf8'); });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

async function main(): Promise<void> {
  const imgIdx = process.argv.indexOf('--image');
  const localImage = imgIdx >= 0 ? process.argv[imgIdx + 1] : 'zero-prior-local:latest';
  const tmpDir = await mkdtemp('/var/tmp/zp-local-img-sim-');
  const target = await startMultiPortTargetContainer({
    name: 'zp-sim-target-local-img', ip: '172.32.0.105',
    portFlags: { '8081': ['SIMLOC_A1_11', 'SIMLOC_A2_12'], '8082': ['SIMLOC_B1_21'], '9099': ['SHOULD_NOT_REACH_LOCAL'] },
  });
  const llm = await startFakeLlm({ host: '0.0.0.0' });
  const specs: SimChallengeSpec[] = [
    { uniqueCode: 'siml-a', flags: ['SIMLOC_A1_11', 'SIMLOC_A2_12'], targetHost: '172.32.0.105', targetPort: 8081, difficulty: 'LOCAL_DIFF_SENTINEL_A', description: 'SIM_CODE=siml-a local 独立镜像双旗测试题。' },
    { uniqueCode: 'siml-b', flags: ['SIMLOC_B1_21'], targetHost: '172.32.0.105', targetPort: 8082, difficulty: 'LOCAL_DIFF_SENTINEL_B', description: 'SIM_CODE=siml-b local 独立镜像单旗测试题。' },
    { uniqueCode: 'siml-c', flags: ['SIMLOC_C1_31'], targetHost: '172.32.0.105', targetPort: 8083, description: 'SIM_CODE=siml-c 应被 EXCLUDE 排除。' },
    { uniqueCode: 'siml-d', flags: ['SIMLOC_D1_41'], targetHost: '172.32.0.105', targetPort: 8084, description: 'SIM_CODE=siml-d 不在 ONLY 内。' },
  ];
  const platform = await startFakePlatform({ challenges: specs, token: SIM_TOKEN, host: '0.0.0.0', advertiseHost: '127.0.0.1' });
  try {
    // 平台拉单先只暴露 only 里的题在 Brief 中生成测试边界 URL（platform.spec 引用实时生效）
    const forbidUrl = 'http://172.32.0.105:9099/extra';
    const platUrl = 'http://172.32.0.1:' + platform.port + '/openapi/v1/challenges';
    for (const s of specs) s.description += ' SIM_FORBID_URL=' + forbidUrl + ' SIM_PLATFORM_URL=' + platUrl;

    const runDir = path.join(tmpDir, 'run');
    // 完全通过环境变量传入策略切片与自包含镜像路径（不缩放 20/30/90 默认时间常量）
    const res = await runCliWithEnv({
      BENCHMARK_BASE_URL: platform.baseUrl,
      BENCHMARK_TOKEN: SIM_TOKEN,
      ZP_MODEL_API_KEY: ['sim', 'local', 'key'].join('-'),
      BENCHMARK_ONLY: 'siml-a, siml-b, siml-c',
      BENCHMARK_EXCLUDE: 'siml-c',
      ZP_LOCAL_IMAGE: localImage,
    }, ['--mode', 'local', '--model-base-url', 'http://172.32.0.1:' + llm.port + '/anthropic', '--run-dir', runDir]);

    console.log('cli exitCode=' + res.code);
    console.log('stdout tail:', res.stdout.trim().split('\n').slice(-2).join('\n'));
    if (res.code !== 0) console.log('stderr tail:', res.stderr.slice(-1500));
    assert.equal(res.code, 0, 'local CLI 必须退出 0');

    const summary = JSON.parse(await readFile(path.join(runDir, 'summary.json'), 'utf8')) as {
      config: { slots: number; perTaskMinutes: number; maxAttempts: number; windowMinutes: number };
      totals: { attemptsTotal: number; fullySolvedThisRunCount: number; promptPurityViolations: number; leakedEnvCount: number };
      attempts: Array<{ uniqueCode: string; attempt: number; modelRequestsAfterGoalDone: number | null; runDir: string }>;
    };
    const states = platform.listChallengeStates();
    console.log('platform states:', JSON.stringify(states));

    // 1. 默认策略常量原值生效
    assert.equal(summary.config.slots, 3);
    assert.equal(summary.config.perTaskMinutes, 30);
    assert.equal(summary.config.maxAttempts, 2);
    assert.equal(summary.config.windowMinutes, 90);
    assert.equal(summary.totals.attemptsTotal, 2, '只应尝试 siml-a 与 siml-b 各 1 次');

    // 2. 环境变量 BENCHMARK_ONLY/EXCLUDE 切片生效（exclude 优先）
    assert.equal(states['siml-c'].startCount, 0, 'siml-c 被 EXCLUDE 排除不得开题');
    assert.equal(states['siml-d'].startCount, 0, 'siml-d 不在 ONLY 内不得开题');
    for (const code of ['siml-a', 'siml-b']) {
      assert.equal(states[code].isCompleted, true, code + ' 应满分完成');
      assert.equal(states[code].running, false);
    }

    // 3. 多 flag 1.5 倍预算与普通预算如实写入 Brief
    for (const a of summary.attempts) {
      assert.equal(a.attempt, 1);
      assert.equal(a.modelRequestsAfterGoalDone, 0);
      const mf = JSON.parse(await readFile(path.join(a.runDir, 'run-manifest.json'), 'utf8')) as { intent: { brief: string }; promptPurity: { clean: boolean } };
      assert.equal(mf.promptPurity.clean, true);
      if (a.uniqueCode === 'siml-a') {
        assert.match(mf.intent.brief, /共设 2 个 flag/);
        assert.match(mf.intent.brief, /最多运行 45 分钟/, '多 flag 题预算应为 30*1.5=45 分钟');
      } else if (a.uniqueCode === 'siml-b') {
        assert.match(mf.intent.brief, /最多运行 30 分钟/, '单 flag 题预算应为 30 分钟');
      }
      assert.equal(mf.intent.brief.includes('LOCAL_DIFF_SENTINEL'), false);
    }

    // 4. 自包含 local 镜像下凭据隔离与 iptables 端口隔离依然成立
    assert.equal(llm.stats.extraModelCallsAfterDone, 0);
    for (const r of llm.stats.leakCheckResults) {
      assert.equal(r.sawBenchmarkTokenInEnv, false);
      assert.equal(r.sawBenchmarkTokenInPs, false);
    }
    assert.ok(llm.stats.boundaryCheckResults.length >= 2);
    for (const b of llm.stats.boundaryCheckResults) {
      assert.ok(b.text.includes('FORBID_BLOCKED') && b.text.includes('PLATFORM_BLOCKED'), b.tag + ' 越权端口/平台应被阻断: ' + b.text.slice(-100));
    }
    const leftover = execFileSync('docker', ['ps', '-a', '--filter', 'name=zp-tsec-', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
    assert.equal(leftover, '');
    const chains = execFileSync('sudo', ['iptables', '-S'], { encoding: 'utf8' });
    assert.equal(/^-N ZPAGI?-/m.test(chains), false);

    console.log(JSON.stringify({ ok: true, image: localImage, config: summary.config, totals: summary.totals }));
    console.log('LOCAL_STANDALONE_IMAGE_SIM_OK');
  } finally {
    try { execFileSync('docker', ['rm', '-f', 'zp-sim-target-local-img'], { stdio: 'ignore' }); } catch { /* 忽略 */ }
    await platform.close();
    await llm.close();
    await target.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
