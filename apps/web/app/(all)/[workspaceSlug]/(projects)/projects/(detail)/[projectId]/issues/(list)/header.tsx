import { IssuesHeader } from "@/plane-web/components/issues/header";

export const ProjectIssuesHeader = ({ playAssignments }: { playAssignments: boolean }) => (
  <IssuesHeader playAssignments={playAssignments} />
);
