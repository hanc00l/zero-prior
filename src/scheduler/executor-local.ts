// local 执行后端：每槽位独立 Docker 容器 + 独立 IP/iptables 链/IP:port 白名单（支持多槽位真并发）。

import { spawn, execFileSync } from 'node:child_process';
import { isIP } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAgentNetwork, applyAgentFirewall, cleanupAgentFirewall, type SlotNetworkSpec } from '../world/firewall.ts';
import { resolveModelEndpoint, type ModelEndpoint } from '../world/container-env.ts';
import { runSpawnCapture } from './exec-utils.ts';
import { tsecKbMountArgs } from './knowledge.ts';
import type { ExecutorFn, ExecutorInput } from './types.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const NET_NAME = 'zp-agent-net';
const NET_GATEWAY = '172.32.0.1';
const NODE_BIN = process.env.ZP_CONTAINER_NODE_BIN ?? '/opt/node26/bin/node';
const NODE_MOUNT = process.env.ZP_NODE_MOUNT ?? '/home/kali/.nvm/versions/node/v26.15.1';
const DSH_MOUNT = process.env.ZP_DSH_MOUNT ?? '/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh';
const IMAGE = process.env.ZP_IMAGE ?? 'ghcr.io/hanc00l/mirrorstrike-container:base';

export interface LocalDockerPlan {
  dockerArgs: string[];
  allowEndpoints: string[];
  spec: SlotNetworkSpec;
}

function containerEnvPairs(input: ExecutorInput): string[] {
  // 显式 env 白名单：绝不传 BENCHMARK_TOKEN / BENCHMARK_BASE_URL 进 Agent 容器。
  const pairs: Array<[string, string]> = [
    ['PATH', input.localImage
      ? '/opt/node26/bin:/opt/tools/jdk8/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
      : '/opt/node26/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'],
    ['HOME', '/tmp'],
    ['DSH_HOME', '/opt/zero-prior/dsh-home'],
    ['ZP_DSH_HOME', '/opt/zero-prior/dsh-home'],
    ['ZP_WORKSPACE', '/workspace'],
    ['ZP_DSH_BIN', '/opt/dsh/lib/bin.js'],
    ['ZP_DSH_PROFILE', 'zero'],
    ['DEEPSEEK_BASE_URL', input.modelBaseUrl],
    ['DEEPSEEK_API_KEY', input.modelApiKey],
    ['ZP_SUBMIT_URL', input.submitUrl],
    ['ZP_SUBMIT_TOKEN', input.submitToken],
    ['ZP_RUN_MODE', input.runMode],
    ['ZP_MODEL_PROVIDER', input.modelProvider],
    ['ZP_MODEL_ID', input.modelId],
    ['ZP_MODEL_REASONING_EFFORT', input.modelReasoning],
    ['ZP_DELEGATION', 'off'],
    ['ZP_SUBMIT_HTTP_TIMEOUT_MS', '35000'],
    ['DSH_PERMISSION_MODE', 'danger-full-access'],
  ];
  if (input.localImage) pairs.push(['JAVA_HOME', '/opt/tools/jdk8']);
  if (input.capabilities.fsPrimitives) pairs.push(['ZP_FS_PRIMITIVES', 'on']);
  if (input.capabilities.recall) pairs.push(['ZP_RECALL', 'on']);
  const out: string[] = [];
  for (const [k, v] of pairs) out.push('-e', `${k}=${v}`);
  return out;
}

export function buildLocalDockerPlan(input: ExecutorInput, containerName: string, modelEndpoint: ModelEndpoint): LocalDockerPlan {
  if (!input.slotNetwork) throw new Error('local executor requires slotNetwork');
  const spec: SlotNetworkSpec = { ...input.slotNetwork };
  const allow = new Set<string>();
  for (const ep of input.targetEndpoints) allow.add(ep);
  for (const addr of modelEndpoint.addresses) allow.add(`${addr}:${modelEndpoint.port}`);
  const addHostArgs: string[] = [];
  if (isIP(modelEndpoint.host) === 0) addHostArgs.push('--add-host', `${modelEndpoint.host}:${modelEndpoint.addresses[0]}`);

  const mountArgs = input.localImage
    ? [
        // 自包含 local 镜像：运行时、DSH、源码均在镜像内，只挂载本题可写 dshHome 与 workspace。
        '-v', `${input.dshHome}:/opt/zero-prior/dsh-home:rw`,
        '-v', `${input.workspaceDir}:/workspace:rw`,
      ]
    : [
        '-v', `${NODE_MOUNT}:/opt/node26:ro`,
        '-v', `${DSH_MOUNT}:/opt/dsh:ro`,
        '-v', `${path.join(ROOT, 'dsh')}:/opt/zero-prior/dsh:ro`,
        '-v', `${path.join(ROOT, 'src')}:/opt/zero-prior/src:ro`,
        '-v', `${path.join(ROOT, 'node_modules')}:/opt/zero-prior/node_modules:ro`,
        '-v', `${path.join(ROOT, 'package.json')}:/opt/zero-prior/package.json:ro`,
        '-v', `${input.dshHome}:/opt/zero-prior/dsh-home:rw`,
        '-v', `${input.workspaceDir}:/workspace:rw`,
        '--tmpfs', '/opt/mirrorstrike:ro',
      ];
  const kbMountArgs = tsecKbMountArgs(input.knowledge);
  const userArgs = input.localImage
    ? ['--user', `${typeof process.getuid === 'function' ? process.getuid() : 1000}:${typeof process.getgid === 'function' ? process.getgid() : 1000}`]
    : [];
  const dockerArgs = [
    'run', '--rm', '--name', containerName,
    ...userArgs,
    '--network', NET_NAME, '--ip', spec.containerIp,
    ...addHostArgs,
    ...mountArgs,
    ...(input.persistDir ? ['-v', input.persistDir + ':/persist:rw'] : []),
    ...kbMountArgs,
    '-w', '/workspace',
    ...containerEnvPairs(input),
    '--entrypoint', NODE_BIN,
    input.localImage ?? IMAGE,
    '/opt/zero-prior/src/supervisor/entry.ts',
    input.brief,
  ];
  return { dockerArgs, allowEndpoints: [...allow], spec };
}

function dockerRmForce(name: string): void {
  try { execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore', timeout: 15_000 }); } catch { /* 已清理 */ }
}

export const runLocalExecutor: ExecutorFn = async (input: ExecutorInput) => {
  if (!input.slotNetwork) throw new Error('local executor requires slotNetwork');
  await mkdir(input.taskRunDir, { recursive: true });
  const slotTag = String(input.slotNetwork.slotId).replace(/[^a-zA-Z0-9]/g, '');
  const containerName = `zp-tsec-${slotTag}-${input.attempt}-${Math.random().toString(36).slice(2, 8)}`;
  ensureAgentNetwork();
  const modelEndpoint = await resolveModelEndpoint(input.modelBaseUrl);
  const plan = buildLocalDockerPlan(input, containerName, modelEndpoint);
  dockerRmForce(containerName);
  applyAgentFirewall(plan.allowEndpoints, plan.spec);
  try {
    const res = await runSpawnCapture({
      command: 'docker',
      args: plan.dockerArgs,
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '/root' },
      maxMs: input.maxMs,
      stdoutFile: path.join(input.taskRunDir, 'dsh.stdout.jsonl'),
      stderrFile: path.join(input.taskRunDir, 'dsh.stderr.log'),
      signal: input.signal,
      onKill: () => dockerRmForce(containerName),
    });
    // 从 stdout JSONL 末尾抓 entry.ts 的 final JSON 落盘 finishReason 备查。
    const lines = res.tailOut.split('\n');
    for (const line of lines.reverse()) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line) as { type?: string; finishReason?: string };
        if (obj.type === 'final') {
          await writeFile(path.join(input.taskRunDir, 'finish-reason.txt'), String(obj.finishReason ?? '') + '\n');
          break;
        }
      } catch { /* 继续 */ }
    }
    return { exitCode: res.exitCode, timedOut: res.timedOut, error: res.error, durationMs: res.durationMs };
  } finally {
    dockerRmForce(containerName);
    cleanupAgentFirewall(plan.spec);
  }
};

export { NET_GATEWAY };

