import { afterEach, describe, expect, it, vi } from "vitest";
import { getMarinePoint, marineFeatureInfoUrl, marineImageUrl, type MarineCatalog } from "./marine";

const catalog: MarineCatalog = {
  model: "ww3", run_time: "2026-12-17T00:00:00Z", frames: ["2026-12-17T12:00:00Z"],
  bounds: [[39, 8], [42, 10]], availableForcings: [], attribution: "", sourceUrl: "",
};
const image = marineImageUrl(catalog, "hs", catalog.frames[0], 1000);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("interrogazione numerica marina", () => {
  it("mantiene corsa, scadenza, campo e proiezione della mappa", () => {
    const url = new URL(marineFeatureInfoUrl(image, 40.5, 9)!);
    expect(url.searchParams.get("request")).toBe("GetFeatureInfo");
    expect(url.searchParams.get("query_layers")).toBe("meteohub:ww3_hs-hs");
    expect(url.searchParams.get("time")).toBe(catalog.frames[0]);
    expect(url.searchParams.get("run")).toBe(catalog.run_time);
    expect(url.searchParams.get("srs")).toBe("EPSG:3857");
    expect(Number(url.searchParams.get("x"))).toBeGreaterThan(0);
    expect(Number(url.searchParams.get("y"))).toBeGreaterThan(0);
    expect(marineFeatureInfoUrl(image, 0, 0)).toBeNull();
  });
  it("distingue zero, assenza di dato e risposta non valida", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [{ properties: { GRAY_INDEX: 0 } }] }))
      .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [] }))
      .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [{ properties: { GRAY_INDEX: "bad" } }] }));
    vi.stubGlobal("fetch", fetch);
    expect(await getMarinePoint(image, 40.5, 9)).toBe(0);
    expect(await getMarinePoint(image, 40.5, 9)).toBeNull();
    await expect(getMarinePoint(image, 40.5, 9)).rejects.toThrow();
  });
});
