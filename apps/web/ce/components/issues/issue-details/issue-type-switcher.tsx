import { observer } from "mobx-react";
import { ACTIVITY_TYPES } from "@/components/issues/issue-layouts/calendar/activity-types";
// store hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
// plane web components
import { IssueIdentifier } from "@/plane-web/components/issues/issue-details/issue-identifier";

export type TIssueTypeSwitcherProps = {
  issueId: string;
  disabled: boolean;
};

export const IssueTypeSwitcher: React.FC<TIssueTypeSwitcherProps> = observer((props) => {
  const { issueId } = props;
  // store hooks
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  // derived values
  const issue = getIssueById(issueId);

  if (!issue || !issue.project_id) return <></>;

  const type = issue.work_item_type;
  const activity = type === "task" || type === "scheduled_event" ? ACTIVITY_TYPES[type] : null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <IssueIdentifier issueId={issueId} projectId={issue.project_id} size="md" enableClickToCopyIdentifier />
      {activity && (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-custom-border-200 px-1.5 py-0.5 text-xs font-medium text-custom-text-200">
          <activity.icon className={`size-3.5 ${activity.color}`} aria-hidden="true" />
          {activity.label}
        </span>
      )}
    </div>
  );
});
