import type { MetadataRoute } from "next";

/** They fetch a link someone posted, to show its preview: LINE, Instagram, Threads, X and chats. */
const PREVIEWS = [
  "facebookexternalhit",
  "Facebot",
  "meta-externalfetcher",
  "Twitterbot",
  "Slackbot-LinkExpanding",
  "Discordbot",
  "TelegramBot",
  "WhatsApp",
  "LinkedInBot",
];

// SPEC-deploy: friends get the link directly; nothing here is for search engines.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: PREVIEWS, allow: "/", disallow: "/api/" },
      { userAgent: "*", disallow: "/" },
    ],
  };
}
