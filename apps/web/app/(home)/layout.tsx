import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Sign in - Kanavio",
  robots: {
    index: true,
    follow: false,
  },
};

export const viewport: Viewport = {
  minimumScale: 1,
  initialScale: 1,
  width: "device-width",
  viewportFit: "cover",
};

export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
