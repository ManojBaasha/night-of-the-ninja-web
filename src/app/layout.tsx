import type { Metadata, Viewport } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: { default: "Moonlit Table", template: "%s · Moonlit Table" },
  description: "A private social deduction table for friends.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f9f2e5" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
