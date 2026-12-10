"use client";
import Link from "next/link";

import { MARKETING_PLANE_ONE_PAGE_LINK } from "@plane/constants";
import { getButtonStyling } from "@plane/propel/button";
import { cn } from "@plane/utils";
import { SHOW_PLANE_PROMOTIONS } from "@/constants/kanavio-visibility";

type Props = {
  className?: string;
};

export const BulkOperationsUpgradeBanner: React.FC<Props> = (props) => {
  const { className } = props;

  if (!SHOW_PLANE_PROMOTIONS) return null;

  return (
    <div className={cn("sticky bottom-0 left-0 h-20 z-[2] px-3.5 grid place-items-center", className)}>
      <div className="h-14 w-full bg-custom-primary-100/10 border-[0.5px] border-custom-primary-100/50 py-4 px-3.5 flex items-center justify-between gap-2 rounded-md">
        <p className="text-custom-primary-100 font-medium">
          Change state, priority, and more for several work items at once. Save three minutes on an average per
          operation.
        </p>
        <Link
          prefetch={false}
          href={MARKETING_PLANE_ONE_PAGE_LINK}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(getButtonStyling("primary", "sm"), "flex-shrink-0")}
        >
          Upgrade to One
        </Link>
      </div>
    </div>
  );
};
