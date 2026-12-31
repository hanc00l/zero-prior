// host 侧派生产物（summary/stdout/stderr/priorAudit）脱敏纯函数。
// 原则：不修改原始 session trace 黑匣子；host 汇总/日志绝不落模型 key/token/flag 明文。

export interface RedactOptions {
  /** 已知秘密原文（模型 key、平台 token、已 accepted 的 flag 值等）；长度 <8 忽略防误伤。 */
  secrets?: readonly string[];
  /** 额外正则（默认包含 16+ hex 的 flag{...} 形态）。 */
  patterns?: readonly RegExp[];
}

const DEFAULT_FLAG_PATTERN = /flag\{[0-9a-fA-F]{16,}\}/;

function escapeForJsonString(s: string): string {
  // 与 JSON.stringify 字符串体一致的转义形态（不含首尾引号），用于替换 JSON 文本中已转义的 secret。
  return JSON.stringify(s).slice(1, -1);
}

export function createRedactor(options: RedactOptions = {}): (text: string) => string {
  const secrets = Array.from(new Set((options.secrets ?? []).filter((s): s is string => typeof s === 'string' && s.length >= 8)))
    .sort((a, b) => b.length - a.length);
  const needles: Array<{ needle: string; replacement: string }> = [];
  for (const secret of secrets) {
    needles.push({ needle: secret, replacement: '<redacted>' });
    const escaped = escapeForJsonString(secret);
    if (escaped !== secret && escaped.length >= 8) needles.push({ needle: escaped, replacement: '<redacted>' });
  }
  const patterns = options.patterns ?? [DEFAULT_FLAG_PATTERN];
  return (input: string): string => {
    let out = input;
    for (const { needle, replacement } of needles) {
      if (out.includes(needle)) out = out.split(needle).join(replacement);
    }
    for (const re of patterns) {
      out = out.replace(re.flags.includes('g') ? re : new RegExp(re.source, re.flags + 'g'), '<redacted-flag>');
    }
    return out;
  };
}
