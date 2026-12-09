import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";
import "@blueprintjs/icons/lib/css/blueprint-icons.css";
import "@blueprintjs/core/lib/css/blueprint.css";
import "@blueprintjs/select/lib/css/blueprint-select.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "BHARAT-SHIELD v5.1 | Spatial Counter-UAS C2",
  description:
    "Full-bleed spatial Counter-UAS defense interface with C++20 Wasm physics, EKF/SIR/MCTS/CPTC prediction, MIL-STD-2525D symbology, and Gemini/NIM tactical AI.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-bp-color-scheme="dark"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${notoDevanagari.variable} bp6-dark h-full antialiased`}
    >
      <body
        suppressHydrationWarning
        className="bp6-dark min-h-full h-full overflow-hidden"
      >
        {children}
      </body>
    </html>
  );
}
