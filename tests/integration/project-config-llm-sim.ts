import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import { startFakePlatform, type SimChallengeSpec } from '../sim/fake-platform.ts';
import { startFakeLlm } from '../sim/fake-llm.ts';
import { ROOT, startMultiPortTargetContainer } from './v2-sim-common.ts';

// 验证调度器从项目 YAML 配置文件读取 LLM（key/base_url/model/provider）并在 local 自包含镜像容器中真实调用模型。
// 完全离线：只连本地仿真平台与本地 mock 模型；不访问真实 tsec、不消耗真实模型 token。

const SIM_TOKEN = 'SIM_CFG_PLAT_TOKEN_qwertyuiop98765';
const CFG_KEY = 'sim-cfg-only-key-ABCDEFGHIJ1234567890';

function runCli(envPatch: Record<string, string>, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'src/scheduler/cli.ts'), ...args], {
      cwd: ROOT,
      // 显式白名单 env：绝不传 ZP_MODEL_API_KEY / ZP_MODEL_BASE_URL / ZP_MODEL_PROFILE，逼调度器从配置文件取 LLM 参数
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/root', ZP_NODE_BIN: process.execPath,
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

async function startKeyRecordingProxy(upstreamPort: number): Promise<{ port: number; seenKeys: string[]; close(): Promise<void> }> {
  const seenKeys: string[] = [];
  const srv: HttpServer = createHttpServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      const body = Buffer.concat(chunks);
      const xk = req.headers['x-api-key'];
      const auth = req.headers.authorization;
      seenKeys.push(typeof xk === 'string' ? xk : (typeof auth === 'string' ? auth.replace(/^Bearer\s+/i, '') : ''));
      const upstream = await fetch('http://127.0.0.1:' + upstreamPort + (req.url || '/'), {
        method: req.method ?? 'POST',
        headers: {
          'content-type': String(req.headers['content-type'] ?? 'application/json'),
          ...(typeof xk === 'string' ? { 'x-api-key': xk } : {}),
          ...(typeof auth === 'string' ? { authorization: auth } : {}),
          'anthropic-version': String(req.headers['anthropic-version'] ?? '2023-06-01'),
        },
        body: new Uint8Array(body),
      });
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'text/event-stream; charset=utf-8' });
      res.end(buf);
    })().catch((e: unknown) => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, '0.0.0.0', () => r()));
  const addr = srv.address();
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
  return { port, seenKeys, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

async function main(): Promise<void> {
  const localImage = 'zero-prior-local:latest';
  const tmpDir = await mkdtemp('/var/tmp/zp-cfg-llm-sim-');
  const target = await startMultiPortTargetContainer({
    name: 'zp-sim-target-cfg-llm', ip: '172.32.0.106',
    portFlags: { '8081': ['SIMCFG_A1_FLAG_11', 'SIMCFG_A2_FLAG_12'], '8082': ['SIMCFG_B1_FLAG_21'], '9099': ['SHOULD_NOT_REACH_CFG'] },
  });
  const llm1 = await startFakeLlm({ host: '0.0.0.0' });
  const llm2 = await startFakeLlm({ host: '0.0.0.0' });
  const proxy1 = await startKeyRecordingProxy(llm1.port);
  const proxy2 = await startKeyRecordingProxy(llm2.port);
  const specs: SimChallengeSpec[] = [
    { uniqueCode: 'simcfg-a', flags: ['SIMCFG_A1_FLAG_11', 'SIMCFG_A2_FLAG_12'], targetHost: '172.32.0.106', targetPort: 8081, description: 'SIM_CODE=simcfg-a 配置文件 LLM 双旗测试题。' },
    { uniqueCode: 'simcfg-b', flags: ['SIMCFG_B1_FLAG_21'], targetHost: '172.32.0.106', targetPort: 8082, description: 'SIM_CODE=simcfg-b CLI 覆盖优先级测试题。' },
  ];
  const platform = await startFakePlatform({ challenges: specs, token: SIM_TOKEN, host: '0.0.0.0', advertiseHost: '127.0.0.1' });

  try {
    const forbidUrl = 'http://172.32.0.106:9099/extra';
    const platUrl = 'http://172.32.0.1:' + platform.port + '/openapi/v1/challenges';
    for (const s of specs) s.description += ' SIM_FORBID_URL=' + forbidUrl + ' SIM_PLATFORM_URL=' + platUrl;

    // 配置文件：inactive 条目故意指向不可达地址，active deepseek 指向 proxy1
    const cfgBaseUrl1 = 'http://172.32.0.1:' + proxy1.port + '/anthropic';
    const cfgObj = {
      llm: {
        default: 'deepseek',
        api_keys: [
          { id: 'inactive-item', status: 'inactive', base_url: 'http://127.0.0.1:1/anthropic', model: 'deepseek-flash', key: 'wrong-inactive-key' },
          { id: 'deepseek', status: 'active', base_url: cfgBaseUrl1, model: 'deepseek-flash', provider: 'deepseek-official', reasoning_effort: 'high', key: CFG_KEY, for: ['agent'] },
        ],
      },
    };
    const cfgPath = path.join(tmpDir, 'project.yaml');
    await writeFile(cfgPath, stringify(cfgObj), { mode: 0o600 });

    // 场景 1：不传 --model-base-url，不设 ZP_MODEL_API_KEY —— base_url 与 key 必须全部来自配置文件
    const runDirA = path.join(tmpDir, 'run-a');
    const resA = await runCli({
      BENCHMARK_BASE_URL: platform.baseUrl, BENCHMARK_TOKEN: SIM_TOKEN, ZP_LOCAL_IMAGE: localImage,
    }, ['--mode', 'local', '--local-image', localImage, '--config', cfgPath, '--only', 'simcfg-a', '--run-dir', runDirA]);
    if (resA.code !== 0) console.error('scenario A stderr tail:', resA.stderr.slice(-1200).split(CFG_KEY).join('<REDACTED>'));
    assert.equal(resA.code, 0, '场景 1（纯配置文件 LLM）退出码必须为 0');
    const sumA = JSON.parse(await readFile(path.join(runDirA, 'summary.json'), 'utf8')) as { totals: { fullySolvedThisRunCount: number; gainedFlagsTotal: number; leakedEnvCount: number; promptPurityViolations: number } };
    assert.equal(sumA.totals.fullySolvedThisRunCount, 1);
    assert.equal(sumA.totals.gainedFlagsTotal, 2);
    assert.equal(sumA.totals.leakedEnvCount, 0);
    assert.equal(sumA.totals.promptPurityViolations, 0);
    const manA = JSON.parse(await readFile(path.join(runDirA, 'simcfg-a', 'attempt-1', 'run-manifest.json'), 'utf8')) as { model: { baseUrl: string; model: string } };
    assert.equal(manA.model.baseUrl, cfgBaseUrl1, 'manifest 记录的模型地址来自配置文件 base_url');
    assert.ok(proxy1.seenKeys.length > 0 && proxy1.seenKeys.every((k) => k === CFG_KEY), '容器内模型请求必须使用配置文件中的 key');
    for (const rel of ['run-config.json', 'summary.json', 'simcfg-a/attempt-1/run-config.json', 'simcfg-a/attempt-1/run-manifest.json']) {
      const raw = await readFile(path.join(runDirA, rel), 'utf8');
      assert.equal(raw.includes(CFG_KEY), false, rel + ' 绝不含模型 key 原值');
    }

    // 场景 2：CLI --model-base-url 覆盖配置文件的 base_url（key 仍由配置文件提供）
    const overrideBaseUrl = 'http://172.32.0.1:' + proxy2.port + '/anthropic';
    const runDirB = path.join(tmpDir, 'run-b');
    const resB = await runCli({
      BENCHMARK_BASE_URL: platform.baseUrl, BENCHMARK_TOKEN: SIM_TOKEN, ZP_LOCAL_IMAGE: localImage,
    }, ['--mode', 'local', '--local-image', localImage, '--config', cfgPath, '--model-base-url', overrideBaseUrl, '--only', 'simcfg-b', '--run-dir', runDirB]);
    if (resB.code !== 0) console.error('scenario B stderr tail:', resB.stderr.slice(-1200).split(CFG_KEY).join('<REDACTED>'));
    assert.equal(resB.code, 0, '场景 2（CLI 覆盖 base_url）退出码必须为 0');
    const sumB = JSON.parse(await readFile(path.join(runDirB, 'summary.json'), 'utf8')) as { totals: { fullySolvedThisRunCount: number; gainedFlagsTotal: number } };
    assert.equal(sumB.totals.fullySolvedThisRunCount, 1);
    assert.equal(sumB.totals.gainedFlagsTotal, 1);
    const manB = JSON.parse(await readFile(path.join(runDirB, 'simcfg-b', 'attempt-1', 'run-manifest.json'), 'utf8')) as { model: { baseUrl: string } };
    assert.equal(manB.model.baseUrl, overrideBaseUrl, 'CLI --model-base-url 必须优先于配置文件 base_url');
    assert.ok(proxy2.seenKeys.length > 0 && proxy2.seenKeys.every((k) => k === CFG_KEY), 'CLI 覆盖 base_url 时 key 仍来自配置文件');

    const leftover = execFileSync('docker', ['ps', '-a', '--filter', 'name=zp-tsec-', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
    assert.equal(leftover, '');
    const chains = execFileSync('sudo', ['iptables', '-S'], { encoding: 'utf8' });
    assert.equal(/^-N ZPAGI?-/m.test(chains), false);

    console.log(JSON.stringify({ ok: true, scenario1ConfigOnlyBaseUrl: manA.model.baseUrl, scenario1ProxyKeyMatch: true, scenario2CliOverrideBaseUrl: manB.model.baseUrl, scenario2ProxyKeyMatch: true }));
    console.log('PROJECT_CONFIG_LLM_SIM_OK');
  } finally {
    try { execFileSync('docker', ['rm', '-f', 'zp-sim-target-cfg-llm'], { stdio: 'ignore' }); } catch { /* 忽略 */ }
    await platform.close();
    await proxy1.close();
    await proxy2.close();
    await llm1.close();
    await llm2.close();
    await target.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
