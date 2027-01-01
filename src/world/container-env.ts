import { lookup } from 'node:dns/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// 容器环境装配辅助：模型端点解析与 fresh DSH profile 初始化（独立模块控制单文件行数）。

export interface ModelEndpoint {
  baseUrl: string;
  host: string;
  port: number;
  addresses: string[];
}

export async function resolveModelEndpoint(baseUrlRaw: string): Promise<ModelEndpoint> {
  let url: URL;
  try { url = new URL(baseUrlRaw); } catch { throw new Error('invalid model base URL: ' + baseUrlRaw); }
  const host = url.hostname;
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  const looked = await lookup(host, { all: true });
  const addresses = looked.map((item) => item.address).filter((address) => !address.includes(':'));
  if (addresses.length === 0) throw new Error('cannot resolve IPv4 model host: ' + host);
  return { baseUrl: baseUrlRaw.replace(/\/+$/, ''), host, port, addresses };
}

export async function createFreshDshHome(dshHome: string): Promise<void> {
  // 每轮使用全新 DSH_HOME，绝不复制上一轮的会话或存储；profile 为 sdk-app。
  const profileDir = path.join(dshHome, 'profiles', 'zero');
  await mkdir(profileDir, { recursive: true });
  await writeFile(path.join(profileDir, 'cordis.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'cordis.patch.yml'), '[]\n');
  await writeFile(path.join(profileDir, 'package.json'), JSON.stringify({
    name: 'zp-profile-zero',
    private: true,
    dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-sdk-app'] } },
  }, null, 2) + '\n');
}
