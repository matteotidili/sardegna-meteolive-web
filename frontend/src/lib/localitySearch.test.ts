import { describe, expect, it } from "vitest";
import { distanceKm, normalizePlaceName, searchPlaces, type Municipality } from "./localitySearch";
import type { Station } from "./types";
import municipalities from "@/data/sardegna-comuni.json";

const towns: Municipality[] = [
  { name: "Bitti", province: "NU", lat: 40.48, lon: 9.38, code: "091008" },
  { name: "Sant’Antioco", province: "SU", lat: 39.07, lon: 8.45, code: "111071" },
];
const station = {
  id: "local:bitti", name: "Bitti", network: "ecowitt", lat: 40.48, lon: 9.38,
} as Station;

describe("simple-mode locality search", () => {
  it("includes the 377 Sardinian municipalities in the local index", () => {
    expect(municipalities).toHaveLength(377);
    expect(new Set(municipalities.map((town) => town.code)).size).toBe(377);
  });
  it("normalizes accents and apostrophes", () => {
    expect(normalizePlaceName("Sant’Antioco")).toBe("sant antioco");
  });
  it("searches municipalities without requiring an integrated station and tolerates a typo", () => {
    expect(searchPlaces("Bittx", towns, []).map((p) => p.name)).toContain("Bitti");
  });
  it("keeps independent station results alongside the municipality", () => {
    const results = searchPlaces("Bitti", towns, [station]);
    expect(results.some((p) => p.kind === "comune")).toBe(true);
    expect(results.some((p) => p.kind === "centralina" && p.stationId === station.id)).toBe(true);
  });
  it("calculates nearby-station distances in kilometres", () => {
    expect(distanceKm(40, 9, 40, 9)).toBe(0);
    expect(distanceKm(40, 9, 40, 10)).toBeGreaterThan(80);
  });
});
