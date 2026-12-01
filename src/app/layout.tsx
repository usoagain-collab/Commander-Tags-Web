import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { Fraunces, Inter } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";
import { LookSync } from "@/components/look-sync";
import { HEAD_SCRIPT } from "@/lib/look/look";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap" });
// Design refresh (option E, Nov 20, 2026): Fraunces for titles, Inter for text, the system monospace for small data labels
// (globals.css). JetBrains Mono broke the Vercel build: next/font could not read the file address Google sent its servers.

export const metadata: Metadata = {
  title: "Deck Genome",
  description: "Build Commander decks by what cards do. Role targets, tag-driven suggestions and a goldfish table.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // No database read here (refactor M2, Dec 1, 2026), so pages without their own user data are built once and served
  // from the edge. The head script sets the theme and the signed-in look from cookies before the first paint
  // (src/lib/look/look.ts), which is why <html> may differ from the server's and skips the hydration check.
  return (
    <html lang="en" data-theme="dark" className={`${inter.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body className="antialiased min-h-screen flex flex-col">
        <LookSync />
        <SiteHeader />
        <div className="flex-1">{children}</div>
        <footer className="space-y-1.5 px-6 py-4 text-xs leading-relaxed opacity-70">
          <p>
            Deck Genome is unofficial Fan Content permitted under the{" "}
            <a className="underline" href="https://company.wizards.com/en/legal/fancontentpolicy" target="_blank" rel="noopener noreferrer">
              Fan Content Policy
            </a>
            . Not approved or endorsed by Wizards of the Coast. Portions of the materials used are property of Wizards of the Coast.
            ©Wizards of the Coast LLC.
          </p>
          <p>
            Magic: The Gathering, its logos, mana symbols, set symbols, card names, card text, card images and card artwork are trademarks
            and copyrights of Wizards of the Coast LLC, a subsidiary of Hasbro, Inc., in the United States and other countries, and of the
            individual artists. All rights reserved. Deck Genome is not produced by, affiliated with, sponsored by or endorsed by Wizards of
            the Coast, Hasbro, Scryfall or MTGJSON.
          </p>
          <p>
            Card data, images and tags courtesy of{" "}
            <a className="underline" href="https://scryfall.com" target="_blank" rel="noopener noreferrer">
              Scryfall
            </a>
            ; preconstructed deck lists and Card Kingdom, Mana Pool and Cardmarket prices from{" "}
            <a className="underline" href="https://mtgjson.com" target="_blank" rel="noopener noreferrer">
              MTGJSON
            </a>
            . Prices, legality and bracket estimates are for information only and come with no guarantee of accuracy. Deck Genome is free and
            provided as is; see the{" "}
            <Link className="underline" href="/guide">
              Guide
            </Link>
            ,{" "}
            <Link className="underline" href="/terms">
              Terms
            </Link>{" "}
            and{" "}
            <Link className="underline" href="/privacy">
              Privacy
            </Link>{" "}
            pages.
          </p>
        </footer>
        {/* Vercel Web Analytics: counts page visits, no cookies. It only sends data from the deployed site, never from local dev. */}
        <Analytics />
      </body>
    </html>
  );
}
