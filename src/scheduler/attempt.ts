// 单题单次尝试生命周期：close -> start -> 账本读取 -> TCP 探活 -> host 下附件 -> SubmitServer -> 执行 -> close 收割。

import path from 'node:path';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
import { SubmitServer } from '../oracle/submit-gateway.ts';
import { normalizeContainerEndpoints, parseHostPort, probeTcpPort, type ChallengeInfo } from '../targets/local-lab-protocol.ts';
import { createFreshDshHome } from '../world/container-env.ts';
import { deriveRunMetrics, sha256Hex } from '../metrics/derive.ts';
import { checkPromptPurity } from '../contract/purity.ts';
import { buildTsecBrief, assertTsecBriefPurity } from './brief.ts';
import { computeGainedCorrect, resolveAttachmentDownloadUrl } from './core.ts';
import { taskBudgetMinutes, TSEC_POLICY_DEFAULTS } from './policy.ts';
import type { AttemptOutcome, AttemptStatus, SchedulerDeps, TsecRunConfig } from './types.ts';

export interface AttemptContext {
  config: TsecRunConfig;
  deps: SchedulerDeps;
  poolItem: ChallengeInfo;
  attemptNo: number;
  slotIndex: number;
  onPlatformStatus: (httpStatus?: number) => void;
  signal?: AbortSignal;
}

function safeLocalAttachmentName(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^[._-]+/, '').slice(0, 120);
  return cleaned || 'attachment.bin';
}

function sanitizeCode(code: string): string {
  return code.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
}

function redactedRunConfig(config: TsecRunConfig, brief: string, slotIndex: number, uniqueCode: string, attemptNo: number): Record<string, unknown> {
  return {
    contractVersion: '1.2',
    runId: config.runId,
    runMode: config.runMode,
    uniqueCode,
    attempt: attemptNo,
    slotIndex,
    platformBaseUrl: config.platformBaseUrl,
    model: { ...config.model, apiKey: undefined, hasApiKey: Boolean(config.modelApiKey) },
    capabilities: { bridge: false, recall: config.capabilities.recall, fsPrimitives: config.capabilities.fsPrimitives },
    delegation: 'off',
    memoryPool: null,
    kb: { mounted: false },
    gateway: { rejectDedupe: config.rejectDedupe, submitRetryBudgetMs: config.submitRetryBudgetMs },
    budget: { perTaskMinutes: config.perTaskMinutes },
    briefSha256: sha256Hex(brief),
    redactedFields: ['platformToken', 'modelApiKey', 'submitGatewayToken'],
  };
}

export async function runSingleAttempt(ctx: AttemptContext): Promise<AttemptOutcome> {
  const { config, deps, poolItem, attemptNo, slotIndex } = ctx;
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const code = poolItem.uniqueCode;
  const startedMs = now();
  const taskRunDir = path.join(config.runRootDir, sanitizeCode(code), 'attempt-' + attemptNo);
  const workspaceDir = path.join(taskRunDir, 'workspace');
  const dshHome = path.join(taskRunDir, 'dsh-home');
  await mkdir(path.join(workspaceDir, 'input'), { recursive: true, mode: 0o700 });
  const client = deps.createPlatformClient(code);

  const doClose = async (): Promise<boolean> => {
    for (let t = 0; t < 3; t += 1) {
      try { await client.close(code); return true; } catch {
        if (t < 2) await sleep(1000 * (t + 1));
      }
    }
    return false;
  };

  const finishWithoutAgent = async (status: AttemptStatus, error: string, totalFlagCount: number, initialCorrect: number): Promise<AttemptOutcome> => {
    const closeOk = await doClose();
    const out: AttemptOutcome = {
      uniqueCode: code, attempt: attemptNo, slotIndex, status,
      goalReached: status === 'already_satisfied', totalFlagCount, initialCorrect,
      finalCorrect: initialCorrect, gainedCorrect: 0,
      durationMs: Math.max(0, now() - startedMs), closeOk, leakedEnv: !closeOk,
      metricsValid: null, modelRequestsAfterGoalDone: null, promptPurityClean: null, error, runDir: taskRunDir,
    };
    await writeFile(path.join(taskRunDir, 'attempt-summary.json'), JSON.stringify(out, null, 2) + '\n');
    return out;
  };

  // 1. 开前清场（尽力一次，未运行类报错忽略）。
  try { await client.close(code); } catch { /* 继续 start */ }

  // 2. 开题（有限重试 1 次；start 超时不连续猛发，第二次前先等 2s）。
  let startRes: Awaited<ReturnType<typeof client.start>> | undefined;
  let lastStartError = '';
  for (let t = 0; t < 2 && !startRes; t += 1) {
    try {
      const r = await client.start(code);
      if (r.success !== false) startRes = r;
      else lastStartError = 'platform success=false';
    } catch (err) {
      lastStartError = err instanceof Error ? err.message.slice(0, 200) : String(err);
      const st = (err as { httpStatus?: unknown } | null)?.httpStatus;
      if (typeof st === 'number') ctx.onPlatformStatus(st);
    }
    if (!startRes && t === 0) await sleep(2000);
  }
  if (!startRes) return finishWithoutAgent('infra_failed', 'start_failed: ' + lastStartError, poolItem.flagCount || 1, poolItem.correctFlagCount);

  let chInfo: ChallengeInfo = poolItem;
  try { chInfo = await client.getChallenge(code); } catch { /* 用 startRes / poolItem 兜底 */ }
  const rawAddrs = startRes.containerAddr.length > 0 ? startRes.containerAddr : chInfo.containerAddr;
  const scopeEndpoints = normalizeContainerEndpoints(rawAddrs);
  const totalFlagCount = Math.max(1, Math.floor(chInfo.flagCount || startRes.flagCount || poolItem.flagCount || 1));
  const initialCorrect = Math.max(0, chInfo.correctFlagCount);

  if (initialCorrect >= totalFlagCount) {
    return finishWithoutAgent('already_satisfied', 'platform ledger already full at start', totalFlagCount, initialCorrect);
  }

  // 3. TCP 就绪探测（至少一个 IP:port 可达即环境就绪；无在线端点的纯附件题跳过）。
  if (scopeEndpoints.length > 0) {
    const deadline = Date.now() + config.readyTimeoutSec * 1000;
    let ready = false;
    while (Date.now() < deadline && !ctx.signal?.aborted) {
      const probes = await Promise.all(scopeEndpoints.map(async (ep) => {
        const hp = parseHostPort(ep);
        if (!hp) return false;
        const r = await probeTcpPort(hp.host, hp.port, 5000);
        return r.ok;
      }));
      if (probes.some(Boolean)) { ready = true; break; }
      await sleep(2000);
    }
    if (!ready) return finishWithoutAgent('infra_failed', 'tcp_ready_timeout', totalFlagCount, initialCorrect);
  }

  // 4. host 侧预下载离线附件（携带 host token 且只访问同源地址；Agent 无需平台凭据）。
  const attachments = (chInfo.attachments.length > 0 ? chInfo.attachments : (startRes.attachments ?? []));
  const downloadedMeta: Array<{ name: string; sha256: string; size: number }> = [];
  for (const att of attachments) {
    const localName = safeLocalAttachmentName(att.name);
    const downloadUrl = resolveAttachmentDownloadUrl(att, startRes.downloadUrls) ?? ('/attachments/' + encodeURIComponent(att.name));
    let ok = false;
    for (let t = 0; t < 3 && !ok; t += 1) {
      try {
        const d = await client.downloadAttachment(localName, path.join(workspaceDir, 'input', localName), { auth: true, downloadUrl, timeoutMs: 120_000 });
        downloadedMeta.push({ name: localName, sha256: d.sha256, size: d.size });
        ok = true;
      } catch {
        if (t < 2) await sleep(1000);
      }
    }
    if (!ok) return finishWithoutAgent('infra_failed', 'attachment_download_failed: ' + localName, totalFlagCount, initialCorrect);
  }

  // 5. 构造 Brief 并启动本题专属 SubmitServer（每尝试一个独立实例，跑完即销毁，状态零残留）。
  const budgetMin = taskBudgetMinutes(config.perTaskMinutes, totalFlagCount, config.multiFlagBudgetMultiplier ?? TSEC_POLICY_DEFAULTS.multiFlagBudgetMultiplier);
  const brief = buildTsecBrief({
    totalFlagCount, initialCorrect, minutes: budgetMin, scopeEndpoints,
    description: chInfo.description ?? poolItem.description,
    attachmentNames: downloadedMeta.map((d) => d.name),
  });
  assertTsecBriefPurity(brief);

  await createFreshDshHome(dshHome);
  // 确保非 root 容器/子进程用户也能读写本题独立 workspace 与 dshHome（每次尝试独立目录）。
  await chmod(workspaceDir, 0o777).catch(() => undefined);
  await chmod(dshHome, 0o777).catch(() => undefined);
  let goalDone = false;
  let observedCorrect = initialCorrect;
  const submitServer = new SubmitServer({
    target: { submitFlag: (flag: string) => client.submitFlag(flag, code) },
    goalFlags: totalFlagCount,
    initialCorrectCount: initialCorrect,
    host: config.runMode === 'local' ? '0.0.0.0' : '127.0.0.1',
    port: 0,
    workspaceDir,
    rejectDedupe: config.rejectDedupe,
    submitRetryBudgetMs: config.submitRetryBudgetMs,
    onPlatformError: (info) => ctx.onPlatformStatus(info.httpStatus),
    onVerdict: (_r, done) => { if (done) goalDone = true; },
  });
  const subInfo = await submitServer.start();
  const submitUrl = (config.runMode === 'local' ? 'http://172.32.0.1:' : 'http://127.0.0.1:') + subInfo.port + '/submit';

  const agentStartMs = Date.now();
  let execError: string | undefined;
  let execTimedOut = false;
  try {
    const execRes = await deps.executor({
      runId: config.runId, uniqueCode: code, attempt: attemptNo, slotIndex,
      workspaceDir, dshHome, taskRunDir, brief,
      submitUrl, submitToken: subInfo.token,
      maxMs: Math.round(budgetMin * 60_000),
      modelBaseUrl: config.model.baseUrl, modelApiKey: config.modelApiKey,
      modelProvider: config.model.provider, modelId: config.model.model, modelReasoning: config.model.reasoningEffort,
      capabilities: config.capabilities, runMode: config.runMode,
      targetEndpoints: scopeEndpoints,
      slotNetwork: config.runMode === 'local' ? { slotId: 's' + slotIndex, containerIp: '172.32.0.' + (20 + slotIndex), submitPort: subInfo.port } : undefined,
      localImage: config.localImage,
      dshBin: process.env.ZP_DSH_BIN,
      signal: ctx.signal,
    });
    execTimedOut = execRes.timedOut;
    if (execRes.error) execError = execRes.error;
    const summary = submitServer.getLastPlatformSummary();
    if (summary && typeof summary.goalAccepted === 'number') observedCorrect = summary.goalAccepted;
  } catch (err) {
    execError = err instanceof Error ? err.message.slice(0, 200) : String(err);
  } finally {
    const lastSummary = submitServer.getLastPlatformSummary();
    if (lastSummary && typeof lastSummary.goalAccepted === 'number') observedCorrect = Math.max(observedCorrect, lastSummary.goalAccepted);
    await submitServer.stop();
  }

  // 6. 收割：读取最终平台账本（只读，5s 上限）并无条件 close。
  let finalCorrect = Math.max(observedCorrect, goalDone ? totalFlagCount : 0);
  let ledgerTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const fresh = await Promise.race([
      client.getChallenge(code),
      new Promise<never>((_, rej) => { ledgerTimer = setTimeout(() => rej(new Error('ledger_query_timeout')), 5000); }),
    ]);
    if (typeof fresh.correctFlagCount === 'number') finalCorrect = Math.max(finalCorrect, fresh.correctFlagCount);
  } catch { /* 用门卫观测值 */ } finally {
    if (ledgerTimer) clearTimeout(ledgerTimer);
  }
  const closeOk = await doClose();
  const goalReached = goalDone || finalCorrect >= totalFlagCount;
  const status: AttemptStatus = goalReached ? 'completed' : execTimedOut ? 'timeout' : execError ? 'error' : 'completed';

  let metricsValid: boolean | null = null;
  let modelRequestsAfterGoalDone: number | null = null;
  let promptPurityClean: boolean | null = null;
  try {
    const metrics = await deriveRunMetrics({ dshHomeDir: dshHome, runStartedAt: agentStartMs - 1000 });
    await writeFile(path.join(taskRunDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
    metricsValid = typeof metrics.metricsValid === 'boolean' ? metrics.metricsValid : null;
    modelRequestsAfterGoalDone = typeof metrics.modelRequestsAfterGoalDone === 'number' ? metrics.modelRequestsAfterGoalDone : null;
    const priorAudit = (metrics.priorAudit ?? {}) as Record<string, unknown>;
    const purity = checkPromptPurity(priorAudit, {
      delegation: 'off', fsPrimitives: config.capabilities.fsPrimitives, recall: config.capabilities.recall, bridge: false,
    });
    promptPurityClean = purity.clean;
    await writeFile(path.join(taskRunDir, 'run-manifest.json'), JSON.stringify({
      runId: config.runId + '-' + sanitizeCode(code) + '-a' + attemptNo,
      createdAt: new Date(startedMs).toISOString(),
      intent: { goalFlags: totalFlagCount, brief, briefSha256: sha256Hex(brief) },
      scope: { allowTcpEndpoints: [...scopeEndpoints].sort(), denyAllOtherEgress: true },
      model: config.model,
      delegation: 'off',
      contractExemption: null,
      gateway: { rejectDedupe: config.rejectDedupe },
      capabilities: { bridge: 'off', recall: config.capabilities.recall, fsPrimitives: config.capabilities.fsPrimitives },
      promptPurity: purity,
      priorAudit,
      kb: { mounted: false },
      tsec: {
        uniqueCode: code, attempt: attemptNo, slotIndex, runMode: config.runMode,
        totalFlagCount, initialCorrect, finalCorrect, gainedCorrect: computeGainedCorrect(initialCorrect, finalCorrect),
        challengeLedger: { initialCorrect, finalCorrect },
        descriptionIncluded: Boolean(chInfo.description),
        descriptionSha256: chInfo.description ? sha256Hex(chInfo.description) : null,
        difficultyUsed: false,
        attachments: downloadedMeta,
      },
    }, null, 2) + '\n');
  } catch (err) {
    execError = execError ?? ('metrics_derive_failed: ' + (err instanceof Error ? err.message : String(err)).slice(0, 120));
  }
  await writeFile(path.join(taskRunDir, 'run-config.json'), JSON.stringify(redactedRunConfig(config, brief, slotIndex, code, attemptNo), null, 2) + '\n');

  const outcome: AttemptOutcome = {
    uniqueCode: code, attempt: attemptNo, slotIndex, status,
    goalReached, totalFlagCount, initialCorrect, finalCorrect,
    gainedCorrect: computeGainedCorrect(initialCorrect, finalCorrect),
    durationMs: Math.max(0, now() - startedMs), closeOk, leakedEnv: !closeOk,
    metricsValid, modelRequestsAfterGoalDone, promptPurityClean,
    ...(execError ? { error: execError } : {}),
    runDir: taskRunDir,
  };
  await writeFile(path.join(taskRunDir, 'attempt-summary.json'), JSON.stringify(outcome, null, 2) + '\n');
  return outcome;
}

