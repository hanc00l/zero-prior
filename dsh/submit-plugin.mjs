// Zero-Prior 的 submit 工具：把交付物转发给 host 端 Evaluator，并实现 D15 早停。
import { defineTool } from '/opt/dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js';

export const name = 'zero-prior-submit';
export const inject = ['tools', 'agents'];

export function apply(ctx) {
  // 进程级“目标已完成”锁存：一旦 Intent 目标被接受（无论来自根 Agent 还是子 Operative），
  // 就阻止本 DSH 进程中所有 Agent 继续发起模型步（达标后 0 次额外模型调用）。
  let goalDone = false;

  ctx.on('agent/pre-step', async (_payload, next) => {
    if (goalDone) {
      return { kind: 'reject' };
    }
    return next();
  });

  ctx.tools.register(defineTool({
    name: 'submit',
    description: '向外部 Evaluator 提交交付物。只返回外部裁决、可选的粗粒度原因类别与目标进度，不提供任何方法提示。',
    parameters: {
      kind: { type: 'string', required: true, description: '交付物类型：flag、answer、artifact 或 report。' },
      value: { type: 'string', description: 'flag 或简短答案值。' },
      path: { type: 'string', description: '工件或报告文件路径（工作区相对路径或绝对路径）。' },
      note: { type: 'string', description: '可选的简短备注，供 Evaluator 参考。' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      const endpoint = process.env.ZP_SUBMIT_URL ?? '';
      if (!endpoint) {
        return JSON.stringify({ verdict: 'verification_unavailable', reason: 'verification_unavailable', done: false });
      }
      const headers = { 'content-type': 'application/json' };
      if (process.env.ZP_SUBMIT_TOKEN) headers['x-zp-submit-token'] = process.env.ZP_SUBMIT_TOKEN;
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ kind: args.kind, value: args.value, path: args.path, note: args.note }),
          signal: exec.signal,
        });
        const text = await response.text();
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { verdict: 'verification_unavailable', reason: 'verification_unavailable', done: false };
        }
        if (parsed && parsed.done === true) {
          goalDone = true;
        }
        return JSON.stringify(parsed);
      } catch (error) {
        if (exec.signal?.aborted) throw error;
        return JSON.stringify({ verdict: 'verification_unavailable', reason: 'verification_unavailable', done: false });
      }
    },
  }));
}
