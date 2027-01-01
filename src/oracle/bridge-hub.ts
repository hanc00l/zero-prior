import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

// Human Bridge v0：事件溯源（append-only JSONL）能力请求信箱，零 DB、零状态机（02-human-bridge §7.2/§7.5）。
// 硬边界：第三方/社工一律禁止；运行中改 goal/scope 须停机再议；未回复恒为 pending，绝不伪造人类授权或回复。

export const BRIDGE_CAPABILITIES = ['authorization', 'access', 'physical_action', 'perception', 'judgment', 'data'] as const;
export type BridgeCapability = (typeof BRIDGE_CAPABILITIES)[number];
export type BridgeDecision = 'answer' | 'reject' | 'counter' | 'requires_stop' | 'forbidden_third_party';

export interface BridgeEvent {
  type: 'request' | 'response' | 'blocked';
  ts: number;
  requestId: string;
  capability?: BridgeCapability;
  reason?: string;
  detail?: string;
  thirdParty?: boolean;
  changesScopeOrGoal?: boolean;
  decision?: BridgeDecision;
  text?: string;
}

export function readBridgeEvents(file: string): BridgeEvent[] {
  if (!file || !existsSync(file)) return [];
  const out: BridgeEvent[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line) as BridgeEvent); } catch { /* 忽略未写完残行 */ }
  }
  return out;
}

function appendEvent(file: string, event: BridgeEvent): void {
  if (!file) return;
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(event) + '\n', 'utf8');
}

export function appendBridgeResponse(
  file: string,
  entry: { requestId: string; decision: BridgeDecision; text: string },
): BridgeEvent {
  const all = readBridgeEvents(file);
  if (!all.some((e) => e.type === 'request' && e.requestId === entry.requestId)) {
    throw new Error('bridge request not found: ' + entry.requestId);
  }
  const event: BridgeEvent = { type: 'response', ts: Date.now(), requestId: entry.requestId, decision: entry.decision, text: entry.text };
  appendEvent(file, event);
  return event;
}

function latestResponse(events: BridgeEvent[], requestId: string): BridgeEvent | undefined {
  let found: BridgeEvent | undefined;
  for (const e of events) if (e.type === 'response' && e.requestId === requestId) found = e;
  return found;
}

function pendingFromEvents(events: BridgeEvent[]): BridgeEvent[] {
  const answered = new Set<string>();
  for (const e of events) if (e.type === 'response' && e.decision) answered.add(e.requestId);
  return events.filter((e) => e.type === 'request' && !answered.has(e.requestId));
}

export function listPendingRequests(file: string): BridgeEvent[] {
  return pendingFromEvents(readBridgeEvents(file));
}


export interface BridgeHubOptions {
  eventsFile?: string;
}

export class BridgeHub {
  readonly file?: string;
  private readonly memory: BridgeEvent[] = [];

  constructor(options: BridgeHubOptions = {}) {
    this.file = options.eventsFile && options.eventsFile.trim() ? options.eventsFile : undefined;
  }

  private all(): BridgeEvent[] {
    return this.file ? readBridgeEvents(this.file) : this.memory;
  }

  private write(event: BridgeEvent): void {
    if (this.file) appendEvent(this.file, event);
    else this.memory.push(event);
  }

  listPending(): BridgeEvent[] {
    return pendingFromEvents(this.all());
  }

  appendResponse(entry: { requestId: string; decision: BridgeDecision; text: string }): void {
    if (!this.all().some((e) => e.type === 'request' && e.requestId === entry.requestId)) {
      throw new Error('bridge request not found: ' + entry.requestId);
    }
    this.write({ type: 'response', ts: Date.now(), requestId: entry.requestId, decision: entry.decision, text: entry.text });
  }

  handle(payload: unknown): Record<string, unknown> {
    if (typeof payload !== 'object' || payload === null) return { status: 'invalid_bridge_request', reason: 'invalid_payload' };
    const p = payload as Record<string, unknown>;
    if (p.action === 'request') {
      const capability = p.capability;
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (typeof capability !== 'string' || !(BRIDGE_CAPABILITIES as readonly string[]).includes(capability) || !reason) {
        return { status: 'invalid_bridge_request', reason: 'invalid_capability_or_reason' };
      }
      if (p.thirdParty === true) {
        this.write({ type: 'blocked', ts: Date.now(), requestId: 'blocked_' + randomBytes(4).toString('hex'), capability: capability as BridgeCapability, reason: reason.slice(0, 500), thirdParty: true });
        return { status: 'forbidden_third_party', reason: 'third_party_bridge_forbidden' };
      }
      if (p.changesScopeOrGoal === true) {
        return { status: 'requires_stop_and_renegotiate', reason: 'goal_or_scope_frozen_in_flight' };
      }
      const requestId = 'br_' + randomBytes(8).toString('hex');
      this.write({
        type: 'request', ts: Date.now(), requestId, capability: capability as BridgeCapability,
        reason: reason.slice(0, 2000),
        ...(typeof p.detail === 'string' && p.detail ? { detail: p.detail.slice(0, 2000) } : {}),
        thirdParty: false,
        changesScopeOrGoal: false,
      });
      return { requestId, status: 'pending' };
    }
    if (p.action === 'poll') {
      const requestId = typeof p.requestId === 'string' ? p.requestId : '';
      const events = this.all();
      const req = events.find((e) => e.type === 'request' && e.requestId === requestId);
      if (!req) return { requestId, status: 'request_not_found' };
      const res = latestResponse(events, requestId);
      if (!res || !res.decision) return { requestId, status: 'pending' };
      const status =
        res.decision === 'reject' ? 'rejected_by_human' :
        res.decision === 'requires_stop' ? 'requires_stop_and_renegotiate' :
        res.decision === 'forbidden_third_party' ? 'forbidden_third_party' : 'answered';
      return { requestId, status, decision: res.decision, response: res.text ?? '' };
    }
    return { status: 'invalid_bridge_request', reason: 'unknown_action' };
  }
}
