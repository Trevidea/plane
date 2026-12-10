import { SHOW_PLANE_PROMOTIONS } from "@/constants/kanavio-visibility";
export type TRenderSettingsLink = (workspaceSlug: string, settingKey: string) => boolean;
export const shouldRenderSettingLink: TRenderSettingsLink = (workspaceSlug, settingKey) =>
  SHOW_PLANE_PROMOTIONS || settingKey !== "billing-and-plans";
