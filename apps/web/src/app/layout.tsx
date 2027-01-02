import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/Providers";
import { SiteVisits } from "@/components/SiteVisits";
import { BOOT_WATCHDOG } from "@/lib/boot-watchdog";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hakuba Ski Map",
  description: "Bus and walking planner for Hakuba Valley ski resorts",
  openGraph: {
    title: "Hakuba Ski Map",
    description: "Bus and walking planner for Hakuba Valley ski resorts",
    type: "website",
  },
  // shared by link with friends, not listed: strangers would spend the free upstreams' budgets
  robots: { index: false, follow: false },
  // SPEC-web-app v1.16: the home-screen icon opens full screen on iOS
  // Request edge-to-edge map content when launched from the iPhone Home Screen.
  appleWebApp: {
    capable: true,
    title: "Hakuba",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const webMcpOriginTrialToken =
    process.env.NEXT_PUBLIC_WEBMCP_ORIGIN_TRIAL_TOKEN;
  return (
    // Browsers tag <html> before React hydrates (Chrome on iOS adds
    // __gcrremoteframetoken): ignore attribute differences on this element only.
    <html
      lang="en"
      className="h-full min-h-dvh antialiased"
      suppressHydrationWarning
    >
      <head>
        {webMcpOriginTrialToken && (
          <meta httpEquiv="origin-trial" content={webMcpOriginTrialToken} />
        )}
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: our own constant; it has to run when no chunk does
          dangerouslySetInnerHTML={{ __html: BOOT_WATCHDOG }}
        />
      </head>
      <body className="h-full min-h-dvh">
        <Providers>{children}</Providers>
        {/* only there does Vercel serve the script: a local or CI build has nothing to load */}
        {process.env.VERCEL_ENV === "production" && <SiteVisits />}
      </body>
    </html>
  );
}
