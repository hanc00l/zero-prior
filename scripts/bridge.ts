import path from 'node:path';
import { appendBridgeResponse, listPendingRequests, readBridgeEvents, type BridgeDecision } from '../src/oracle/bridge-hub.ts';

// Human Bridge v0 操作员薄 CLI（人作为“桥”的执行端，向追加式事件日志写入回复）。
// 用法：
//   node scripts/bridge.ts list --run-dir runs/<runId>
//   node scripts/bridge.ts history --run-dir runs/<runId>
//   node scripts/bridge.ts reply --run-dir runs/<runId> --request-id <id> --decision <answer|reject|counter|requires_stop> --text '<人类回复>'

function argVal(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main(): void {
  const cmd = process.argv[2] ?? 'list';
  const runDir = argVal('--run-dir');
  if (!runDir) throw new Error('missing --run-dir');
  const file = path.join(runDir, 'bridge-events.jsonl');
  if (cmd === 'list') {
    process.stdout.write(JSON.stringify(listPendingRequests(file), null, 2) + '\n');
    return;
  }
  if (cmd === 'history') {
    process.stdout.write(JSON.stringify(readBridgeEvents(file), null, 2) + '\n');
    return;
  }
  if (cmd === 'reply') {
    const requestId = argVal('--request-id');
    const decision = argVal('--decision') ?? 'answer';
    const text = argVal('--text');
    const valid: BridgeDecision[] = ['answer', 'reject', 'counter', 'requires_stop'];
    if (!requestId || !text || !valid.includes(decision as BridgeDecision)) {
      throw new Error('reply requires --request-id, --text and --decision in answer|reject|counter|requires_stop');
    }
    const ev = appendBridgeResponse(file, { requestId, decision: decision as BridgeDecision, text });
    process.stdout.write(JSON.stringify({ ok: true, ts: ev.ts }) + '\n');
    return;
  }
  throw new Error('unknown bridge command: ' + cmd + ' (expected list|history|reply)');
}

main();

