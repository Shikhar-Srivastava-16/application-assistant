import { describe, expect, it } from "vitest";
import { assertToolAllowed } from "./mcp.js";

describe("no-submit MCP policy", () => {
  it("allows ordinary form tools", () => {
    expect(() =>
      assertToolAllowed("playwright", "browser_type", { element: "Full name", text: "Jane" }),
    ).not.toThrow();
  });

  it("blocks submit-like tools", () => {
    expect(() => assertToolAllowed("playwright", "browser_submit_application", {})).toThrow(/blocked/);
  });

  it("blocks submit-like button targets", () => {
    expect(() =>
      assertToolAllowed("playwright", "browser_click", { element: "Submit application" }),
    ).toThrow(/Blocked/);
  });

  it("enforces allow and deny lists", () => {
    expect(() =>
      assertToolAllowed("playwright", "browser_evaluate", {}, { deny: ["browser_evaluate"] }),
    ).toThrow(/denied/);
    expect(() =>
      assertToolAllowed("playwright", "browser_click", {}, { allow: ["browser_navigate"] }),
    ).toThrow(/not allowlisted/);
  });
});
