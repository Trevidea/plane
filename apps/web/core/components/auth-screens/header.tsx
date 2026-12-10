"use client";

import React from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { AUTH_TRACKER_ELEMENTS } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { PlaneLogo } from "@plane/propel/icons";
import { EAuthModes } from "@/helpers/authentication.helper";
import { useInstance } from "@/hooks/store/use-instance";

const authContentMap = {
  [EAuthModes.SIGN_IN]: {
    text: "auth.common.new_to_plane",
    linkText: "Sign up",
    linkHref: "/sign-up",
  },
  [EAuthModes.SIGN_UP]: {
    text: "auth.common.already_have_an_account",
    linkText: "Sign in",
    linkHref: "/sign-in",
  },
};

type AuthHeaderProps = {
  type: EAuthModes;
};

export const AuthHeader = observer(({ type }: AuthHeaderProps) => {
  const { t } = useTranslation();
  // store
  const { config } = useInstance();
  // derived values
  const enableSignUpConfig = config?.enable_signup ?? false;
  return (
    <div className="flex items-center justify-between gap-6 w-full flex-shrink-0 sticky top-0">
      <Link href="/" className="inline-flex items-center gap-2 text-2xl font-medium leading-none text-custom-text-100">
        <span aria-hidden="true">
          <PlaneLogo height={20} width={33} />
        </span>
        Kanavio
      </Link>
      {enableSignUpConfig && (
        <div className="flex flex-col items-end text-sm font-medium text-center sm:items-center sm:gap-2 sm:flex-row text-custom-text-300">
          {t(authContentMap[type].text)}
          <Link
            data-ph-element={AUTH_TRACKER_ELEMENTS.NAVIGATE_TO_SIGN_UP}
            href={authContentMap[type].linkHref}
            className="font-semibold text-custom-primary-100 hover:underline"
          >
            {t(authContentMap[type].linkText)}
          </Link>
        </div>
      )}
    </div>
  );
});
