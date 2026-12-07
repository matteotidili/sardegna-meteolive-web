import { describe, expect, it } from "vitest";
import { HILLSHADE_PAINT, VECTOR_BASE_ATTR, VECTOR_BASEMAPS } from "./vectorBasemaps";

describe("public vector basemap configuration", () => {
  it("uses free OSM vector styles for the three operational map views", () => {
    expect(VECTOR_BASEMAPS).toEqual({
      dark: "https://tiles.openfreemap.org/styles/dark",
      light: "https://tiles.openfreemap.org/styles/positron",
      streets: "https://tiles.openfreemap.org/styles/liberty",
    });
  });

  it("keeps satellite imagery and the separate relief view on their existing raster sources", () => {
    expect(VECTOR_BASEMAPS.satellite).toBeUndefined();
    expect(VECTOR_BASEMAPS.relief).toBeUndefined();
  });

  it("includes map and elevation attribution and uses restrained terrain shading", () => {
    expect(VECTOR_BASE_ATTR).toContain("OpenStreetMap");
    expect(VECTOR_BASE_ATTR).toContain("Mapterhorn");
    expect(HILLSHADE_PAINT["hillshade-exaggeration"]).toBeLessThan(0.5);
    expect(HILLSHADE_PAINT["hillshade-illumination-direction"]).toBe(315);
  });
});
