import { computeCorrectnessScore } from './cp-arena.mjs';
import { createServiceClient } from './write.mjs';

const DEFAULT_ONLINECOMPILER_URL = 'https://api.onlinecompiler.io';
const MAX_ONLINECOMPILER_TESTS_PER_CALL = 32;
const MAX_JUDGE0_BATCH_SIZE = 20;
const DEFAULT_POLL_COOLDOWN_MS = 8_000;
const DEFAULT_RETRY_DELAY_MS = 20_000;
const DEFAULT_KEY_FAILURE_THRESHOLD = 3;
const DEFAULT_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;
const DEFAULT_RATE_COOLDOWN_MS = 15 * 1000;
const DEFAULT_QUOTA_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export const JUDGE0_LANGUAGE_IDS = {
  c: 50,
  cpp: 54,
  java: 62,
  javascript: 63,
  go: 60,
  python: 71,
  rust: 73,
  typescript: 74,
};

export function parseApiKeyList(...rawValues) {
  const keys = [];
  for (const raw of rawValues) {
    if (!raw) continue;
    const parts = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
    for (const part of parts) {
      const clean = String(part || '').trim();
      if (!clean || keys.includes(clean)) continue;
      keys.push(clean);
    }
  }
  return keys;
}

export function createJudgeKeyPool(
  rawKeys,
  {
    failureThreshold = DEFAULT_KEY_FAILURE_THRESHOLD,
    failureCooldownMs = DEFAULT_FAILURE_COOLDOWN_MS,
    rateLimitCooldownMs = DEFAULT_RATE_COOLDOWN_MS,
    quotaCooldownMs = DEFAULT_QUOTA_COOLDOWN_MS,
    now = () => Date.now(),
  } = {},
) {
  const keys = parseApiKeyList(rawKeys);
  const threshold = Math.max(1, Math.floor(Number(failureThreshold) || DEFAULT_KEY_FAILURE_THRESHOLD));
  const entries = keys.map((key, index) => ({
    slot: index + 1,
    key,
    failures: 0,
    cooldownUntil: 0,
    reason: '',
    lastErrorStatus: null,
    lastUsedAt: 0,
  }));
  let activeIndex = 0;

  function findNextHealthyIndex(fromIndex) {
    if (entries.length === 0) return -1;
    const t = now();
    for (let step = 0; step < entries.length; step += 1) {
      const idx = (fromIndex + step) % entries.length;
      if (entries[idx].cooldownUntil <= t) return idx;
    }
    return -1;
  }

  function pickCandidates() {
    if (entries.length === 0) return [];
    const t = now();
    const healthy = [];
    const fallbackTransient = [];
    for (let step = 0; step < entries.length; step += 1) {
      const idx = (activeIndex + step) % entries.length;
      const item = entries[idx];
      if (item.cooldownUntil <= t) {
        healthy.push({ index: idx, key: item.key, slot: item.slot });
      } else if (item.reason !== 'quota_exhausted') {
        fallbackTransient.push({
          index: idx,
          key: item.key,
          slot: item.slot,
          cooldownUntil: item.cooldownUntil,
        });
      }
    }
    if (healthy.length > 0) return healthy;
    fallbackTransient.sort((a, b) => a.cooldownUntil - b.cooldownUntil);
    return fallbackTransient.map(({ index, key, slot }) => ({ index, key, slot }));
  }

  function markSuccess(index) {
    const entry = entries[index];
    if (!entry) return;
    entry.failures = 0;
    entry.cooldownUntil = 0;
    entry.reason = '';
    entry.lastErrorStatus = null;
    entry.lastUsedAt = now();
    activeIndex = index;
  }

  function markFailure(index, { status = 0, errorText = '', retryAfterSec = null } = {}) {
    const entry = entries[index];
    if (!entry) return;
    const t = now();
    const text = String(errorText || '');
    const isKeyError404 =
      status === 404 && /api key|inactive|invalid|unauthorized|forbidden/i.test(text);
    const isQuotaStatus = status === 401 || status === 402 || status === 403 || isKeyError404;
    const isQuotaMessage =
      /quota|monthly|exhaust|credit|allowance|exceeded.*limit|limit.*reached|billing|invalid.*key|unauthorized/i
        .test(text);
    entry.failures += 1;
    entry.lastErrorStatus = status || null;

    if (isQuotaStatus || (status === 429 && isQuotaMessage)) {
      entry.cooldownUntil = t + quotaCooldownMs;
      entry.reason = 'quota_exhausted';
    } else if (status === 429) {
      const waitSec = Number(retryAfterSec);
      const waitMs = Number.isFinite(waitSec) && waitSec > 0
        ? Math.max(rateLimitCooldownMs, Math.min(120_000, waitSec * 1000))
        : rateLimitCooldownMs;
      entry.cooldownUntil = t + waitMs;
      entry.reason = 'rate_limited';
    } else if (entry.failures >= threshold) {
      entry.cooldownUntil = t + failureCooldownMs;
      entry.reason = 'error_cooldown';
    }

    if (entries.length > 1 && index === activeIndex) {
      const nextHealthy = findNextHealthyIndex((index + 1) % entries.length);
      if (nextHealthy !== -1) {
        activeIndex = nextHealthy;
      } else {
        activeIndex = (index + 1) % entries.length;
      }
    }
  }

  function status() {
    const t = now();
    return {
      keyCount: entries.length,
      activeKeySlot: entries.length > 0 ? entries[activeIndex].slot : 0,
      healthyKeys: entries.filter((e) => e.cooldownUntil <= t).length,
      keys: entries.map((e) => ({
        slot: e.slot,
        state: e.cooldownUntil <= t ? 'healthy' : e.reason || 'cooldown',
        failures: e.failures,
        cooldownRemainingMs: e.cooldownUntil > t ? e.cooldownUntil - t : 0,
      })),
    };
  }

  return {
    get size() {
      return entries.length;
    },
    pickCandidates,
    markSuccess,
    markFailure,
    status,
  };
}

export function parseCpJudgeConfig(env = process.env) {
  const rawProvider = String(env?.CP_JUDGE_PROVIDER || 'auto').trim().toLowerCase();
  const apiKeys = parseApiKeyList(
    env?.CP_JUDGE_API_KEY,
    env?.CP_JUDGE_API_KEYS,
    env?.ONLINE_COMPILER_API_KEY,
    env?.ONLINE_COMPILER_API_KEYS,
  );
  const apiKey = apiKeys[0] || '';
  const customUrl = String(env?.CP_JUDGE_URL || '').trim().replace(/\/+$/, '');
  const judge0Token = String(env?.CP_JUDGE_TOKEN || env?.X_AUTH_TOKEN || '').trim();
  const cppCompiler = String(env?.CP_JUDGE_CPP_COMPILER || 'g++-15-cpp20').trim() || 'g++-15-cpp20';
  const maxConcurrent = Math.min(
    4,
    Math.max(1, Math.floor(Number(env?.CP_JUDGE_MAX_CONCURRENT) || 2)),
  );
  const minGapMs = Math.max(
    0,
    Math.min(10_000, Math.floor(Number(env?.CP_JUDGE_MIN_GAP_MS ?? 1100))),
  );
  const timeoutMs = Math.min(
    60_000,
    Math.max(5_000, Math.floor(Number(env?.CP_JUDGE_TIMEOUT_MS) || 25_000)),
  );
  const failureThreshold = Math.max(
    1,
    Math.min(10, Math.floor(Number(env?.CP_JUDGE_KEY_FAILURE_THRESHOLD) || DEFAULT_KEY_FAILURE_THRESHOLD)),
  );

  let provider = rawProvider;
  if (!['auto', 'onlinecompiler', 'judge0', 'disabled'].includes(provider)) {
    provider = 'auto';
  }
  if (provider === 'disabled') {
    return {
      enabled: false,
      provider: 'disabled',
      url: '',
      apiKey: '',
      apiKeys: [],
      token: '',
      cppCompiler,
      maxConcurrent,
      minGapMs,
      timeoutMs,
      failureThreshold,
    };
  }
  if (provider === 'onlinecompiler' || (provider === 'auto' && apiKeys.length > 0)) {
    return {
      enabled: apiKeys.length > 0,
      provider: 'onlinecompiler',
      url: customUrl || DEFAULT_ONLINECOMPILER_URL,
      apiKey,
      apiKeys,
      token: '',
      cppCompiler,
      maxConcurrent,
      minGapMs,
      timeoutMs,
      failureThreshold,
    };
  }
  if (provider === 'judge0' || (provider === 'auto' && customUrl)) {
    return {
      enabled: Boolean(customUrl),
      provider: 'judge0',
      url: customUrl,
      apiKey: '',
      apiKeys: [],
      token: judge0Token,
      cppCompiler,
      maxConcurrent,
      minGapMs,
      timeoutMs,
      failureThreshold,
    };
  }
  return {
    enabled: false,
    provider: 'disabled',
    url: '',
    apiKey: '',
    apiKeys: [],
    token: '',
    cppCompiler,
    maxConcurrent,
    minGapMs,
    timeoutMs,
    failureThreshold,
  };
}

export function onlineCompilerIdForLanguage(language, cppCompiler = 'g++-15-cpp20') {
  switch (String(language || '').toLowerCase()) {
    case 'cpp':
      return cppCompiler || 'g++-15-cpp20';
    case 'python':
      return 'python-3.14';
    case 'java':
      return 'openjdk-25';
    case 'c':
      return 'gcc-15';
    case 'javascript':
      return 'nodejs-24';
    case 'typescript':
      return 'typescript-deno';
    case 'go':
      return 'go-1.26';
    case 'rust':
      return 'rust-1.93';
    default:
      throw new Error(`Unsupported judge language: ${language}`);
  }
}

export function normalizeComparableOutput(value) {
  const normalized = String(value ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.join('\n');
}

export function normalizeJudgeVerdict(rawVerdict, fallback = 'runtime_error') {
  const v = String(rawVerdict || '').trim().toLowerCase();
  if (!v) return fallback;
  if (v === 'accepted' || v === 'ac' || v === 'ok') return 'accepted';
  if (v.includes('compile') || v === 'ce' || v === 'compilation error') return 'compile_error';
  if (v.includes('time limit') || v === 'tle' || v === 'timeout') return 'tle';
  if (v.includes('memory limit') || v === 'mle') return 'mle';
  if (v.includes('wrong answer') || v === 'wrong_answer' || v === 'wa') return 'wrong_answer';
  if (v.includes('runtime') || v === 're' || v.includes('sig') || v.includes('nzec')) {
    return 'runtime_error';
  }
  return fallback;
}

function parseRuntimeMs(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 1000);
}

function parseMemoryKb(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWithRateRetry(fetchImpl, url, init, signal, maxRetries = 2) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    const res = await fetchImpl(url, init);
    if (res.status !== 429 || attempt > maxRetries) {
      return res;
    }
    const retryHeader = Number(res.headers.get('retry-after') || '2');
    const waitMs = Math.min(6_000, Math.max(1_000, (Number.isFinite(retryHeader) ? retryHeader : 2) * 1000));
    await sleep(waitMs, signal);
  }
}

function pickWorstFailureVerdict(verdicts) {
  const priority = ['compile_error', 'mle', 'tle', 'runtime_error', 'wrong_answer'];
  for (const candidate of priority) {
    if (verdicts.includes(candidate)) return candidate;
  }
  return verdicts.find((v) => v !== 'accepted') || 'wrong_answer';
}

function sanitizeCompilerText(text) {
  return String(text || '')
    .replace(/\/tmp\/[^\s:]+/g, 'solution')
    .replace(/\/sandbox\/[^\s:]+/g, 'solution')
    .trim()
    .slice(0, 1200);
}

async function runChunkWithOnlineCompiler({
  judgeConfig,
  keyPool,
  language,
  sourceCode,
  chunk,
  offset,
  sampleOnly,
  fetchImpl,
  signal,
}) {
  const compiler = onlineCompilerIdForLanguage(language, judgeConfig.cppCompiler);
  const endpoint = `${judgeConfig.url.replace(/\/+$/, '')}/api/run-tests/`;
  const maxChunkTimeSec = Math.min(
    30,
    Math.max(1, Math.ceil(Math.max(...chunk.map((tc) => Number(tc.time_limit_ms) || 2000)) / 1000)),
  );
  const maxChunkMemMb = Math.min(
    512,
    Math.max(16, Math.round(Math.max(...chunk.map((tc) => Number(tc.memory_limit_mb) || 256)))),
  );
  const pool = keyPool || createJudgeKeyPool(judgeConfig.apiKeys?.length ? judgeConfig.apiKeys : [judgeConfig.apiKey], {
    failureThreshold: judgeConfig.failureThreshold,
  });
  const candidates = pool.pickCandidates();
  if (candidates.length === 0) {
    const quotaErr = new Error(
      'All configured OnlineCompiler.io API keys have exhausted their quota or entered cooldown.',
    );
    quotaErr.status = 429;
    quotaErr.retryable = true;
    throw quotaErr;
  }

  const requestBody = JSON.stringify({
    compiler,
    code: sourceCode,
    tests: chunk.map((tc) => ({
      input: tc.stdin,
      expected_output: tc.expected_output,
      hidden: sampleOnly ? false : Boolean(tc.is_hidden),
    })),
    time_limit: maxChunkTimeSec,
    memory_limit: maxChunkMemMb,
    scoring: 'percent',
    checker: 'trim',
  });

  let response = null;
  let lastError = null;
  const attempts = candidates.length === 1
    ? [candidates[0], candidates[0]] // single key keeps one brief Retry-After retry
    : candidates;

  for (let i = 0; i < attempts.length; i += 1) {
    const candidate = attempts[i];
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), judgeConfig.timeoutMs);
    const onParentAbort = () => controller.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Authorization': candidate.key,
          'Content-Type': 'application/json',
        },
        body: requestBody,
        signal: controller.signal,
      });

      if (res.ok) {
        pool.markSuccess(candidate.index);
        response = res;
        break;
      }

      const errText = await res.text().catch(() => '');
      const retryAfter = res.headers.get('retry-after');
      pool.markFailure(candidate.index, {
        status: res.status,
        errorText: errText,
        retryAfterSec: retryAfter,
      });

      const isHardClientError =
        res.status === 400 ||
        res.status === 413 ||
        res.status === 422 ||
        (res.status === 404 && !/api key|inactive|invalid|unauthorized|forbidden/i.test(errText));
      lastError = new Error(
        res.status === 429
          ? 'Automated judge queue is busy. Retrying shortly.'
          : `Judge API failed (${res.status}): ${errText.slice(0, 160)}`,
      );
      lastError.status = res.status;
      lastError.retryable = res.status === 429 || res.status >= 500 || res.status === 402;
      if (isHardClientError) throw lastError;

      if (candidates.length === 1 && res.status === 429 && i === 0) {
        const waitMs = Math.min(6_000, Math.max(1_000, (Number(retryAfter || 2) || 2) * 1000));
        await sleep(waitMs, signal);
        continue;
      }
      if (candidates.length === 1) break;
    } catch (caught) {
      if (signal?.aborted) throw caught;
      if (caught === lastError && caught.status && [400, 404, 413, 422].includes(caught.status)) {
        throw caught;
      }
      pool.markFailure(candidate.index, {
        status: 0,
        errorText: caught instanceof Error ? caught.message : 'Network error',
      });
      lastError = caught instanceof Error ? caught : new Error('Judge execution request failed.');
      lastError.retryable = true;
      if (candidates.length === 1) break;
    } finally {
      clearTimeout(timeoutTimer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  if (!response) {
    throw lastError || new Error('Automated judge request failed across all configured keys.');
  }

  const data = await response.json();
  const rawTests = Array.isArray(data?.tests) ? data.tests : [];
  const topCompileErr = data?.compile_error || data?.compile_output || '';
  const overallRawVerdict = normalizeJudgeVerdict(
    data?.verdict,
    topCompileErr ? 'compile_error' : 'wrong_answer',
  );

  const testOutcomes = chunk.map((tc, idx) => {
    const t = rawTests[idx] || {};
    const v = t.verdict
      ? normalizeJudgeVerdict(t.verdict, overallRawVerdict)
      : overallRawVerdict;
    const isHidden = sampleOnly ? false : Boolean(tc.is_hidden);
    const runtimeMs = parseRuntimeMs(t.time);
    const memoryKb = parseMemoryKb(t.memory);
    const errText = sanitizeCompilerText(
      t.compile_error || t.compile_output || topCompileErr || t.error || t.stderr || '',
    );
    return {
      ordinal: tc.ordinal || offset + idx + 1,
      is_hidden: isHidden,
      verdict: v,
      passed: v === 'accepted',
      runtime_ms: runtimeMs,
      memory_kb: memoryKb,
      actual_output: isHidden ? undefined : String(t.output ?? t.stdout ?? ''),
      stdin: isHidden ? undefined : tc.stdin,
      expected_output: isHidden ? undefined : tc.expected_output,
      error: isHidden && v === 'wrong_answer' ? '' : errText,
    };
  });

  const compileOutput = sanitizeCompilerText(
    topCompileErr ||
      rawTests.find((t) => t?.compile_error || t?.compile_output)?.compile_error ||
      rawTests.find((t) => t?.compile_output)?.compile_output ||
      '',
  );
  const passedCount = Number.isFinite(Number(data?.passed))
    ? Number(data.passed)
    : testOutcomes.filter((t) => t.passed).length;

  return {
    passedCount,
    totalCount: chunk.length,
    overallVerdict: overallRawVerdict,
    compileOutput,
    outcomes: testOutcomes,
  };
}

function judge0StatusToVerdict(statusId, stdout, expectedOutput) {
  const id = Number(statusId);
  if (id === 6) return 'compile_error';
  if (id === 5) return 'tle';
  if (id === 13 || id === 14) return 'judge_error';
  if (id >= 7 && id <= 12) return 'runtime_error';
  if (id === 3) {
    return normalizeComparableOutput(stdout) === normalizeComparableOutput(expectedOutput)
      ? 'accepted'
      : 'wrong_answer';
  }
  if (id === 4) return 'wrong_answer';
  return 'runtime_error';
}

async function runChunkWithJudge0({
  judgeConfig,
  language,
  sourceCode,
  chunk,
  offset,
  sampleOnly,
  fetchImpl,
  signal,
}) {
  const langId = JUDGE0_LANGUAGE_IDS[String(language || '').toLowerCase()];
  if (!langId) throw new Error(`Unsupported language for Judge0: ${language}`);
  const base = judgeConfig.url.replace(/\/+$/, '');
  const authHeaders = {
    'Content-Type': 'application/json',
    ...(judgeConfig.token ? { 'X-Auth-Token': judgeConfig.token } : {}),
  };

  const batchRes = await fetchWithRateRetry(
    fetchImpl,
    `${base}/submissions/batch?base64_encoded=false`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        submissions: chunk.map((tc) => ({
          language_id: langId,
          source_code: sourceCode,
          stdin: tc.stdin,
          cpu_time_limit: Math.max(0.5, (tc.time_limit_ms || 2000) / 1000),
          memory_limit: Math.min(512, tc.memory_limit_mb || 256) * 1024,
        })),
      }),
      signal,
    },
    signal,
  );
  if (!batchRes.ok) {
    const err = new Error(`Judge0 batch submit failed (${batchRes.status}).`);
    err.status = batchRes.status;
    err.retryable = batchRes.status === 429 || batchRes.status >= 500;
    throw err;
  }
  const tokensPayload = await batchRes.json();
  const tokens = (Array.isArray(tokensPayload) ? tokensPayload : []).map((t) => t.token).filter(Boolean);
  if (tokens.length !== chunk.length) {
    throw new Error('Judge0 batch did not return submission tokens.');
  }

  let items = [];
  for (let poll = 0; poll < 15; poll += 1) {
    if (poll > 0) await sleep(1_200, signal);
    const pollRes = await fetchImpl(
      `${base}/submissions/batch?tokens=${encodeURIComponent(tokens.join(','))}&base64_encoded=false`,
      { headers: authHeaders, signal },
    );
    if (!pollRes.ok) continue;
    const pollData = await pollRes.json();
    items = Array.isArray(pollData?.submissions) ? pollData.submissions : [];
    const stillRunning = items.some((s) => !s?.status?.id || s.status.id <= 2);
    if (!stillRunning && items.length === chunk.length) break;
  }

  const stillPending = items.length !== chunk.length || items.some((s) => !s?.status?.id || s.status.id <= 2);
  if (stillPending) {
    const timeoutErr = new Error('Judge0 batch timed out before completion.');
    timeoutErr.retryable = true;
    throw timeoutErr;
  }

  let compileOutput = '';
  const outcomes = chunk.map((tc, idx) => {
    const item = items[idx] || {};
    const v = judge0StatusToVerdict(item?.status?.id, item.stdout, tc.expected_output);
    if (item.compile_output && !compileOutput) {
      compileOutput = sanitizeCompilerText(item.compile_output);
    }
    const isHidden = sampleOnly ? false : Boolean(tc.is_hidden);
    return {
      ordinal: tc.ordinal || offset + idx + 1,
      is_hidden: isHidden,
      verdict: v,
      passed: v === 'accepted',
      runtime_ms: parseRuntimeMs(item.time),
      memory_kb: parseMemoryKb(item.memory),
      actual_output: isHidden ? undefined : String(item.stdout ?? ''),
      stdin: isHidden ? undefined : tc.stdin,
      expected_output: isHidden ? undefined : tc.expected_output,
      error: isHidden && v === 'wrong_answer'
        ? ''
        : sanitizeCompilerText(item.compile_output || item.stderr || item.message || ''),
    };
  });

  return {
    passedCount: outcomes.filter((o) => o.passed).length,
    totalCount: chunk.length,
    overallVerdict: outcomes.every((o) => o.passed)
      ? 'accepted'
      : pickWorstFailureVerdict(outcomes.map((o) => o.verdict)),
    compileOutput,
    outcomes,
  };
}

export async function executeCodeAgainstTests({
  judgeConfig,
  keyPool,
  language,
  sourceCode,
  testCases,
  sampleOnly = false,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!judgeConfig?.enabled) {
    throw new Error('Automated code judge is not configured on the backend.');
  }
  const list = Array.isArray(testCases) ? testCases : [];
  if (list.length === 0) {
    return {
      verdict: 'no_tests',
      passed_tests: 0,
      total_tests: 0,
      correctness_score: null,
      runtime_ms: null,
      memory_kb: null,
      message: 'No test cases configured for this problem yet.',
      sample_results: [],
    };
  }

  const chunkSize = judgeConfig.provider === 'judge0'
    ? MAX_JUDGE0_BATCH_SIZE
    : MAX_ONLINECOMPILER_TESTS_PER_CALL;

  const allOutcomes = [];
  let compileOutput = '';

  for (let offset = 0; offset < list.length; offset += chunkSize) {
    const chunk = list.slice(offset, offset + chunkSize);
    const runner = judgeConfig.provider === 'judge0'
      ? runChunkWithJudge0
      : runChunkWithOnlineCompiler;
    const result = await runner({
      judgeConfig,
      keyPool,
      language,
      sourceCode,
      chunk,
      offset,
      sampleOnly,
      fetchImpl,
      signal,
    });
    if (result.compileOutput && !compileOutput) {
      compileOutput = result.compileOutput;
    }
    allOutcomes.push(...result.outcomes);
    if (result.overallVerdict === 'compile_error') {
      // Fill remaining unrun chunks as compile error without wasting quota
      for (let restIdx = offset + chunk.length; restIdx < list.length; restIdx += 1) {
        const restTc = list[restIdx];
        allOutcomes.push({
          ordinal: restTc.ordinal || restIdx + 1,
          is_hidden: sampleOnly ? false : Boolean(restTc.is_hidden),
          verdict: 'compile_error',
          passed: false,
          runtime_ms: null,
          memory_kb: null,
          error: compileOutput,
        });
      }
      break;
    }
  }

  const totalTests = list.length;
  const passedTests = allOutcomes.filter((o) => o.passed).length;
  const finalVerdict = passedTests === totalTests
    ? 'accepted'
    : pickWorstFailureVerdict(allOutcomes.map((o) => o.verdict));

  const runtimes = allOutcomes.map((o) => o.runtime_ms).filter((n) => typeof n === 'number');
  const memories = allOutcomes.map((o) => o.memory_kb).filter((n) => typeof n === 'number');
  const maxRuntimeMs = runtimes.length > 0 ? Math.max(...runtimes) : null;
  const maxMemoryKb = memories.length > 0 ? Math.max(...memories) : null;
  const correctnessScore = computeCorrectnessScore(passedTests, totalTests, finalVerdict);

  let message = '';
  if (finalVerdict === 'compile_error') {
    message = compileOutput || 'Compilation failed.';
  } else if (finalVerdict === 'accepted') {
    const hiddenCount = list.filter((t) => t.is_hidden).length;
    message = hiddenCount > 0 && !sampleOnly
      ? `All ${totalTests} tests passed (${hiddenCount} hidden).`
      : `All ${totalTests} sample tests passed.`;
  } else {
    const firstFailed = allOutcomes.find((o) => !o.passed);
    const labelMap = {
      wrong_answer: 'Wrong Answer',
      tle: 'Time Limit Exceeded',
      mle: 'Memory Limit Exceeded',
      runtime_error: 'Runtime Error',
    };
    const errSnippet = firstFailed && !firstFailed.is_hidden && firstFailed.error
      ? ` (${firstFailed.error.slice(0, 260)})`
      : '';
    message = `Passed ${passedTests} / ${totalTests} tests. First failure (${labelMap[finalVerdict] || finalVerdict}) on test #${firstFailed?.ordinal ?? 1}${errSnippet}.`;
  }

  return {
    verdict: finalVerdict,
    passed_tests: passedTests,
    total_tests: totalTests,
    correctness_score: correctnessScore,
    runtime_ms: maxRuntimeMs,
    memory_kb: maxMemoryKb,
    message: message.slice(0, 2000),
    sample_results: allOutcomes.filter((o) => !o.is_hidden),
  };
}

export function createCpJudgeScheduler({
  config,
  env = process.env,
  cache,
  fetchImpl = globalThis.fetch,
  enabled = true,
  now = () => Date.now(),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  warn = console.warn,
}) {
  const judgeConfig = parseCpJudgeConfig(env);
  const keyPool = createJudgeKeyPool(
    judgeConfig.apiKeys?.length ? judgeConfig.apiKeys : [judgeConfig.apiKey],
    {
      failureThreshold: judgeConfig.failureThreshold,
      now,
    },
  );
  let inFlight = null;
  let lastCheckAt = 0;
  let lastRunAt = '';
  let lastError = '';
  let retryTimer = null;
  let stopped = false;

  const canRun = () =>
    Boolean(enabled && !stopped && judgeConfig.enabled && config?.url && config?.serviceRoleKey);

  const scheduleRetry = (delayMs = DEFAULT_RETRY_DELAY_MS) => {
    if (retryTimer) {
      clearTimeoutFn(retryTimer);
      retryTimer = null;
    }
    if (!canRun()) return;
    retryTimer = setTimeoutFn(() => {
      retryTimer = null;
      void drain({ forceCheck: true });
    }, delayMs);
    if (retryTimer && typeof retryTimer.unref === 'function') {
      retryTimer.unref();
    }
  };

  async function loadProblemTestCases(service, problemId) {
    const key = `cp-test-cases:${problemId}`;
    const loader = async () => {
      const rows = await service.rest(
        `cp_problem_test_cases?select=id,ordinal,stdin,expected_output,is_hidden,time_limit_ms,memory_limit_mb&problem_id=eq.${encodeURIComponent(problemId)}&order=ordinal.asc,id.asc`,
      );
      return Array.isArray(rows) ? rows : [];
    };
    if (cache) {
      const res = await cache.getOrLoad(key, loader, {
        ttlMs: 60_000,
        staleTtlMs: 60_000,
        tags: ['cp-arena', 'cp-test-cases'],
      });
      return res.value || [];
    }
    return loader();
  }

  function invalidateCaches() {
    if (!cache) return;
    cache.invalidateByTag('public');
    cache.invalidateByTag('cp-arena');
    cache.invalidateByTag('auth');
    cache.invalidateByTag('leaderboard');
  }

  async function processSingleJob(service, job) {
    const testCases = await loadProblemTestCases(service, job.problem_id);
    if (testCases.length === 0) {
      await service.rpc('save_cp_judge_result', {
        p_submission_id: job.submission_id,
        p_expected_revision: job.submission_revision,
        p_verdict: 'no_tests',
        p_passed_tests: 0,
        p_total_tests: 0,
        p_correctness_score: 0,
        p_runtime_ms: null,
        p_memory_kb: null,
        p_message: 'No automated test cases attached yet.',
      });
      return { retryLater: false };
    }

    try {
      const outcome = await executeCodeAgainstTests({
        judgeConfig,
        keyPool,
        language: job.language,
        sourceCode: job.source_code,
        testCases,
        sampleOnly: false,
        fetchImpl,
      });
      await service.rpc('save_cp_judge_result', {
        p_submission_id: job.submission_id,
        p_expected_revision: job.submission_revision,
        p_verdict: outcome.verdict,
        p_passed_tests: outcome.passed_tests,
        p_total_tests: outcome.total_tests,
        p_correctness_score: outcome.correctness_score ?? 0,
        p_runtime_ms: outcome.runtime_ms,
        p_memory_kb: outcome.memory_kb,
        p_message: outcome.message,
      });
      return { retryLater: false };
    } catch (err) {
      const isRetryable = Boolean(err?.retryable);
      await service.rpc('save_cp_judge_result', {
        p_submission_id: job.submission_id,
        p_expected_revision: job.submission_revision,
        p_verdict: isRetryable ? 'pending' : 'judge_error',
        p_passed_tests: 0,
        p_total_tests: testCases.length,
        p_correctness_score: 0,
        p_runtime_ms: null,
        p_memory_kb: null,
        p_message: err instanceof Error ? err.message.slice(0, 500) : 'Judge execution failed.',
      });
      lastError = err instanceof Error ? err.message : 'Judge execution failed.';
      return { retryLater: isRetryable };
    }
  }

  async function drain({ forceCheck = false } = {}) {
    if (!canRun()) return { processed: 0, reason: 'disabled' };
    if (inFlight) return inFlight;
    if (!forceCheck && lastCheckAt > 0 && now() - lastCheckAt < DEFAULT_POLL_COOLDOWN_MS) {
      return { processed: 0, reason: 'cooldown' };
    }

    inFlight = (async () => {
      let totalProcessed = 0;
      let needsRetry = false;
      try {
        const service = createServiceClient(config, fetchImpl);
        while (!stopped) {
          lastCheckAt = now();
          const claimed = await service.rpc('claim_pending_cp_judge_jobs', {
            p_limit: judgeConfig.maxConcurrent,
            p_stale_seconds: 120,
          });
          const jobs = Array.isArray(claimed) ? claimed : [];
          if (jobs.length === 0) break;

          lastRunAt = new Date(now()).toISOString();
          for (let i = 0; i < jobs.length; i += 1) {
            if (i > 0 && judgeConfig.minGapMs > 0) {
              await sleep(judgeConfig.minGapMs);
            }
            const res = await processSingleJob(service, jobs[i]);
            totalProcessed += 1;
            if (res.retryLater) needsRetry = true;
          }
          invalidateCaches();
          if (needsRetry) break;
        }
        if (needsRetry) scheduleRetry(DEFAULT_RETRY_DELAY_MS);
        return { processed: totalProcessed, retryScheduled: needsRetry };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'CP judge worker failed.';
        lastError = msg;
        warn('CP judge worker error:', msg);
        return { processed: totalProcessed, error: msg };
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  function nudge(waitUntil) {
    if (!canRun()) return;
    const promise = drain({ forceCheck: true });
    if (typeof waitUntil === 'function') waitUntil(promise);
  }

  function onRequest(waitUntil) {
    if (!canRun() || inFlight) return;
    if (lastCheckAt > 0 && now() - lastCheckAt < DEFAULT_POLL_COOLDOWN_MS) return;
    const promise = drain({ forceCheck: false });
    if (typeof waitUntil === 'function') waitUntil(promise);
  }

  function start() {
    if (!canRun()) return;
    void drain({ forceCheck: true });
  }

  function stop() {
    stopped = true;
    if (retryTimer) {
      clearTimeoutFn(retryTimer);
      retryTimer = null;
    }
  }

  function status() {
    return {
      enabled: canRun(),
      provider: judgeConfig.provider,
      maxConcurrent: judgeConfig.maxConcurrent,
      inProgress: Boolean(inFlight),
      lastCheckAt: lastCheckAt ? new Date(lastCheckAt).toISOString() : null,
      lastRunAt: lastRunAt || null,
      lastError: lastError || null,
      ...(judgeConfig.provider === 'onlinecompiler' ? { keyPool: keyPool.status() } : {}),
    };
  }

  return {
    judgeConfig,
    keyPool,
    loadProblemTestCases,
    start,
    stop,
    drain,
    nudge,
    onRequest,
    status,
  };
}
