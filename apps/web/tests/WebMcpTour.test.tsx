import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WebMcpTour } from "@/components/WebMcpTour";
import { I18nProvider } from "@/lib/i18n";
import { emptyState, savedStore, setHotel } from "@/lib/saved-places";

beforeEach(() => {
  savedStore.update(() => emptyState());
  window.localStorage.clear();
});

describe("WebMcpTour", () => {
  it("walks through all 4 steps, switches between Gemini and ChatGPT, and copies prompts", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    savedStore.update((s) =>
      setHotel(s, {
        id: "osm:node/6312753047",
        name: "Hotel Hakuba",
        coord: { lat: 36.697108, lng: 137.8539256 },
        kind: "lodging",
      }),
    );

    render(
      <I18nProvider>
        <WebMcpTour
          support={{
            supported: true,
            api: "document.modelContext",
            supportsWaitForToolsUntil: true,
          }}
        />
      </I18nProvider>,
    );

    // Closed by default
    expect(screen.queryByText("Step 1 of 4")).toBeNull();

    // Open tour -> Step 1
    fireEvent.click(screen.getByRole("button", { name: /Guided tour/ }));
    expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();
    expect(screen.getByText(/WebMCP is already active/)).toBeInTheDocument();

    // Step 2 -> sees locally saved My hotel
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
    expect(
      screen.getByText("My hotel saved: Hotel Hakuba"),
    ).toBeInTheDocument();

    // Step 3 -> Gemini instructions by default, switchable to ChatGPT, copyable prompts
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 3 of 4")).toBeInTheDocument();
    expect(screen.getByText(/Click the Gemini icon/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ChatGPT extension" }));
    expect(
      screen.getByText(/Open the ChatGPT Chrome extension side panel/),
    ).toBeInTheDocument();

    const copyButtons = screen.getAllByRole("button", { name: "Copy prompt" });
    fireEvent.click(copyButtons[0]);
    expect(writeText).toHaveBeenCalledTimes(1);

    // Step 4 -> HUD preview + Open live map link
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 4 of 4")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open live map" })).toHaveAttribute(
      "href",
      "/",
    );
  });
});
