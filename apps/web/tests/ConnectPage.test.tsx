import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ConnectPage from "@/app/connect/page";

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, ok = true) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok, json: async () => body })),
  );
const intro = () => screen.getByText(/^Give your assistant access/);

it("gives no number until the registry answers, then the registry's", async () => {
  answer({ tools: [1, 2, 3].map((n) => ({ name: `t${n}`, description: "" })) });
  render(<ConnectPage />);
  expect(intro().textContent).not.toMatch(/\d/);
  expect(
    await screen.findByText(/access to 3 read-only tools/),
  ).toBeInTheDocument();
});

it.each([
  ["fails", {}, false],
  ["lists nothing", { tools: [] }, true],
])("never says 0 tools when the registry %s", async (_name, body, ok) => {
  answer(body, ok);
  render(<ConnectPage />);
  await screen.findByText(/Couldn.t load|could not/i);
  expect(intro().textContent).not.toMatch(/\d/);
});
