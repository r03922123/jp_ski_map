import Link from "next/link";

export default function ConnectorPrivacy() {
  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 text-slate-900">
      <article className="mx-auto max-w-2xl space-y-4 px-5 py-10 leading-relaxed">
        <Link className="font-semibold text-primary" href="/connect">
          Hakuba Ski Map · Connector guide
        </Link>
        <h1 className="text-3xl font-bold">Connector privacy policy</h1>
        <p>
          Published by jie-hong-lin · December 19, 2026 · Updated January 2,
          2027
        </p>
        <p>
          This policy covers the public Hakuba Ski Map connector. It works
          without a Hakuba account. Your chat provider controls your
          conversation history and which tool requests it sends.
        </p>
        <h2 className="pt-3 text-xl font-semibold">
          What a tool request contains
        </h2>
        <p>
          We receive tool arguments such as search text, place names, addresses,
          Google Maps links, coordinates, travel times, resort preferences and
          stop or line IDs. We use these to find places, calculate walks,
          compare resorts and return shuttle and snow information. Results can
          include coordinates and routes that reveal where you plan to stay.
        </p>
        <p>
          We send the results to the requesting chat service. Use a public
          landmark instead of your accommodation if you prefer. Avoid sending
          private links, passwords or personal details.
        </p>
        <h2 className="pt-3 text-xl font-semibold">Who processes the data</h2>
        <p>
          Vercel hosts the connector and trip API. Place searches may send
          queries to Cloudflare Workers AI for matching, Photon for geocoding or
          Japan’s Geospatial Information Authority for address lookup. Google
          may receive shortened Maps links for expansion. Weathernews,
          Open-Meteo and hakubavalley.com supply snow and weather for the
          resorts and receive no user data. Walking routes use our routing
          engine.
        </p>
        <h2 className="pt-3 text-xl font-semibold">Storage and retention</h2>
        <p>
          The connector does not maintain personal trip histories. Search
          suggestions can be reused for five minutes and geocoding results for
          24 hours. In-memory entries can remain until eviction or server
          restart. To limit traffic, each connector instance keeps up to 4,096
          client IP entries until replaced or restarted. The address may belong
          to your chat provider.
        </p>
        <p>
          Hosting and search providers can process network information, request
          URLs and diagnostics, including search inputs. Their own retention
          policies apply. Your chat provider may keep the tool results with your
          chat.
        </p>
        <h2 className="pt-3 text-xl font-semibold">Visits to the map site</h2>
        <p>
          The map site counts visits with Vercel Web Analytics, which sets no
          cookies. Each page view carries the page, the site you came from, your
          country, region and city, and your device and browser type. Your
          start, destination and searches are removed from the address first.
        </p>
        <h2 className="pt-3 text-xl font-semibold">Questions and requests</h2>
        <p>
          For privacy, access or deletion requests, contact jie-hong-lin at
          csam020410@gmail.com. Include the approximate request time and tool
          name. Omit private trip details. Contact your chat provider to manage
          your chat history.
        </p>
        <a
          className="inline-block rounded-xl bg-primary px-4 py-3 font-semibold text-white"
          href="mailto:csam020410@gmail.com"
        >
          Email support
        </a>
      </article>
    </main>
  );
}
