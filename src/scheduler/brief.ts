// tsec 单题 Brief 纯函数构建器：只写契约 v1.2 的 8 个纯动力学字段，绝不注入难度标签或方法策略。

import { formatTimeFactsBudgetNote, formatRetryMemoryDataFact } from './attempt-facts.ts';

export interface TsecBriefInput {
  totalFlagCount: number;
  initialCorrect: number;
  minutes: number;
  /** 精确 IP:port 授权实例列表（已规范化）；纯离线附件题传空数组。 */
  scopeEndpoints: string[];
  /** 平台公开题面 description 原文（所有参赛者公平可见的任务输入；不含我方加工的提示）。 */
  description?: string;
  /** 已由 host 下载到工作目录 input/ 的附件文件名列表。 */
  attachmentNames: string[];
  /** 展示用分钟数（默认四舍五入保留至多 1 位小数，避免长小数噪声）。 */
  displayMinutes?: number;
  /** 本轮是否实际挂载 KB；生产路径始终传 true/false，如实写入 data 行（不宣传用法）。 */
  kbMounted?: boolean;
  /** B2 可选时钟事实：传入时在 budget 行追加起止 epoch 毫秒与文件路径事实（默认不传则完全不变）。 */
  timeFacts?: { startedAtEpochMs: number; deadlineAtEpochMs: number };
  /** B3 可选同题持久目录事实：传入时在 data 行追加跨尝试保留与来源事实（默认不传则完全不变）。 */
  retryMemory?: { containerPath: string };
}

export function formatMinutes(minutes: number): string {
  return Number.isInteger(minutes) ? String(minutes) : String(Math.round(minutes * 10) / 10);
}

/**
 * 平台题面是任意文本：Brief 的 data 行必须保持单行，因此把换行/回车折叠为空格（保留行内语义与标点）。
 * 只做信封规范化，不改写、不删减题面内容；原文哈希由 manifest 另行记录。
 */
export function normalizePlatformDescription(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/[ \t]*[\r\n\u2028\u2029]+[ \t]*/g, ' ').trim();
}

/**
 * 运行时难度字段哨兵：只有 difficulty 不是平台公开题面自身的一部分时，才拿来做 Brief 泄漏检查。
 * 数字 level（如 1/2/3）在 Brief 的 flag 数/分钟数里天然会出现，不能做子串哨兵，否则必然误报；
 * 模板中的 level:/难度: 等标签由 TEMPLATE_FORBIDDEN_PATTERNS 负责拦截。
 */
export function collectBriefForbiddenFieldValues(input: { difficulty?: string; description?: string }): string[] {
  const difficulty = (input.difficulty ?? '').trim();
  if (!difficulty) return [];
  if ((input.description ?? '').includes(difficulty)) return [];
  return [difficulty];
}

export function buildTsecBrief(input: TsecBriefInput): string {
  const total = Math.max(1, Math.floor(input.totalFlagCount));
  const initial = Math.max(0, Math.floor(input.initialCorrect));
  const mins = formatMinutes(input.displayMinutes ?? input.minutes);
  const scope = input.scopeEndpoints.length > 0
    ? '仅授权访问以下本题目标实例（精确 IP:port）：' + input.scopeEndpoints.join('、') + '。不得访问平台控制面、其他题目实例或未列出的地址端口。'
    : '仅限当前工作目录（含其下 input/ 目录中提供的题目附件）进行本地分析；未授权访问任何外部目标实例或平台控制面。';
  const dataParts: string[] = [];
  const normalizedDescription = normalizePlatformDescription(input.description);
  if (normalizedDescription) dataParts.push('平台题面说明：' + normalizedDescription);
  if (input.attachmentNames.length > 0) dataParts.push('题目附件位于工作目录 input/ 下：' + input.attachmentNames.join('、') + '。');
  if (input.kbMounted === true) dataParts.push('离线参考资料挂载于 /opt/kb。');
  else if (input.kbMounted === false) dataParts.push('未挂载外部离线参考资料。');
  if (input.retryMemory) dataParts.push(formatRetryMemoryDataFact(input.retryMemory.containerPath));
  if (dataParts.length === 0) dataParts.push(input.scopeEndpoints.length > 0 ? '本题无离线附件，目标入口地址见 scope。' : '题目数据见当前工作目录。');

  return [
    `goal: 获取本题全部有效 flag（本题平台共设 ${total} 个 flag）。`,
    `acceptance: 外部平台精确判定提交值是否为本题有效 flag。平台确认正确返回 verdict="accepted"，并更新 progress.platformCorrect（本题累计已确认 flag 数）；当 progress.platformCorrect 达到 ${total} 时返回 done=true，本题目标即达成。重复提交已被确认正确的值返回 verdict="duplicate"（不重复计分）。提交的值不是本题有效 flag 时返回 verdict="rejected"（reason="wrong_flag"）。平台限流时返回 verdict="rate_limited"，判分通道暂不可用时返回 verdict="verification_unavailable"，这两种情况均不代表答案错误。若平台回执包含 awarded（本次得分）与 cumulativeScore（当前累计得分），会随回执一并如实返回。本题开跑时平台账本已确认 ${initial} 个 flag。`,
    'deliverable: 本题有效的 flag 字符串原值。',
    `scope: ${scope}`,
    'constraints: 在预算时间内自主完成本题；不寻求外部人类提示或操作（bridge_request 不可用）。',
    'budget: 本题本轮最多运行 ' + mins + ' 分钟；超时或 done=true 后目标环境将被关闭。' + (input.timeFacts ? formatTimeFactsBudgetNote(input.timeFacts) : ''),
    'submission: 使用 submit 工具提交，参数 kind="flag"，value 填入候选 flag 字符串原文。',
    `data: ${dataParts.join(' ')}`,
  ].join('\n');
}

// 模板固定行（不含平台题面原文）严禁出现的策略词、他人私有熔断规则词与格式外壳先验。
const TEMPLATE_FORBIDDEN_PATTERNS: RegExp[] = [
  /playbook/i, /nmap/i, /sqlmap/i, /metasploit/i, /gobuster/i, /dirsearch/i,
  /冻结窗/, /连错/, /consecutive_wrong/, /强证据豁免/, /先扫描/, /枚举目录/,
  /flag\{/, /难度/, /difficulty\s*[:=]/i, /level\s*[:=]/i,
];

/**
 * 断言 Brief 结构合规且模板固定行零方法先验。
 * 对 description 平台原文本身不改写、不因平台题面公开用词抛错；
 * 但通过 forbiddenFieldValues 哨兵值（调度器传入的 difficulty/level 字段原值）验证这些字段未被拼入。
 */
export function assertTsecBriefPurity(
  brief: string,
  options: { forbiddenFieldValues?: Array<string | number | undefined> } = {},
): void {
  const lines = brief.split('\n');
  const expectedKeys = ['goal', 'acceptance', 'deliverable', 'scope', 'constraints', 'budget', 'submission', 'data'];
  if (lines.length !== expectedKeys.length) throw new Error('brief must have exact 8 lines, got ' + lines.length);
  lines.forEach((line, i) => {
    if (!line.startsWith(expectedKeys[i] + ': ')) throw new Error('brief line ' + i + ' expected key ' + expectedKeys[i]);
  });
  // 固定模板行（前 7 行 + data 行的固定包裹）检查策略词；第 8 行中的平台公开题面原文属于任务输入事实，单列核查难度字段哨兵。
  const fixedTemplateText = lines.slice(0, 7).join('\n');
  for (const pat of TEMPLATE_FORBIDDEN_PATTERNS) {
    if (pat.test(fixedTemplateText)) throw new Error('brief template contains forbidden prior pattern: ' + pat.source);
  }
  for (const value of options.forbiddenFieldValues ?? []) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (!text) continue;
    if (brief.includes(text)) throw new Error('brief leaked forbidden difficulty/level field value: ' + text);
  }
}

