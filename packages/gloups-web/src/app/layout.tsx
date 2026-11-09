import type { Metadata, Viewport } from "next";
import { DM_Sans, Source_Serif_4 } from "next/font/google";
import type { ReactNode } from "react";

import { Providers } from "./providers";

import "./globals.css";

const sans = DM_Sans({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-dm-sans",
});

const serif = Source_Serif_4({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-source-serif",
});

export const metadata: Metadata = {
  description: "Your Gloups account.",
  robots: { follow: false, index: false },
  title: { default: "Gloups", template: "%s · Gloups" },
};

export const viewport: Viewport = { initialScale: 1, width: "device-width" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`}>
      <body>
        <Providers>
          <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
            {children}
          </main>
        </Providers>
      </body>
    </html>
  );
}
