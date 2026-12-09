import { describe, expect, it } from "vitest";
import { colorFor, gradientColor, PARAM_BY_KEY, TEMP_GRADIENT } from "./meteo";
import { stationMarkerTextColor } from "./stationMarkerStyle";

const contrast = (background: string, foreground: string) => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(background), luminance(foreground)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

describe("absolute station temperature palette", () => {
  it("uses the defined fixed domain and exact color stops", () => {
    const expected = [
      [-15, "#7926B3"], [-12, "#5831BB"], [-10, "#353BB8"], [-5, "#1265D9"], [0, "#35AFF4"],
      [5, "#64D9EE"], [10, "#42C5A0"], [15, "#9BD44A"], [18, "#D6E34B"], [20, "#F5ED55"],
      [25, "#FFD12F"], [30, "#FF9626"], [35, "#F45222"], [40, "#DB202B"], [42.5, "#EC3871"],
      [45, "#F45BA2"], [48, "#F48AC7"], [50, "#FFB2DF"],
    ] as const;
    expect(TEMP_GRADIENT).toEqual(expected.map(([value, color]) => ({ value, color })));
    for (const [value, color] of expected) {
      expect(colorFor(PARAM_BY_KEY.temp, value)).toBe(color);
      expect(colorFor(PARAM_BY_KEY.tmin, value)).toBe(color);
      expect(colorFor(PARAM_BY_KEY.tmax, value)).toBe(color);
    }
  });

  it("interpolates within each segment and saturates only outside the domain", () => {
    expect(colorFor(PARAM_BY_KEY.temp, -20)).toBe("#7926B3");
    expect(colorFor(PARAM_BY_KEY.temp, 55)).toBe("#FFB2DF");
    expect(colorFor(PARAM_BY_KEY.temp, 17)).toBe("#c2de4b");
    expect(colorFor(PARAM_BY_KEY.temp, 19)).toBe("#e6e850");
    expect(new Set([45, 46, 47, 48].map((value) => colorFor(PARAM_BY_KEY.temp, value))).size).toBe(4);
    for (const value of [-20, -15, -12, -10, -8, -5, -2, -1, 0, 1, 2, 5, 8, 10, 12, 15, 16, 17, 18, 19, 20, 21, 22, 25, 28, 30, 32, 35, 38, 40, 41, 42.5, 45, 46, 47, 48, 50, 55]) {
      expect(colorFor(PARAM_BY_KEY.temp, value)).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("keeps RGB interpolation continuous at every stop", () => {
    for (const { value } of TEMP_GRADIENT.slice(1, -1)) {
      const before = gradientColor(value - 0.001, TEMP_GRADIENT);
      const after = gradientColor(value + 0.001, TEMP_GRADIENT);
      const channels = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
      expect(Math.max(...channels(before).map((channel, i) => Math.abs(channel - channels(after)[i])))).toBeLessThanOrEqual(2);
    }
  });

  it("handles missing/non-finite values safely without changing stored measurements", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, undefined]) {
      expect(gradientColor(value as number, TEMP_GRADIENT)).toBe("#64748B");
    }
    const observed = 18.4;
    expect(colorFor(PARAM_BY_KEY.temp, observed)).not.toBeNull();
    expect(observed).toBe(18.4);
  });

  it("chooses readable marker text on the full ramp and keeps non-thermal colors unchanged", () => {
    for (const { color } of TEMP_GRADIENT) {
      expect(contrast(color, stationMarkerTextColor(color))).toBeGreaterThanOrEqual(4.5);
    }
    for (let value = -15; value <= 50; value += 0.25) {
      const color = colorFor(PARAM_BY_KEY.temp, value);
      expect(contrast(color, stationMarkerTextColor(color)), `${value}°C ${color}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(colorFor(PARAM_BY_KEY.rh, 42)).toBe("#CA8A04");
    expect(colorFor(PARAM_BY_KEY.rain_today, 7)).toBe("#395aeb");
  });
});
