import { Activity } from "lucide-react";
import type { ActivityFeedProps } from "../activity-feed";
import { ActivityFeed } from "../activity-feed";
import { linkStyle, Panel } from "../overview-ui";

type Props = Omit<ActivityFeedProps, "expanded"> & {
  openActivity: () => void;
};

export function RecentActivityPanel({ openActivity, ...feed }: Props) {
  return (
    <Panel
      icon={Activity}
      title="Recent activity"
      className="@4xl:col-span-2 @7xl:col-[3] @7xl:row-[1/span_2]"
      action={
        <button className={linkStyle} onClick={openActivity}>
          View feed
        </button>
      }
    >
      <ActivityFeed {...feed} />
    </Panel>
  );
}
