"use client";

import { useState } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import { AppHeader } from "@/components/core/app-header";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { ProjectRosterHeader, RosterProvider, RosterViews } from "@/plane-web/features/roster";

export default function ProjectRosterLayout({ children }: { children: React.ReactNode }) {
  const showGroups = useSelectedLayoutSegment() === "groups";
  const [headerActionsContainer, setHeaderActionsContainer] = useState<HTMLDivElement | null>(null);
  return (
    <RosterProvider>
      <AppHeader
        autoHeight
        header={<ProjectRosterHeader showPlayerControls={!showGroups} groupActionsRef={setHeaderActionsContainer} />}
      />
      <ContentWrapper>
        <RosterViews showGroups={showGroups} headerActionsContainer={headerActionsContainer}>
          {children}
        </RosterViews>
      </ContentWrapper>
    </RosterProvider>
  );
}
