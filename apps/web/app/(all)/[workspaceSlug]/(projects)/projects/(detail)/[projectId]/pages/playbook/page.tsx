import { Suspense } from "react";
import { PlaybookDetail } from "@/plane-web/features/playbook/detail";
import type { ProgramAddress } from "@/services/playbook.service";

export const metadata = { title: "Play - Pages" };

export default function ProjectPlayPage({ params }: { params: ProgramAddress }) {
  return (
    <Suspense fallback={<p className="px-page-x py-4 text-sm">Loading play…</p>}>
      <PlaybookDetail workspaceSlug={params.workspaceSlug} projectId={params.projectId} />
    </Suspense>
  );
}
