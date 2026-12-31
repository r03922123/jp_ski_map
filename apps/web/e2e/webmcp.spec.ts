import { expect, test } from "@playwright/test";

type HarnessTool = {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  execute: (
    input: Record<string, unknown>,
    ctx?: { signal?: AbortSignal },
  ) => Promise<unknown> | unknown;
};

/**
 * Injects a spec-compliant Chrome `document.modelContext` harness before the page loads,
 * mimicking Gemini in Chrome / ChatGPT Site tools discovering and invoking WebMCP tools.
 */
async function installWebMcpHarness(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const tools = new Map<string, HarnessTool>();
    const modelContext = {
      ontoolactivated: null as null | ((e: Event) => void),
      ontoolcancel: null as null | ((e: Event) => void),
      registerTool(tool: HarnessTool, options?: { signal?: AbortSignal }) {
        tools.set(tool.name, tool);
        options?.signal?.addEventListener("abort", () => {
          tools.delete(tool.name);
        });
        return Promise.resolve();
      },
      unregisterTool(name: string) {
        tools.delete(name);
      },
      waitForToolsUntil(promise: Promise<unknown>) {
        return promise;
      },
      getTools() {
        return Promise.resolve([...tools.values()]);
      },
      async executeTool(name: string, args: Record<string, unknown> = {}) {
        const tool = tools.get(name);
        if (!tool) throw new Error(`Tool not registered: ${name}`);
        return await tool.execute(args, {
          signal: new AbortController().signal,
        });
      },
    };
    Object.defineProperty(document, "modelContext", {
      value: modelContext,
      configurable: true,
    });
  });
}

test("browser agent discovers WebMCP tools, plans a ski day, actuates the live map, and user can inspect & Undo", async ({
  page,
}) => {
  await installWebMcpHarness(page);

  // Seed My hotel locally in the browser before loading the map
  await page.addInitScript(() => {
    const saved = {
      version: 1,
      lists: [
        {
          id: "starred",
          name: "Starred",
          icon: "star",
          hidden: false,
          builtIn: true,
        },
        {
          id: "favorites",
          name: "Favorites",
          icon: "heart",
          hidden: false,
          builtIn: true,
        },
        {
          id: "want-to-go",
          name: "Want to go",
          icon: "flag",
          hidden: false,
          builtIn: true,
        },
      ],
      places: [
        {
          id: "osm:hotel-hakuba",
          name: "Hotel Hakuba",
          nameJa: "ホテル白馬",
          coord: { lat: 36.69736, lng: 137.85393 },
          kind: "lodging",
          lists: ["starred"],
          label: "hotel",
          savedAt: "2026-12-30T00:00:00.000Z",
        },
      ],
    };
    window.localStorage.setItem("hakuba:saved", JSON.stringify(saved));
  });

  await page.goto("/");

  // Zero visual clutter when idle: no Agent Activity HUD before any tool runs
  await expect(page.locator("[data-agent-hud]")).toHaveCount(0);

  // 1. Browser agent discovers all 8 WebMCP tools once MapShell hydrates
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const mc = (
          document as Document & {
            modelContext: { getTools: () => Promise<HarnessTool[]> };
          }
        ).modelContext;
        const list = await mc.getTools();
        return list.map((t) => t.name);
      }),
    )
    .toEqual([
      "get_map_context",
      "search_place",
      "get_snow_conditions",
      "rank_resorts",
      "get_next_buses",
      "get_walking_route",
      "control_map",
      "reset_map_view",
    ]);

  const discovered = await page.evaluate(async () => {
    const mc = (
      document as Document & {
        modelContext: { getTools: () => Promise<HarnessTool[]> };
      }
    ).modelContext;
    const list = await mc.getTools();
    return list.map((t) => ({
      name: t.name,
      hasInputSchema: Boolean(t.inputSchema),
      hasOutputSchema: Boolean(t.outputSchema),
      readOnlyHint: t.annotations?.readOnlyHint,
    }));
  });
  for (const t of discovered) {
    expect(t.hasInputSchema).toBe(true);
    expect(t.hasOutputSchema).toBe(true);
  }

  // 2. Agent reads local My hotel context (browser-only, zero server storage)
  const ctx = await page.evaluate(async () => {
    const mc = (
      document as Document & {
        modelContext: {
          executeTool: (
            name: string,
            args?: Record<string, unknown>,
          ) => Promise<Record<string, unknown>>;
        };
      }
    ).modelContext;
    return mc.executeTool("get_map_context", {});
  });
  expect(ctx.ok).toBe(true);
  expect((ctx.myHotel as { name: string }).name).toBe("Hotel Hakuba");

  // 3. Agent queries Hakuba shuttle options from My hotel at 08:00 JST
  const buses = await page.evaluate(async () => {
    const mc = (
      document as Document & {
        modelContext: {
          executeTool: (
            name: string,
            args?: Record<string, unknown>,
          ) => Promise<Record<string, unknown>>;
        };
      }
    ).modelContext;
    return mc.executeTool("get_next_buses", {
      at: "2027-01-20T08:00",
      resortId: "happo-one",
    });
  });
  expect(buses.ok).toBe(true);

  // 4. Agent actuates the live map (Google Maps Ask experience)
  const acted = await page.evaluate(async () => {
    const mc = (
      document as Document & {
        modelContext: {
          executeTool: (
            name: string,
            args?: Record<string, unknown>,
          ) => Promise<Record<string, unknown>>;
        };
      }
    ).modelContext;
    return mc.executeTool("control_map", {
      useMyHotel: true,
      mode: "bus",
      resortId: "happo-one",
      reason: "Showing earliest shuttle from Hotel Hakuba to Happo-One",
    });
  });
  expect(acted.ok).toBe(true);
  expect(acted.applied).toBe(true);

  // URL and live map state mirror the agent's action
  await expect(page).toHaveURL(/mode=bus/);
  await expect(page).toHaveURL(/resort=happo-one/);

  // 5. Interpretable Agent Activity HUD appears with step count and expandable Trace Drawer
  const pill = page.locator("[data-agent-pill]");
  await expect(pill).toBeVisible();
  await expect(pill).toContainText(
    "Showing earliest shuttle from Hotel Hakuba to Happo-One",
  );
  await expect(pill).toContainText("3 steps");

  await pill.click();
  const drawer = page.locator("[data-agent-trace-drawer]");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("control_map");
  await expect(drawer).toContainText("get_next_buses");
  await expect(drawer).toContainText("get_map_context");
  await expect(drawer).toContainText("Browser local only");
  await expect(drawer).toContainText("happo-one");

  // 6. One-tap Undo reverts the map cleanly
  await page.locator("[data-agent-undo]").click();
  await expect(page).not.toHaveURL(/resort=happo-one/);
});

test("/connect shows WebMCP Ready status, all 8 browser tools, and live tool studio on phone", async ({
  page,
}) => {
  await installWebMcpHarness(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/connect");

  const section = page.locator("[data-webmcp-section]");
  await expect(section).toBeVisible();
  await expect(page.locator("[data-webmcp-status]")).toContainText(
    "Ready · document.modelContext",
  );
  await expect(section).toContainText("Browser WebMCP tools (8)");

  // Walk through the 4-step Chrome WebMCP guided tour
  await section.locator("[data-webmcp-tour-toggle]").click();
  const tour = section.locator("[data-webmcp-tour-panel]");
  await expect(tour).toBeVisible();
  await expect(tour).toContainText("Step 1 of 4");
  await tour.getByRole("button", { name: "Next step" }).click();
  await expect(tour).toContainText("Step 2 of 4");
  await tour.getByRole("button", { name: "Next step" }).click();
  await expect(tour).toContainText("Step 3 of 4");
  await tour.getByRole("button", { name: "ChatGPT extension" }).click();
  await expect(tour).toContainText("ChatGPT Chrome extension side panel");
  await tour.getByRole("button", { name: "Next step" }).click();
  await expect(tour).toContainText("Step 4 of 4");
  await expect(
    tour.getByRole("link", { name: "Open live map" }),
  ).toHaveAttribute("href", "/");

  // Run the live deep-link builder preset with zero LLM cost
  await section.getByRole("button", { name: "Build Happo bus link" }).click();
  const output = page.locator("[data-webmcp-test-output]");
  await expect(output).toBeVisible();
  await expect(output).toContainText("happo-one");
  await expect(
    output.getByRole("link", { name: "Open on live map" }),
  ).toHaveAttribute(
    "href",
    /mode=bus.*resort=happo-one|resort=happo-one.*mode=bus/,
  );

  // No horizontal overflow on 390px phone viewport
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
