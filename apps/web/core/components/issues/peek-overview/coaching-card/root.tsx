import { useCallback, useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Check, UsersRound } from "lucide-react";
import type { EditorRefApi } from "@plane/editor";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TIssue, TNameDescriptionLoader } from "@plane/types";
import { Avatar, Button, Loader } from "@plane/ui";
import { cn } from "@plane/utils";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProjectState } from "@/hooks/store/use-project-state";
import { playbookDetailPath } from "@/plane-web/features/playbook/routes";
import { IssueService } from "@/services/issue/issue.service";
import type { TIssueOperations } from "../../issue-detail";
import { CoachingCardClips } from "../../issue-detail/coaching-card-clips";
import { AssignmentDialog } from "../../issue-layouts/kanban/coaching-card-actions";
import {
  canEditCoachingCardRecipients,
  getCoachingCardGroupName,
} from "../../issue-layouts/kanban/coaching-card-recipient-policy";
import {
  alignCardStageConfig,
  getCardStageActions,
  getCardStageRole,
} from "../../issue-layouts/kanban/coaching-card-stage-model";
import { useCoachingCardStageRequest } from "../../issue-layouts/kanban/use-coaching-card-stage-request";
import { IssueTitleInput } from "../../title-input";
import { CoachingCardDiscussion } from "./discussion";
import { cardStageProgress } from "./model";
import { CoachingCardNote } from "./note";
import { CoachingCardProperties } from "./properties";
import type { CoachingCardUpdate } from "./properties";
import { CoachingCardPeekTabs } from "./tabs";

const service = new IssueService();
export const CoachingCardPeekContent = observer(
  ({
    issue,
    workspaceSlug,
    projectId,
    disabled,
    issueOperations,
    editorRef,
    isSubmitting,
    setIsSubmitting,
    onModalChange,
  }: {
    issue: TIssue;
    workspaceSlug: string;
    projectId: string;
    disabled: boolean;
    issueOperations: TIssueOperations;
    editorRef: React.RefObject<EditorRefApi>;
    isSubmitting: TNameDescriptionLoader;
    setIsSubmitting: (value: TNameDescriptionLoader) => void;
    onModalChange: (open: boolean) => void;
  }) => {
    const {
      issue: { fetchIssue },
      fetchActivities,
    } = useIssueDetail();
    const { getProjectStates } = useProjectState();
    const [assigning, setAssigning] = useState(false);
    const [saving, setSaving] = useState(false);
    const searchParams = useSearchParams();
    const {
      data: fetchedConfig,
      error: configError,
      isLoading: configLoading,
      mutate: retryConfig,
    } = useSWR(
      ["coaching-card-config", workspaceSlug, projectId],
      () => service.getCoachingCardConfig(workspaceSlug, projectId),
      { revalidateOnFocus: false }
    );
    const config = alignCardStageConfig(fetchedConfig, getProjectStates(projectId));
    const isPlay = issue.coaching_card_data?.card_type === "Play";
    const canEditRecipients = !isPlay && !issue.archived_at && canEditCoachingCardRecipients(config, issue.state_id);
    const refresh = useCallback(
      async (regroup = false) => {
        await fetchIssue(workspaceSlug, projectId, issue.id);
        void fetchActivities(workspaceSlug, projectId, issue.id);
        if (regroup) window.dispatchEvent(new CustomEvent("coaching-card-updated", { detail: { projectId } }));
      },
      [fetchIssue, fetchActivities, workspaceSlug, projectId, issue.id]
    );
    const { requestStageChange, dialogs } = useCoachingCardStageRequest(
      config,
      workspaceSlug,
      projectId,
      () => void refresh(true)
    );
    const stageDialogOpen = Boolean(dialogs);
    useEffect(() => {
      onModalChange(assigning || stageDialogOpen);
      return () => onModalChange(false);
    }, [assigning, stageDialogOpen, onModalChange]);
    const save = useCallback(
      async (data: CoachingCardUpdate) => {
        if (disabled) return;
        setSaving(true);
        try {
          await service.updateCoachingCard(workspaceSlug, projectId, issue.id, data);
          await refresh();
        } catch (error) {
          setToast({ type: TOAST_TYPE.ERROR, title: "Unable to update coaching card", message: "Please try again." });
          throw error;
        } finally {
          setSaving(false);
        }
      },
      [disabled, workspaceSlug, projectId, issue.id, refresh]
    );
    const move = async (stageId: string) => {
      if (disabled || saving) return;
      const request = await requestStageChange(issue, stageId);
      if (!request) return;
      setSaving(true);
      try {
        await service.transitionCoachingCard(workspaceSlug, projectId, issue.id, request.stageId, request.reason);
        await refresh(true);
      } catch {
        setToast({ type: TOAST_TYPE.ERROR, title: "Unable to change stage", message: "Please try again." });
      } finally {
        setSaving(false);
      }
    };
    const titleOperations = useMemo(
      () => ({
        ...issueOperations,
        update: async (_slug: string, _project: string, _id: string, data: Partial<TIssue>) => {
          if (data.name !== undefined) await save({ title: data.name }).catch(() => {});
        },
      }),
      [issueOperations, save]
    );
    const card = issue.coaching_card_data!;
    const recipients = card.recipients ?? (card.player ? [card.player] : []);
    const first = recipients[0];
    const groupName = getCoachingCardGroupName(card);
    const assignment =
      groupName ||
      (first
        ? `${first.jersey_number ? `#${first.jersey_number.replace(/^#/, "")} — ` : ""}${first.name}`
        : "Unassigned");
    const progress = cardStageProgress(config?.stages ?? [], issue.state_id, isPlay);
    const actions = getCardStageActions(config, issue.state_id);
    const currentRole = getCardStageRole(config?.stages.find((stage) => stage.id === issue.state_id));
    const nextRole = currentRole === "reviewed" ? "practice" : currentRole === "practice" ? "verified" : undefined;
    const next = isPlay
      ? config?.stages.find((stage) => nextRole && getCardStageRole(stage) === nextRole)
      : actions.next;
    const available = isPlay ? [] : actions.available;
    const overview = (
      <div className="space-y-6 py-4">
        {isPlay && (
          <Link
            href={playbookDetailPath({ workspaceSlug, projectId }, "copy", issue.id)}
            className="text-sm font-medium text-custom-primary-100 hover:underline"
          >
            Open published play
          </Link>
        )}
        <section aria-label="Workflow progress" className="space-y-3">
          <h3 className="text-base font-semibold text-custom-text-100">Workflow</h3>
          {configLoading && (
            <Loader>
              <Loader.Item height="42px" width="100%" />
            </Loader>
          )}
          {configError && (
            <div className="flex items-center gap-3 text-sm text-custom-text-300" role="alert">
              Unable to load workflow.
              <Button variant="link-primary" size="sm" onClick={() => void retryConfig()}>
                Retry
              </Button>
            </div>
          )}
          {!configError && !configLoading && !progress.length && (
            <p className="text-sm text-custom-text-300">No workflow stages configured.</p>
          )}
          <ol className="flex overflow-x-auto pb-2 pt-1" aria-label="Coaching card stages" tabIndex={0}>
            {progress.map((stage, index) => (
              <li
                key={stage.id}
                aria-current={stage.status === "current" ? "step" : undefined}
                className="min-w-[112px] flex-1 text-center"
              >
                <div className="relative flex h-7 items-center justify-center">
                  {index > 0 && (
                    <span
                      className={cn(
                        "absolute left-0 right-1/2 h-0.5",
                        stage.status === "future" ? "bg-custom-border-300" : "bg-custom-primary-100"
                      )}
                      aria-hidden="true"
                    />
                  )}
                  {index < progress.length - 1 && (
                    <span
                      className={cn(
                        "absolute left-1/2 right-0 h-0.5",
                        stage.status === "completed" ? "bg-custom-primary-100" : "bg-custom-border-300"
                      )}
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={cn(
                      "relative flex h-6 w-6 items-center justify-center rounded-full border-2",
                      stage.status === "completed" && "border-custom-primary-100 bg-custom-primary-100 text-white",
                      stage.status === "future" && "border-custom-border-300 bg-custom-background-100",
                      stage.status === "current" &&
                        "border-custom-primary-100 bg-custom-background-100 text-custom-primary-100 ring-4 ring-custom-primary-100/20"
                    )}
                    aria-hidden="true"
                  >
                    {stage.status === "completed" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : stage.status === "current" ? (
                      <span className="h-2 w-2 rounded-full bg-custom-primary-100" />
                    ) : null}
                  </span>
                </div>
                <span
                  className={cn(
                    "mt-2 block break-words px-2 text-sm font-medium leading-5",
                    stage.status === "current" ? "font-semibold text-custom-text-100" : "text-custom-text-200"
                  )}
                >
                  {stage.name}
                </span>
                <span className="sr-only">{stage.status}</span>
              </li>
            ))}
          </ol>
        </section>
        <CoachingCardNote
          issue={issue}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          disabled={disabled || isPlay}
          issueOperations={issueOperations}
          onSave={save}
          editorRef={editorRef}
        />
        <CoachingCardProperties
          issue={issue}
          projectId={projectId}
          disabled={disabled || saving || isPlay}
          config={config}
          onSave={save}
          onAssign={() => setAssigning(true)}
        />

        {!disabled && (
          <div className="flex flex-wrap items-center gap-2 border-t border-custom-border-200 pt-4">
            {canEditRecipients && !recipients.length && !groupName && (
              <Button variant="primary" size="sm" disabled={saving} onClick={() => setAssigning(true)}>
                Assign to player
              </Button>
            )}
            {next && getCardStageRole(next) !== "assigned" && (
              <Button variant="primary" size="sm" disabled={saving} onClick={() => void move(next.id)}>
                {next.name}
              </Button>
            )}
            {available
              .filter((stage) => stage.id !== next?.id)
              .map((stage) => (
                <Button
                  key={stage.id}
                  variant="neutral-primary"
                  size="sm"
                  disabled={saving}
                  onClick={() => void move(stage.id)}
                >
                  Reopen...
                </Button>
              ))}
            {getCardStageRole(config?.stages.find((stage) => stage.id === issue.state_id)) === "assigned" && !next && (
              <p className="text-sm text-custom-text-200">Advances automatically after player review.</p>
            )}
          </div>
        )}
      </div>
    );
    return (
      <div className="space-y-4 px-4 py-5 sm:px-6">
        <IssueTitleInput
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          issueId={issue.id}
          value={issue.name}
          disabled={disabled || isPlay}
          isSubmitting={isSubmitting}
          setIsSubmitting={setIsSubmitting}
          issueOperations={titleOperations}
          containerClassName="-ml-3"
        />
        <div className="flex items-center gap-3">
          {groupName ? (
            <UsersRound className="h-7 w-7 text-custom-text-300" aria-hidden="true" />
          ) : (
            <Avatar name={first?.name || "Unassigned"} size="md" />
          )}
          <div className="min-w-0 flex-1">
            <p className="break-words text-base font-semibold text-custom-text-100">{assignment}</p>
            <p className="text-sm text-custom-text-200">
              {groupName ? "Group" : first?.position || "No player assigned"}
              {recipients.length > 1 && ` · ${recipients.length} recipients`}
            </p>
          </div>
          {!disabled && canEditRecipients && !recipients.length && !groupName && (
            <Button variant="link-primary" size="sm" disabled={saving} onClick={() => setAssigning(true)}>
              Assign player
            </Button>
          )}
        </div>
        <CoachingCardPeekTabs
          cardId={issue.id}
          initialTab={searchParams.get("clip") ? "coaching-clips" : "coaching-overview"}
          overview={overview}
          discussion={
            <CoachingCardDiscussion
              issue={issue}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              disabled={disabled}
              mode="comments"
            />
          }
          clips={
            <div className="py-4">
              <CoachingCardClips
                viewOnly
                allowAdding={!isPlay}
                issue={issue}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                disabled={disabled}
                onModalChange={onModalChange}
              />
            </div>
          }
          audit={
            <CoachingCardDiscussion
              issue={issue}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              disabled={disabled}
              mode="activity"
            />
          }
        />
        {assigning && (
          <AssignmentDialog
            issue={issue}
            config={config}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            onChanged={() => void refresh(true)}
            onClose={() => setAssigning(false)}
          />
        )}
        {dialogs}
      </div>
    );
  }
);
