import type { Metadata, Viewport } from "next";
// next/font downloads these fonts ONCE at build time and serves them from this app,
// so visitors' browsers never contact Google.
import { Bricolage_Grotesque, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Providers from "@/components/Providers";
import "./globals.css";

// Headings and the wordmark.
const display = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"], weight: ["500", "700", "800"] });
// Body text and buttons.
const sans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
// Amounts and addresses (all digits the same width, so numbers don't jump).
const mono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Leash: spending rules for AI agents, enforced by Solana",
  description: "AI agents and trading bots can spend from your wallet only within rules that Solana itself enforces.",
};

// Fit phone screens; color the phone's browser bar like the page.
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#121110" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full bg-ink text-bone">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
