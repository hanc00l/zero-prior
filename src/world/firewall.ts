import { execFileSync } from 'node:child_process';
import os from 'node:os';

// Agent 容器网络与 iptables 白名单：出站 DOCKER-USER 精确 IP:port；宿主机本机 IP 走 INPUT 精确放行。
// 支持多槽位并发：传入 SlotNetworkSpec 时使用独立链名与源 IP，绝不清理其它槽位的规则。

const NET_NAME = 'zp-agent-net';
const NET_SUBNET = '172.32.0.0/16';
const NET_GATEWAY = '172.32.0.1';
const DEFAULT_CONTAINER_IP = '172.32.0.10';
const DEFAULT_SUBMIT_PORT = 8787;

export interface SlotNetworkSpec {
  /** 槽位标识（仅字母数字与连字符，用于派生独立 iptables 链名）。 */
  slotId: string;
  /** 本槽位容器固定 IP（与其它槽位互不相同）。 */
  containerIp: string;
  /** 本槽位 SubmitServer 监听端口（INPUT 链只放行本槽位源 IP 访问该端口）。 */
  submitPort: number;
}

export interface FirewallCommandSet {
  remove: string[][];
  add: string[][];
}

function iptables(args: string[], ignore = false): void {
  try { execFileSync('sudo', ['iptables', ...args], { stdio: 'ignore' }); } catch (error) { if (!ignore) throw error; }
}

function chainNames(spec?: SlotNetworkSpec): { out: string; in: string } {
  if (!spec || !spec.slotId) return { out: 'ZP-AGENT', in: 'ZP-AGENT-IN' };
  if (!/^[A-Za-z0-9-]{1,18}$/.test(spec.slotId)) throw new Error('invalid slotId for firewall: ' + spec.slotId);
  if (!Number.isInteger(spec.submitPort) || spec.submitPort < 1 || spec.submitPort > 65535) throw new Error('invalid slot submitPort: ' + spec.submitPort);
  return { out: 'ZPAG-' + spec.slotId, in: 'ZPAGI-' + spec.slotId };
}

function parseEndpoint(value: string): { host: string; port: number } | undefined {
  const index = value.lastIndexOf(':');
  if (index <= 0) return undefined;
  const host = value.slice(0, index);
  const port = Number(value.slice(index + 1));
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
  return { host, port };
}

function localIpv4Set(): Set<string> {
  const out = new Set<string>(['127.0.0.1', NET_GATEWAY]);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) if (item.family === 'IPv4') out.add(item.address);
  }
  return out;
}

/** 纯函数：构建单槽位防火墙清理与下发命令列表（不触碰其它槽位）。 */
export function buildSlotFirewallCommands(spec: SlotNetworkSpec | undefined, allowEndpoints: string[]): FirewallCommandSet {
  const legacy = !spec || !spec.slotId;
  const sourceIp = spec?.containerIp ?? DEFAULT_CONTAINER_IP;
  const names = chainNames(spec);
  const remove: string[][] = [
    ['-D', 'DOCKER-USER', '-s', sourceIp, '-j', names.out],
    ['-F', names.out],
    ['-X', names.out],
    ['-D', 'INPUT', '-s', sourceIp, '-j', names.in],
    ['-F', names.in],
    ['-X', names.in],
  ];
  const localIps = localIpv4Set();
  const localAllows: Array<{ host: string; port: number }> = [];
  const add: string[][] = [
    ['-N', names.out],
    ['-A', names.out, '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT'],
  ];
  for (const raw of allowEndpoints) {
    const endpoint = parseEndpoint(raw);
    if (!endpoint) throw new Error('invalid allow endpoint (must be IP:port): ' + raw);
    add.push(['-A', names.out, '-d', endpoint.host, '-p', 'tcp', '--dport', String(endpoint.port), '-j', 'ACCEPT']);
    if (localIps.has(endpoint.host)) localAllows.push(endpoint);
  }
  add.push(['-A', names.out, '-j', 'DROP']);
  add.push(['-I', 'DOCKER-USER', '-s', sourceIp, '-j', names.out]);
  add.push(['-N', names.in]);
  add.push(['-A', names.in, '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT']);
  if (legacy) {
    add.push(['-A', names.in, '-p', 'tcp', '--dport', String(DEFAULT_SUBMIT_PORT), '-j', 'ACCEPT']);
  } else {
    add.push(['-A', names.in, '-s', sourceIp, '-p', 'tcp', '--dport', String(spec!.submitPort), '-j', 'ACCEPT']);
  }
  for (const ep of localAllows) {
    if (legacy) add.push(['-A', names.in, '-d', ep.host, '-p', 'tcp', '--dport', String(ep.port), '-j', 'ACCEPT']);
    else add.push(['-A', names.in, '-s', sourceIp, '-d', ep.host, '-p', 'tcp', '--dport', String(ep.port), '-j', 'ACCEPT']);
  }
  add.push(['-A', names.in, '-j', 'DROP']);
  add.push(['-I', 'INPUT', '-s', sourceIp, '-j', names.in]);
  return { remove, add };
}

export function cleanupAgentFirewall(spec?: SlotNetworkSpec): void {
  const { remove } = buildSlotFirewallCommands(spec, []);
  for (const args of remove) iptables(args, true);
}

export function ensureAgentNetwork(): void {
  try {
    execFileSync('docker', ['network', 'inspect', NET_NAME], { stdio: 'ignore' });
  } catch {
    execFileSync('docker', ['network', 'create', '--driver', 'bridge', '--subnet=' + NET_SUBNET, '--gateway=' + NET_GATEWAY, NET_NAME], { stdio: 'ignore' });
  }
}

export function applyAgentFirewall(allowEndpoints: string[], spec?: SlotNetworkSpec): void {
  cleanupAgentFirewall(spec);
  const { add } = buildSlotFirewallCommands(spec, allowEndpoints);
  for (const args of add) iptables(args);
}

/** 测试/运维兜底：清理所有 ZPAG-* / ZPAGI-* 槽位链与默认链（正常单槽位收尾严禁调用此全局清理）。 */
export function cleanupAllManagedFirewalls(): void {
  cleanupAgentFirewall();
  try {
    const out = execFileSync('sudo', ['iptables', '-S'], { encoding: 'utf8' });
    const chains = new Set<string>();
    for (const line of out.split('\n')) {
      const m = /^-N (ZPAGI?-[A-Za-z0-9-]+)$/.exec(line.trim());
      if (m) chains.add(m[1]);
    }
    for (const ch of chains) {
      const jumpParent = ch.startsWith('ZPAGI-') ? 'INPUT' : 'DOCKER-USER';
      const refs = out.split('\n').filter((l) => l.startsWith('-A ' + jumpParent + ' ') && l.includes('-j ' + ch));
      for (const ref of refs) {
        const parts = ref.trim().split(/\s+/).slice(1);
        iptables(['-D', ...parts], true);
      }
      iptables(['-F', ch], true);
      iptables(['-X', ch], true);
    }
  } catch { /* 兜底清理忽略错误 */ }
}
