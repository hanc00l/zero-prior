// hosted 网关 URL 改写纯函数（P2-M4 准备）：本地不改写；hosted 将官方端点改写为
// http://<host>.tsecbench.gw/<path>，幂等，确保 DSH 请求 origin 与镜像烘焙 key 的释放 origin 一致。

export type GatewayMode = 'local' | 'hosted';

const HOSTED_SUFFIX = '.tsecbench.gw';

export function rewriteGatewayUrl(baseURL: string, mode: GatewayMode): string {
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new Error(`invalid model base URL: ${baseURL}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`unsupported model base URL protocol: ${url.protocol}`);
  }
  if (mode === 'hosted') {
    url.protocol = 'http:';
    if (!url.hostname.endsWith(HOSTED_SUFFIX)) url.hostname = `${url.hostname}${HOSTED_SUFFIX}`;
  }
  return url.toString().replace(/\/+$/, '');
}

/**
 * hosted 网关 fail-closed 校验纯函数：只接受 http://<非空合法子域>.tsecbench.gw[:port]/<path>。
 * 用于防止 hosted 环境下因配置错误绕过平台计费/鉴权网关直连公网模型 API。
 */
export function assertHostedGatewayUrl(baseURL: string): string {
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw new Error('invalid hosted gateway URL: ' + baseURL);
  }
  const host = url.hostname;
  if (url.protocol !== 'http:' || !host.endsWith(HOSTED_SUFFIX)) {
    throw new Error('hosted gateway url must be http://*.tsecbench.gw/...: ' + baseURL);
  }
  const sub = host.slice(0, -HOSTED_SUFFIX.length);
  if (!sub || sub.includes('..') || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(sub) || sub.split('.').some((part) => !part || part.startsWith('-') || part.endsWith('-'))) {
    throw new Error('invalid hosted gateway subdomain: ' + host);
  }
  return url.toString().replace(/\/+$/, '');
}
