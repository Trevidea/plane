import { Suspense } from "react";
import { PlaybookDetail } from "@/plane-web/features/playbook/detail";
import { PlayEditorPending } from "@/plane-web/features/playbook/editor-loading";
import { programPagesPath } from "@/plane-web/features/playbook/routes";
import type { ProgramAddress } from "@/services/playbook.service";

export const metadata = { title: "Play - Pages" };

export default function ProjectPlayPage({ params }: { params: ProgramAddress }) {
  return (
    <Suspense fallback={<PlayEditorPending back={programPagesPath(params)} loadingLabel="Loading play" />}>
      <PlaybookDetail workspaceSlug={params.workspaceSlug} projectId={params.projectId} />
    </Suspense>
  );
}
