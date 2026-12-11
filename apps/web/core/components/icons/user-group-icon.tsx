import type { SVGProps } from "react";

export const UserGroupIcon = (props: SVGProps<SVGSVGElement>) => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <circle cx="6" cy="4" r="2" />
    <circle cx="18" cy="4" r="2" />
    <circle cx="12" cy="11" r="3" />
    <path d="M2 13v-1a2 2 0 0 1 2-2h1m17 3v-1a2 2 0 0 0-2-2h-1M7 21v-1a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1" />
  </svg>
);
