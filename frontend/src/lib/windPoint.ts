import type { LiveWind } from "./liveWind";
import type { PointValue, WindGrid } from "./types";
import type { WindField } from "./windFlow";

function inGrid(g: WindGrid, lat: number, lon: number): boolean {
  return [lat, lon].every(Number.isFinite) && lon >= g.west && lon <= g.east && lat >= g.south && lat <= g.north;
}

function nearest(field: WindField, lat: number, lon: number): [number, number] | null {
  const g = field.grid;
  if (!inGrid(g, lat, lon)) return null;
  const x = Math.round((lon - g.west) / g.step_degrees), y = Math.round((g.north - lat) / g.step_degrees);
  if (x < 0 || x >= g.width || y < 0 || y >= g.height) return null;
  const i = (y * g.width + x) * 2, u = field.vec[i], v = field.vec[i + 1];
  return Number.isFinite(u) && Number.isFinite(v) ? [u, v] : null;
}

/** Sample the published wind grid without using the animated streamlines. */
export function windPoint(data: LiveWind, lat: number, lon: number): { time: string; value: PointValue; model: string } | null {
  const fineGrid = data.field.fine?.grid ?? data.fineGrid ?? (data.outerIsFine ? data.field.grid : undefined);
  const isFine = !!fineGrid && inGrid(fineGrid, lat, lon);
  const field = isFine ? (data.outerIsFine ? data.field : data.field.fine) : data.field;
  const vector = field ? nearest(field, lat, lon) : null;
  const time = isFine ? (data.outerIsFine ? data.outerTime : data.fineTime ?? "") : data.outerTime;
  const model = isFine ? "ICON-2I" : "Open-Meteo · best match";
  if (!vector) {
    // A missing ICON cell must never be replaced with a different model.
    return isFine ? { time, model, value: { key: "wind10", label: "Vento a 10 m", unit: "km/h",
      value: null, direction_deg: null, method: "Dato ICON-2I non disponibile per questa cella campionata." } } : null;
  }
  const [u, v] = vector;
  const speed = Math.hypot(u, v), direction = speed > 1e-8 ? (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360 : null;
  const step = field!.grid.step_degrees;
  return { time, model, value: { key: "wind10", label: "Vento a 10 m", unit: "km/h", value: speed * 3.6,
    direction_deg: direction, method: `Cella della griglia campionata a ${step.toLocaleString("it-IT")}° via Open-Meteo.` } };
}
