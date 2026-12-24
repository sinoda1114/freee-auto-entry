import { describe, expect, it } from "vitest";
import {
  CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE,
  isClaudeNativeReceiptImage,
  resolveClaudeReceiptMedia,
} from "./receipt-ocr-media";

describe("resolveClaudeReceiptMedia", () => {
  it("maps jpg to jpeg and accepts PDF", () => {
    expect(resolveClaudeReceiptMedia("image/jpg")).toEqual({
      kind: "image",
      mediaType: "image/jpeg",
    });
    expect(resolveClaudeReceiptMedia("application/pdf")).toEqual({ kind: "pdf" });
  });

  it("rejects HEIC", () => {
    expect(() => resolveClaudeReceiptMedia("image/heic")).toThrow(
      CLAUDE_UNSUPPORTED_RECEIPT_TYPE_MESSAGE,
    );
    expect(isClaudeNativeReceiptImage("image/heic")).toBe(false);
  });
});
