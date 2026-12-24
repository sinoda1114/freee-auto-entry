export const CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE =
  "このファイル形式は読み取れません。JPEG、PNG、GIF、WebP、または PDF で送ってください。";

const CLAUDE_IMAGE_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export type ClaudeImageMediaType =
  | "image/jpeg"
  | "image/png"
  | "image/gif"
  | "image/webp";

export type ClaudeReceiptMedia =
  | { kind: "image"; mediaType: ClaudeImageMediaType }
  | { kind: "pdf" };

export function normalizeReceiptMimeType(mimeType: string): string {
  return mimeType === "image/jpg" ? "image/jpeg" : mimeType;
}

export function isClaudeNativeReceiptImage(mimeType: string): boolean {
  return CLAUDE_IMAGE_MEDIA_TYPES.has(normalizeReceiptMimeType(mimeType));
}

export function resolveClaudeReceiptMedia(mimeType: string): ClaudeReceiptMedia {
  const normalized = normalizeReceiptMimeType(mimeType);
  if (normalized === "application/pdf") {
    return { kind: "pdf" };
  }
  if (CLAUDE_IMAGE_MEDIA_TYPES.has(normalized)) {
    return { kind: "image", mediaType: normalized as ClaudeImageMediaType };
  }
  throw new Error(CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE);
}
