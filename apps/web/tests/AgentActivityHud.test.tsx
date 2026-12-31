import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentActivityHud } from "@/components/AgentActivityHud";
import { I18nProvider } from "@/lib/i18n";
import { agentTraceStore } from "@/lib/webmcp/trace";

beforeEach(() => {
  agentTraceStore.clear();
  window.localStorage.clear();
});

describe("AgentActivityHud", () => {
  it("renders nothing when no agent tool has run (zero footprint)", () => {
    const { container } = render(
      <I18nProvider>
        <AgentActivityHud />
      </I18nProvider>,
    );
    expect(container.firstChild).toBeNull();
  });

  it("shows live pill, expandable trace drawer with provenance & map diffs, and one-tap Undo", () => {
    const restoreSpy = vi.fn();
    render(
      <I18nProvider>
        <AgentActivityHud />
      </I18nProvider>,
    );

    act(() => {
      const id = agentTraceStore.beginCall("control_map", "Show on map", {
        mode: "bus",
        resortId: "happo-one",
      });
      agentTraceStore.finishCall(id, {
        status: "done",
        summary: "Showing earliest shuttle to Happo-One",
        outputPreview: '{"ok": true}',
        provenance: [
          {
            kind: "published",
            label: "Published timetable",
            detail: "2027-01-20T08:00",
          },
        ],
        mapDiff: [{ field: "Resort", before: "None", after: "happo-one" }],
        shareUrl: "http://localhost:3000/?mode=bus&resort=happo-one",
      });
      agentTraceStore.pushUndo(
        "Showing earliest shuttle to Happo-One",
        restoreSpy,
      );
    });

    // Pill is visible with step count and Undo button
    const pill = screen.getByRole("button", {
      name: /Showing earliest shuttle to Happo-One/,
    });
    expect(pill).toBeInTheDocument();
    expect(screen.getByText("1 step")).toBeInTheDocument();

    // Expand drawer and inspect provenance + diff + JSON toggle
    fireEvent.click(pill);
    expect(screen.getByText("Agent activity")).toBeInTheDocument();
    expect(screen.getByText("Published timetable")).toBeInTheDocument();
    expect(screen.getByText("happo-one")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspect JSON" }));
    expect(screen.getByText('{"ok": true}')).toBeInTheDocument();

    // Click Undo in pill/drawer and verify restore callback fires
    const undoButtons = screen.getAllByRole("button", { name: "Undo" });
    fireEvent.click(undoButtons[0]);
    expect(restoreSpy).toHaveBeenCalledTimes(1);

    // Clear trace hides HUD completely again
    fireEvent.click(screen.getByRole("button", { name: "Clear agent trace" }));
    expect(screen.queryByText("Agent activity")).toBeNull();
  });
});
