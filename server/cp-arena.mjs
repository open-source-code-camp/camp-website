import { drivePreviewImageUrl, extractGoogleDriveFileId } from './resource-proof.mjs';

export const CP_SCREENSHOT_BUCKET = 'cp-dsa-screenshots';
export const MAX_CP_SCREENSHOT_BYTES = 3 * 1024 * 1024;
export const MAX_CP_SCREENSHOTS = 5;
export const CP_EDITORIAL_BUCKET = 'cp-editorial-docs';
export const MAX_CP_EDITORIAL_BYTES = 15 * 1024 * 1024;
export const CP_EDITORIAL_KIND_LABELS = {
  pdf: 'PDF',
  doc: 'Google Doc / Slides',
  link: 'Resource Link',
};
export const MAX_CP_TEST_CASES = 50;
export const MAX_CP_TOPIC_TAGS = 6;

export const CP_LANGUAGES = [
  { id: 'cpp', label: 'C++17 / C++20' },
  { id: 'python', label: 'Python 3' },
  { id: 'java', label: 'Java' },
  { id: 'c', label: 'C' },
  { id: 'javascript', label: 'JavaScript (Node)' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'go', label: 'Go' },
  { id: 'rust', label: 'Rust' },
];

export const CP_LANGUAGE_IDS = new Set(CP_LANGUAGES.map((item) => item.id));
export const CP_DIFFICULTY_LABELS = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

export const CP_WEEK1_TOPICS = [
  'Basic Math',
  'Arrays',
  'Strings',
  'Loops',
  'Problem Solving',
  'Two Pointers',
  'Sorting & Searching',
];

export const CP_JUDGE_VERDICT_LABELS = {
  pending: 'Pending auto-check',
  running: 'Running tests',
  accepted: 'Accepted',
  wrong_answer: 'Wrong Answer',
  tle: 'Time Limit Exceeded',
  mle: 'Memory Limit Exceeded',
  runtime_error: 'Runtime Error',
  compile_error: 'Compilation Error',
  judge_error: 'Judge Retry Needed',
  no_tests: 'Manual Review Only',
};

export function normalizeTopicTags(rawTags) {
  if (!rawTags) return [];
  const list = Array.isArray(rawTags)
    ? rawTags
    : typeof rawTags === 'string'
    ? rawTags.split(',')
    : [];
  const out = [];
  for (const item of list) {
    const clean = String(item || '').trim().replace(/\s+/g, ' ').slice(0, 36);
    if (!clean) continue;
    if (!out.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
    if (out.length >= MAX_CP_TOPIC_TAGS) break;
  }
  return out;
}

export function normalizeCpTestCases(rawTests) {
  if (!Array.isArray(rawTests)) {
    throw new Error('Test cases must be provided as an array.');
  }
  if (rawTests.length > MAX_CP_TEST_CASES) {
    throw new Error(`Attach at most ${MAX_CP_TEST_CASES} test cases per problem.`);
  }
  return rawTests.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`Test case #${idx + 1} is invalid.`);
    }
    const stdin = String(item.stdin ?? '');
    const expectedOutput = String(item.expected_output ?? '');
    if (stdin.length > 50000) {
      throw new Error(`Test case #${idx + 1} input exceeds 50,000 characters.`);
    }
    if (expectedOutput.length > 50000) {
      throw new Error(`Test case #${idx + 1} expected output exceeds 50,000 characters.`);
    }
    if (!expectedOutput.trim() && !stdin.trim()) {
      throw new Error(`Test case #${idx + 1} cannot have both empty input and empty output.`);
    }
    const rawTime = item.time_limit_ms === undefined ? 2000 : Number(item.time_limit_ms);
    const timeLimitMs = Number.isFinite(rawTime)
      ? Math.min(15000, Math.max(500, Math.round(rawTime)))
      : 2000;
    const rawMem = item.memory_limit_mb === undefined ? 256 : Number(item.memory_limit_mb);
    const memoryLimitMb = Number.isFinite(rawMem)
      ? Math.min(512, Math.max(16, Math.round(rawMem)))
      : 256;
    return {
      ordinal: idx + 1,
      stdin,
      expected_output: expectedOutput,
      is_hidden: item.is_hidden !== false,
      time_limit_ms: timeLimitMs,
      memory_limit_mb: memoryLimitMb,
    };
  });
}

export function computeCorrectnessScore(passedTests, totalTests, verdict) {
  const total = Number(totalTests);
  const passed = Number(passedTests);
  if (!Number.isFinite(total) || total <= 0) return null;
  if (['pending', 'running', 'judge_error', 'no_tests'].includes(verdict)) return null;
  if (verdict === 'compile_error') return 0;
  if (verdict === 'accepted' && passed >= total) return 10;
  const clampedPassed = Math.max(0, Math.min(total, Number.isFinite(passed) ? passed : 0));
  return Math.max(0, Math.min(10, Math.round((clampedPassed / total) * 10)));
}

export function detectImageMimeType(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return '';
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return '';
}

export function extensionForImageMime(mimeType) {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return '';
}

export function resolveCpScreenshotPreviewUrl(url) {
  const clean = String(url || '').trim();
  if (!clean) return '';
  const driveId = extractGoogleDriveFileId(clean);
  if (driveId) return drivePreviewImageUrl(driveId);
  return clean;
}

export function normalizeCpScreenshotUrls(rawUrls, supabaseUrl = '', allowDataUrl = false) {
  if (!Array.isArray(rawUrls)) {
    throw new Error('Screenshot list must be an array.');
  }
  if (rawUrls.length > MAX_CP_SCREENSHOTS) {
    throw new Error(`Attach at most ${MAX_CP_SCREENSHOTS} screenshots per submission.`);
  }
  let storageHost = '';
  if (supabaseUrl) {
    try {
      storageHost = new URL(supabaseUrl).hostname.toLowerCase();
    } catch {
      storageHost = '';
    }
  }
  const normalized = [];
  for (const item of rawUrls) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    if (allowDataUrl && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(clean)) {
      if (!normalized.includes(clean)) normalized.push(clean);
      continue;
    }
    if (clean.length > 600) {
      throw new Error('Screenshot URL must be 600 characters or fewer.');
    }
    if (clean.startsWith('data:image/')) {
      throw new Error('Upload images via the screenshot uploader instead of inline data URLs.');
    }
    let parsed;
    try {
      parsed = new URL(clean);
    } catch {
      throw new Error('Each screenshot must be an uploaded image or a valid Google Drive file URL.');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new Error('Screenshot URLs must use https://.');
    }
    const host = parsed.hostname.toLowerCase();
    const isDrive = host === 'drive.google.com' && Boolean(extractGoogleDriveFileId(clean));
    const isOwnStorage = Boolean(storageHost) &&
      host === storageHost &&
      parsed.pathname.includes(`/storage/v1/object/public/${CP_SCREENSHOT_BUCKET}/`);
    if (!isDrive && !isOwnStorage) {
      throw new Error(
        'Each screenshot must be uploaded here or linked from Google Drive (drive.google.com/file/d/...).',
      );
    }
    if (!normalized.includes(clean)) {
      normalized.push(clean);
    }
  }
  return normalized;
}

export function detectPdfHeader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 5) return false;
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

export function sanitizePdfFilename(rawName) {
  const base = String(rawName || 'editorial.pdf')
    .replace(/[/\\]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  if (!base) return 'editorial.pdf';
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

export function normalizeCpEditorialResourceUrl(rawUrl, allowDataUrl = false) {
  const clean = String(rawUrl || '').trim();
  if (!clean) {
    throw new Error('Upload a PDF or enter a valid https:// PDF or Docs URL.');
  }
  if (allowDataUrl && /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i.test(clean)) {
    return clean;
  }
  if (clean.length > 800) {
    throw new Error('Resource URL must be 800 characters or fewer.');
  }
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('Enter a valid https:// link to a PDF, Google Doc, or Slides.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('Editorial & resource links must use https://.');
  }
  return parsed.href;
}

export function resolveCpEditorialEmbedUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';
  if (/^data:application\/pdf;base64,/i.test(clean)) return clean;
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  const host = parsed.hostname.toLowerCase();
  const driveId = extractGoogleDriveFileId(clean);
  if (driveId) {
    return `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`;
  }
  if (host === 'docs.google.com') {
    const docMatch = parsed.pathname.match(/\/document\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/);
    if (docMatch) {
      return `https://docs.google.com/document/d/${encodeURIComponent(docMatch[1])}/preview`;
    }
    const slidesMatch = parsed.pathname.match(/\/presentation\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/);
    if (slidesMatch) {
      return `https://docs.google.com/presentation/d/${encodeURIComponent(slidesMatch[1])}/embed`;
    }
  }
  if (/\.pdf(?:[?#]|$)/i.test(parsed.pathname) || parsed.pathname.includes(`/public/${CP_EDITORIAL_BUCKET}/`)) {
    return parsed.href;
  }
  return '';
}
