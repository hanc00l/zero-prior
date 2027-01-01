import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { mergeLocalLabRunConfig, type RunConfigFile, type TargetConfigFile } from '../contract/run-config.ts';
import type { Phase0Config } from '../targets/local-lab-protocol.ts';

export const DEFAULT_LOCAL_LAB_RUN = 'local-lab-default';

/** 加载 configs/targets/local-lab.json 与 configs/runs/<name>.json 并合并。 */
export async function loadLocalLabConfig(root: string, runConfigName: string = DEFAULT_LOCAL_LAB_RUN): Promise<Phase0Config> {
  if (!/^[A-Za-z0-9._-]+$/.test(runConfigName)) throw new Error(`invalid run config name: ${runConfigName}`);
  const targetPath = path.join(root, 'configs', 'targets', 'local-lab.json');
  const runPath = path.join(root, 'configs', 'runs', `${runConfigName}.json`);
  const target = JSON.parse(await readFile(targetPath, 'utf8')) as TargetConfigFile;
  const run = JSON.parse(await readFile(runPath, 'utf8')) as RunConfigFile;
  return mergeLocalLabRunConfig(target, run);
}
