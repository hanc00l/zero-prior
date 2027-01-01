import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { stringify } from 'yaml';
import { parseProjectConfig, loadProjectConfigFile, resolveLlmSettings } from '../../src/scheduler/project-config.ts';

const BASE_ENV = {};

test('parseProjectConfig：解析 mirrorStrike server.yaml 风格 llm 条目并归一化字段，支持 key/api_key 别名', () => {
  const cfg = parseProjectConfig({
    llm: {
      default: 'deepseek',
      api_keys: [
        { id: 'deepseek', key: 'sk-placeholder-x', base_url: 'https://api.deepseek.com/anthropic', model: 'deepseek-flash', provider: 'deepseek-official', reasoning_effort: 'high', status: 'active', for: ['agent', 'observer'] },
        { id: 'backup', api_key: 'sk-alias-1', base_url: 'https://example.invalid/anthropic', model: 'other-model', status: 'inactive' },
      ],
    },
  });
  assert.equal(cfg.llm?.defaultId, 'deepseek');
  assert.equal(cfg.llm?.entries.length, 2);
  const e0 = cfg.llm!.entries[0];
  assert.equal(e0.id, 'deepseek');
  assert.equal(e0.key, 'sk-placeholder-x');
  assert.equal(e0.baseUrl, 'https://api.deepseek.com/anthropic');
  assert.equal(e0.reasoningEffort, 'high');
  assert.deepEqual(e0.forRoles, ['agent', 'observer']);
  assert.equal(cfg.llm!.entries[1].key, 'sk-alias-1');
  assert.equal(cfg.llm!.entries[1].status, 'inactive');

  // 校验错误 fail-fast：重复 id、非数组、非法 status
  assert.throws(() => parseProjectConfig({ llm: { api_keys: [{ id: 'a' }, { id: 'a' }] } }), /duplicate|重复/i);
  assert.throws(() => parseProjectConfig({ llm: { api_keys: 'not-array' } }), /api_keys/);
  assert.throws(() => parseProjectConfig({ llm: { api_keys: [{ id: 'a', status: 'weird' }] } }), /status/);
  // llm 省略时返回空配置不抛错（兼容只有其它段的项目配置）
  assert.deepEqual(parseProjectConfig({ scheduler: { slots: 3 } }), {});
});

test('resolveLlmSettings：非 key 字段 CLI > env > 配置文件 > 默认常量；profile 选择规则与 inactive 拒绝', () => {
  const cfg = parseProjectConfig({
    llm: {
      default: 'cfg-default',
      api_keys: [
        { id: 'first-active', base_url: 'http://cfg-first/anthropic', model: 'm-first', provider: 'deepseek-official', reasoning_effort: 'medium', key: 'cfg-first-key', status: 'active' },
        { id: 'cfg-default', base_url: 'http://cfg-default/anthropic', model: 'm-cfg', provider: 'deepseek-official', reasoning_effort: 'high', key: 'cfg-key-1234567890', status: 'active' },
        { id: 'off-item', base_url: 'http://off/anthropic', model: 'm-off', status: 'inactive' },
      ],
    },
  });
  // 无 CLI/env 覆盖：走 llm.default = cfg-default
  const r1 = resolveLlmSettings({ projectConfig: cfg, cli: {}, env: {} });
  assert.equal(r1.profileId, 'cfg-default');
  assert.equal(r1.model, 'm-cfg');
  assert.equal(r1.baseUrl, 'http://cfg-default/anthropic');
  assert.equal(r1.reasoningEffort, 'high');
  assert.equal(r1.modelApiKey, 'cfg-key-1234567890');
  assert.equal(r1.keySource, 'config-key');

  // 不写 default 时自动选第一个 active（跳过 inactive）
  const cfgNoDef = parseProjectConfig({ llm: { api_keys: [{ id: 'off-item', status: 'inactive', key: 'k1' }, { id: 'act-2', model: 'm-act2', key: 'k2' }] } });
  assert.equal(resolveLlmSettings({ projectConfig: cfgNoDef, cli: {}, env: {} }).profileId, 'act-2');

  // 显式 profile 优先于 llm.default；env ZP_MODEL_PROFILE 次之；显式指定 inactive/不存在抛错
  assert.equal(resolveLlmSettings({ projectConfig: cfg, cli: { modelProfile: 'first-active' }, env: {} }).profileId, 'first-active');
  assert.equal(resolveLlmSettings({ projectConfig: cfg, cli: {}, env: { ZP_MODEL_PROFILE: 'first-active' } }).profileId, 'first-active');
  assert.throws(() => resolveLlmSettings({ projectConfig: cfg, cli: { modelProfile: 'off-item' }, env: {} }), /inactive/i);
  assert.throws(() => resolveLlmSettings({ projectConfig: cfg, cli: { modelProfile: 'missing-id' }, env: {} }), /not found|不存在|missing/i);

  // 非 key 字段优先级：CLI > env > config > default
  const rEnv = resolveLlmSettings({ projectConfig: cfg, cli: {}, env: { ZP_MODEL_ID: 'm-env', ZP_MODEL_BASE_URL: 'http://env-model', ZP_MODEL_REASONING_EFFORT: 'low', ZP_MODEL_PROVIDER: 'deepseek-official' } });
  assert.equal(rEnv.model, 'm-env');
  assert.equal(rEnv.baseUrl, 'http://env-model');
  assert.equal(rEnv.reasoningEffort, 'low');
  const rCli = resolveLlmSettings({ projectConfig: cfg, cli: { modelId: 'm-cli', modelBaseUrl: 'http://cli-model', modelReasoningEffort: 'high', modelProvider: 'custom-prov' }, env: { ZP_MODEL_ID: 'm-env', ZP_MODEL_BASE_URL: 'http://env-model' } });
  assert.equal(rCli.model, 'm-cli');
  assert.equal(rCli.baseUrl, 'http://cli-model');
  assert.equal(rCli.provider, 'custom-prov');

  // key 优先级：keyFile > ZP_MODEL_API_KEY > config.key > config.key_env
  const cfgKeyEnvOnly = parseProjectConfig({ llm: { default: 'x', api_keys: [{ id: 'x', key: '', key_env: 'MY_MODEL_KEY' }] } });
  assert.equal(resolveLlmSettings({ projectConfig: cfgKeyEnvOnly, cli: {}, env: { MY_MODEL_KEY: 'sk-from-keyenv' } }).modelApiKey, 'sk-from-keyenv');
  const cfgKe = parseProjectConfig({ llm: { default: 'x', api_keys: [{ id: 'x', key: 'sk-in-config-file', key_env: 'MY_MODEL_KEY' }] } });
  assert.equal(resolveLlmSettings({ projectConfig: cfgKe, cli: {}, env: { MY_MODEL_KEY: 'sk-from-keyenv' } }).modelApiKey, 'sk-in-config-file', '条目内 key 非空时优先于 key_env');
  assert.equal(resolveLlmSettings({ projectConfig: cfgKeyEnvOnly, cli: {}, env: { MY_MODEL_KEY: 'sk-from-keyenv' } }).keySource, 'config-key-env');
  const rEnvKey = resolveLlmSettings({ projectConfig: cfgKe, cli: {}, env: { ZP_MODEL_API_KEY: 'sk-from-zp-env', MY_MODEL_KEY: 'sk-from-keyenv' } });
  assert.equal(rEnvKey.modelApiKey, 'sk-from-zp-env');
  assert.equal(rEnvKey.keySource, 'env-ZP_MODEL_API_KEY');
  const rFileKey = resolveLlmSettings({ projectConfig: cfgKe, cli: {}, env: { ZP_MODEL_API_KEY: 'sk-from-zp-env' }, keyFileContents: 'sk-from-key-file' });
  assert.equal(rFileKey.modelApiKey, 'sk-from-key-file');
  assert.equal(rFileKey.keySource, 'key-file');
  assert.equal(JSON.stringify(rFileKey).includes('sk-from-zp-env'), false, '非胜出 key 绝不混入返回结构');

  // llm 缺省/空列表回退默认常量
  const rFallback = resolveLlmSettings({ projectConfig: {}, cli: {}, env: { ZP_MODEL_API_KEY: 'k-env' } });
  assert.equal(rFallback.profileId, null);
  assert.equal(rFallback.model, 'deepseek-flash');
  assert.equal(rFallback.baseUrl, 'https://api.deepseek.com/anthropic');
  assert.equal(rFallback.provider, 'deepseek-official');
  assert.equal(rFallback.reasoningEffort, 'high');
});

test('loadProjectConfigFile：读取 YAML/JSON；显式文件缺失抛错；YAML 语法错误不回显文件中的秘密片段', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'zp-pcfg-'));
  try {
    const yamlPath = path.join(dir, 'project.yaml');
    await writeFile(yamlPath, stringify({ llm: { default: 'deepseek', api_keys: [{ id: 'deepseek', key: '', base_url: 'https://api.deepseek.com/anthropic', model: 'deepseek-flash', status: 'active' }] } }));
    const loaded = await loadProjectConfigFile(yamlPath, true);
    assert.equal(loaded.exists, true);
    assert.equal(loaded.projectConfig.llm?.defaultId, 'deepseek');
    assert.equal(loaded.projectConfig.llm?.entries[0].model, 'deepseek-flash');

    const jsonPath = path.join(dir, 'project.json');
    await writeFile(jsonPath, JSON.stringify({ llm: { default: 'j1', api_keys: [{ id: 'j1', model: 'm-json', key: '' }] } }));
    const lj = await loadProjectConfigFile(jsonPath, true);
    assert.equal(lj.projectConfig.llm?.entries[0].model, 'm-json');

    const missingDefault = await loadProjectConfigFile(path.join(dir, 'missing.yaml'), false);
    assert.equal(missingDefault.exists, false);
    assert.deepEqual(missingDefault.projectConfig, {});
    await assert.rejects(() => loadProjectConfigFile(path.join(dir, 'missing.yaml'), true), /not found|不存在/i);

    const badYaml = path.join(dir, 'bad.yaml');
    const secretFragment = 'sk-NEVER_PRINT_THIS_SECRET_123456';
    await writeFile(badYaml, 'llm:\n  api_keys:\n    - id: "deepseek\n      key: "' + secretFragment + '"\n  broken: [');
    await assert.rejects(() => loadProjectConfigFile(badYaml, true), (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      assert.equal(msg.includes(secretFragment), false, 'YAML 错误消息绝不能回显秘密内容');
      assert.match(msg, /YAML|yaml|格式/);
      return true;
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('仓库配置契约：project-example.yaml 含 deepseek 且 key 为空；本地 project.yaml 被 gitignore 且永不被 git 跟踪（允许用户手工填 sk）', async () => {
  const root = process.cwd();
  const examplePath = path.join(root, 'configs', 'project-example.yaml');
  assert.equal(existsSync(examplePath), true, '必须提供入库模板 configs/project-example.yaml');
  // 模板存在时（异步测试已在外层用例覆盖读取，这里用同步验证 git 与文本属性）
  
  const exText = readFileSync(examplePath, 'utf8');
  assert.ok(exText.includes('deepseek'));
  assert.ok(exText.includes('https://api.deepseek.com/anthropic'));
  assert.equal(/key:\s*['"]?sk-/i.test(exText), false, '入库模板绝不含 sk 值');
  const parsedEx = await loadProjectConfigFile(examplePath, true);
  assert.equal(parsedEx.projectConfig.llm?.entries[0]?.id, 'deepseek');
  assert.equal(parsedEx.projectConfig.llm?.entries[0]?.key, '', '模板 deepseek 条目 key 必须为空字符串');

  // git check-ignore 退出 0 表示 project.yaml 被忽略
  execFileSync('git', ['check-ignore', '-q', 'configs/project.yaml']);
  let tracked = true;
  try { execFileSync('git', ['ls-files', '--error-unmatch', 'configs/project.yaml'], { stdio: 'ignore' }); } catch { tracked = false; }
  assert.equal(tracked, false, 'configs/project.yaml 绝不能被 git 跟踪');

  // 本地私有 project.yaml 允许用户在磁盘上手工填入真实 sk；仓库契约只保证它不在 git 跟踪内，
  // 且任何 git 已跟踪文件都不会出现该文件路径或 sk 值（以下断言不读取/不回显 key 原值）。
  const trackedFiles = execFileSync('git', ['ls-files', 'configs'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.equal(trackedFiles.includes('configs/project.yaml'), false, 'git 跟踪清单中绝不能出现 configs/project.yaml');
  assert.equal(trackedFiles.includes('configs/project-example.yaml'), true, '入库模板必须被 git 跟踪');
  const localPath = path.join(root, 'configs', 'project.yaml');
  if (existsSync(localPath)) {
    const parsedLocal = await loadProjectConfigFile(localPath, true);
    const entry = parsedLocal.projectConfig.llm?.entries[0];
    assert.equal(entry?.id, 'deepseek', '本地 project.yaml 也应可正常解析出 deepseek 条目');
    // 不检查/不输出 key 是否为空或具体值：由用户自行填写，仅要求模板为空。
    if (entry) assert.equal(typeof entry.key, 'string');
  }
});
