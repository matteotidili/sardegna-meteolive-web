import { describe, expect, it } from "vitest";
import { isCacheablePwaAsset } from "./pwa";

describe("PWA cache boundary", () => {
  const scope = "https://example.test/sardegna-meteolive-web/";
  it("allows local shell assets below the GitHub Pages path", () => {
    expect(isCacheablePwaAsset(`${scope}assets/index-abc.js`, scope)).toBe(true);
    expect(isCacheablePwaAsset(`${scope}manifest.webmanifest`, scope)).toBe(true);
  });
  it("never caches APIs, meteorological products, or third-party resources", () => {
    expect(isCacheablePwaAsset(`${scope}api/stations`, scope)).toBe(false);
    expect(isCacheablePwaAsset(`${scope}data/thermal/latest.bin`, scope)).toBe(false);
    expect(isCacheablePwaAsset("https://tiles.example.test/1/2/3.png", scope)).toBe(false);
  });
});
