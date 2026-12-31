// Linux 初始环境变量内存擦除：消除 delete process.env 后 /proc/<pid>/environ 仍残留初始秘密的问题。
// 原理：内核 /proc/<pid>/environ 暴露的是进程启动时位于主线程栈上的初始 envp 字符串区；
// 仅对 /proc/self/maps 的 [stack] 段中“前后均为 \0 的完整 KEY=VALUE 字符串”做等长 \0 覆写，绝不越界。

import fs from 'node:fs';

export interface EnvironScrubResult {
  attempted: number;
  overwrittenOccurrences: number;
  residualKeys: string[];
}

export function scrubProcessEnvironSecrets(pairs: Array<{ key: string; value: string }>): EnvironScrubResult {
  let overwrittenOccurrences = 0;
  for (const p of pairs) delete process.env[p.key];
  const needles = pairs
    .filter((p) => p.key && p.value)
    .map((p) => ({ key: p.key, buf: Buffer.from(p.key + '=' + p.value, 'utf8') }));
  try {
    const maps = fs.readFileSync('/proc/self/maps', 'utf8');
    const fd = fs.openSync('/proc/self/mem', 'r+');
    try {
      for (const line of maps.split('\n')) {
        const m = /^([0-9a-f]+)-([0-9a-f]+) rw-p .*\[stack\]$/.exec(line.trim());
        if (!m) continue;
        const start = Number(BigInt('0x' + m[1]));
        const end = Number(BigInt('0x' + m[2]));
        const len = end - start;
        if (!(len > 0) || len > 64 * 1024 * 1024) continue;
        const mem = Buffer.alloc(len);
        fs.readSync(fd, mem, 0, len, start);
        for (const { buf } of needles) {
          let pos = 0;
          while (pos < mem.length) {
            const idx = mem.indexOf(buf, pos);
            if (idx < 0) break;
            const prevByte = idx === 0 ? 0 : mem[idx - 1];
            const afterByte = idx + buf.length < mem.length ? mem[idx + buf.length] : 0;
            if (prevByte === 0 && afterByte === 0) {
              fs.writeSync(fd, Buffer.alloc(buf.length, 0), 0, buf.length, start + idx);
              overwrittenOccurrences += 1;
            }
            pos = idx + buf.length;
          }
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // 读/写失败由下方 residualKeys 如实报告（调用方决定 fail-closed）。
  }
  const procEnviron = (() => { try { return fs.readFileSync('/proc/self/environ', 'utf8'); } catch { return 'UNREADABLE'; } })();
  const residualKeys = pairs.filter((p) => p.key && (procEnviron.includes(p.key) || (p.value ? procEnviron.includes(p.value) : false))).map((p) => p.key);
  return { attempted: needles.length, overwrittenOccurrences, residualKeys };
}

