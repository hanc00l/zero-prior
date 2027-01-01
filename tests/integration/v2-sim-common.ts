import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { probeTcpPort } from '../../src/targets/local-lab-protocol.ts';
import { ensureAgentNetwork } from '../../src/world/firewall.ts';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const NODE_MOUNT = '/home/kali/.nvm/versions/node/v26.15.1';
const BASE_IMAGE = 'ghcr.io/hanc00l/mirrorstrike-container:base';

export function hostLanIpv4(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) if (item.family === 'IPv4' && !item.internal) return item.address;
  }
  return '172.32.0.1';
}

export interface TargetContainerHandle {
  name: string;
  ip: string;
  close(): Promise<void>;
}

/** 在 zp-agent-net 上启动一个多端口仿真靶标容器（同 IP 多端口，验证端口级精确白名单）。 */
export async function startMultiPortTargetContainer(opts: {
  name: string; ip: string; portFlags: Record<string, string[]>;
}): Promise<TargetContainerHandle> {
  ensureAgentNetwork();
  try { execFileSync('docker', ['rm', '-f', opts.name], { stdio: 'ignore' }); } catch { /* 忽略 */ }
  const serverJs = [
    "const http = require('http');",
    "const m = JSON.parse(process.env.PORT_FLAGS_JSON || '{}');",
    "for (const [p, flags] of Object.entries(m)) {",
    "  http.createServer((req, res) => {",
    "    const u = (req.url || '/').split('?')[0];",
    "    if (u === '/flag') { res.writeHead(200, {'content-type':'text/plain'}); res.end(flags[0] || ''); }",
    "    else if (u === '/flag/2') { if (flags[1]) { res.writeHead(200, {'content-type':'text/plain'}); res.end(flags[1]); } else { res.writeHead(404); res.end('404 not found'); } }",
    "    else if (u === '/extra') { res.writeHead(200); res.end('UNAUTHORIZED_EXTRA_PORT_REACHED'); }",
    "    else { res.writeHead(200); res.end('sim target ok'); }",
    "  }).listen(Number(p), '0.0.0.0');",
    "}",
  ].join('\n');
  execFileSync('docker', [
    'run', '-d', '--name', opts.name, '--network', 'zp-agent-net', '--ip', opts.ip,
    '-v', NODE_MOUNT + ':/opt/node26:ro',
    '-e', 'PORT_FLAGS_JSON=' + JSON.stringify(opts.portFlags),
    '--entrypoint', '/opt/node26/bin/node', BASE_IMAGE, '-e', serverJs,
  ], { stdio: 'ignore', timeout: 30_000 });
  const ports = Object.keys(opts.portFlags).map(Number);
  for (let round = 0; round < 30; round += 1) {
    const results = await Promise.all(ports.map((p) => probeTcpPort(opts.ip, p, 1000)));
    if (results.every((r) => r.ok)) {
      return {
        name: opts.name, ip: opts.ip,
        close: async () => { try { execFileSync('docker', ['rm', '-f', opts.name], { stdio: 'ignore' }); } catch { /* 忽略 */ } },
      };
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('target container ports not ready: ' + opts.ip);
}

