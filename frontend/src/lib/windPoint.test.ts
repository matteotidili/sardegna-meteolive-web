import { describe, expect, it } from "vitest";
import { windPoint } from "./windPoint";
import type { LiveWind } from "./liveWind";
import type { WindField } from "./windFlow";

const field = (step: number, values: number[]): WindField => ({
  grid: { west: 8, east: 8 + step, north: 40 + step, south: 40, step_degrees: step,
    width: 2, height: 2, encoding: "open-meteo-current", missing: -32768 },
  vec: Float32Array.from(values),
});

describe("interrogazione del vento modellistico", () => {
  it("usa la cella della griglia e la validità della fonte effettiva", () => {
    const data: LiveWind = { field: { ...field(1, [1, 0, 0, -2, 0, 0, 3, 4]),
      fine: field(0.1, [0, -1, -2, 0, 0, 0, 3, 4]) }, time: "fine", outerTime: "outer", fineTime: "fine", outerIsFine: false, points: 8 };
    expect(windPoint(data, 40, 8.1)).toMatchObject({ time: "fine", model: "ICON-2I", value: { value: 18 } });
    expect(windPoint(data, 41, 9)).toMatchObject({ time: "outer", model: "Open-Meteo · best match", value: { value: 7.2, direction_deg: 0 } });
    expect(windPoint(data, 42, 9)).toBeNull();
  });
  it("distingue calma e dati mancanti", () => {
    const data: LiveWind = { field: field(1, [0, 0, NaN, NaN, 0, 0, 0, 0]), time: "", outerTime: "", outerIsFine: true, points: 3 };
    expect(windPoint(data, 41, 8)?.value).toMatchObject({ value: 0, direction_deg: null });
    expect(windPoint(data, 41, 9)).toBeNull();
  });
});
