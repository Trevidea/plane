"use client";

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
// components
import { AppHeader } from "@/components/core/app-header";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { useProject } from "@/hooks/store/use-project";
import { PlayAssignmentTracking, PlayAssignmentViewActions } from "@/plane-web/features/playbook/assignment-tracking";
import { playAssignmentsPath, programWorkItemsPath } from "@/plane-web/features/playbook/routes";
import { usePlaybookConfig } from "@/plane-web/features/playbook/use-playbook-config";
import { ProjectIssuesHeader } from "./header";
import { ProjectIssuesMobileHeader } from "./mobile-header";

const ProjectIssuesLayout = observer(function ProjectIssuesLayout({ children }: { children: React.ReactNode }) {
  const address = useParams<{ workspaceSlug: string; projectId: string }>();
  const showAssignments = useSearchParams().get("view") === "play-assignments";
  const { currentProjectDetails } = useProject();
  const config = usePlaybookConfig(address, Boolean(currentProjectDetails?.sport?.trim()) || showAssignments);
  const sport = config.error ? null : config.data?.sport;
  return (
    <>
      <AppHeader
        header={<ProjectIssuesHeader playAssignments={showAssignments} />}
        mobileHeader={showAssignments ? undefined : <ProjectIssuesMobileHeader />}
      />
      <ContentWrapper className="flex min-h-0 flex-col">
        {(sport || (showAssignments && config.isLoading)) && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-2 border-b border-custom-border-200 px-4 sm:px-6">
            <nav aria-label="Work items views" className="flex flex-wrap gap-2">
              {[
                { title: "Work items", href: programWorkItemsPath(address), active: !showAssignments },
                { title: "Play assignments", href: playAssignmentsPath(address), active: showAssignments },
              ].map(({ title, href, active }) => (
                <Link
                  key={title}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`border-b-2 px-2 py-2 text-sm ${active ? "border-custom-primary-100 font-medium text-custom-primary-100" : "border-transparent text-custom-text-200 hover:text-custom-text-100"}`}
                >
                  {title}
                </Link>
              ))}
            </nav>
            {showAssignments && sport && <PlayAssignmentViewActions address={address} />}
          </div>
        )}
        <div className="min-h-0 flex-1">
          {showAssignments ? (
            <PlayAssignmentTracking address={address} sport={sport} loading={config.isLoading} />
          ) : (
            children
          )}
        </div>
      </ContentWrapper>
    </>
  );
});

export default ProjectIssuesLayout;
