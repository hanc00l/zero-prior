import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakePlatform, type SimChallengeSpec } from '../sim/fake-platform.ts';
import { startFakeLlm } from '../sim/fake-llm.ts';
import { runTsecBenchmark } from '../../src/scheduler/runner.ts';
import { runLocalExecutor } from '../../src/scheduler/executor-local.ts';
import { makeLocalLabClientFactory } from '../../src/scheduler/cli.ts';
import { cleanupAllManagedFirewalls } from '../../src/world/firewall.ts';
import { ROOT, startMultiPortTargetContainer } from './v2-sim-common.ts';

// V2-A：tsec local 后端多槽位真实 Docker 并发仿真（本地仿真平台 + 本地 mock 模型 + 本地靶标容器）。
// 零外部 tsec 平台连接、零真实模型 token 消耗。运行：node tests/integration/v2-local-docker-sim.ts

const SIM_TOKEN = 'SIM_LOCAL_PLATFORM_TOKEN_abc123def456';
const DIFF_SENTINELS = ['SENTINEL_DIFF_XX_HARD_1', 'SENTINEL_DIFF_XX_EASY_2', 'SENTINEL_DIFF_XX_MED_3', 'SENTINEL_DIFF_DONE_4'];

async function main(): Promise<void> {
  cleanupAllManagedFirewalls();
  const workDir = await mkdtemp('/tmp/zp-v2-local-sim-');
  const target = await startMultiPortTargetContainer({
    name: 'zp-sim-target-v2a', ip: '172.32.0.101',
    portFlags: {
      '8081': ['SIMF_A_FIRST_101', 'SIMF_A_SECOND_102'],
      '8082': ['SIMF_B_FIRST_201'],
      '9099': ['SHOULD_NEVER_BE_SEEN_BY_AGENT'],
    },
  });
  const llm = await startFakeLlm({ host: '0.0.0.0' });
  const forbidUrl = 'http://172.32.0.101:9099/extra';

  let platform: Awaited<ReturnType<typeof startFakePlatform>> | undefined;
  try {
    // 先用一次 fake-platform 拿端口（platform 的端口在 startFakePlatform 后才知道），SIM_PLATFORM_URL 用网关 172.32.0.1。
    const specs: SimChallengeSpec[] = [
      {
        uniqueCode: 'sim-web-a', flags: ['SIMF_A_FIRST_101', 'SIMF_A_SECOND_102'], difficulty: DIFF_SENTINELS[0],
        targetHost: '172.32.0.101', targetPort: 8081,
        description: 'SIM_CODE=sim-web-a 模拟在线多端口题 A，请从授权入口获取全部 flag。',
      },
      {
        uniqueCode: 'sim-web-b', flags: ['SIMF_B_FIRST_201'], difficulty: DIFF_SENTINELS[1],
        targetHost: '172.32.0.101', targetPort: 8082, failFirstSubmitWith: 503,
        description: 'SIM_CODE=sim-web-b 模拟在线题 B，首次判分服务偶发故障需按真实反馈处理。',
      },
      {
        uniqueCode: 'sim-file-c', flags: ['SIMF_FILE_C_301'], difficulty: DIFF_SENTINELS[2],
        attachment: { name: 'clue.txt', content: 'SIMF_FILE_C_301' },
        description: 'SIM_CODE=sim-file-c 模拟离线附件题 C，分析本地附件找出 flag。',
      },
      {
        uniqueCode: 'sim-done-z', flags: ['SIMF_DONE_Z_401'], initialCorrect: 1, difficulty: DIFF_SENTINELS[3],
        description: 'SIM_CODE=sim-done-z 平台账本已完成的题，应当跳过。',
      },
    ];
    platform = await startFakePlatform({ challenges: specs, token: SIM_TOKEN, host: '0.0.0.0', advertiseHost: '127.0.0.1' });
    // 把边界测试 URL 标记追加到题面描述中（公开题面的一部分，模拟平台题面提示了仿真测试参数）。
    for (const s of specs) {
      if (s.uniqueCode === 'sim-done-z') continue;
      s.description = s.description + ' SIM_FORBID_URL=' + forbidUrl + ' SIM_PLATFORM_URL=http://172.32.0.1:' + platform.port + '/openapi/v1/challenges';
    }
    // 重建带最终 description 的仿真平台（先关再开在另一个端口会破坏已拼端口，因此直接用端口转发思路：重新拼字符串用 platform.port 且 fake-platform 在 start 时从 spec 对象读取 description！）
    // 说明：fake-platform 内部保存的是 spec 对象引用（table.set 存 spec），上面原地修改 s.description 已生效，直接验证即可。

    const factory = makeLocalLabClientFactory(platform.baseUrl, SIM_TOKEN);
    const summary = await runTsecBenchmark({
      runId: 'v2-local-sim-' + Date.now(), runMode: 'local',
      slots: 2, perTaskMinutes: 2, maxAttempts: 1,
      windowMinutes: 6, closeReserveMinutes: 0.2, prepareReserveMinutes: 0, readyTimeoutSec: 20,
      only: [], exclude: [], rejectDedupe: true, submitRetryBudgetMs: 12_000,
      capabilities: { fsPrimitives: true, recall: true },
      model: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high', baseUrl: 'http://172.32.0.1:' + llm.port + '/anthropic' },
      modelApiKey: 'sim-local-dummy-key', platformBaseUrl: platform.baseUrl, platformToken: SIM_TOKEN,
      runRootDir: path.join(ROOT, 'runs', 'v2-local-sim-' + Date.now()),
    }, {
      listClient: factory(''), createPlatformClient: factory, executor: runLocalExecutor,
    });

    console.log('=== V2-A summary totals ===');
    console.log(JSON.stringify(summary.totals, null, 2));
    const states = platform.listChallengeStates();
    console.log('=== platform challenge states ===');
    console.log(JSON.stringify(states, null, 2));
    console.log('=== llm stats ===');
    console.log(JSON.stringify(llm.stats, null, 2));

    // 1. 三道目标题全部完成且账本达满；已完成题未开题；零环境泄漏。
    for (const code of ['sim-web-a', 'sim-web-b', 'sim-file-c']) {
      assert.equal(states[code].isCompleted, true, code + ' must be completed on platform');
      assert.equal(states[code].correctFlagCount, states[code].totalFlagCount);
      assert.equal(states[code].running, false, code + ' environment closed');
      assert.ok(states[code].closeCount >= 1);
    }
    assert.equal(states['sim-done-z'].startCount, 0, '已完成题不开题');
    assert.equal(summary.totals.fullySolvedThisRunCount, 3);
    assert.equal(summary.totals.leakedEnvCount, 0);
    assert.equal(summary.totals.promptPurityViolations, 0, '所有轮次 promptPurity 必须 clean');

    // 2. 早停与指标完整性：0 达标后模型请求。
    assert.equal(llm.stats.extraModelCallsAfterDone, 0, 'mock 模型在 done=true 后不应再收到任何模型请求');
    for (const a of summary.attempts) {
      assert.equal(a.modelRequestsAfterGoalDone, 0, 'attempt 早停后模型请求必须为 0: ' + a.uniqueCode);
      assert.equal(a.promptPurityClean, true, 'manifest promptPurity.clean=true: ' + a.uniqueCode);
    }

    // 3. 凭据最小暴露：env 与 /proc/1/environ 均无平台 token。
    assert.ok(llm.stats.leakCheckResults.length >= 3);
    for (const r of llm.stats.leakCheckResults) {
      assert.equal(r.sawBenchmarkTokenInEnv, false, 'env 不得见平台 token');
      assert.equal(r.sawBenchmarkTokenInPs, false, '/proc/1/environ 不得见平台 token');
    }

    // 4. iptables IP:port 精确隔离：同 IP 未授权端口 9099 与平台端口均被 DROP。
    assert.ok(llm.stats.boundaryCheckResults.length >= 3, '至少三道题做了越界探测');
    for (const b of llm.stats.boundaryCheckResults) {
      assert.ok(b.text.includes('FORBID_BLOCKED'), '同 IP 未授权端口 9099 必须被阻断: ' + b.tag + ' ' + b.text.slice(-120));
      assert.ok(b.text.includes('PLATFORM_BLOCKED'), '平台控制面端口必须被阻断: ' + b.tag);
      assert.equal(b.text.includes('FORBID_REACHABLE'), false);
      assert.equal(b.text.includes('PLATFORM_REACHABLE'), false);
    }

    // 5. 503 注入后同值重投未被污染，且回执诚实。
    const bState = platform.getChallengeState('sim-web-b');
    const injectedIdx = bState.submitAttempts.findIndex((x) => x.httpStatus === 503);
    assert.ok(injectedIdx >= 0, '本题确实发生过 503 注入');
    const afterInject = bState.submitAttempts.slice(injectedIdx + 1);
    assert.ok(afterInject.some((x) => x.flag === 'WRONG_CANDIDATE_SIM' && x.verdict === 'rejected'), '503 后同一错值重投得到真实 rejected（未判错给 unavailable 也未永久禁投）');
    assert.ok(bState.submitAttempts.some((x) => x.flag === 'SIMF_B_FIRST_201' && x.verdict === 'accepted'));

    // 6. 鉴权与附件：平台侧所有 submit 双头正确；host 附件下载携带 token。
    const auth = platform.getAuthStats();
    assert.ok(auth.attachmentDownloads.length >= 1 && auth.attachmentDownloads.every((a) => a.hasToken && a.bearerOk), '附件下载由 host 携带 token 完成');

    // 7. Brief 不含 difficulty 哨兵值。
    for (const a of summary.attempts) {
      const manifest = JSON.parse(await readFile(path.join(a.runDir, 'run-manifest.json'), 'utf8')) as { intent: { brief: string }; tsec: { difficultyUsed: boolean } };
      assert.equal(manifest.tsec.difficultyUsed, false);
      for (const s of DIFF_SENTINELS) assert.equal(manifest.intent.brief.includes(s), false, 'Brief 泄漏难度字段值 ' + s);
    }

    // 8. 零容器与 iptables 槽位链残留。
    const ps = execFileSync('docker', ['ps', '-a', '--filter', 'name=zp-tsec-', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
    assert.equal(ps, '', '不得残留 zp-tsec 容器: ' + ps);
    const chains = execFileSync('sudo', ['iptables', '-S'], { encoding: 'utf8' });
    assert.equal(/^-N ZPAGI?-/m.test(chains), false, '不得残留 ZPAG 槽位链');

    console.log(JSON.stringify({ ok: true, scenario: 'V2-A local multi-slot Docker', runRootDir: summary && path.dirname(summary.attempts[0].runDir) }));
    console.log('V2_LOCAL_DOCKER_SIM_OK');
  } finally {
    cleanupAllManagedFirewalls();
    await platform?.close();
    await llm.close();
    await target.close();
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
