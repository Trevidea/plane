"use client";

import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/core/app-header";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { ProjectRosterHeader, RosterProvider } from "@/plane-web/features/roster";

export default function ProjectRosterLayout({ children }: { children: React.ReactNode }) {
  const isGroups = usePathname()?.replace(/\/$/, "").endsWith("/roster/groups");
  return (
    <RosterProvider>
      {isGroups ? (
        children
      ) : (
        <>
          <AppHeader autoHeight header={<ProjectRosterHeader />} />
          <ContentWrapper>{children}</ContentWrapper>
        </>
      )}
    </RosterProvider>
  );
}
