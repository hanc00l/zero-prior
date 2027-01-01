// Zero-Prior 项目配置文件（configs/project.yaml）解析与 LLM 参数解析。
// 格式参考 mirrorStrike configs/server.yaml 的 api_keys 条目（id/key/base_url/model/status/for），
// 扩展可选字段 provider / reasoning_effort / key_env，并兼容别名 api_key。
// 红线：本模块不打印、不写日志、不向外回传非胜出 key；YAML/JSON 语法错误不回显文件片段（防 key 行被错误摘要带出）。

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

export interface NormalizedLlmEntry {
  id: string;
  key: string;
  keyEnv?: string;
  baseUrl?: string;
  model?: string;
  provider?: string;
  reasoningEffort?: string;
  status: 'active' | 'inactive';
  forRoles?: string[];
}

export interface LlmSectionConfig {
  defaultId?: string;
  entries: NormalizedLlmEntry[];
}

export interface ProjectConfig {
  llm?: LlmSectionConfig;
}

export type LlmKeySource = 'key-file' | 'env-ZP_MODEL_API_KEY' | 'config-key' | 'config-key-env' | 'none';

export interface ResolvedLlmSettings {
  profileId: string | null;
  provider: string;
  model: string;
  reasoningEffort: string;
  baseUrl: string;
  modelApiKey: string;
  keySource: LlmKeySource;
}

export interface LlmCliOverrides {
  modelProfile?: string;
  modelId?: string;
  modelBaseUrl?: string;
  modelProvider?: string;
  modelReasoningEffort?: string;
}

export interface ResolveLlmOptions {
  projectConfig: ProjectConfig;
  cli: LlmCliOverrides;
  env: Record<string, string | undefined>;
  /** 由调用方预读的 key 文件内容（CLI --model-key-file 或 env ZP_MODEL_KEY_FILE 或 hosted 默认文件）。 */
  keyFileContents?: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optStr(v: unknown, label: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new Error(label + ' must be a string');
  const t = v.trim();
  return t ? t : undefined;
}

function parseLlmEntry(raw: unknown, index: number): NormalizedLlmEntry {
  if (!isRecord(raw)) throw new Error('llm.api_keys[' + index + '] must be an object');
  const id = optStr(raw.id, 'llm.api_keys[' + index + '].id');
  if (!id) throw new Error('llm.api_keys[' + index + '].id is required');
  const rawStatus = raw.status === undefined ? 'active' : optStr(raw.status, 'llm status of ' + id)?.toLowerCase();
  if (rawStatus !== 'active' && rawStatus !== 'inactive') throw new Error('invalid llm status for ' + id + ': expected active or inactive');
  const keyRaw = raw.key !== undefined ? raw.key : raw.api_key;
  if (keyRaw !== undefined && typeof keyRaw !== 'string') throw new Error('llm key must be string at id ' + id);
  const key = typeof keyRaw === 'string' ? keyRaw.trim() : '';
  const keyEnv = optStr(raw.key_env !== undefined ? raw.key_env : raw.keyEnv, 'key_env');
  const baseUrl = optStr(raw.base_url !== undefined ? raw.base_url : raw.baseUrl, 'base_url');
  const model = optStr(raw.model, 'model');
  const provider = optStr(raw.provider, 'provider');
  const reasoningEffort = optStr(raw.reasoning_effort !== undefined ? raw.reasoning_effort : raw.reasoningEffort, 'reasoning_effort');
  let forRoles: string[] | undefined;
  if (raw.for !== undefined) {
    if (!Array.isArray(raw.for) || !raw.for.every((x) => typeof x === 'string')) throw new Error('llm for of ' + id + ' must be string array');
    forRoles = (raw.for as string[]).map((s) => s.trim()).filter(Boolean);
  }
  return {
    id, key, status: rawStatus,
    ...(keyEnv ? { keyEnv } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {}),
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(forRoles ? { forRoles } : {}),
  };
}

/** 纯函数：校验并归一化项目配置对象（当前解析 llm 段，保留后续段扩展空间）。 */
export function parseProjectConfig(raw: unknown): ProjectConfig {
  if (!isRecord(raw)) throw new Error('project config root must be an object');
  if (raw.llm === undefined) return {};
  if (!isRecord(raw.llm)) throw new Error('llm section must be an object');
  const llm = raw.llm;
  const defaultId = optStr(llm.default !== undefined ? llm.default : llm.default_id, 'llm.default');
  const listRaw = llm.api_keys !== undefined ? llm.api_keys : llm.models;
  if (listRaw !== undefined && !Array.isArray(listRaw)) throw new Error('llm.api_keys must be an array');
  const list = Array.isArray(listRaw) ? listRaw : [];
  const entries = list.map((item, i) => parseLlmEntry(item, i));
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.id)) throw new Error('duplicate（重复）的 llm id: ' + e.id);
    seen.add(e.id);
  }
  return { llm: { ...(defaultId ? { defaultId } : {}), entries } };
}

function pickEntry(llm: LlmSectionConfig | undefined, cliProfile?: string, envProfile?: string): NormalizedLlmEntry | undefined {
  if (!llm || llm.entries.length === 0) return undefined;
  const cliP = cliProfile?.trim() || undefined;
  const envP = envProfile?.trim() || undefined;
  const targetId = cliP ?? envP ?? llm.defaultId;
  if (targetId) {
    const found = llm.entries.find((e) => e.id === targetId);
    if (!found) throw new Error('llm profile not found in config（配置中不存在该 id）: ' + targetId);
    if (found.status === 'inactive') throw new Error('llm profile is inactive（条目已被停用，禁止显式使用）: ' + targetId);
    return found;
  }
  const firstActive = llm.entries.find((e) => e.status === 'active');
  if (!firstActive) throw new Error('no active llm entry in config（llm 列表非空但全部 inactive）');
  return firstActive;
}

/** 纯函数：按优先级解析 LLM 生效参数。非 key 字段 CLI > env > 配置文件 > 默认；key 为 keyFile > ZP_MODEL_API_KEY > config.key > config.key_env。 */
export function resolveLlmSettings(opts: ResolveLlmOptions): ResolvedLlmSettings {
  const { projectConfig, cli, env } = opts;
  const entry = pickEntry(projectConfig.llm, cli.modelProfile, env.ZP_MODEL_PROFILE);

  const provider = cli.modelProvider?.trim() || env.ZP_MODEL_PROVIDER?.trim() || entry?.provider || 'deepseek-official';
  const model = cli.modelId?.trim() || env.ZP_MODEL_ID?.trim() || entry?.model || 'deepseek-flash';
  const reasoningEffort = cli.modelReasoningEffort?.trim() || env.ZP_MODEL_REASONING_EFFORT?.trim() || entry?.reasoningEffort || 'high';
  const baseUrl = cli.modelBaseUrl?.trim() || env.ZP_MODEL_BASE_URL?.trim() || entry?.baseUrl || 'https://api.deepseek.com/anthropic';

  let modelApiKey = '';
  let keySource: LlmKeySource = 'none';
  const keyFile = opts.keyFileContents?.trim() || '';
  const envKey = env.ZP_MODEL_API_KEY?.trim() || '';
  const cfgKey = entry?.key || '';
  const keyEnvVal = entry?.keyEnv ? (env[entry.keyEnv]?.trim() || '') : '';
  if (keyFile) { modelApiKey = keyFile; keySource = 'key-file'; }
  else if (envKey) { modelApiKey = envKey; keySource = 'env-ZP_MODEL_API_KEY'; }
  else if (cfgKey) { modelApiKey = cfgKey; keySource = 'config-key'; }
  else if (keyEnvVal) { modelApiKey = keyEnvVal; keySource = 'config-key-env'; }

  return { profileId: entry?.id ?? null, provider, model, reasoningEffort, baseUrl, modelApiKey, keySource };
}

/** 读取项目配置文件：.json 走 JSON.parse，其余按 YAML 解析；required=false 且缺文件时返回空配置。 */
export async function loadProjectConfigFile(filePath: string, required = false): Promise<{ projectConfig: ProjectConfig; exists: boolean }> {
  if (!existsSync(filePath)) {
    if (required) throw new Error('project config file not found（指定配置文件不存在）: ' + filePath);
    return { projectConfig: {}, exists: false };
  }
  const text = await readFile(filePath, 'utf8');
  let parsed: unknown;
  if (filePath.toLowerCase().endsWith('.json')) {
    try { parsed = JSON.parse(text) as unknown; }
    catch { throw new Error('project config JSON 格式错误: ' + filePath); }
  } else {
    let yamlParse: (input: string) => unknown;
    try {
      const mod = await import('yaml');
      yamlParse = (input: string) => (mod.parse as (s: string) => unknown)(input);
    } catch {
      throw new Error('YAML parser unavailable（缺少 yaml 包，请安装依赖）');
    }
    try { parsed = yamlParse(text); }
    catch { throw new Error('invalid project config YAML 格式错误（请检查缩进与引号）: ' + filePath); }
  }
  return { projectConfig: parseProjectConfig(parsed), exists: true };
}
