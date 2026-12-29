import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Outfit, Playfair_Display } from "next/font/google";
import { readAppEnv } from "@/lib/env/app";
import { pageRobots } from "@/lib/seo/indexing";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit" });
const display = Playfair_Display({ subsets: ["latin"], variable: "--font-display" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

function metadataBase(): URL {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (host) return new URL(`https://${host.replace(/^https?:\/\//, "")}`);
  return new URL("http://localhost:3000");
}

export const metadata: Metadata = {
  metadataBase: metadataBase(),
  title: "SchoolLedger GH",
  description: "School fee management for Ghanaian schools.",
  applicationName: "SchoolLedger GH",
  robots: pageRobots,
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "SchoolLedger", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icon.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    title: "SchoolLedger GH",
    description: "School fees made simple for Ghanaian schools.",
    type: "website",
    images: [
      {
        url: "/opengraph-image.png",
        width: 1200,
        height: 630,
        alt: "SchoolLedger GH: school fees made simple for Ghanaian schools",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SchoolLedger GH",
    description: "School fees made simple for Ghanaian schools.",
    images: ["/opengraph-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#10402b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const appEnv = readAppEnv();
  return (
    <html lang="en">
      <body className={`${outfit.variable} ${display.variable} ${mono.variable} antialiased`}>
        {appEnv === "staging" ? (
          <p role="status" className="bg-gold-100 px-4 py-2 text-center text-sm font-semibold text-ink-900">
            Staging. This is not the production database.
          </p>
        ) : null}
        {children}
      </body>
    </html>
  );
}
