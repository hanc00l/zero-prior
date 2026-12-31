// 凭据脱敏纯函数：用于保护模型 key、平台 token、门卫 token 等真正凭据不落明文。
// 2026-12-31 用户明确指示：runs/ 内的 flag/业务结果原值保持原样不脱敏（以后保持）；此处默认不替换 flag 形态。

export interface RedactOptions {
  secrets?: readonly string[];
}

function escapeForJsonString(s: string): string {
  return JSON.stringify(s).slice(1, -1);
}

export function createRedactor(options: RedactOptions = {}): (text: string) => string {
  const secrets = Array.from(new Set((options.secrets ?? []).filter((s): s is string => typeof s === 'string' && s.length >= 8)))
    .sort((a, b) => b.length - a.length);
  const needles: Array<{ needle: string; replacement: string }> = [];
  for (const secret of secrets) {
    needles.push({ needle: secret, replacement: '<redacted-credential>' });
    const escaped = escapeForJsonString(secret);
    if (escaped !== secret && escaped.length >= 8) needles.push({ needle: escaped, replacement: '<redacted-credential>' });
  }
  return (input: string): string => {
    let out = input;
    for (const { needle, replacement } of needles) {
      if (out.includes(needle)) out = out.split(needle).join(replacement);
    }
    return out;
  };
}
