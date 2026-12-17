import type { LiveWind } from "./liveWind";
import type { PointValue } from "./types";
import type { WindField } from "./windFlow";

function nearest(field: WindField, lat: number, lon: number): [number, number] | null {
  const g = field.grid;
  if (![lat, lon].every(Number.isFinite) || lon < g.west || lon > g.east || lat < g.south || lat > g.north) return null;
  const x = Math.round((lon - g.west) / g.step_degrees), y = Math.round((g.north - lat) / g.step_degrees);
  if (x < 0 || x >= g.width || y < 0 || y >= g.height) return null;
  const i = (y * g.width + x) * 2, u = field.vec[i], v = field.vec[i + 1];
  return Number.isFinite(u) && Number.isFinite(v) ? [u, v] : null;
}

/** Sample the published wind grid without using the animated streamlines. */
export function windPoint(data: LiveWind, lat: number, lon: number): { time: string; value: PointValue; model: string } | null {
  const fine = data.field.fine && nearest(data.field.fine, lat, lon);
  const vector = fine || nearest(data.field, lat, lon);
  if (!vector) return null;
  const isFine = !!fine || data.outerIsFine, [u, v] = vector;
  const step = (fine ? data.field.fine! : data.field).grid.step_degrees;
  const speed = Math.hypot(u, v), direction = speed > 1e-8 ? (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360 : null;
  return { time: (fine ? data.fineTime : data.outerTime) ?? "", model: isFine ? "ICON-2I" : "Open-Meteo · best match",
    value: { key: "wind10", label: "Vento a 10 m", unit: "km/h", value: speed * 3.6, direction_deg: direction,
      method: `Cella della griglia campionata a ${step.toLocaleString("it-IT")}° via Open-Meteo.` } };
}
