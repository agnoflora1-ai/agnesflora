import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { MaintenanceBanner } from "@/components/MaintenanceBanner";
import { PwaRegistrar } from "@/components/PwaRegistrar";
import { PLATFORM_IDENTITY } from "@agnesflora/constants";
import { SITE_URL } from "@/lib/api";

const fontDisplay = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const fontSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const fontMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#0D3B2E",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  title: {
    default: `${PLATFORM_IDENTITY.name} — Digital Botanical Garden of ${PLATFORM_IDENTITY.institution}`,
    template: `%s | ${PLATFORM_IDENTITY.name}`,
  },
  description:
    "Explore the remarkable diversity of plants growing across the St. Agnes College (Autonomous), Mangaluru campus. Search scientific names, browse botanical categories, and scan campus QR plaques.",
  keywords: [
    "AgnesFlora",
    "St. Agnes College",
    "Mangaluru",
    "botanical garden",
    "digital herbarium",
    "campus flora",
    "Western Ghats plants",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: PLATFORM_IDENTITY.name,
    locale: "en_IN",
    title: `${PLATFORM_IDENTITY.name} — Digital Botanical Garden`,
    description:
      "Discover the living world around St. Agnes College (Autonomous), Mangaluru.",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: `${PLATFORM_IDENTITY.name} — Digital Botanical Garden`,
    description:
      "Explore approved campus flora, taxonomy, ecological insights, and QR plaques.",
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: PLATFORM_IDENTITY.name,
    url: SITE_URL,
    description: PLATFORM_IDENTITY.tagline,
    publisher: {
      "@type": "CollegeOrUniversity",
      name: PLATFORM_IDENTITY.institution,
      address: {
        "@type": "PostalAddress",
        addressLocality: "Mangaluru",
        addressRegion: "Karnataka",
        addressCountry: "IN",
      },
    },
  };

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontDisplay.variable} ${fontSans.variable} ${fontMono.variable}`}
    >
      <body className="min-h-screen overflow-x-hidden antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <Providers>
          <PwaRegistrar />
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-forest focus:px-4 focus:py-2 focus:text-ivory"
          >
            Skip to content
          </a>
          <div className="flex min-h-screen flex-col">
            <MaintenanceBanner />
            <Navbar />
            <main id="main-content" className="flex-1">
              {children}
            </main>
            <Footer />
          </div>
        </Providers>
      </body>
    </html>
  );
}
