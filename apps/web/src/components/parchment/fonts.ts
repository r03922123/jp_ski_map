import localFont from "next/font/local";

/** Titles only: never a number, a time or a source. */
export const display = localFont({
  src: "./fonts/im-fell-english-sc.woff2",
  weight: "400",
  variable: "--font-parchment-display",
  fallback: ["Hiragino Mincho ProN", "Noto Serif JP", "serif"],
});

/** Everything that has to be read. */
export const text = localFont({
  src: [
    { path: "./fonts/crimson-pro-400.woff2", weight: "400" },
    { path: "./fonts/crimson-pro-700.woff2", weight: "700" },
  ],
  variable: "--font-parchment-text",
  fallback: ["Hiragino Mincho ProN", "Noto Serif JP", "Georgia", "serif"],
});
