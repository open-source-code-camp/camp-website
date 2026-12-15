export function extractGoogleDriveFileId(url) {
  if (!url) return '';
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'drive.google.com') {
    return '';
  }
  const pathMatch = parsed.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/);
  if (pathMatch) return pathMatch[1];

  const openOrUc = parsed.pathname === '/open' || parsed.pathname === '/uc';
  if (openOrUc) {
    const idParam = parsed.searchParams.get('id') || '';
    if (/^[A-Za-z0-9_-]{10,120}$/.test(idParam)) return idParam;
  }
  return '';
}

export function drivePreviewImageUrl(fileId) {
  if (!fileId) return '';
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1200`;
}

export function extractLearnTranscriptInfo(url) {
  if (!url) return { shareId: '', handle: '' };
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { shareId: '', handle: '' };
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'learn.microsoft.com') {
    return { shareId: '', handle: '' };
  }
  const match = parsed.pathname.match(/\/users\/([^/]+)\/transcript(?:\/([A-Za-z0-9_-]+))?/i);
  if (!match) return { shareId: '', handle: '' };
  return {
    handle: decodeURIComponent(match[1] || ''),
    shareId: match[2] || '',
  };
}

export function parseResourceProofUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    return { ok: true, kind: 'none', url: '', driveFileId: '', previewImageUrl: '', learnShareId: '', learnHandle: '' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'Proof URL must be 500 characters or fewer.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Enter a valid Google Drive file URL or Microsoft Learn transcript URL.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Proof link must use https:// from drive.google.com or learn.microsoft.com.',
    };
  }
  if (host === 'drive.google.com') {
    const fileId = extractGoogleDriveFileId(trimmed);
    if (!fileId) {
      return {
        ok: false,
        error:
          'Share a specific Google Drive file URL (https://drive.google.com/file/d/.../view), not a folder or Drive home link.',
      };
    }
    return {
      ok: true,
      kind: 'drive',
      url: trimmed,
      driveFileId: fileId,
      previewImageUrl: drivePreviewImageUrl(fileId),
      learnShareId: '',
      learnHandle: '',
    };
  }
  if (host === 'learn.microsoft.com') {
    const info = extractLearnTranscriptInfo(trimmed);
    return {
      ok: true,
      kind: 'transcript',
      url: trimmed,
      driveFileId: '',
      previewImageUrl: '',
      learnShareId: info.shareId,
      learnHandle: info.handle,
    };
  }
  return {
    ok: false,
    error: 'Proof link must start with https://drive.google.com/ or https://learn.microsoft.com/.',
  };
}

export function validateResourceProofInput({ status, proofUrl }) {
  const cleanUrl = String(proofUrl || '').trim();
  if (status === 'completed' && !cleanUrl) {
    return {
      ok: false,
      error:
        'Submit either a Google Drive screenshot URL or a Microsoft Learn transcript URL before marking completed.',
    };
  }
  return parseResourceProofUrl(cleanUrl);
}
