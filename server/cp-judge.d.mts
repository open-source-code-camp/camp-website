export interface CpJudgeConfig {
  enabled: boolean;
  provider: 'onlinecompiler' | 'judge0' | 'disabled';
  url: string;
  apiKey: string;
  apiKeys: string[];
  token: string;
  cppCompiler: string;
  maxConcurrent: number;
  minGapMs: number;
  timeoutMs: number;
  failureThreshold: number;
}

export interface JudgeKeyPoolStatus {
  keyCount: number;
  activeKeySlot: number;
  healthyKeys: number;
  keys: Array<{
    slot: number;
    state: string;
    failures: number;
    cooldownRemainingMs: number;
  }>;
}

export interface JudgeKeyPool {
  readonly size: number;
  pickCandidates: () => Array<{ index: number; key: string; slot: number }>;
  markSuccess: (index: number) => void;
  markFailure: (
    index: number,
    info?: { status?: number; errorText?: string; retryAfterSec?: string | number | null },
  ) => void;
  status: () => JudgeKeyPoolStatus;
}

export function parseApiKeyList(...rawValues: unknown[]): string[];
export function createJudgeKeyPool(
  rawKeys: unknown,
  options?: {
    failureThreshold?: number;
    failureCooldownMs?: number;
    rateLimitCooldownMs?: number;
    quotaCooldownMs?: number;
    now?: () => number;
  },
): JudgeKeyPool;
export function parseCpJudgeConfig(env?: Record<string, string | undefined>): CpJudgeConfig;
export function onlineCompilerIdForLanguage(language: string, cppCompiler?: string): string;
export function normalizeComparableOutput(value: unknown): string;
export function normalizeJudgeVerdict(rawVerdict: unknown, fallback?: string): string;

export function executeCodeAgainstTests(options: {
  judgeConfig: CpJudgeConfig;
  keyPool?: JudgeKeyPool;
  language: string;
  sourceCode: string;
  testCases: Array<{
    ordinal?: number;
    stdin: string;
    expected_output: string;
    is_hidden?: boolean;
    time_limit_ms?: number;
    memory_limit_mb?: number;
  }>;
  sampleOnly?: boolean;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<{
  verdict: string;
  passed_tests: number;
  total_tests: number;
  correctness_score: number | null;
  runtime_ms: number | null;
  memory_kb: number | null;
  message: string;
  sample_results: Array<{
    ordinal: number;
    is_hidden: boolean;
    verdict: string;
    passed: boolean;
    runtime_ms: number | null;
    memory_kb: number | null;
    actual_output?: string;
    stdin?: string;
    expected_output?: string;
    error?: string;
  }>;
}>;

export function createCpJudgeScheduler(options: {
  config: { url: string; anonKey: string; serviceRoleKey: string };
  env?: Record<string, string | undefined>;
  cache?: {
    getOrLoad: (key: string, loader: () => Promise<unknown>, opts?: object) => Promise<{ value: unknown }>;
    invalidateByTag: (tag: string) => void;
  };
  fetchImpl?: typeof fetch;
  enabled?: boolean;
  now?: () => number;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
  warn?: (...args: unknown[]) => void;
}): {
  judgeConfig: CpJudgeConfig;
  keyPool: JudgeKeyPool;
  loadProblemTestCases: (service: unknown, problemId: string) => Promise<unknown[]>;
  start: () => void;
  stop: () => void;
  drain: (opts?: { forceCheck?: boolean }) => Promise<unknown>;
  nudge: (waitUntil?: (p: Promise<unknown>) => void) => void;
  onRequest: (waitUntil?: (p: Promise<unknown>) => void) => void;
  status: () => {
    enabled: boolean;
    provider: string;
    maxConcurrent: number;
    inProgress: boolean;
    lastCheckAt: string | null;
    lastRunAt: string | null;
    lastError: string | null;
    keyPool?: JudgeKeyPoolStatus;
  };
};
