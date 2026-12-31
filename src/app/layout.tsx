import type { Metadata, Viewport } from "next";
import { Geist_Mono, Hanken_Grotesk, Quicksand } from "next/font/google";
import "./globals.css";

// Resonant Glass, two voices (same fonts and variable names as the Resonact app).
// Hanken Grotesk: body and UI. Quicksand: the display voice.
const hankenGrotesk = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-hanken",
  display: "swap",
});

const quicksand = Quicksand({
  subsets: ["latin"],
  variable: "--font-quicksand",
  display: "swap",
});

// Geist Mono: part numbers and years only, so it is not preloaded.
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "Tool Browser · Resonact", template: "%s · Resonact" },
  description: "Type any tool. See its parts, what they are made of, and how each one got here.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fcfbf6",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${hankenGrotesk.variable} ${quicksand.variable} ${geistMono.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
