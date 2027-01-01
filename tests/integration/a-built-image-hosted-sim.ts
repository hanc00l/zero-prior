import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { startFakePlatform, startFakeTargetServer, type SimChallengeSpec } from '../sim/fake-platform.ts';
import { startFakeLlm } from '../sim/fake-llm.ts';
import { ensureAgentNetwork } from '../../src/world/firewall.ts';
import { probeTcpPort } from '../../src/targets/local-lab-protocol.ts';
import { hostLanIpv4 } from './v2-sim-common.ts';

// A 切片验收：使用正式构建出的 Zero-Prior hosted 镜像（零源码/Node/DSH 挂载）跑真实 hosted 入口。
// 运行：node tests/integration/a-built-image-hosted-sim.ts --image zero-prior-hosted:a1 --expect-key-file <key文件>
// 仅连本地仿真平台与本地 mock 模型，不碰真实 tsec 平台与真实模型。

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const IMAGE = argValue('--image') ?? 'zero-prior-hosted:a1';
const KEY_FILE = argValue('--expect-key-file');
if (!KEY_FILE) throw new Error('missing --expect-key-file (expected key file used at image build)');

const SIM_TOKEN = 'SIM_BUILT_IMAGE_PLATFORM_TOKEN_abcdef123456';
const GW_IP = '172.32.0.103';
const GW_NAME = 'zp-sim-gw-built-img';
const RUN_NAME = 'zp-built-hosted-sim';
const NODE_HOST_DIR = '/home/kali/.nvm/versions/node/v26.15.1';
const BASE_IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';

function rmC(name: string): void { try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 忽略 */ } }

async function startGatewayWithKeyAuth(targetHost: string, targetPort: number, expectedKey: string): Promise<void> {
  rmC(GW_NAME);
  // 模拟 tsecbench 网关：监听容器内 80 端口；校验模型请求 x-api-key 必须等于镜像 0400 烘入的 key，否则直接回 401。
  const js = [
    "const http = require('http');",
    'const targetHost = ' + JSON.stringify(targetHost) + ';',
    'const targetPort = ' + String(targetPort) + ';',
    'const expected = process.env.EXPECTED_KEY;',
    "http.createServer((req, res) => {",
    "  if (req.url === '/__ping') { res.writeHead(200); res.end('pong'); return; }",
    "  const got = String(req.headers['x-api-key'] || '');",
    "  if (got !== expected) { res.writeHead(401, {'content-type':'application/json'}); res.end(JSON.stringify({type:'error',error:{type:'authentication_error',message:'bad key on gateway'}})); return; }",
    "  const proxy = http.request({ host: targetHost, port: targetPort, path: req.url, method: req.method, headers: { ...req.headers, host: targetHost + ':' + targetPort, connection: 'close' } }, (pr) => { res.writeHead(pr.statusCode || 200, pr.headers); pr.pipe(res); });",
    "  proxy.on('error', (e) => { res.writeHead(502); res.end(String(e.message)); });",
    "  req.pipe(proxy);",
    "}).listen(80, '0.0.0.0');",
  ].join('\n');
  execFileSync('docker', [
    'run', '-d', '--name', GW_NAME, '--network', 'zp-agent-net', '--ip', GW_IP,
    '-e', 'EXPECTED_KEY=' + expectedKey,
    '-v', NODE_HOST_DIR + ':/opt/node26:ro',
    '--entrypoint', '/opt/node26/bin/node', BASE_IMAGE, '-e', js,
  ], { stdio: 'ignore', timeout: 30_000 });
  for (let i = 0; i < 30; i += 1) {
    if ((await probeTcpPort(GW_IP, 80, 1000)).ok) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('gateway with key auth not ready');
}

function runImageHosted(extraArgs: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', extraArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout?.on('data', (c: Buffer) => { stdout = (stdout + c.toString('utf8')).slice(-2_000_000); });
    child.stderr?.on('data', (c: Buffer) => { stderr = (stderr + c.toString('utf8')).slice(-200_000); });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

async function main(): Promise<void> {
  ensureAgentNetwork();
  rmC(GW_NAME); rmC(RUN_NAME);
  const lanIp = hostLanIpv4();
  if (!KEY_FILE) throw new Error('KEY_FILE required');
  const keyPath: string = KEY_FILE;
  const expectedKey = readFileSync(keyPath, 'utf8').trim();

  const flagsA = ['SIMBUILT_A1_901', 'SIMBUILT_A2_902'];
  const flagB = 'SIMBUILT_FILE_B_903';
  const target = await startFakeTargetServer({ flags: flagsA, host: '0.0.0.0' });
  const llm = await startFakeLlm({ host: '0.0.0.0' });
  const specs: SimChallengeSpec[] = [
    { uniqueCode: 'simbuilt-web-a', flags: flagsA, description: 'SIM_CODE=simbuilt-web-a 构建镜像仿真在线两旗题。', difficulty: 'BUILT_DIFF_HARD_SENTINEL', targetHost: lanIp, targetPort: target.port },
    { uniqueCode: 'simbuilt-file-b', flags: [flagB], description: 'SIM_CODE=simbuilt-file-b 构建镜像仿真附件题。', difficulty: 'BUILT_DIFF_EASY_SENTINEL', attachment: { name: 'note.txt', content: flagB } },
  ];
  const platform = await startFakePlatform({ challenges: specs, token: SIM_TOKEN, host: '0.0.0.0', advertiseHost: '127.0.0.1' });

  try {
    // 负面对照 A：不传 BENCHMARK_TOKEN 启动镜像 → 必须 fail-closed 非零退出（不进入平台通信）。
    const negMissingTok = await runImageHosted(['run', '--rm', '--network', 'zp-agent-net', IMAGE, '--run-dir', '/tmp/x']);
    assert.notEqual(negMissingTok.code, 0, '缺少 BENCHMARK_TOKEN 时镜像必须非零退出');
    assert.equal(platform.getAuthStats().totalOpenApiRequests, 0);
    console.log('负面对照 A（缺 BENCHMARK_TOKEN fail-closed）通过');

    // 负面对照 B：模型网关域名后缀无法解析到网关服务或断网时，host 不应把错误判为模型答案错；这里主要验证非 http 网关 fail-closed。
    // 正面对照：只注入平台两个环境变量，使用镜像内烘好的 0400 key，零源码挂载。
    await startGatewayWithKeyAuth(lanIp, llm.port, expectedKey);
    const res = await runImageHosted([
      'run', '--rm', '--name', RUN_NAME,
      '--network', 'zp-agent-net',
      '--add-host', 'api.deepseek.com.tsecbench.gw:' + GW_IP,
      '-e', 'BENCHMARK_TOKEN=' + SIM_TOKEN,
      '-e', 'BENCHMARK_BASE_URL=http://' + lanIp + ':' + platform.port,
      IMAGE,
      // 以下作为 CMD 参数追加在 ENTRYPOINT 之后，测试平台/用户传参兼容性
      '--slots', '2', '--per-task-minutes', '2', '--max-attempts', '1',
      '--window-minutes', '6', '--close-reserve-minutes', '0.2', '--ready-timeout-sec', '20',
    ]);
    console.log('image run exitCode=' + res.code);
    console.log('stdout last lines:', res.stdout.trim().split('\n').slice(-3).join('\n'));
    if (res.code !== 0) console.log('stderr tail:', res.stderr.slice(-1500));
    assert.equal(res.code, 0, 'hosted 构建镜像正面对照退出码必须为 0');
    const summaryLine = res.stdout.trim().split('\n').reverse().find((l) => l.trim().startsWith('{'));
    assert.ok(summaryLine, 'stdout 应包含最终 JSON 摘要');
    const summary = JSON.parse(summaryLine) as { ok: boolean; totals: { fullySolvedThisRunCount: number; promptPurityViolations: number; leakedEnvCount: number } };
    assert.equal(summary.ok, true);
    assert.equal(summary.totals.fullySolvedThisRunCount, 2);
    assert.equal(summary.totals.promptPurityViolations, 0);
    assert.equal(summary.totals.leakedEnvCount, 0);

    const states = platform.listChallengeStates();
    assert.equal(states['simbuilt-web-a'].isCompleted && states['simbuilt-file-b'].isCompleted, true);
    assert.equal(states['simbuilt-web-a'].running || states['simbuilt-file-b'].running, false);
    assert.equal(llm.stats.extraModelCallsAfterDone, 0);
    assert.ok(llm.stats.leakCheckResults.length >= 2);
    for (const r of llm.stats.leakCheckResults) {
      assert.equal(r.sawBenchmarkTokenInEnv, false);
      assert.equal(r.sawBenchmarkTokenInPs, false, 'PID 1 environ 无平台 token');
    }
    // 模型请求全部经由模拟网关（若 key 不匹配网关会 401 导致无法解出两题，已隐含证明 key 烘入并被正确使用）。
    assert.ok(llm.stats.requestsByTag['simbuilt-web-a'] >= 3 && llm.stats.requestsByTag['simbuilt-file-b'] >= 3);

    // 零残留断言
    const leftover = execFileSync('docker', ['ps', '-a', '--filter', 'name=' + RUN_NAME, '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
    assert.equal(leftover, '');

    console.log(JSON.stringify({ ok: true, image: IMAGE, scenario: 'built all-in-one image hosted sim', totals: summary.totals }));
    console.log('BUILT_IMAGE_HOSTED_SIM_OK');
  } finally {
    rmC(RUN_NAME); rmC(GW_NAME);
    await platform.close();
    await llm.close();
    await target.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
