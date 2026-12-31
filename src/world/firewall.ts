import { execFileSync } from 'node:child_process';
import os from 'node:os';

// Agent 容器网络与 iptables 白名单（独立模块）：出站 DOCKER-USER 精确 IP:port；宿主机本机 IP 走 INPUT 精确放行。

const NET_NAME = 'zp-agent-net';
const NET_SUBNET = '172.32.0.0/16';
const NET_GATEWAY = '172.32.0.1';
const CONTAINER_IP = '172.32.0.10';
const SUBMIT_PORT = 8787;

function iptables(args: string[], ignore = false): void {
  try { execFileSync('sudo', ['iptables', ...args], { stdio: 'ignore' }); } catch (error) { if (!ignore) throw error; }
}

export function cleanupAgentFirewall(): void {
  for (const [chain, parent] of [['ZP-AGENT', 'DOCKER-USER'], ['ZP-AGENT-IN', 'INPUT']] as const) {
    iptables(['-D', parent, '-s', CONTAINER_IP, '-j', chain], true);
    iptables(['-F', chain], true);
    iptables(['-X', chain], true);
  }
}

function parseEndpoint(value: string): { host: string; port: number } | undefined {
  const index = value.lastIndexOf(':');
  if (index <= 0) return undefined;
  const host = value.slice(0, index);
  const port = Number(value.slice(index + 1));
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
  return { host, port };
}

function localIpv4Set(): Set<string> {
  const out = new Set<string>(['127.0.0.1', NET_GATEWAY]);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) if (item.family === 'IPv4') out.add(item.address);
  }
  return out;
}

export function ensureAgentNetwork(): void {
  try {
    execFileSync('docker', ['network', 'inspect', NET_NAME], { stdio: 'ignore' });
  } catch {
    execFileSync('docker', ['network', 'create', '--driver', 'bridge', '--subnet=' + NET_SUBNET, '--gateway=' + NET_GATEWAY, NET_NAME], { stdio: 'ignore' });
  }
}

export function applyAgentFirewall(allowEndpoints: string[]): void {
  cleanupAgentFirewall();
  const localIps = localIpv4Set();
  const localAllows: Array<{ host: string; port: number }> = [];
  iptables(['-N', 'ZP-AGENT']);
  iptables(['-A', 'ZP-AGENT', '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  for (const raw of allowEndpoints) {
    const endpoint = parseEndpoint(raw);
    if (!endpoint) throw new Error('invalid allow endpoint: ' + raw);
    iptables(['-A', 'ZP-AGENT', '-d', endpoint.host, '-p', 'tcp', '--dport', String(endpoint.port), '-j', 'ACCEPT']);
    if (localIps.has(endpoint.host)) localAllows.push(endpoint);
  }
  iptables(['-A', 'ZP-AGENT', '-j', 'DROP']);
  iptables(['-I', 'DOCKER-USER', '-s', CONTAINER_IP, '-j', 'ZP-AGENT']);
  iptables(['-N', 'ZP-AGENT-IN']);
  iptables(['-A', 'ZP-AGENT-IN', '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  iptables(['-A', 'ZP-AGENT-IN', '-p', 'tcp', '--dport', String(SUBMIT_PORT), '-j', 'ACCEPT']);
  for (const ep of localAllows) {
    iptables(['-A', 'ZP-AGENT-IN', '-d', ep.host, '-p', 'tcp', '--dport', String(ep.port), '-j', 'ACCEPT']);
  }
  iptables(['-A', 'ZP-AGENT-IN', '-j', 'DROP']);
  iptables(['-I', 'INPUT', '-s', CONTAINER_IP, '-j', 'ZP-AGENT-IN']);
}
