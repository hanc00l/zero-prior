import assert from 'node:assert/strict';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile, chmod, readFile } from 'node:fs/promises';
import path from 'node:path';
import { startFakePlatform, startFakeTargetServer, type SimChallengeSpec } from '../sim/fake-platform.ts';
import { startFakeLlm } from '../sim/fake-llm.ts';
import { ensureAgentNetwork } from '../../src/world/firewall.ts';
import { probeTcpPort } from '../../src/targets/local-lab-protocol.ts';
import { ROOT, hostLanIpv4 } from './v2-sim-common.ts';

// V2-B：tsec hosted 后端本地全链路仿真（独立 all-in-one 仿真容器以 ENTRYPOINT 跑 cli.ts --mode hosted）。
// 模型网关使用专用容器模拟 *.tsecbench.gw:80（容器内 --add-host 映射，绝不改宿主 /etc/hosts）。
// 零真实 tsec 平台连接、零真实模型 token 消耗。运行：node tests/integration/v2-hosted-container-sim.ts

const SIM_TOKEN = 'SIM_HOSTED_PLATFORM_TOKEN_fedcba987654';
const DUMMY_MODEL_KEY = 'SIM_HOSTED_0600_DUMMY_MODEL_KEY_999';
const NODE_MOUNT = '/home/kali/.nvm/versions/node/v26.15.1';
const DSH_MOUNT = NODE_MOUNT + '/lib/node_modules/@deepseek-ai/dsh';
const IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';
const GW_IP = '172.32.0.102';

function dockerOut(args: string[]): string {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// 异步运行 docker run：绝不使用 execFileSync 阻塞宿主事件循环（宿主进程内跑着 fake-platform/fake-llm/target 服务器）。
function runContainerAsync(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout?.on('data', (c: Buffer) => { stdout = (stdout + c.toString('utf8')).slice(-2_000_000); });
    child.stderr?.on('data', (c: Buffer) => { stderr = (stderr + c.toString('utf8')).slice(-200_000); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) reject(new Error('docker run exited ' + code + '\nstdout tail:\n' + stdout.slice(-1500) + '\nstderr tail:\n' + stderr.slice(-1500)));
      else resolve({ code, stdout, stderr });
    });
  });
}

function rmContainer(name: string): void {
  try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' }); } catch { /* 忽略 */ }
}

async function startMockGatewayContainer(targetHostIp: string, targetPort: number): Promise<void> {
  rmContainer('zp-sim-gw-v2b');
  const proxyJs = [
    "const http = require('http');",
    'const targetHost = ' + JSON.stringify(targetHostIp) + ';',
    'const targetPort = ' + String(targetPort) + ';',
    "http.createServer((req, res) => {",
    "  if (req.url === '/__ping') { res.writeHead(200); res.end('pong'); return; }",
    "  const proxy = http.request({ host: targetHost, port: targetPort, path: req.url, method: req.method, headers: { ...req.headers, host: targetHost + ':' + targetPort, connection: 'close' } }, (pr) => { res.writeHead(pr.statusCode || 200, pr.headers); pr.pipe(res); });",
    "  proxy.on('error', (e) => { res.writeHead(502); res.end(String(e.message)); });",
    "  req.pipe(proxy);",
    "}).listen(80, '0.0.0.0');",
  ].join('\n');
  execFileSync('docker', [
    'run', '-d', '--name', 'zp-sim-gw-v2b', '--network', 'zp-agent-net', '--ip', GW_IP,
    '-v', NODE_MOUNT + ':/opt/node26:ro',
    '--entrypoint', '/opt/node26/bin/node', IMAGE, '-e', proxyJs,
  ], { stdio: 'ignore', timeout: 30_000 });
  for (let i = 0; i < 30; i += 1) {
    if ((await probeTcpPort(GW_IP, 80, 1000)).ok) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('mock gateway container tcp port 80 not ready');
}

async function main(): Promise<void> {
  ensureAgentNetwork();
  rmContainer('zp-sim-hosted-entry-v2b');
  rmContainer('zp-sim-gw-v2b');
  const lanIp = hostLanIpv4();
  const workDir = await mkdtemp('/tmp/zp-v2-hosted-sim-');
  const keyFileHost = path.join(workDir, 'model-key-0600');
  const badKeyFileHost = path.join(workDir, 'model-key-0644');
  await writeFile(keyFileHost, DUMMY_MODEL_KEY + '\n');
  await chmod(keyFileHost, 0o600);
  await writeFile(badKeyFileHost, DUMMY_MODEL_KEY + '\n');
  await chmod(badKeyFileHost, 0o644);

  const flagsA = ['SIMH_WEB_A1_555', 'SIMH_WEB_A2_556'];
  const flagFile = 'SIMH_FILE_B_777';
  const target = await startFakeTargetServer({ flags: flagsA, host: '0.0.0.0' });
  const llm = await startFakeLlm({ host: '0.0.0.0' });
  const specs: SimChallengeSpec[] = [
    {
      uniqueCode: 'simh-web-a', flags: flagsA, description: 'SIM_CODE=simh-web-a hosted 仿真在线两旗题。',
      difficulty: 'HOSTED_DIFF_SENTINEL_HARD', targetHost: lanIp, targetPort: target.port,
    },
    {
      uniqueCode: 'simh-file-b', flags: [flagFile], description: 'SIM_CODE=simh-file-b hosted 仿真离线附件题。',
      difficulty: 'HOSTED_DIFF_SENTINEL_EASY', attachment: { name: 'payload.txt', content: flagFile },
    },
  ];
  const platform = await startFakePlatform({ challenges: specs, token: SIM_TOKEN, host: '0.0.0.0', advertiseHost: '127.0.0.1' });

  try {
    // ---- 负面对照 1：模型 key 文件权限为 0644 时 hosted 必须 fail-closed 拒绝启动且不触碰平台 ----
    const reqBefore = platform.getAuthStats().totalOpenApiRequests;
    const neg = spawnSync(process.execPath, [
      path.join(ROOT, 'src/scheduler/cli.ts'), '--mode', 'hosted',
      '--model-key-file', badKeyFileHost, '--run-dir', path.join(workDir, 'neg-run'),
    ], {
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/root', BENCHMARK_BASE_URL: platform.baseUrl, BENCHMARK_TOKEN: SIM_TOKEN },
      encoding: 'utf8', timeout: 30_000,
    });
    assert.notEqual(neg.status, 0, '0644 key 文件在 hosted 下必须非零退出');
    assert.match(String(neg.stderr), /0400|0600|permissions/, 'stderr 应说明 key 文件权限要求');
    assert.equal(platform.getAuthStats().totalOpenApiRequests, reqBefore, 'fail-closed 前绝不发送任何平台请求');
    console.log('负面对照 1 通过：0644 key 文件被 fail-closed 拒绝且零平台请求');

    // ---- 正面对照：搭建模拟 *.tsecbench.gw 网关容器并运行 hosted all-in-one 仿真容器 ----
    await startMockGatewayContainer(lanIp, llm.port);
    const runDirHost = path.join(workDir, 'runs');
    await mkdir(runDirHost, { recursive: true });
    await chmod(runDirHost, 0o777);
    const negOrPosEnv = [
      'run', '--rm', '--name', 'zp-sim-hosted-entry-v2b',
      '--network', 'zp-agent-net',
      '--add-host', 'api.deepseek.com.tsecbench.gw:' + GW_IP,
      '-e', 'BENCHMARK_TOKEN=' + SIM_TOKEN,
      '-e', 'BENCHMARK_BASE_URL=http://' + lanIp + ':' + platform.port,
      '-v', NODE_MOUNT + ':/opt/node26:ro',
      '-v', DSH_MOUNT + ':/opt/dsh:ro',
      '-v', path.join(ROOT, 'dsh') + ':/opt/zero-prior/dsh:ro',
      '-v', path.join(ROOT, 'src') + ':/opt/zero-prior/src:ro',
      '-v', path.join(ROOT, 'node_modules') + ':/opt/zero-prior/node_modules:ro',
      '-v', path.join(ROOT, 'package.json') + ':/opt/zero-prior/package.json:ro',
      '-v', runDirHost + ':/tmp/zp-hosted-out:rw',
      '-v', keyFileHost + ':/run/zp-secrets/model-key:ro',
      '--tmpfs', '/opt/mirrorstrike:ro',
      '-w', '/tmp',
      '--entrypoint', '/opt/node26/bin/node',
      IMAGE,
      '/opt/zero-prior/src/scheduler/cli.ts',
      '--mode', 'hosted',
      '--run-dir', '/tmp/zp-hosted-out/run1',
      '--model-key-file', '/run/zp-secrets/model-key',
      // 故意传官方公网 URL，由 hosted entrypoint 强制改写为 http://api.deepseek.com.tsecbench.gw/anthropic
      '--model-base-url', 'https://api.deepseek.com/anthropic',
      '--slots', '2', '--per-task-minutes', '2', '--max-attempts', '1',
      '--window-minutes', '6', '--close-reserve-minutes', '0.2', '--ready-timeout-sec', '20',
    ];
    const startedAt = Date.now();
    const runResult = await runContainerAsync(negOrPosEnv);
    const out = runResult.stdout;
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log('hosted container exited in ' + elapsedSec + 's; last lines:');
    console.log(out.trim().split('\n').slice(-5).join('\n'));

    const summary = JSON.parse(await readFile(path.join(runDirHost, 'run1', 'summary.json'), 'utf8')) as {
      stoppedReason: string;
      totals: { fullySolvedThisRunCount: number; leakedEnvCount: number; promptPurityViolations: number };
      attempts: Array<{ modelRequestsAfterGoalDone: number | null; promptPurityClean: boolean | null; runDir: string }>;
      config: { model: { baseUrl: string } };
    };
    const states = platform.listChallengeStates();
    console.log('platform states:', JSON.stringify(states));
    console.log('llm stats:', JSON.stringify(llm.stats));

    assert.equal(summary.stoppedReason, 'queue_exhausted');
    assert.equal(summary.totals.fullySolvedThisRunCount, 2, 'hosted 仿真两题均应被本轮解出');
    assert.equal(summary.totals.leakedEnvCount, 0);
    assert.equal(summary.totals.promptPurityViolations, 0);
    assert.equal(states['simh-web-a'].isCompleted && states['simh-file-b'].isCompleted, true);
    for (const code of ['simh-web-a', 'simh-file-b']) {
      assert.equal(states[code].running, false, code + ' 已 close');
      assert.ok(states[code].closeCount >= 1);
    }

    // 核心安全断言：PID 1 为 hosted 调度器本体，初始 BENCHMARK_TOKEN 已被栈内存擦除，Agent 在 env 与 /proc/1/environ 都看不到平台 token。
    assert.ok(llm.stats.leakCheckResults.length >= 2);
    for (const r of llm.stats.leakCheckResults) {
      assert.equal(r.sawBenchmarkTokenInEnv, false, 'hosted 子进程 env 无平台 token');
      assert.equal(r.sawBenchmarkTokenInPs, false, 'hosted /proc/1/environ 无平台 token（初始栈擦除生效）');
    }
    assert.equal(llm.stats.extraModelCallsAfterDone, 0);
    for (const a of summary.attempts) {
      assert.equal(a.modelRequestsAfterGoalDone, 0);
      assert.equal(a.promptPurityClean, true);
    }

    // 模型 key 确实从 0600 文件读取到了 Supervisor（验证模型请求实际到达 mock 模型且携带了 key——DSH 原生 adapter 使用 env DEEPSEEK_API_KEY）。
    assert.ok(llm.stats.requestsByTag['simh-web-a'] >= 3 && llm.stats.requestsByTag['simh-file-b'] >= 3);

    // 落盘文件零明文凭据（平台 token 与模型 key 均不出现）。
    const findOut = execFileSync('find', [runDirHost, '-type', 'f', '(', '-name', '*.json', '-o', '-name', '*.jsonl', '-o', '-name', '*.log', ')'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    for (const f of findOut) {
      const content = await readFile(f, 'utf8');
      assert.equal(content.includes(SIM_TOKEN), false, '平台 token 不得落盘: ' + f);
      assert.equal(content.includes(DUMMY_MODEL_KEY), false, '模型 key 不得落盘: ' + f);
    }

    // 零容器残留检查（不包括我们收尾手动清理的网关容器自身，运行容器 --rm 已自删）。
    const runningHosted = dockerOut(['ps', '-a', '--filter', 'name=zp-sim-hosted-entry-v2b', '--format', '{{.Names}}']).trim();
    assert.equal(runningHosted, '', 'hosted 运行容器已自清理');
    assert.equal(dockerOut(['ps', '-a', '--filter', 'name=zp-tsec-', '--format', '{{.Names}}']).trim(), '');

    console.log(JSON.stringify({ ok: true, scenario: 'V2-B hosted entrypoint in container', elapsedSec, summary: summary.totals }));
    console.log('V2_HOSTED_CONTAINER_SIM_OK');
  } finally {
    rmContainer('zp-sim-hosted-entry-v2b');
    rmContainer('zp-sim-gw-v2b');
    await platform.close();
    await llm.close();
    await target.close();
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
