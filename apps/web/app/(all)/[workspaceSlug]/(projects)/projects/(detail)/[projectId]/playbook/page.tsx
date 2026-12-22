import { redirect } from "next/navigation";
import { playbookDetailPath, programPagesPath } from "@/plane-web/features/playbook/routes";
import type { ProgramAddress } from "@/services/playbook.service";

export default function LegacyPlaybookPage({
  params,
  searchParams,
}: {
  params: ProgramAddress;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  for (const kind of ["copy", "draft", "play"] as const) {
    const id = searchParams[kind];
    if (typeof id === "string" && id) redirect(playbookDetailPath(params, kind, id));
  }
  redirect(programPagesPath(params));
}
