import { describe, expect, it } from "vitest";
import { stationMarkerTextColor } from "./stationMarkerStyle";

describe("station value badge contrast", () => {
  it("uses dark text on bright meteorological scale colours", () => {
    expect(stationMarkerTextColor("#FFFF00")).toBe("#000000");
    expect(stationMarkerTextColor("#FFFFFF")).toBe("#000000");
  });

  it("uses white text on dark scale colours", () => {
    expect(stationMarkerTextColor("#123456")).toBe("#FFFFFF");
    expect(stationMarkerTextColor("#E53935")).toBe("#000000");
  });

  it("keeps a safe fallback for non-hex colour values", () => {
    expect(stationMarkerTextColor("var(--temperature) ")).toBe("#FFFFFF");
  });
});
