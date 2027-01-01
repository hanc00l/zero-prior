import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveModelKeyFile } from '../../src/scheduler/cli.ts';

// 专用 Dockerfile（外部 /opt/mirrorstrike-container 仓库中的 Zero-Prior 专用新增文件）静态契约门禁。
const DOCKERFILE_PATH = '/opt/mirrorstrike-container/container/Dockerfile.zero-prior-hosted';

test('Dockerfile.zero-prior-hosted 静态契约：不安装 PG/Redis/pi-agent，无 mirrorStrike COPY/ENV，key 走 BuildKit secret，ENTRYPOINT 直驱 node cli.ts', { skip: !existsSync(DOCKERFILE_PATH) }, () => {
  const text = readFileSync(DOCKERFILE_PATH, 'utf8');
  const nonComment = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  // 禁止 apt 安装 postgresql/redis-server 服务端（允许清理残留 dpkg 元数据的 dpkg --purge）
  assert.equal(/apt-get install[^\n]*\bpostgresql\b/.test(nonComment), false, '不得 apt 安装 postgresql');
  assert.equal(/apt-get install[^\n]*redis-server/.test(nonComment), false, '不得 apt 安装 redis-server');
  assert.equal(nonComment.includes('pi-coding-agent'), false, '不得安装 mirrorStrike 的 pi-coding-agent');
  assert.equal(nonComment.includes('COPY app/'), false);
  assert.equal(nonComment.includes('COPY kb/'), false);
  assert.equal(nonComment.includes('deepstrike-kit'), false);
  assert.equal(/ENV[^\n]*MS_RUN_MODE/.test(nonComment), false);
  // key 必须走 secret mount，绝不写 ENV/ARG 传 key 值
  assert.match(nonComment, /--mount=type=secret,id=model_key,required=true/);
  assert.equal(/ENV[^\n]*(DEEPSEEK_API_KEY|MS_API_KEYS|BENCHMARK_TOKEN)=/.test(nonComment), false);
  assert.equal(/ARG[^\n]*(API_KEY|MODEL_KEY)\s*=/.test(nonComment), false);
  // ENTRYPOINT 直接 exec node cli.ts，不套 tini（确保 PID 1 栈秘密可被擦除）
  assert.match(nonComment, /ENTRYPOINT \["\/opt\/node26\/bin\/node", "\/opt\/zero-prior\/src\/scheduler\/cli\.ts"\]/);
  assert.equal(nonComment.includes('tini'), false);
  // 镜像 ENV 不使用含 KEY 的路径变量（避免 BuildKit 敏感词告警），由代码默认烘焙路径兜底
  assert.equal(nonComment.includes('ZP_MODEL_KEY_FILE'), false);
});

test('local 镜像提供 nuclei 默认模板适配：未指定模板来源时使用 /opt/kb/nuclei-templates 并禁联网更新检查', { skip: !existsSync('/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local') }, () => {
  const text = readFileSync('/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local', 'utf8');
  const nonComment = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.ok(nonComment.includes('/usr/local/bin/nuclei'), 'local Dockerfile 必须写 /usr/local/bin/nuclei 适配脚本');
  assert.ok(nonComment.includes('/opt/kb/nuclei-templates'), '适配脚本默认指向挂载的 KB nuclei-templates');
  assert.ok(nonComment.includes('-duc'), '默认适配需禁用联网更新检查');
  assert.ok(nonComment.includes('/usr/bin/nuclei'), 'wrapper 调用官方二进制');
  const bs = readFileSync('/opt/mirrorstrike-container/zero-prior-local/build-zero-prior-local.sh', 'utf8');
  assert.ok(bs.includes('/usr/local/bin/nuclei'), 'local 构建脚本自检需确认 wrapper 存在且可执行');
});

test('hosted 镜像构建：Dockerfile 复制 zp-kb 到 /opt/kb，构建脚本过滤 playbook-tsec 并自检', { skip: !existsSync(DOCKERFILE_PATH) || !existsSync('/opt/mirrorstrike-container/zero-prior-hosted/build-zero-prior-hosted.sh') }, () => {
  const df = readFileSync(DOCKERFILE_PATH, 'utf8').split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.match(df, /COPY zp-kb \/opt\/kb/, 'hosted 镜像必须烘入过滤后的 KB');
  assert.match(df, /NUCLEI_TEMPLATES_DIR=\/opt\/kb\/nuclei-templates/);
  const bs = readFileSync('/opt/mirrorstrike-container/zero-prior-hosted/build-zero-prior-hosted.sh', 'utf8');
  assert.equal(bs.includes('--kb-root'), true);
  assert.match(bs, /playbook-tsec/, '构建脚本必须显式过滤 playbook-tsec');
  assert.match(bs, /zp-kb/, '构建脚本必须组装 zp-kb 上下文');
  assert.match(bs, /KB missing in hosted image|forbidden KB entry/, '自检必须验证 KB 存在且无 playbook-tsec');
});

test('Zero-Prior 专用 local/hosted Dockerfile 均提供非 root 可读 JDK8（/opt/tools/jdk8）与 JAVA_HOME', { skip: !existsSync('/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local') || !existsSync(DOCKERFILE_PATH) }, () => {
  for (const p of ['/opt/mirrorstrike-container/container/Dockerfile.zero-prior-local', DOCKERFILE_PATH]) {
    const text = readFileSync(p, 'utf8');
    const nonComment = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
    assert.match(nonComment, /COPY --from=ms_src \/root\/\.sdkman\/candidates\/java\/8\.0\.482\.fx-zulu \/opt\/tools\/jdk8/, path.basename(p) + ' 必须把 JDK8 放到非 root 可读路径');
    assert.match(nonComment, /ENV JAVA_HOME=\/opt\/tools\/jdk8/);
    assert.match(nonComment, /javac -version/, path.basename(p) + ' 构建期验证 javac 可用');
  }
});

test('resolveModelKeyFile：CLI 参数 > env 指定 > hosted 默认 0400 文件存在时兜底 > undefined', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'zp-keyfile-'));
  try {
    const f = path.join(dir, 'model-key');
    writeFileSync(f, 'dummy');
    assert.equal(resolveModelKeyFile('/cli', '/env', true, f), '/cli');
    assert.equal(resolveModelKeyFile(undefined, '/env', true, f), '/env');
    assert.equal(resolveModelKeyFile(undefined, undefined, true, f), f);
    assert.equal(resolveModelKeyFile(undefined, undefined, false, f), undefined, 'local 不自动读镜像烘焙文件');
    assert.equal(resolveModelKeyFile(undefined, undefined, true, path.join(dir, 'missing')), undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
