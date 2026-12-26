import { createHash } from "node:crypto";
import { z } from "zod";

const isoDate = z.iso.date();

const itemSchema = z
  .object({
    no: z.number().int().positive(),
    region: z.enum(["domestic", "overseas"]),
    startOn: isoDate,
    endOn: isoDate,
    place: z.string().trim().min(1).max(200),
    amount: z.number().int().nonnegative(),
  })
  .refine((item) => item.startOn <= item.endOn);

/** 出張手当ノートから受け取る内容。相手側の実装と形をそろえる。 */
const handoffSchema = z
  .object({
    v: z.literal(1),
    /** ノートが発行し、戻ったときに照合する値。 */
    requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    total: z.number().int().positive(),
    items: z.array(itemSchema).min(1).max(200),
  })
  .refine(
    ({ total, items }) =>
      items.reduce((sum, item) => sum + item.amount, 0) === total,
  )
  .refine(
    ({ items }) => new Set(items.map((item) => item.no)).size === items.length,
  );

export type TravelHandoff = z.infer<typeof handoffSchema>;

export const MAX_ENCODED_LENGTH = 100_000;

export function parseTravelHandoff(encoded: string): TravelHandoff | null {
  if (encoded.length > MAX_ENCODED_LENGTH) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const parsed = handoffSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function travelDescription({ items }: TravelHandoff): string {
  const numbers = items.map((item) => item.no);
  const first = Math.min(...numbers);
  const last = Math.max(...numbers);
  const isConsecutive = last - first + 1 === numbers.length;
  const range = first === last ? `No.${first}` : `No.${first}〜${last}`;
  return `旅費精算（日当） ${range}${isConsecutive ? "" : `（${numbers.length}件）`}`;
}

/**
 * freee の管理番号（20文字まで）に入れる印。
 * 申請の番号は削除後に再利用されるので、日付と金額も含める。requestId は渡すたびに変わるので含めない。
 */
export function travelRef({ items }: TravelHandoff): string {
  const key = items
    .toSorted((a, b) => a.no - b.no)
    .map((item) => [item.no, item.startOn, item.endOn, item.amount].join(":"))
    .join("|");
  return `ST${createHash("sha256").update(key).digest("hex").slice(0, 18)}`;
}

export function travelReturnUrl(
  noteOrigin: string,
  requestId: string,
  dealId: number,
): string {
  return `${noteOrigin}/trips#freee=${requestId}.${dealId}`;
}
