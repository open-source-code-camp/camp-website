export const CP_SCREENSHOT_BUCKET: string;
export const MAX_CP_SCREENSHOT_BYTES: number;
export const MAX_CP_SCREENSHOTS: number;
export const CP_EDITORIAL_BUCKET: string;
export const MAX_CP_EDITORIAL_BYTES: number;
export const CP_EDITORIAL_KIND_LABELS: Record<'pdf' | 'doc' | 'link', string>;
export const MAX_CP_TEST_CASES: number;
export const MAX_CP_TOPIC_TAGS: number;

export const CP_LANGUAGES: ReadonlyArray<{
  readonly id: 'cpp' | 'python' | 'java' | 'c' | 'javascript' | 'typescript' | 'go' | 'rust';
  readonly label: string;
}>;

export const CP_LANGUAGE_IDS: Set<string>;
export const CP_DIFFICULTY_LABELS: Record<'easy' | 'medium' | 'hard', string>;
export const CP_WEEK1_TOPICS: ReadonlyArray<string>;
export const CP_JUDGE_VERDICT_LABELS: Record<string, string>;

export function normalizeTopicTags(rawTags: unknown): string[];
export function normalizeCpTestCases(
  rawTests: unknown,
): Array<{
  ordinal: number;
  stdin: string;
  expected_output: string;
  is_hidden: boolean;
  time_limit_ms: number;
  memory_limit_mb: number;
}>;
export function computeCorrectnessScore(
  passedTests: number,
  totalTests: number,
  verdict: string,
): number | null;
export function detectImageMimeType(bytes: Uint8Array): string;
export function extensionForImageMime(mimeType: string): string;
export function resolveCpScreenshotPreviewUrl(url: string): string;
export function normalizeCpScreenshotUrls(
  rawUrls: unknown,
  supabaseUrl?: string,
  allowDataUrl?: boolean,
): string[];
export function detectPdfHeader(bytes: Uint8Array): boolean;
export function sanitizePdfFilename(rawName: unknown): string;
export function normalizeCpEditorialResourceUrl(rawUrl: unknown, allowDataUrl?: boolean): string;
export function resolveCpEditorialEmbedUrl(rawUrl: unknown): string;
