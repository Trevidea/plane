"use client";

import type { ReactNode } from "react";
import { observer } from "mobx-react";
// plane imports
import { Row, cn } from "@plane/ui";
// components
import { ExtendedAppHeader } from "@/plane-web/components/common/extended-app-header";

export interface AppHeaderProps {
  header: ReactNode;
  mobileHeader?: ReactNode;
  autoHeight?: boolean;
}

export const AppHeader = observer((props: AppHeaderProps) => {
  const { header, mobileHeader, autoHeight = false } = props;

  return (
    <div className={cn("z-[18]", autoHeight && "shrink-0")}>
      <Row
        className={cn(
          "flex w-full items-center gap-2 border-b border-custom-border-200 bg-custom-sidebar-background-100",
          autoHeight ? "min-h-[3.25rem] py-2" : "h-header"
        )}
      >
        <ExtendedAppHeader header={header} />
      </Row>
      {mobileHeader && mobileHeader}
    </div>
  );
});
