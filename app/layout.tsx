import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./state.css";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
  ),
  title: "Dev — Software, Web & AI Developer",
  description:
    "Dev is a software developer building web apps, AI products and Telegram bots. Upload a photo in the Binary Lab and turn it into a 0/1 portrait. Always dream beyond your means.",
  keywords: [
    "Dev",
    "software developer",
    "web developer",
    "AI developer",
    "Telegram bots",
    "portfolio",
  ],
  openGraph: {
    title: "Dev — Software, Web & AI Developer",
    description:
      "I build web & apps that dream bigger. AI products, Telegram bots and smooth web experiences.",
    type: "website",
    images: [
      {
        url: "/og.png",
        width: 1200,
        height: 630,
        alt: "Dev — Software, Web & AI Developer",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Dev — Software, Web & AI Developer",
    description:
      "I build web & apps that dream bigger. AI products, Telegram bots and smooth web experiences.",
    images: ["/og.png"],
  },
  manifest: "/manifest.webmanifest",
  applicationName: "DEV Ecosystem",
  appleWebApp: {
    capable: true,
    title: "DEV Ecosystem",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-180.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fff7ea" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0a10" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var v=localStorage.getItem("dev-vibe");if(v==="night"||v==="neon"){document.documentElement.dataset.vibe=v}}catch(e){}})();`,
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@400..800&family=Space+Grotesk:wght@300..700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
