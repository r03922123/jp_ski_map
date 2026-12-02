import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AvatarScanButton } from "@/components/AvatarScanButton";
import * as api from "@/lib/api";
import { riderStore, setRiderAvatar } from "@/lib/game/rider";

beforeEach(() => {
  localStorage.clear();
  setRiderAvatar(undefined);
  vi.restoreAllMocks();
});

describe("AvatarScanButton", () => {
  it("opens dialog with privacy notice, uploads photo, and saves avatar", async () => {
    const valid = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4";
    const spy = vi.spyOn(api, "generateAvatar").mockResolvedValue(valid);
    const resizePhoto = vi.fn(async (file: File) => file);

    render(<AvatarScanButton resizePhoto={resizePhoto} />);
    fireEvent.click(screen.getByRole("button", { name: "Rider avatar" }));

    expect(
      screen.getByText(/sent to Gemini to generate a pixel-art avatar/i),
    ).toBeInTheDocument();

    const input = screen.getByLabelText("Upload selfie");
    const file = new File([new Uint8Array([1, 2, 3])], "me.jpg", {
      type: "image/jpeg",
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(riderStore.getSnapshot().avatarDataUrl).toBe(valid);
    });
    expect(resizePhoto).toHaveBeenCalledWith(file);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("shows rate limit error when API returns 429", async () => {
    vi.spyOn(api, "generateAvatar").mockRejectedValue(
      new api.ApiError("rate_limited", 429),
    );
    const resizePhoto = vi.fn(async (file: File) => file);

    render(<AvatarScanButton resizePhoto={resizePhoto} />);
    fireEvent.click(screen.getByRole("button", { name: "Rider avatar" }));

    const input = screen.getByLabelText("Upload selfie");
    const file = new File([new Uint8Array([1, 2, 3])], "me.jpg", {
      type: "image/jpeg",
    });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/too many scans/i);
    });
  });

  it("resets custom avatar back to default", () => {
    const valid = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4";
    setRiderAvatar(valid);

    render(<AvatarScanButton />);
    fireEvent.click(screen.getByRole("button", { name: "Rider avatar" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));

    expect(riderStore.getSnapshot().avatarDataUrl).toBeUndefined();
  });
});
