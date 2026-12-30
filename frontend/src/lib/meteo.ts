import type { Freshness, Station } from "@/lib/types";

export type ParamKey =
  | "temp" | "tmin" | "tmax" | "rh" | "wind_kmh" | "gust_kmh"
  | "rain_rate" | "rain_today" | "rain_48h" | "rain_3d" | "rain_4d" | "pressure_hpa"
  | "water_temp_c" | "sea_level_m" | "wave_height_significant_m" | "wave_height_max_m" | "period_mean_s" | "period_peak_s" | "wave_direction_mean_deg" | "current_speed_ms" | "current_direction_deg";

interface RampStop { max: number; color: string; label: string }

export interface ParamDef {
  key: ParamKey;
  label: string;
  short: string;
  unit: string;
  decimals: number;
  ramp: RampStop[];
  dayBound: boolean; // daily extreme / accumulation: valid only for the current local day
  rain: boolean; // includes rain-only gauges (CEDOC)
  marine?: boolean; // parameter supplied by marine observation networks
  cedocOnly?: boolean;
}

// Colori continui per temperatura, Tmin e Tmax: gli stessi nodi
// alimentano sia i marker sia il gradiente della legenda.
export const TEMP_GRADIENT = [
  { value: -15, color: "#641484" },
  { value: -10, color: "#8429BA" },
  { value: -7, color: "#713CD7" },
  { value: -5, color: "#5446DB" },
  { value: -3, color: "#2852E6" },
  { value: -1, color: "#247DDC" },
  { value: 0, color: "#48BEDF" },
  { value: 2, color: "#69D8D0" },
  { value: 4, color: "#78CD9B" },
  { value: 6, color: "#82C76B" },
  { value: 8, color: "#8CC33C" },
  { value: 10, color: "#A6CF35" },
  { value: 15, color: "#CFDD3C" },
  { value: 18, color: "#EAE947" },
  { value: 20, color: "#FFED4A" },
  { value: 25, color: "#FFC52F" },
  { value: 30, color: "#FF9626" },
  { value: 35, color: "#EF3029" },
  { value: 37, color: "#E92B70" },
  { value: 40, color: "#F58DBB" },
  { value: 42.5, color: "#F9B8D7" },
  { value: 45, color: "#FCE0EF" },
  { value: 48, color: "#FFF4FA" },
  { value: 50, color: "#FFFFFF" },
] as const;
// Preserve the pre-existing discrete marine temperature ramp independently.
const MARINE_TEMP_GRADIENT = [
  { value: -15, color: "#7926B3" },
  { value: -12, color: "#5831BB" },
  { value: -10, color: "#353BB8" },
  { value: -5, color: "#1265D9" },
  { value: 0, color: "#35AFF4" },
  { value: 5, color: "#64D9EE" },
  { value: 10, color: "#42C5A0" },
  { value: 15, color: "#9BD44A" },
  { value: 18, color: "#D6E34B" },
  { value: 20, color: "#F5ED55" },
  { value: 25, color: "#FFD12F" },
  { value: 30, color: "#FF9626" },
  { value: 35, color: "#F45222" },
  { value: 40, color: "#DB202B" },
  { value: 42.5, color: "#EC3871" },
  { value: 45, color: "#F45BA2" },
  { value: 48, color: "#F48AC7" },
  { value: 50, color: "#FFB2DF" },
] as const;
const MARINE_TEMP: RampStop[] = MARINE_TEMP_GRADIENT.map(({ value, color }) => ({ max: value, color, label: String(value) }));
const TEMP: RampStop[] = TEMP_GRADIENT.map(({ value, color }) => ({ max: value, color, label: String(value) }));
export const RAIN_GRADIENT = [
  { value: 0, color: "#64748B" }, { value: 1, color: "#38BDF8" },
  { value: 5, color: "#2563EB" }, { value: 20, color: "#7C3AED" },
  { value: 50, color: "#DB2777" }, { value: 100, color: "#EF4444" },
] as const;
// Calendar accumulations need a wider scale than short-period rainfall.
export const MULTIDAY_RAIN_GRADIENT = [
  ...RAIN_GRADIENT,
  { value: 200, color: "#B91C1C" }, { value: 300, color: "#881337" },
  { value: 400, color: "#4A044E" },
] as const;
export function isMultiDayRain(p: Pick<ParamDef, "key">): boolean {
  return p.key === "rain_3d" || p.key === "rain_4d";
}
export function rainGradientFor(p: Pick<ParamDef, "key">): readonly { value: number; color: string }[] {
  if (p.key === "rain_rate") return RATE_GRADIENT;
  if (p.key === "rain_3d") return MULTIDAY_RAIN_GRADIENT.slice(0, -1);
  if (p.key === "rain_4d") return MULTIDAY_RAIN_GRADIENT;
  return RAIN_GRADIENT;
}
export const RATE_GRADIENT = [
  { value: 0, color: "#64748B" }, { value: 0.5, color: "#38BDF8" },
  { value: 2, color: "#2563EB" }, { value: 10, color: "#7C3AED" },
  { value: 30, color: "#DB2777" }, { value: 60, color: "#EF4444" },
] as const;
const RAIN: RampStop[] = [
  { max: 0.2, color: "#64748B", label: "<0,2" },
  { max: 5, color: "#38BDF8", label: "0,2–5" },
  { max: 20, color: "#2563EB", label: "5–20" },
  { max: 50, color: "#7C3AED", label: "20–50" },
  { max: Infinity, color: "#DB2777", label: ">50" },
];
const RATE: RampStop[] = [
  { max: 0.1, color: "#64748B", label: "0" },
  { max: 2, color: "#38BDF8", label: "<2" },
  { max: 10, color: "#2563EB", label: "2–10" },
  { max: 30, color: "#7C3AED", label: "10–30" },
  { max: Infinity, color: "#DB2777", label: ">30" },
];
const WIND: RampStop[] = [
  { max: 15, color: "#059669", label: "<15" },
  { max: 35, color: "#0284C7", label: "15–35" },
  { max: 60, color: "#D97706", label: "35–60" },
  { max: 90, color: "#DC2626", label: "60–90" },
  { max: Infinity, color: "#9333EA", label: ">90" },
];
const RH: RampStop[] = [
  { max: 30, color: "#D97706", label: "<30" },
  { max: 50, color: "#CA8A04", label: "30–50" },
  { max: 70, color: "#16A34A", label: "50–70" },
  { max: 85, color: "#0891B2", label: "70–85" },
  { max: Infinity, color: "#2563EB", label: ">85" },
];
const PRESS: RampStop[] = [
  { max: 1000, color: "#7C3AED", label: "<1000" },
  { max: 1010, color: "#2563EB", label: "1000–1010" },
  { max: 1020, color: "#0891B2", label: "1010–1020" },
  { max: 1030, color: "#CA8A04", label: "1020–1030" },
  { max: Infinity, color: "#EA580C", label: ">1030" },
];

export const PARAMS: ParamDef[] = [
  { key: "temp", label: "Temperatura", short: "T", unit: "°C", decimals: 1, ramp: TEMP, dayBound: false, rain: false },
  { key: "tmin", label: "T minima", short: "Tmin", unit: "°C", decimals: 1, ramp: TEMP, dayBound: true, rain: false },
  { key: "tmax", label: "T massima", short: "Tmax", unit: "°C", decimals: 1, ramp: TEMP, dayBound: true, rain: false },
  { key: "rh", label: "Umidità", short: "UR", unit: "%", decimals: 0, ramp: RH, dayBound: false, rain: false },
  { key: "wind_kmh", label: "Vento", short: "Vento", unit: "km/h", decimals: 0, ramp: WIND, dayBound: false, rain: false },
  { key: "gust_kmh", label: "Raffiche", short: "Raff.", unit: "km/h", decimals: 0, ramp: WIND, dayBound: false, rain: false },
  { key: "rain_rate", label: "Intensità pioggia", short: "mm/h", unit: "mm/h", decimals: 1, ramp: RATE, dayBound: false, rain: true },
  { key: "rain_today", label: "Pioggia oggi", short: "Oggi", unit: "mm", decimals: 1, ramp: RAIN, dayBound: true, rain: true },
  { key: "rain_48h", label: "Pioggia 48 h", short: "48h", unit: "mm", decimals: 1, ramp: RAIN, dayBound: false, rain: true },
  { key: "rain_3d", label: "Pioggia 72 h", short: "72h", unit: "mm", decimals: 1, ramp: RAIN, dayBound: false, rain: true, cedocOnly: true },
  { key: "rain_4d", label: "Pioggia 96 h", short: "96h", unit: "mm", decimals: 1, ramp: RAIN, dayBound: false, rain: true, cedocOnly: true },
  { key: "pressure_hpa", label: "Pressione", short: "hPa", unit: "hPa", decimals: 1, ramp: PRESS, dayBound: false, rain: false },
  { key: "water_temp_c", label: "Temperatura acqua", short: "T acqua", unit: "°C", decimals: 1, ramp: MARINE_TEMP, dayBound: false, rain: false, marine: true },
  { key: "sea_level_m", label: "Livello del mare", short: "Livello", unit: "m", decimals: 3, ramp: [{ max: -0.5, color: "#2563EB", label: "<−0,5" }, { max: 0, color: "#06B6D4", label: "−0,5–0" }, { max: 0.5, color: "#10B981", label: "0–0,5" }, { max: 1, color: "#EAB308", label: "0,5–1" }, { max: 2, color: "#F97316", label: "1–2" }, { max: Infinity, color: "#EF4444", label: ">2" }], dayBound: false, rain: false, marine: true },
  { key: "wave_height_significant_m", label: "Altezza significativa onda", short: "Hs", unit: "m", decimals: 2, ramp: [{ max: 0.25, color: "#38BDF8", label: "<0,25" }, { max: 0.5, color: "#14B8A6", label: "0,25–0,5" }, { max: 1, color: "#84CC16", label: "0,5–1" }, { max: 1.5, color: "#EAB308", label: "1–1,5" }, { max: 2.5, color: "#F97316", label: "1,5–2,5" }, { max: Infinity, color: "#EF4444", label: ">2,5" }], dayBound: false, rain: false, marine: true },
  { key: "wave_height_max_m", label: "Altezza massima onda", short: "H max", unit: "m", decimals: 2, ramp: [{ max: 0.5, color: "#38BDF8", label: "<0,5" }, { max: 1, color: "#14B8A6", label: "0,5–1" }, { max: 2, color: "#84CC16", label: "1–2" }, { max: 3, color: "#EAB308", label: "2–3" }, { max: 4, color: "#F97316", label: "3–4" }, { max: Infinity, color: "#EF4444", label: ">4" }], dayBound: false, rain: false, marine: true },
  { key: "period_mean_s", label: "Periodo medio onda", short: "T medio", unit: "s", decimals: 1, ramp: [{ max: 4, color: "#38BDF8", label: "<4" }, { max: 6, color: "#14B8A6", label: "4–6" }, { max: 8, color: "#84CC16", label: "6–8" }, { max: 10, color: "#EAB308", label: "8–10" }, { max: Infinity, color: "#F97316", label: ">10" }], dayBound: false, rain: false, marine: true },
  { key: "period_peak_s", label: "Periodo di picco onda", short: "T picco", unit: "s", decimals: 1, ramp: [{ max: 4, color: "#38BDF8", label: "<4" }, { max: 6, color: "#14B8A6", label: "4–6" }, { max: 8, color: "#84CC16", label: "6–8" }, { max: 10, color: "#EAB308", label: "8–10" }, { max: Infinity, color: "#F97316", label: ">10" }], dayBound: false, rain: false, marine: true },
  { key: "wave_direction_mean_deg", label: "Direzione media moto ondoso", short: "Dir. onda", unit: "°", decimals: 0, ramp: [{ max: 45, color: "#38BDF8", label: "N–NE" }, { max: 135, color: "#14B8A6", label: "E–SE" }, { max: 225, color: "#84CC16", label: "S–SW" }, { max: 315, color: "#EAB308", label: "W–NW" }, { max: Infinity, color: "#F97316", label: "N" }], dayBound: false, rain: false, marine: true },
  { key: "current_speed_ms", label: "Velocità corrente", short: "Corrente", unit: "m/s", decimals: 2, ramp: [{ max: 0.25, color: "#38BDF8", label: "<0,25" }, { max: 0.5, color: "#14B8A6", label: "0,25–0,5" }, { max: 1, color: "#84CC16", label: "0,5–1" }, { max: 1.5, color: "#EAB308", label: "1–1,5" }, { max: Infinity, color: "#F97316", label: ">1,5" }], dayBound: false, rain: false, marine: true },
  { key: "current_direction_deg", label: "Direzione corrente", short: "Dir. corrente", unit: "°", decimals: 0, ramp: [{ max: 45, color: "#38BDF8", label: "N–NE" }, { max: 135, color: "#14B8A6", label: "E–SE" }, { max: 225, color: "#84CC16", label: "S–SW" }, { max: 315, color: "#EAB308", label: "W–NW" }, { max: Infinity, color: "#F97316", label: "N" }], dayBound: false, rain: false, marine: true },
];

export const PARAM_BY_KEY = Object.fromEntries(PARAMS.map((p) => [p.key, p])) as Record<ParamKey, ParamDef>;

/** Local stations share one filter; their original provider remains on each observation. */
export const networkGroup = (network: string) => ["meteoproject", "local"].includes(network) ? "ecowitt" : network;

export const NETWORK_META: Record<string, { label: string; short: string; color: string }> = {
  "dpcn-sardegna": { label: "MeteoHub / DPCN", short: "DPCN", color: "#38BDF8" },
  "aeronautica-militare": { label: "Aeronautica Militare", short: "AM", color: "#FBBF24" },
  ecowitt: { label: "Amatoriali", short: "Amatoriali", color: "#4ADE80" },
  meteonetwork: { label: "MeteoNetwork", short: "MNW", color: "#F472B6" },
  mareografico: { label: "Mareografico · ISPRA", short: "ISPRA", color: "#22D3EE" },
  ron: { label: "Ondametrico · ISPRA", short: "RON", color: "#38BDF8" },
  meteoproject: { label: "MeteoProject", short: "MPR", color: "#2DD4BF" },
  local: { label: "Stazioni locali", short: "Amatoriali", color: "#4ADE80" },
  cedoc: { label: "CEDOC Pluviometri", short: "CEDOC", color: "#A78BFA" },
};

export function colorFor(p: ParamDef, v: number): string {
  if (p.rain || p.key === "temp" || p.key === "tmin" || p.key === "tmax") {
    // Interpolazione lineare RGB: il colore non salta più fra soglie discrete.
    const stops = p.rain ? rainGradientFor(p) : TEMP_GRADIENT;
    return gradientColor(v, stops, p.rain);
  }
  return (p.ramp.find((stop) => v <= stop.max) ?? p.ramp[p.ramp.length - 1]).color;
}

export function gradientColor(v: number, stops: readonly { value: number; color: string }[], logarithmic = false): string {
  if (!Number.isFinite(v)) return "#64748B";
  if (v <= stops[0].value) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (v === b.value) return b.color;
    if (v <= b.value) {
      const t = logarithmic ? (Math.log1p(v) - Math.log1p(a.value)) / (Math.log1p(b.value) - Math.log1p(a.value)) : (v - a.value) / (b.value - a.value);
      const ca = [1, 3, 5].map((k) => parseInt(a.color.slice(k, k + 2), 16));
      const cb = [1, 3, 5].map((k) => parseInt(b.color.slice(k, k + 2), 16));
      return "#" + ca.map((x, j) => Math.round(x + (cb[j] - x) * t).toString(16).padStart(2, "0")).join("");
    }
  }
  return stops[stops.length - 1].color;
}

export function valueOf(s: Station, p: ParamDef): number | null {
  if (p.marine) {
    const marine: Partial<Record<ParamKey, number | null | undefined>> = {
      water_temp_c: s.marine?.water_temp_c,
      sea_level_m: s.marine?.sea_level_m,
      wave_height_significant_m: s.sea_state?.wave_height_significant_m,
      wave_height_max_m: s.sea_state?.wave_height_max_m,
      period_mean_s: s.sea_state?.period_mean_s,
      period_peak_s: s.sea_state?.period_peak_s,
      wave_direction_mean_deg: s.sea_state?.wave_direction_mean_deg,
      current_speed_ms: s.sea_state?.current_speed_ms,
      current_direction_deg: s.sea_state?.current_direction_deg,
    };
    const value = marine[p.key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  const v = s[p.key as keyof Station];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Effective freshness for a parameter: a daily value from a past day is always historic. */
export function freshnessFor(s: Station, p: ParamDef): Freshness {
  if (s.cedoc && p.rain) return cedocMeasurementFor(s, p)?.freshness ?? "unavailable";
  if (p.dayBound && !s.is_today && s.freshness !== "unavailable") return "historic";
  if (s.observation_times && s.freshness !== "unavailable") {
    const time = observationTimeFor(s, p);
    if (!time) return "unavailable";
    const age = (Date.now() - Date.parse(time)) / 60000;
    if (!Number.isFinite(age) || age < -5) return "unavailable";
    if (age > 180) return "historic";
    if (age > 30 && s.freshness === "fresh") return "stale";
  }
  return s.freshness;
}

export function cedocMeasurementFor(s: Station, p: ParamDef) {
  return p.key === "rain_today" || p.key === "rain_48h" || p.key === "rain_3d" || p.key === "rain_4d" ? s.cedoc?.[p.key] : undefined;
}

const dpcnCodes: Partial<Record<ParamKey,string>> = {
  temp:"B12101", tmin:"B12101", tmax:"B12101", rh:"B13003",
  wind_kmh:"B11002", gust_kmh:"B11041", rain_rate:"B13011", rain_today:"B13011",
};
export function observationTimeFor(s: Station, p: ParamDef): string | null {
  const code = dpcnCodes[p.key];
  if (code && s.observation_times) return s.observation_times[code] ?? null;
  return s.cedoc ? cedocMeasurementFor(s, p)?.observed_at ?? null : s.last;
}

export function stationParameterLabel(s: Station, p: ParamDef): string {
  const daily = s.cedoc?.rain_today;
  if (p.key === "rain_today" && daily && daily.local_day !== ROME_LOCAL_DAY.format(new Date())) {
    return `Pioggia del ${fmtDay(daily.local_day)}`;
  }
  const window = isMultiDayRain(p) ? cedocMeasurementFor(s, p) : undefined;
  if (window?.freshness === "historic") {
    return `${p.label} · al ${fmtDay(window.local_day)}`;
  }
  return p.label;
}

export function rainWindowPeriod(s: Station, p: ParamDef): string | null {
  const m = isMultiDayRain(p) ? cedocMeasurementFor(s, p) : undefined;
  if (!m?.period_start) return null;
  const start = new Date(m.period_start), observed = new Date(m.observed_at);
  if (Number.isNaN(start.getTime()) || Number.isNaN(observed.getTime())) return null;
  return `Dal ${fmtDay(romeObservationDay(start))} ${ROME_HM.format(start)} al ${fmtDay(romeObservationDay(observed))} ${ROME_HM.format(observed)} · riferimento CEDOC`;
}

export function stationMarkerValue(s: Station, p: ParamDef, value: number | null): string {
  if (value === null) return s.last && s.cedoc ? "•" : "n.d.";
  const historicDay = (p.key === "rain_today" || isMultiDayRain(p)) && stationParameterLabel(s, p) !== p.label;
  return fmtValue(value, p) + (historicDay ? "*" : "");
}

export function stationMarkerTitle(s: Station, p: ParamDef, v: number | null): string {
  if (!s.cedoc) return v === null ? s.name : `${s.name} · ${fmtValue(v, p)} ${p.unit}`;
  if (v === null) return `${s.name} · ${s.last ? "Disponibili altri dati pluviometrici" : "Nessuna misura acquisita"}`;
  return `${s.name} · ${stationParameterLabel(s, p)} ${fmtValue(v, p)} ${p.unit} · ${fmtTime(observationTimeFor(s, p))} · ${FRESHNESS_LABEL[freshnessFor(s, p)]}`;
}

const NETWORK_OBSERVATION_WINDOWS: Record<string, [number, number]> = {
  "dpcn-sardegna": [30, 180], "aeronautica-militare": [90, 240],
  ecowitt: [30, 180], local: [30, 180], meteonetwork: [30, 180],
  mareografico: [30, 90], ron: [30, 90], cedoc: [90, 180],
};

export const observationWindows = (network: string) => NETWORK_OBSERVATION_WINDOWS[network] ?? [60, 180];

export function observationFreshness(observed: number, network: string, now: number): Freshness {
  if (!Number.isFinite(observed) || observed > now + 360000) return "unavailable";
  const age = (now - observed) / 60000;
  const [fresh, stale] = observationWindows(network);
  return age <= fresh ? "fresh" : age <= stale ? "stale" : "historic";
}

const ROME_LOCAL_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });
export const romeObservationDay = (date: Date) => ROME_LOCAL_DAY.format(date);

export function fmtValue(v: number, p: ParamDef): string {
  return v.toLocaleString("it-IT", { minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals });
}

const ROME_FMT = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const ROME_DAY = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", weekday: "short", day: "2-digit", month: "2-digit" });
const ROME_HM = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "n.d.";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "n.d." : ROME_FMT.format(d).replace(",", "");
}
export function fmtDayTime(iso: string): string {
  const d = new Date(iso);
  return `${ROME_DAY.format(d)} ${ROME_HM.format(d)}`;
}
export function fmtDay(day: string | null): string {
  if (!day) return "n.d.";
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

export function fmtAge(min: number | null): string {
  if (min == null) return "n.d.";
  if (min < 1) return "ora";
  if (min < 60) return `${Math.round(min)} min fa`;
  if (min < 48 * 60) return `${(min / 60).toFixed(min < 600 ? 1 : 0).replace(".", ",")} h fa`;
  return `${Math.round(min / 1440)} g fa`;
}

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  fresh: "Recente",
  stale: "In ritardo",
  historic: "Storico – non attuale",
  unavailable: "Non disponibile",
};

export const FRESHNESS_CLASS: Record<Freshness, string> = {
  fresh: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30",
  stale: "text-amber-300 bg-amber-500/10 border-amber-500/30",
  historic: "text-slate-300 bg-slate-500/10 border-slate-500/40 border-dashed",
  unavailable: "text-red-300 bg-red-500/10 border-red-500/30",
};

export function slug(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function windDirLabel(deg: number | null): string {
  if (deg == null) return "";
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
  return dirs[Math.round(deg / 22.5) % 16];
}

export const AROME_PRECIP_KEY = "precip_1h";
export const AROME_NOTES: Record<string, string> = {
  [AROME_PRECIP_KEY]: "Accumulo totale previsto nell'ora precedente, differenziato dai cumulati GRIB2.",
  tmaxrun: "Massimo campionato sui valori orari dall'inizio della corsa alla scadenza selezionata; non è il massimo del giorno civile.",
  tminrun: "Minimo campionato sui valori orari dall'inizio della corsa alla scadenza selezionata; non è il minimo del giorno civile.",
  gust10: "Raffica massima nell'ora precedente la scadenza; modulo ricavato dalle componenti massime U/V fornite dal modello.",
  gustmaxrun: "Massimo delle raffiche orarie dall'inizio della corsa alla scadenza selezionata.",
  td2m: "Punto di rugiada a 2 m, calcolato da temperatura e umidità relativa.",
  sim_ir: "Prodotto infrarosso simulato dal modello, non è un'immagine satellitare osservata.",
  precip_phase: "Diagnosi modellistica della fase prevalente; graupel non equivale a grandine.",
  rain_acc: "Accumulo complessivo di precipitazione dall'inizio della corsa, in equivalente d'acqua.",
  snow_1h: "Accumulo di neve nell'ora precedente, espresso in equivalente d'acqua.",
  snow_acc: "Neve cumulata in equivalente d'acqua, non altezza al suolo.",
  frozen_acc: "Neve e graupel cumulati in equivalente d'acqua.",
  cloud_layers: "Composizione RGB dei campi di copertura bassa, media e alta; gli strati non indicano una quota esatta.",
  cape: "CAPE_INS è la MUCAPE istantanea: massimo della CAPE calcolata nei primi 3000 m sopra il suolo del modello, secondo il glossario ufficiale Météo-France. È un indicatore energetico, non una classificazione autonoma della pericolosità dei temporali.",
};
export const PHASE_LABELS: Record<string, string> = { "1": "Pioggia", "2": "Neve", "3": "Graupel", "4": "Mista" };
