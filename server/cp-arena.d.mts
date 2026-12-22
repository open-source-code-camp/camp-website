export declare const CP_SCREENSHOT_BUCKET: string;
export declare const MAX_CP_SCREENSHOT_BYTES: number;
export declare const MAX_CP_SCREENSHOTS: number;

export declare const CP_LANGUAGES: ReadonlyArray<{
  id: 'cpp' | 'c' | 'python' | 'java' | 'javascript' | 'typescript' | 'go' | 'rust';
  label: string;
}>;

export declare const CP_LANGUAGE_IDS: Set<string>;
export declare const CP_DIFFICULTY_LABELS: Record<'easy' | 'medium' | 'hard', string>;

export declare function detectImageMimeType(bytes: Uint8Array): string;
export declare function extensionForImageMime(mimeType: string): string;
export declare function resolveCpScreenshotPreviewUrl(url: string): string;
export declare function normalizeCpScreenshotUrls(
  rawUrls: unknown[],
  supabaseUrl?: string,
  allowDataUrl?: boolean,
): string[];
