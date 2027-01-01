// L2 契约层共享配置类型（零外部模块依赖，contract 不得 import targets/world）。

export interface CaseConfig {
  goalFlags: number;
  uniqueCode?: string;
  entryUrl?: string;
  networkAllow?: string[];
  mode?: 'online' | 'offline-platform';
  attachment?: string;
  attachmentSha256?: string;
  inputPath?: string;
  briefKind?: 'pcap-password' | 'reverse-input';
}

export interface LocalLabConfig {
  target: {
    baseUrl: string;
    uniqueCode: string;
    entryUrl: string;
    expectedFlagCount: number;
    cases?: Record<string, CaseConfig>;
  };
  model?: { provider?: string; model?: string; reasoningEffort?: string; baseUrl?: string };
  knowledge?: { path: string; exclude?: string[]; include?: string[]; treeHash?: string };
  network?: Record<string, unknown>;
  notes?: string;
  delegation?: 'off' | 'tool-only';
}
