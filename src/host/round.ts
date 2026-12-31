import { entryUrlFromAddress, type LocalLabTarget, type StartResult } from '../targets/local-lab.ts';

export interface TargetRoundOptions {
  readyTimeoutMs?: number;
}

export interface TargetRoundResult<T> {
  started: StartResult;
  value: T;
}

/**
 * 强制每轮靶场生命周期：close -> start -> 等待 ready -> run -> close。
 * finally 中的 close 在成功、失败或超时都会执行；token 与 API 细节只保留在 host 侧。
 */
export async function runTargetRound<T>(
  target: LocalLabTarget,
  run: (started: StartResult) => Promise<T>,
  options: TargetRoundOptions = {},
): Promise<TargetRoundResult<T>> {
  const readyTimeoutMs = options.readyTimeoutMs ?? 60_000;
  let primaryError: unknown;
  let started: StartResult | undefined;
  try {
    await target.close();
    started = await target.start();
    // 以平台返回的首个入口地址为准（01=8080、02/03=8888、04=10005），避免入口写死。
    await target.waitUntilReady(readyTimeoutMs, 2_000, entryUrlFromAddress(started.containerAddr[0]));
    const value = await run(started);
    return { started, value };
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try {
      await target.close();
    } catch (closeError) {
      if (primaryError === undefined) throw closeError;
    }
  }
}
