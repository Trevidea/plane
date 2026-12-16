"use client";

import { observer } from "mobx-react";
import { AppHeader } from "@/components/core/app-header";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { PageHead } from "@/components/core/page-title";
import { ProjectLayoutRoot } from "@/components/issues/issue-layouts/roots/project-layout-root";
import { useProject } from "@/hooks/store/use-project";
import { IssuesHeader } from "@/plane-web/components/issues/header";

const TeamActivityPage = observer(() => {
  const { currentProjectDetails } = useProject();
  const name = currentProjectDetails?.name;

  return (
    <>
      <PageHead title={name ? `${name} - Team Activity` : "Team Activity"} />
      <AppHeader header={<IssuesHeader teamActivity />} />
      <ContentWrapper>
        <ProjectLayoutRoot teamActivity />
      </ContentWrapper>
    </>
  );
});

export default TeamActivityPage;
