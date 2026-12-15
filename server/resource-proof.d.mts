export type ParsedResourceProofUrl =
  | {
    ok: true;
    kind: 'none' | 'drive' | 'transcript';
    url: string;
    driveFileId: string;
    previewImageUrl: string;
    learnShareId: string;
    learnHandle: string;
  }
  | { ok: false; error: string };

export declare function extractGoogleDriveFileId(url: string): string;
export declare function drivePreviewImageUrl(fileId: string): string;
export declare function extractLearnTranscriptInfo(url: string): {
  shareId: string;
  handle: string;
};
export declare function parseResourceProofUrl(value: string): ParsedResourceProofUrl;
export declare function validateResourceProofInput(input: {
  status: string;
  proofUrl: string;
}): ParsedResourceProofUrl;
