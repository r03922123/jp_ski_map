import type { MetadataRoute } from "next";

// SPEC-web-app v1.16: Add to Home Screen opens the app in its own window, without browser
// bars. No service worker: offline mode is still "Ask first".
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hakuba Ski Map",
    short_name: "Hakuba",
    description: "Bus and walk to Hakuba Valley ski resorts from your hotel",
    start_url: "/",
    display: "standalone",
    background_color: "#2c3e6b", // navy (it was the title screen's, removed in web-app v1.30)
    icons: [
      ...[192, 512].map((n) => ({
        src: `/icons/icon-${n}.png`,
        sizes: `${n}x${n}`,
        type: "image/png",
      })),
      // the same picture at 80% on its own navy, so Android can mask it to any shape
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
