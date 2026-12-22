import type { FC } from "react";
import { useCallback, useEffect } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { EIssuesStoreType } from "@plane/types";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useUserPermissions } from "@/hooks/store/user";
import { IssueService } from "@/services/issue/issue.service";
import { CoachingCardMenu } from "../kanban/coaching-card-menu";
import { CoachingCardStageContext } from "../kanban/coaching-card-stage-context";
import { alignCardStageConfig } from "../kanban/coaching-card-stage-model";
import { CoachingCardStageRequestContext } from "../kanban/coaching-card-stage-request-context";
import { useCoachingCardStageRequest } from "../kanban/use-coaching-card-stage-request";
import type { IQuickActionProps } from "../list/list-view-types";

const cardService = new IssueService();

type Props = {
  Layout: FC<{ QuickActions: FC<IQuickActionProps>; canEditPropertiesBasedOnProject: (id: string) => boolean }>;
};

export const ProjectCardLayout = observer(({ Layout }: Props) => {
  const { workspaceSlug, projectId } = useParams<{ workspaceSlug: string; projectId: string }>();
  const { allowPermissions } = useUserPermissions();
  const { issues } = useIssues(EIssuesStoreType.PROJECT);
  const { getProjectById } = useProject();
  const { getProjectStates } = useProjectState();
  const { data, error, mutate } = useSWR(
    workspaceSlug && projectId ? ["coaching-card-config", workspaceSlug, projectId] : null,
    () => cardService.getCoachingCardConfig(workspaceSlug, projectId)
  );
  const config = alignCardStageConfig(data, getProjectStates(projectId));
  const onAssigned = useCallback(() => {
    window.dispatchEvent(new CustomEvent("coaching-card-updated", { detail: { projectId } }));
  }, [projectId]);
  const { requestStageChange, dialogs } = useCoachingCardStageRequest(
    config,
    workspaceSlug,
    projectId,
    onAssigned,
    getProjectById(projectId)?.identifier
  );

  useEffect(() => {
    const refresh = (event: Event) => {
      if ((event as CustomEvent<{ projectId: string }>).detail?.projectId !== projectId) return;
      void mutate();
      void issues
        .fetchIssuesWithExistingPagination(workspaceSlug, projectId, "mutation")
        .catch(() =>
          setToast({ type: TOAST_TYPE.ERROR, title: "Card refresh failed", message: "Refresh to see the latest card." })
        );
    };
    window.addEventListener("coaching-card-created", refresh);
    window.addEventListener("coaching-card-updated", refresh);
    return () => {
      window.removeEventListener("coaching-card-created", refresh);
      window.removeEventListener("coaching-card-updated", refresh);
    };
  }, [issues, workspaceSlug, projectId, mutate]);

  if (!workspaceSlug || !projectId) return null;

  const canEditPropertiesBasedOnProject = (id: string) =>
    allowPermissions(
      [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
      EUserPermissionsLevel.PROJECT,
      workspaceSlug,
      id
    );

  return (
    <CoachingCardStageContext.Provider value={config}>
      <CoachingCardStageRequestContext.Provider value={requestStageChange}>
        {error && !config && (
          <p role="alert" className="px-4 py-2 text-xs text-custom-text-300">
            Coaching stage configuration is unavailable. Card moves are disabled.
          </p>
        )}
        <Layout QuickActions={CoachingCardMenu} canEditPropertiesBasedOnProject={canEditPropertiesBasedOnProject} />
        {dialogs}
      </CoachingCardStageRequestContext.Provider>
    </CoachingCardStageContext.Provider>
  );
});
