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
