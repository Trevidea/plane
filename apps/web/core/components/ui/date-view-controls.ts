const action =
  "flex h-7 items-center justify-center rounded-md border border-custom-border-400 bg-custom-background-90 transition-colors hover:bg-custom-background-80";

export const dateViewControls = {
  group: "flex h-7 items-center gap-0.5 rounded-lg bg-custom-background-80 p-0.5",
  option:
    "h-full rounded-md px-2 text-sm font-medium hover:bg-custom-background-90 aria-pressed:bg-custom-background-100 aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-custom-border-200",
  today: `${action} px-2.5 text-sm font-medium`,
  fullScreen: `${action} w-7 text-custom-text-200 hover:text-custom-text-100`,
};
