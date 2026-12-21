"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { PageHead } from "@/components/core/page-title";
import { PlaybookRoot } from "@/plane-web/features/playbook/root";

export default function PlaybookPage() {
  const { workspaceSlug, projectId } = useParams<{ workspaceSlug: string; projectId: string }>();
  return (
    <>
      <PageHead title="Playbook" />
      <Suspense
        fallback={
          <p role="status" className="px-5 py-4 text-sm">
            Loading Playbook…
          </p>
        }
      >
        <PlaybookRoot workspaceSlug={workspaceSlug} projectId={projectId} />
      </Suspense>
    </>
  );
}
