import type { Metadata, Viewport } from "next";
// next/font self-hosts the font files at build time (no runtime requests to Google).
import { Geist, Geist_Mono } from "next/font/google";
import Providers from "@/components/Providers";
import SiteFooter from "@/components/site/SiteFooter";
import SiteNav from "@/components/site/SiteNav";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Leash: spending rules for AI agents", template: "%s · Leash" },
  description: "Copy-trading bots and AI agents can spend from your wallet only within rules that Solana itself enforces.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#050507" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-night text-fg">
        <Providers>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-fg focus:px-4 focus:py-2 focus:text-night">
            Skip to content
          </a>
          <SiteNav />
          <div id="main">{children}</div>
          <SiteFooter />
        </Providers>
      </body>
    </html>
  );
}
