// local imports
import { SHOW_PLANE_PROMOTIONS } from "@/constants/kanavio-visibility";
import { WorkspaceActiveCyclesUpgrade } from "./workspace-active-cycles-upgrade";

export const WorkspaceActiveCyclesRoot = () => (SHOW_PLANE_PROMOTIONS ? <WorkspaceActiveCyclesUpgrade /> : null);
