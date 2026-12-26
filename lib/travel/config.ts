/** 出張手当は株式会社Waalsforceの経費。 */
export const TRAVEL_COMPANY_ID = "11122591";

/** 受け取った内容をタブの中だけで持つ場所。freee へのログインを挟んでも残る。 */
export const TRAVEL_HANDOFF_KEY = "travel-handoff";

const DEFAULT_NOTE_ORIGIN = "https://syuccho-teate.sinoda.workers.dev";

export function getTravelNoteOrigin(): string {
  const configured = process.env.TRAVEL_NOTE_ORIGIN?.trim();
  return configured ? new URL(configured).origin : DEFAULT_NOTE_ORIGIN;
}
