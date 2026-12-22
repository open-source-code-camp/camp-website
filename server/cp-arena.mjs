import { drivePreviewImageUrl, extractGoogleDriveFileId } from './resource-proof.mjs';

export const CP_SCREENSHOT_BUCKET = 'cp-dsa-screenshots';
export const MAX_CP_SCREENSHOT_BYTES = 3 * 1024 * 1024;
export const MAX_CP_SCREENSHOTS = 5;

export const CP_LANGUAGES = [
  { id: 'cpp', label: 'C++17 / C++20' },
  { id: 'python', label: 'Python 3' },
  { id: 'java', label: 'Java 17' },
  { id: 'c', label: 'C11' },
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

export function detectImageMimeType(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return '';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: "RIFF" .... "WEBP"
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
