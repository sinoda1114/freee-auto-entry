import { AnthropicWifError } from "@/lib/ai/anthropic-wif";
import { GeminiApiError } from "@/lib/ai/gemini";
import {
  extractClaudeReceiptOcr,
  extractReceiptOcr,
  type OcrResult,
} from "@/lib/ai/receipt-ocr";
import type { AccountItem, TaxCode } from "@/lib/freee/accounting";
import { previewCheckUnauthorized } from "../preview-check-auth";

const MAX_IMAGE_BASE64_CHARS = 4_000_000;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const COMPARE_ACCOUNT_ITEMS: AccountItem[] = [
  { id: 1, name: "旅費交通費", defaultTaxCode: 136 },
  { id: 2, name: "会議費", defaultTaxCode: 136 },
  { id: 3, name: "通信費", defaultTaxCode: 136 },
  { id: 4, name: "消耗品費", defaultTaxCode: 136 },
];

const COMPARE_TAX_CODES: TaxCode[] = [
  { code: 136, name: "課対仕入10%" },
  { code: 21, name: "対象外" },
];

function readErrorMessage(error: unknown): string {
  if (error instanceof AnthropicWifError || error instanceof GeminiApiError) {
    return error.message;
  }
  return "領収書の読み取りに失敗しました。";
}

async function readGemini(
  imageBase64: string,
  mimeType: string,
): Promise<{ ok: true; result: OcrResult } | { ok: false; error: string }> {
  try {
    const result = await extractReceiptOcr(
      imageBase64,
      mimeType,
      COMPARE_ACCOUNT_ITEMS,
      COMPARE_TAX_CODES,
    );
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: readErrorMessage(error) };
  }
}

async function readClaude(
  imageBase64: string,
  mimeType: string,
): Promise<{ ok: true; result: OcrResult } | { ok: false; error: string }> {
  try {
    const result = await extractClaudeReceiptOcr(
      imageBase64,
      mimeType,
      COMPARE_ACCOUNT_ITEMS,
      COMPARE_TAX_CODES,
    );
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: readErrorMessage(error) };
  }
}

export async function POST(request: Request) {
  const denied = previewCheckUnauthorized(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const record =
    body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const imageBase64 =
    typeof record?.imageBase64 === "string" ? record.imageBase64.trim() : "";
  const mimeType =
    typeof record?.mimeType === "string" ? record.mimeType.trim() : "";
  if (
    !imageBase64 ||
    imageBase64.length > MAX_IMAGE_BASE64_CHARS ||
    !ALLOWED_IMAGE_TYPES.has(mimeType)
  ) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }

  const [gemini, claude] = await Promise.all([
    readGemini(imageBase64, mimeType),
    readClaude(imageBase64, mimeType),
  ]);

  return Response.json({ ok: gemini.ok && claude.ok, gemini, claude });
}
