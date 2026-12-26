import { PageHeader } from "@/app/components/PageHeader";
import { PageShell } from "@/app/components/PageShell";
import { getTravelNoteOrigin, TRAVEL_COMPANY_ID } from "@/lib/travel/config";
import { TravelView } from "./TravelView";

export default function TravelPage() {
  return (
    <PageShell width="md">
      <PageHeader
        title="出張手当を freee に登録"
        description="会社の口座からの振込と、出張手当ノートの申請を照らし合わせて登録します。"
      />
      <TravelView
        companyId={TRAVEL_COMPANY_ID}
        noteUrl={`${getTravelNoteOrigin()}/trips`}
      />
    </PageShell>
  );
}
