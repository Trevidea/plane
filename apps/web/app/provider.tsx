"use client";

import type { FC, ReactNode } from "react";
import { useEffect } from "react";
import { AppProgressProvider as ProgressProvider } from "@bprogress/next";
import { observer } from "mobx-react";
import dynamic from "next/dynamic";
import { useTheme, ThemeProvider } from "next-themes";
import { SWRConfig } from "swr";
// Plane Imports
import { WEB_SWR_CONFIG } from "@plane/constants";
import { TranslationProvider } from "@plane/i18n";
import { installFrontendDiagnostics } from "@plane/logger/diagnostics-browser";
import { Toast } from "@plane/propel/toast";
//helpers
import { resolveGeneralTheme } from "@plane/utils";
// polyfills
import "@/lib/polyfills";
// mobx store provider
import { WorkflowReporting } from "@/components/profile/diagnostics/workflow-reporting";
import { useInstance } from "@/hooks/store/use-instance";
import { StoreProvider } from "@/lib/store-context";
// wrappers
import { InstanceWrapper } from "@/lib/wrappers/instance-wrapper";
// dynamic imports
const StoreWrapper = dynamic(() => import("@/lib/wrappers/store-wrapper"), { ssr: false });
const PostHogProvider = dynamic(() => import("@/lib/posthog-provider"), { ssr: false });
const IntercomProvider = dynamic(() => import("@/lib/intercom-provider"), { ssr: false });

// Optional integrations load alongside the page so their chunks never block authentication.
const InstanceIntegrations = observer(function InstanceIntegrations() {
  const { config, instance } = useInstance();
  const enablePostHog =
    process.env.NEXT_PUBLIC_POSTHOG_KEY && process.env.NEXT_PUBLIC_POSTHOG_HOST && instance?.is_telemetry_enabled;
  return (
    <>
      {config?.is_intercom_enabled && config.intercom_app_id && <IntercomProvider />}
      {enablePostHog && <PostHogProvider />}
    </>
  );
});

export interface IAppProvider {
  children: ReactNode;
}

const ToastWithTheme = () => {
  const { resolvedTheme } = useTheme();
  return <Toast theme={resolveGeneralTheme(resolvedTheme)} />;
};

export const AppProvider: FC<IAppProvider> = (props) => {
  useEffect(() => installFrontendDiagnostics(), []);
  const { children } = props;
  // themes
  return (
    <>
      <ProgressProvider
        height="4px"
        color="rgb(var(--color-primary-100))"
        options={{ showSpinner: false }}
        shallowRouting
      >
        <StoreProvider>
          <ThemeProvider themes={["light", "dark", "light-contrast", "dark-contrast", "custom"]} defaultTheme="system">
            <TranslationProvider>
              <ToastWithTheme />
              <StoreWrapper>
                <InstanceWrapper>
                  <InstanceIntegrations />
                  <SWRConfig value={WEB_SWR_CONFIG}>
                    {children}
                    <WorkflowReporting />
                  </SWRConfig>
                </InstanceWrapper>
              </StoreWrapper>
            </TranslationProvider>
          </ThemeProvider>
        </StoreProvider>
      </ProgressProvider>
    </>
  );
};
