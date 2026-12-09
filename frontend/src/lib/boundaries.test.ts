import { describe, expect, it } from "vitest";
import { TERRITORY_GROUPS, filterCompetenceTerritories } from "./boundaries";

const fc: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [...TERRITORY_GROUPS.flatMap(g => [...g.codes]), "A192"].map(code => ({
    type: "Feature", properties: { com_catasto_code: code },
    geometry: { type: "Polygon", coordinates: [[[8, 39], [9, 39], [9, 40], [8, 39]]] },
  })),
};

describe("Territori di competenza", () => {
  it("does not show any territory when disabled", () => {
    expect(filterCompetenceTerritories(fc, []).features).toHaveLength(0);
  });
  it("selects only the 12 members of the Sulcis union", () => {
    const selected = filterCompetenceTerritories(fc, ["sulcis"]);
    expect(selected.features).toHaveLength(12);
    expect(selected.features.map(f => f.properties?.com_catasto_code)).toContain("G922");
    expect(selected.features.map(f => f.properties?.com_catasto_code)).not.toContain("B675");
  });
  it("selects exactly 15 distinct municipalities with all groups enabled", () => {
    const selected = filterCompetenceTerritories(fc, TERRITORY_GROUPS.map(g => g.id));
    expect(selected.features).toHaveLength(15);
    expect(new Set(selected.features.map(f => f.properties?.com_catasto_code)).size).toBe(15);
  });
});
