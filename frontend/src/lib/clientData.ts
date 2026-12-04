/*
 * Browser-side data layer — the app must also run as a STATIC site (GitHub Pages),
 * so every rule of the former FastAPI aggregator lives here:
 * freshness from each station's own observation time, CEDOC last-valid fallback,
 * Sardinia-only MeteoAlarm warnings, AROME and EUMETSAT catalogues,
 * station-vs-model point values. Upstream files are cache-busted every 30 seconds.
 */
import type {
  AlertWarning, AlertsResponse, AromeFrame, AromeNumericField, AromeParameter, AromeResponse, FireDetection, Freshness, FrpResponse,
  ModelPoint, NetworkStatus, PointValue, RadarFrames, Rain48Response, SatelliteFrames, Station, StationsResponse,
  WindGrid, WindMeta,
} from "@/lib/types";

export const DATA_BASE = "https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/";
const AROME_NUMERIC_PROXY = (import.meta.env.VITE_AROME_NUMERIC_PROXY ?? "").replace(/\/$/, "");
const RADAR_API = "https://radar-api.protezionecivile.it";

type Json = Record<string, unknown>;
const lastGood = new Map<string, unknown>();
const lastCedocGood = new Map<string, Json>();

async function getJson<T = Json>(path: string, bustSec = 30): Promise<{ data: T | null; retained: boolean }> {
  const url = (path.startsWith("http") ? path : DATA_BASE + path);
  const sep = url.includes("?") ? "&" : "?";
  try {
    const r = await fetch(`${url}${sep}t=${Math.floor(Date.now() / 1000 / bustSec)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const d = (await r.json()) as T;
    if (path === "data/cedoc.json" && !Array.isArray((d as Json).stations)) {
      const previous = lastCedocGood.get(url) as T | undefined;
      if (previous) return { data: previous, retained: true };
      throw new Error("Schema CEDOC non valido");
    }
    if ((path === "data/am.json" || path === "data/cedoc.json" || path === "data/meteoalarm.json") && !Array.isArray((d as Json).stations ?? (path === "data/meteoalarm.json" ? (d as Json).warnings : []))) throw new Error("Schema feed non valido");
    lastGood.set(url, d);
    if (path === "data/cedoc.json") lastCedocGood.set(url, d as Json);
    return { data: d, retained: false };
  } catch {
    const prev = lastGood.get(url) as T | undefined; // keep last valid copy, flagged as retained
    return { data: prev ?? null, retained: prev !== undefined };
  }
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || typeof v === "boolean" || v === "") return null;
  const f = Number(v);
  return Number.isFinite(f) ? f : null;
};
const parse = (ts: unknown): Date | null => {
  if (!ts) return null;
  const s = String(ts);
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const iso = (d: Date | null) => (d ? d.toISOString().replace(/\.\d{3}Z$/, "Z") : null);
const romeDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(d);

// ---------------------------------------------------------------- stations
const THRESHOLDS: Record<string, [number, number]> = {
  "dpcn-sardegna": [30, 180], "aeronautica-militare": [90, 240], ecowitt: [30, 180], local: [30, 180], meteonetwork: [30, 180], mareografico: [30, 90], ron: [30, 90], cedoc: [90, 180],
};
const NETWORKS: [string, string, string][] = [
  ["dpcn-sardegna", "MeteoHub / DPCN", "data/stations.json"],
  ["aeronautica-militare", "Aeronautica Militare", "data/am.json"],
  ["ecowitt", "Ecowitt", "data/ecowitt.json"],
  ["meteoproject", "MeteoProject", "data/meteoproject.json"],
  ["local", "Stazioni locali", "data/local_stations.json"],
  ["meteonetwork", "MeteoNetwork", "data/meteonetwork.json"],
  ["mareografico", "Mareografico · ISPRA", "data/mareografico.json"],
  ["ron", "Ondametrico · ISPRA", "data/ron.json"],
];
/** Networks shown only once their collector has published at least one file (no red status before activation). */
const OPTIONAL_NETWORKS = new Set(["meteonetwork", "local", "mareografico", "ron"]);

function normalize(raw: Json, network: string, now: Date, today: string, rainOnly = false): Station | null {
  const lat = num(raw.lat), lon = num(raw.lon);
  if (lat === null || lon === null) return null;
  const parsedLast = parse(raw.last);
  const last = parsedLast && parsedLast.getTime() <= now.getTime() ? parsedLast : null;
  const obsDay = last ? romeDay(last) : null;
  const avail = (raw.available ?? {}) as Record<string, boolean>;
  const g = (field: string, key: string) => (rainOnly && !field.startsWith("rain") ? null : avail[key] === false || avail[field] === false || (parsedLast !== null && last === null) ? null : num(raw[field]));
  const s: Station = {
    id: `${network}:${raw.station_id ?? raw.icao ?? raw.name}`,
    name: String(raw.name ?? "Senza nome"), network, lat, lon,
    elev: num(raw.elev), elev_source: num(raw.elev) !== null ? "rete" : null,
    temp: g("temp", "temp"), tmin: g("tmin", "temp"), tmax: g("tmax", "temp"),
    tmin_provisional: (raw.tmin_provisional as boolean) ?? null, tmax_provisional: (raw.tmax_provisional as boolean) ?? null,
    extrema_source: (raw.extrema_source as string) ?? null,
    temperature_quality_note: (raw.temperature_quality_note as string) ?? null,
    rh: g("rh", "rh"), wind_kmh: g("wind_kmh", "wind"), wind_dir: g("wind_dir", "wind_dir"), gust_kmh: g("gust_kmh", "gust"),
    gust_day_max_kmh: raw.gust_day === today ? num(raw.gust_day_max_kmh) : null,
    gust_day_max_at: raw.gust_day === today ? (raw.gust_day_max_at as string) ?? null : null,
    gust_day_source: raw.gust_day === today ? (raw.gust_day_source as string) ?? null : null,
    rain_rate: typeof raw.rain_rate === "string" && raw.rain_rate.trim() === "" ? null : g("rain_rate", "rain"), rain_today: g("rain_today", "rain"),
    rain_48h: num(raw.rain_48h), rain_48h_source: (raw.rain_48h_source as string) ?? null,
    pressure_hpa: rainOnly ? null : num(raw.pressure_hpa),
    last: iso(last), obs_day: obsDay, is_today: obsDay === today, age_min: null, freshness: "unavailable",
    rain_only: rainOnly, observation_type: (raw.observation_type as string) ?? null,
    raw_message: ((raw.raw_metar ?? raw.raw_synop) as string) ?? null, source_url: (raw.source_url as string) ?? null,
    marine: network === "mareografico" || network === "ron" ? {
      sea_level_m: num(raw.sea_level_m), water_temp_c: num(raw.water_temp_c),
      solar_wm2: num(raw.solar_wm2), precip_mm: num(raw.precip_mm),
      snapshot_at: (raw.snapshot_at as string) ?? null,
    } : undefined,
    tad: network === "mareografico" && raw.tad ? {
      rms_30_m: num((raw.tad as Json).rms_30_m), alert: num((raw.tad as Json).alert),
      alert_signal_m: num((raw.tad as Json).alert_signal_m), forecast_30_m: num((raw.tad as Json).forecast_30_m),
      forecast_300_m: num((raw.tad as Json).forecast_300_m),
    } : undefined,
    sea_state: network === "ron" ? {
      period_mean_s: num(raw.period_mean_s), period_peak_s: num(raw.period_peak_s),
      wave_height_significant_m: num(raw.wave_height_significant_m), wave_direction_mean_deg: num(raw.wave_direction_mean_deg),
      wave_height_max_m: num(raw.wave_height_max_m), current_speed_ms: num(raw.current_speed_ms),
      current_direction_deg: num(raw.current_direction_deg),
    } : undefined,
    marine_forecast: (network === "mareografico" || network === "ron") ? (raw.marine_forecast as Station["marine_forecast"] ?? undefined) : undefined,
  };
  const hasValue = [s.temp, s.rh, s.wind_kmh, s.rain_rate, s.rain_today, s.rain_48h, s.tmin, s.tmax, s.marine?.sea_level_m, s.marine?.water_temp_c, s.sea_state?.wave_height_significant_m].some((v) => v != null);
  if (last && hasValue) {
    const age = Math.max(0, (now.getTime() - last.getTime()) / 60000);
    const [fresh, stale] = THRESHOLDS[network] ?? [60, 180];
    s.age_min = Math.round(age * 10) / 10;
    s.freshness = (age <= fresh ? "fresh" : age <= stale ? "stale" : "historic") as Freshness;
  }
  return s;
}

function status(key: string, label: string, source: string, rows: Station[], p: Json, o: Partial<NetworkStatus> = {}): NetworkStatus {
  const c = (f: Freshness) => rows.filter((s) => s.freshness === f).length;
  const lasts = rows.map((s) => s.last).filter(Boolean) as string[];
  return {
    key, label, source,
    status: o.status ?? (!rows.length ? "unavailable" : c("fresh") === 0 ? "degraded" : "ok"),
    generated_at: (p.generated_at as string) ?? null, checked_at: (p.checked_at as string) ?? null,
    latest_obs: lasts.length ? lasts.sort().at(-1)! : null, station_count: rows.length,
    fresh_count: c("fresh"), stale_count: c("stale"), historic_count: c("historic"),
    using_last_valid: o.using_last_valid ?? false, warning: o.warning ?? null,
    with_measure_count: o.with_measure_count, without_measure_count: o.without_measure_count, unreachable_count: o.unreachable_count,
  };
}

/** CEDOC may publish more than one sensor record for a single station. Merge
 * measurements by station and variable before creating markers; otherwise a
 * later empty/secondary sensor row can cover a valid rainfall marker. */
/** Collapse CEDOC's station/sensor rows into one station marker.
 * A sensor can carry an older daily value while its station row carries a
 * newer 48 h total; freshness is evaluated independently per variable. */
function mergeCedocRows(input: Json[], today: string, outage = false): Json[] {
  const groups = new Map<string, Json[]>();
  for (const row of input) {
    const id = String(row.station_id ?? row.name ?? "");
    if (!id) continue;
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return [...groups.entries()].map(([id, records]) => {
    const base = records.find((row) => num(row.lat) !== null && num(row.lon) !== null) ?? records[0];
    const choose = (key: "rain_today" | "rain_48h") => {
      const candidates = records.flatMap((row) => {
        const variable = ((row.variables ?? {}) as Json)[key] as Json | undefined;
        const value = num(variable?.value ?? row[key]);
        const observed = parse(variable?.observed_at ?? row.observed_at ?? row.last);
        const day = String(variable?.local_day ?? row.observed_day ?? "");
        if (value === null || !observed) return [];
        return [{
          value, observed, day: day || romeDay(observed),
          source: variable?.source_url ?? row.source_url,
          fallback: variable?.retained === true || row.__last_valid_snapshot === true,
          freshness: key === "rain_today" && (day || romeDay(observed)) !== today ? "historic" as Freshness
            : (variable?.status as Freshness | undefined) ??
              (Date.now() - observed.getTime() <= 90 * 60_000 ? "fresh" : Date.now() - observed.getTime() <= 180 * 60_000 ? "stale" : "historic"),
          fetched: variable?.fetched_at ?? row.fetched_at ?? null,
          basis: variable?.observed_at_basis,
        }];
      }).sort((a, b) => b.observed.getTime() - a.observed.getTime() || Number(a.fallback) - Number(b.fallback));
      return candidates[0] ?? null;
    };
    const daily = choose("rain_today"), rolling = choose("rain_48h");
    const latest = [daily?.observed, rolling?.observed].filter((value): value is Date => !!value)
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      ...base,
      station_id: base.station_id ?? id,
      rain_today: daily?.day === today ? daily.value : null,
      rain_48h: rolling?.value ?? null,
      rain_48h_source: rolling ? "cedoc_direct" : null,
      observed_day: daily?.day ?? null,
      last: iso(latest),
      observed_at: iso(latest),
      source_url: rolling?.source ?? daily?.source ?? base.source_url,
      used_last_valid: outage || !!(daily?.fallback || rolling?.fallback),
      cedoc: {
        ...(daily ? { rain_today: { value: daily.value, observed_at: iso(daily.observed)!, fetched_at: daily.fetched,
          local_day: daily.day, source_url: daily.source as string | null, freshness: outage ? "stale" : daily.freshness,
          retained: outage || daily.fallback, ...(daily.basis ? { observed_at_basis: daily.basis } : {}) } } : {}),
        ...(rolling ? { rain_48h: { value: rolling.value, observed_at: iso(rolling.observed)!, fetched_at: rolling.fetched,
          local_day: rolling.day, source_url: rolling.source as string | null, freshness: outage ? "stale" : rolling.freshness,
          retained: outage || rolling.fallback } } : {}),
      },
    };
  });
}

export async function getStations(): Promise<StationsResponse> {
  const now = new Date(), today = romeDay(now);
  const stations: Station[] = [], networks: NetworkStatus[] = [];
  const [results, elev] = await Promise.all([Promise.all(NETWORKS.map(([, , path]) => getJson(path))), getElevations()]);
  const withDtm = (s: Station, raw: Json) => {
    if (s.elev !== null) return s; // network-declared elevation always wins
    const e = elev.get(`${s.network}|${raw.station_id ?? ""}`) ?? elev.get(`${s.network}|${raw.name ?? ""}`);
    if (e) { s.elev = e.elev; s.elev_source = e.source; }
    return s;
  };
  NETWORKS.forEach(([key, label], i) => {
    if (OPTIONAL_NETWORKS.has(key) && !results[i].data) return;
    const { data, retained } = results[i];
    const p = (data ?? {}) as Json;
    const records = ((p.stations as Json[]) ?? []).map((r) => ({ ...r, ...(retained ? { __retained: true } : {}) }));
    const byId = new Map<string, { station: Station; raw: Json }>();
    for (const raw of records) {
      const station = normalize(raw, key, now, today);
      if (!station) continue;
      const previous = byId.get(station.id);
      if (!previous || (parse(station.last)?.getTime() ?? -Infinity) > (parse(previous.station.last)?.getTime() ?? -Infinity)) byId.set(station.id, { station, raw });
    }
    const rows = [...byId.values()].map(({ station, raw }) => {
      const resolved = withDtm(station, raw);
      if (retained && resolved.freshness === "fresh") resolved.freshness = "stale";
      return resolved;
    });
    stations.push(...rows);
    networks.push(status(key, label, (p.source as string) ?? label, rows, p, {
      using_last_valid: retained,
      warning: !data ? "Sorgente non raggiungibile: nessun dato disponibile." : retained ? "Aggiornamento non riuscito: mostrato l'ultimo dataset valido scaricato." : null,
    }));
  });
  // CEDOC rows can contain multiple sensors per station. Collapse them
  // into one map marker and keep per-variable observation metadata.
  const [liveResult, sitesResult, lastValidResult] = await Promise.all([
    getJson("data/cedoc.json"), getJson("data/cedoc_sites.json"), getJson("data/cedoc_last_valid.json", 600),
  ]);
  const live = (liveResult.data ?? {}) as Json;
  const lastValid = (lastValidResult.data ?? {}) as Json;
  const liveRows = (live.stations as Json[]) ?? [];
  const fallbackRows = (liveResult.retained ? ((live.stations as Json[]) ?? []) : (lastValid.stations as Json[]) ?? []).map((row) => ({ ...row, __last_valid_snapshot: true }));
  const outage = (!!liveResult.retained || !liveResult.data) && !!liveResult.data;
  const sites = (((sitesResult.data ?? {}) as Json).stations as Json[] | undefined) ?? [];
  const mergedRows = mergeCedocRows([...(outage ? [] : liveRows), ...fallbackRows, ...sites], today, outage);
  const rows = mergedRows.flatMap((row) => {
    const station = normalize(row, "cedoc", now, today, true);
    if (!station) {
      const id = String(row.station_id ?? row.name ?? "");
      const site = sites.find((candidate) => String(candidate.station_id ?? candidate.name) === id);
      const empty = site && normalize({ ...site, station_id: id }, "cedoc", now, today, true);
      if (!empty) return [];
      empty.cedoc = {};
      return [withDtm(empty, site!)];
    }
    station.cedoc = row.cedoc as Station["cedoc"];
    station.rain_48h_source = row.rain_48h_source as string | null;
    return [withDtm(station, row)];
  });
  const fallbackUsed = mergedRows.some((row) => row.used_last_valid === true);
  const opts: Partial<NetworkStatus> = {
    status: live.status === "degraded" || fallbackUsed ? "degraded" : undefined,
    using_last_valid: fallbackUsed || liveResult.retained,
    warning: fallbackUsed
      ? `${(live.warning as string) ?? "Feed CEDOC parziale."} Per alcune variabili è mostrata l’ultima misura salvata, con orario originale.`
      : (live.warning as string) ?? null,
  };
  const payload = live;
  // Pubblica solo stazioni con almeno un valore pluviometrico verificato.
  // L'anagrafica senza misure resta nei metadati di copertura, mai tra i marker.
  const allCedoc = rows.filter((station) => station.rain_today !== null || station.rain_48h !== null);
  const noMeasureCedoc = rows.filter((station) => station.rain_today === null && station.rain_48h === null);
  stations.push(...allCedoc, ...noMeasureCedoc);
  const measureRows = [...liveRows, ...fallbackRows] as Json[];
  const withMeasureCount = new Set([...measureRows.filter((row) => {
    const variables = (row.variables ?? {}) as Json;
    const daily = ((variables.rain_today ?? {}) as Json).value ?? row.rain_today;
    const rolling = ((variables.rain_48h ?? {}) as Json).value ?? row.rain_48h;
    return num(daily) !== null || num(rolling) !== null;
  }).map((row) => String(row.station_id ?? row.name)), ...liveRows.map((row) => String(row.station_id ?? row.name))]).size;
  const siteCount = new Set([
    ...sites.map((site) => String(site.station_id ?? site.name)),
    ...rows.map((station) => station.id.replace(/^cedoc:/, "")),
  ]).size;
  opts.with_measure_count = withMeasureCount;
  opts.without_measure_count = Math.max(0, siteCount - withMeasureCount);
  const stationCoverage = (live.station_coverage ?? {}) as Json;
  const coverage = (live.coverage ?? {}) as Json;
  opts.unreachable_count = num(stationCoverage.unreachable) ?? num(coverage.unreachable) ?? 0;
  networks.push(status("cedoc", "CEDOC Pluviometri", (live.source as string) ?? "Sardegna CEDOC / ADIS", allCedoc, payload, opts));
  return { server_time: iso(now)!, local_day: today, stations, networks };
}

// ---------------------------------------------------------------- alerts
let lastValidAlerts: AlertsResponse | null = null;
export async function getAlerts(): Promise<AlertsResponse> {
  const { data, retained } = await getJson<Json>("data/meteoalarm.json", 300);
  if (!data || !Array.isArray(data.warnings)) {
    if (lastValidAlerts) return { ...lastValidAlerts, degraded: true };
    return { source: "MeteoAlarm", feed_updated: null, generated_at: null, active_count: 0, upcoming_count: 0, max_level: 0, warnings: [], available: false };
  }
  const now = Date.now(), regions = (data.regions ?? {}) as Record<string, { geometry?: GeoJSON.Geometry }>;
  const out: AlertWarning[] = [];
  for (const w of (data.warnings as Json[]) ?? []) {
    const code = String(w.emma_id ?? "").toUpperCase(), area = String(w.area_desc ?? "");
    if (code !== "IT019" && !/\b(sardegna|sardinia)\b/i.test(area)) continue;
    const exp = parse(w.expires), level = num(w.level) ?? 0;
    if (level < 2 || !exp || exp.getTime() <= now) continue;
    const onset = parse(w.onset ?? w.effective);
    out.push({
      id: String(w.id), status: onset && onset.getTime() <= now ? "active" : "upcoming", level, level_name: String(w.level_name ?? ""),
      event: String(w.event ?? ""), type_name: (w.type_name as string) ?? null, area_desc: area, onset: iso(onset), expires: iso(exp),
      severity: (w.severity as string) ?? null, certainty: (w.certainty as string) ?? null, cap_url: (w.cap_url as string) ?? null,
      geometry: (w.geometry as GeoJSON.Geometry) ?? regions[code]?.geometry ?? null,
    });
  }
  out.sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || b.level - a.level || (a.onset ?? "").localeCompare(b.onset ?? ""));
  const feedTime = parse(data.feed_updated)?.getTime() ?? parse(data.generated_at)?.getTime() ?? now;
  const response: AlertsResponse = {
    source: "MeteoAlarm / EUMETNET", feed_updated: (data.feed_updated as string) ?? null, generated_at: (data.generated_at as string) ?? null,
    active_count: out.filter((a) => a.status === "active").length, upcoming_count: out.filter((a) => a.status === "upcoming").length,
    max_level: Math.max(0, ...out.map((a) => a.level)), warnings: out, available: true,
    degraded: retained || now - feedTime > 2 * 3600_000,
  };
  lastValidAlerts = response;
  return response;
}

// ---------------------------------------------------------------- AROME
// Published filenames are reused at each model run. A distinct URL per run is
// needed for browser, image-warp and React Query caches to reload the fields.
function aromeAsset(path: string, runTime: string): string {
  const url = DATA_BASE + path;
  return `${url}${url.includes("?") ? "&" : "?"}run=${encodeURIComponent(runTime)}`;
}

let numericProxyPromise: Promise<string> | null = null;
async function numericProxyBase(): Promise<string> {
  if (AROME_NUMERIC_PROXY) return AROME_NUMERIC_PROXY;
  if (!numericProxyPromise) {
    numericProxyPromise = getJson<Json>("data/arome/numeric-proxy.json", 300).then(({ data }) => {
      const value = typeof data?.url === "string" ? data.url : "";
      try {
        const url = new URL(value);
        return url.protocol === "https:" && url.pathname === "/" && url.hostname.endsWith(".workers.dev")
          ? url.origin : "";
      } catch {
        return "";
      }
    });
  }
  return numericProxyPromise;
}

function proxiedNumericField(field: AromeNumericField, proxyBase: string): AromeNumericField {
  if (!proxyBase) return field;
  const proxyUrl = (assetUrl: string) => {
    try {
      const source = new URL(assetUrl);
      const marker = "/releases/download/";
      const at = source.pathname.indexOf(marker);
      if (source.hostname !== "github.com" || at < 0) return assetUrl;
      const [tag, ...parts] = source.pathname.slice(at + marker.length).split("/");
      const filename = parts.join("/");
      if (!tag || !filename || filename.includes("..")) return assetUrl;
      return `${proxyBase}/numeric/${encodeURIComponent(tag)}/${encodeURIComponent(filename)}`;
    } catch {
      return assetUrl;
    }
  };
  return { ...field, url: proxyUrl(field.url), index_url: proxyUrl(field.index_url),
    shards: field.shards?.map((shard) => ({ ...shard, url: proxyUrl(shard.url), index_url: proxyUrl(shard.index_url) })) };
}

async function forecastJson(file = "forecast.json"): Promise<Json> {
  const { data } = await getJson<Json>(`data/arome/${file}`, 60);
  if (!data || !parse(data.run_time)) throw new Error("Catalogo AROME non disponibile");
  return data;
}

async function getAromeFrom(file: string): Promise<AromeResponse> {
  const d = await forecastJson(file);
  const proxyBase = await numericProxyBase();
  const run = parse(d.run_time)!;
  const runTime = iso(run)!;
  const frames: AromeFrame[] = ((d.frames as Json[]) ?? []).flatMap((f) => {
    const img = String(f.image ?? ""), vt = parse(f.valid_time);
    return /^data\/arome\/(?:runs\/[\w-]+\/)?precip_h\d{2}\.png$/.test(img) && vt
      ? [{ lead_hours: Number(f.lead_hours), valid_time: iso(vt)!, precip_url: aromeAsset(img, runTime), max_mm: num(f.max_mm) }] : [];
  });
  const horizon = Number(d.forecast_horizon_hours ?? 0);
  const parameters: AromeParameter[] = Object.entries((d.parameters ?? {}) as Record<string, Json>).map(([key, p]) => ({
    key, label: String(p.label ?? key), unit: String(p.unit ?? ""), group: String(p.group ?? ""), scale: String(p.scale ?? ""),
    stops: (p.stops as AromeParameter["stops"]) ?? [], phase_colors: (p.phase_colors as AromeParameter["phase_colors"]) ?? null,
  }));
  const tpl = aromeAsset(String(d.product_path_template ?? "data/arome/products/{parameter}/h{lead:02d}.webp"), runTime).replace("{lead:02d}", "{lead}");
  return {
    model: String(d.model ?? "AROME"), producer: String(d.producer ?? "Météo-France"), license: (d.license as string) ?? null,
    run_time: runTime, generated_at: (d.generated_at as string) ?? null,
    run_age_hours: Math.round(((Date.now() - run.getTime()) / 3600000) * 10) / 10, horizon_hours: horizon,
    bounds: (d.bounds as [number, number][]) ?? [], domain_note: (d.domain_note as string) ?? null,
    product_url_template: tpl, parameters,
    numeric_fields: (d.numeric_fields && typeof d.numeric_fields === "object"
      ? Object.fromEntries(Object.entries(d.numeric_fields as Record<string, AromeNumericField>).map(([key, field]) => [key, proxiedNumericField(field, proxyBase)]))
      : undefined),
    hourly_precip_stops: Array.isArray(d.hourly_precip_stops)
      ? d.hourly_precip_stops as AromeResponse["hourly_precip_stops"] : undefined,
    frames, complete: d.publication_status === "complete" || horizon > 0 && frames.length === horizon,
    publication_status: String(d.publication_status ?? (frames.length >= horizon ? "complete" : "partial")) as AromeResponse["publication_status"],
  };
}

export const getArome = () => getAromeFrom("forecast.json");
export const getAromeComplete = () => getAromeFrom("forecast-complete.json");

export async function getWindMeta(): Promise<WindMeta> {
  const { data } = await getJson<Json>("data/arome/wind_vectors.json", 300);
  if (!data?.grid || !data.run_time) throw new Error("Vettori vento AROME non disponibili");
  const g = data.grid as Json;
  const runTime = iso(parse(data.run_time));
  if (!runTime) throw new Error("Corsa dei vettori vento AROME non valida");
  return {
    run_time: runTime,
    grid: { west: +g.west!, east: +g.east!, north: +g.north!, south: +g.south!, step_degrees: +g.step_degrees!, width: +g.width!, height: +g.height!, encoding: String(g.encoding), missing: num(g.missing) ?? -32768 },
    frames: ((data.frames as Json[]) ?? []).filter((f) => String(f.file).endsWith(".bin"))
      .map((f) => ({ lead_hours: Number(f.lead_hours), valid_time: String(f.valid_time), url: aromeAsset(String(f.file), runTime) })),
  };
}

// ---- Station vs model (numeric fields where available; no values are inferred from raster colors)
const pixelCache = new Map<string, Promise<ImageData | null>>();
function imageData(url: string): Promise<ImageData | null> {
  const hit = pixelCache.get(url);
  if (hit) return hit;
  const p = new Promise<ImageData | null>((res) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      const c = document.createElement("canvas");
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return res(null);
      ctx.drawImage(im, 0, 0);
      try { res(ctx.getImageData(0, 0, c.width, c.height)); } catch { res(null); }
    };
    im.onerror = () => res(null);
    im.src = url;
  });
  pixelCache.set(url, p);
  while (pixelCache.size > 6) pixelCache.delete(pixelCache.keys().next().value as string);
  return p;
}

function invert(rgb: number[], stops: [number, number[]][]): number | null {
  let bestD = Infinity, bestV: number | null = null;
  for (let j = 1; j < stops.length; j++) {
    const [v0, c0] = stops[j - 1], [v1, c1] = stops[j];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const d = (c0[0] + (c1[0] - c0[0]) * t - rgb[0]) ** 2 + (c0[1] + (c1[1] - c0[1]) * t - rgb[1]) ** 2 + (c0[2] + (c1[2] - c0[2]) * t - rgb[2]) ** 2;
      if (d < bestD) { bestD = d; bestV = v0 + (v1 - v0) * t; }
    }
  }
  return Math.sqrt(bestD) <= 14 ? bestV : null;
}

export async function getAromePointValue(
  lat: number, lon: number, url: string, bounds: [number, number][],
  key: string, label: string, unit: string, stops: [number, number[]][], maskUrl?: string, leadHours?: number,
): Promise<PointValue> {
  let value: number | null = null;
  let decimals = 1;
  let method = "dato numerico originale non disponibile";
  const catalog = await forecastJson("forecast-complete.json");
  const rawNumeric = (catalog.numeric_fields as Record<string, AromeNumericField> | undefined)?.[key];
  const proxyBase = await numericProxyBase();
  const numeric = rawNumeric ? proxiedNumericField(rawNumeric, proxyBase) : undefined;
  if (numeric && Number.isFinite(leadHours)) {
    try {
      value = await sampleNumericPoint(numeric, lon, lat, leadHours!);
      decimals = Math.min(3, Math.max(0, Math.ceil(-Math.log10(numeric.scale))));
      method = `cella nativa AROME 0,01° · quantizzazione ±${numeric.max_quantization_error} ${unit}`;
    } catch { method = "dato numerico originale temporaneamente non raggiungibile"; }
  }
  return { key, label, unit, value: value === null ? null : Number(value.toFixed(decimals)), direction_deg: null, method };
}

type NumericTileEntry = { x: number; y: number; width: number; height: number; offset: number; compressed_bytes: number };
type NumericIndex = { frames: { lead_hours: number; tiles: NumericTileEntry[] }[] };
const numericIndexCache = new Map<string, Promise<NumericIndex>>();
const numericTileCache = new Map<string, Promise<number | null>>();

async function sampleNumericPoint(field: AromeNumericField, lon: number, lat: number, lead: number): Promise<number | null> {
  const g = field.grid;
  if (lon < g.west || lon > g.east || lat < g.south || lat > g.north) return null;
  const shard = field.shards?.find((item) => item.frames.some((frame) => frame.lead_hours === lead));
  const indexUrl = shard?.index_url ?? field.index_url;
  const packUrl = shard?.url ?? field.url;
  let indexTask = numericIndexCache.get(indexUrl);
  if (!indexTask) {
    indexTask = fetch(indexUrl).then((r) => { if (!r.ok) throw new Error("indice numerico non disponibile"); return r.json() as Promise<NumericIndex>; })
      .catch((error) => { numericIndexCache.delete(indexUrl); throw error; });
    numericIndexCache.set(indexUrl, indexTask);
    while (numericIndexCache.size > 12) numericIndexCache.delete(numericIndexCache.keys().next().value as string);
  }
  const index = await indexTask;
  const frame = index.frames.find((f) => f.lead_hours === lead);
  if (!frame) return null;
  const x = Math.round((lon - g.west) / g.step_degrees);
  const y = Math.round((g.north - lat) / g.step_degrees);
  const tileSize = field.tile_size;
  const tx = Math.floor(x / tileSize) * tileSize, ty = Math.floor(y / tileSize) * tileSize;
  const tile = frame.tiles.find((t) => t.x === tx && t.y === ty);
  if (!tile) return null;
  const localX = x - tile.x, localY = y - tile.y;
  const key = `${packUrl}|${lead}|${tile.x}|${tile.y}`;
  let task = numericTileCache.get(key);
  if (!task) {
    task = (async () => {
      const end = tile.offset + tile.compressed_bytes - 1;
      const response = await fetch(packUrl, { headers: { Range: `bytes=${tile.offset}-${end}` } });
      if (response.status !== 206) throw new Error("la fonte non supporta richieste Range");
      const raw = await new Response(response.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      const h = tile.height, w = tile.width, count = h * w, maskBytes = Math.ceil(count / 8);
      const bytes = new Uint8Array(raw);
      if (field.dtype === "u1") {
        const valid = (bytes[localY * w + localX >> 3] & (1 << ((localY * w + localX) & 7))) !== 0;
        if (!valid) return null;
        return bytes[maskBytes + localY * w + localX] * field.scale + field.offset;
      }
      const localIndex = localY * w + localX;
      const valid = (bytes[1 + (localIndex >> 3)] & (1 << (localIndex & 7))) !== 0;
      if (!valid) return null;
      const deltaBytesPerCell = bytes[0];
      if (deltaBytesPerCell !== 2 && deltaBytesPerCell !== 4) throw new Error("codifica delta non riconosciuta");
      const originsAt = 1 + maskBytes;
      const deltaAt = originsAt + h * 2;
      const view = new DataView(raw);
      let code = view.getUint16(originsAt + localY * 2, true);
      for (let col = 1; col <= localX; col++) {
        const offset = deltaAt + (localY * w + col) * deltaBytesPerCell;
        code += deltaBytesPerCell === 2 ? view.getInt16(offset, true) : view.getInt32(offset, true);
      }
      if (field.circular_period) {
        const periodCodes = Math.round(field.circular_period / field.scale);
        code = ((code % periodCodes) + periodCodes) % periodCodes;
      }
      return code * field.scale + field.offset;
    })().catch(() => { numericTileCache.delete(key); return null; });
    numericTileCache.set(key, task);
    while (numericTileCache.size > 32) numericTileCache.delete(numericTileCache.keys().next().value as string);
  }
  return task;
}

/** Decode AROME gust palette on the coarser U/V vector grid once per forecast frame. */
const gustGridCache = new Map<string, Promise<Float32Array | null>>();
export function getGustGrid(url: string, grid: WindGrid, bounds: [number, number][], stops: [number, number[]][]): Promise<Float32Array | null> {
  const cached = gustGridCache.get(url);
  if (cached) return cached;
  const task = imageData(url).then((img) => {
    if (!img || bounds.length < 2) return null;
    const [[south, west], [north, east]] = bounds;
    const values = new Float32Array(grid.width * grid.height);
    values.fill(NaN);
    for (let y = 0; y < grid.height; y++) {
      const lat = grid.north - y * grid.step_degrees;
      if (lat < south || lat > north) continue;
      const py = Math.min(img.height - 1, Math.max(0, Math.floor(((north - lat) / (north - south)) * img.height)));
      for (let x = 0; x < grid.width; x++) {
        const lon = grid.west + x * grid.step_degrees;
        if (lon < west || lon > east) continue;
        const px = Math.min(img.width - 1, Math.max(0, Math.floor(((lon - west) / (east - west)) * img.width)));
        const i = (py * img.width + px) * 4;
        if (img.data[i + 3] > 0) values[y * grid.width + x] = invert([img.data[i], img.data[i + 1], img.data[i + 2]], stops) ?? NaN;
      }
    }
    return values;
  });
  gustGridCache.set(url, task);
  while (gustGridCache.size > 4) gustGridCache.delete(gustGridCache.keys().next().value as string);
  return task;
}

const POINT_PARAMS = ["t2m", "rh2m", "wind10", "winddir10", "gust10"];
export async function getModelPoint(lat: number, lon: number, at: string): Promise<ModelPoint> {
  const d = await forecastJson();
  const proxyBase = await numericProxyBase();
  const target = parse(at) ?? new Date();
  const frames = ((d.frames as Json[]) ?? []).map((f) => ({ f, vt: parse(f.valid_time) })).filter((x) => x.vt) as { f: Json; vt: Date }[];
  if (!frames.length) throw new Error("Nessuna scadenza AROME");
  const best = frames.reduce((a, b) => (Math.abs(b.vt.getTime() - target.getTime()) < Math.abs(a.vt.getTime() - target.getTime()) ? b : a));
  const offset = (best.vt.getTime() - target.getTime()) / 60000;
  if (Math.abs(offset) > 90) throw new Error("Orario fuori dall'intervallo coperto dalla corsa AROME");
  const lead = Number(best.f.lead_hours);
  const params = (d.parameters ?? {}) as Record<string, Json>;

  const color = async (key: string): Promise<PointValue | null> => {
    const p = params[key];
    const rawNumeric = (d.numeric_fields as Record<string, AromeNumericField> | undefined)?.[key];
    const numeric = rawNumeric ? proxiedNumericField(rawNumeric, proxyBase) : undefined;
    if (!p && !numeric) return null;
    let value: number | null = null;
    let method = "dato numerico originale non disponibile";
    let decimals = 1;
    if (numeric) {
      try {
        value = await sampleNumericPoint(numeric, lon, lat, lead);
        decimals = Math.min(3, Math.max(0, Math.ceil(-Math.log10(numeric.scale))));
        method = `cella nativa AROME 0,01° · quantizzazione ±${numeric.max_quantization_error} ${String(p?.unit ?? "")}`;
      } catch { method = "dato numerico originale temporaneamente non raggiungibile"; }
    }
    return { key, label: String(p?.label ?? key), unit: String(p?.unit ?? ""), value: value === null ? null : Number(value.toFixed(decimals)), direction_deg: null, method };
  };
  const values = (await Promise.all(POINT_PARAMS.map(color))).filter(Boolean) as PointValue[];

  return {
    run_time: iso(parse(d.run_time))!, lead_hours: lead, valid_time: iso(best.vt)!, offset_min: Math.round(offset * 10) / 10, values,
    note: "Valori previsti letti dai campi numerici originali disponibili alla risoluzione di griglia 0,01°. Se il campo manca o non è raggiungibile, il valore è indicato come non disponibile. Previsione, non osservazione.",
  };
}

// ---------------------------------------------------------------- radar / FRP / rain48
export async function getDpcAccumulationTime(product: string, signal?: AbortSignal): Promise<string> {
  const r = await fetch(`${RADAR_API}/findLastProductByType?type=${encodeURIComponent(product)}&lang=it`, { cache: "no-store", signal });
  if (!r.ok) throw new Error("Accumulo Radar-DPC non disponibile");
  const ms = Number(((await r.json()) as { lastProducts?: { time: number }[] }).lastProducts?.[0]?.time);
  if (!Number.isFinite(ms)) throw new Error("Timestamp dell'accumulo non disponibile");
  return new Date(ms).toISOString();
}

export async function getRadar(product: string, signal?: AbortSignal): Promise<RadarFrames> {
  const r = await fetch(`${RADAR_API}/findLastProductByType?type=${product}&lang=it`, { cache: "no-store", signal });
  if (!r.ok) throw new Error("Radar-DPC non disponibile");
  const raw = ((await r.json()) as { lastProducts?: { time: number | null }[] }).lastProducts?.[0]?.time;
  const ms = raw == null ? NaN : Number(raw);
  if (!Number.isFinite(ms)) throw new Error("Timestamp del prodotto DPC non disponibile");
  const frames = Array.from({ length: 37 }, (_, i) => iso(new Date(ms - (36 - i) * 5 * 60000))!);
  return { product, latest_time: iso(new Date(ms))!, step_minutes: 5, frames };
}

export async function getFrp(): Promise<FrpResponse> {
  const d = ((await getJson<Json>("data/frp.json", 300)).data ?? {}) as Json;
  const detections: FireDetection[] = ((d.features as Json[]) ?? []).flatMap((f) => {
    const g = (f.geometry ?? {}) as { type?: string; coordinates?: number[] }, p = (f.properties ?? {}) as Json;
    return g.type === "Point" && g.coordinates && g.coordinates.length >= 2
      ? [{ lon: g.coordinates[0], lat: g.coordinates[1], frp_mw: num(p.frp ?? p.frp_mw ?? p.FRP), confidence: p.confidence != null ? String(p.confidence) : null, time: (p.time ?? p.datetime ?? null) as string | null }] : [];
  });
  return { source: String(d.source ?? "EUMETSAT"), product: String(d.product ?? "MTG FCI FRP"), generated_at: (d.generated_at as string) ?? null,
    window_minutes: num(d.window_minutes), latest_detection: (d.latest_detection as string) ?? null, detections };
}

export async function getRain48(): Promise<Rain48Response> {
  const d = ((await getJson<Json>("data/rain_48h.json", 300)).data ?? {}) as Json;
  const n = ((d.stations as unknown[]) ?? []).length;
  return { generated_at: (d.generated_at as string) ?? null, description: (d.description as string) ?? null, coverage_note: (d.coverage_note as string) ?? null, station_count: n, operational: n > 0 };
}

// ---------------------------------------------------------------- terrain elevation estimates
// station_elevations.json (published by the data repo): ground elevation at the coordinates from the
// Regione Sardegna DTM 10 m (fallback SRTM 30 m) — terrain height, NOT the declared sensor elevation.
let elevPromise: Promise<Map<string, { elev: number; source: string }>> | null = null;
function getElevations() {
  if (!elevPromise) {
    elevPromise = getJson<Json>("data/station_elevations.json", 86400).then(({ data }) => {
      const m = new Map<string, { elev: number; source: string }>();
      for (const s of ((data?.stations as Json[]) ?? [])) {
        const e = num(s.elev);
        if (e === null) continue;
        const v = { elev: e, source: s.method === "regional_dtm_10m" ? "dtm10" : s.method === "srtm30m" ? "srtm30" : String(s.method ?? "stima") };
        if (s.station_id) m.set(`${s.network}|${s.station_id}`, v);
        if (s.name) m.set(`${s.network}|${s.name}`, v);
      }
      return m;
    }).catch(() => { elevPromise = null; return new Map(); });
  }
  return elevPromise;
}

/** Last-resort terrain estimate for stations absent from the published dataset: Mapterhorn terrarium DEM (z12). */
export async function getDemElevation(lat: number, lon: number): Promise<number | null> {
  const z = 12, size = 512, n = 2 ** z;
  const px = ((lon + 180) / 360) * n * size;
  const latR = (lat * Math.PI) / 180;
  const py = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n * size;
  const tx = Math.floor(px / size), ty = Math.floor(py / size);
  const r = await fetch(`https://tiles.mapterhorn.com/${z}/${tx}/${ty}.webp`);
  if (!r.ok) return null;
  const bmp = await createImageBitmap(await r.blob());
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(bmp, 0, 0);
  const [R, G, B, A] = ctx.getImageData(Math.floor(px - tx * size), Math.floor(py - ty * size), 1, 1).data;
  if (A === 0) return null;
  return Math.round(R * 256 + G + B / 256 - 32768);
}

// ---------------------------------------------------------------- station 24 h history
export interface HistoryPoint { t: number; temp: number | null; rain: number | null }
export interface StationHistory {
  points: HistoryPoint[]; // epoch ms, °C, daily rain counter mm
  tempSource: string | null; rainSource: string | null; generatedAt: string | null; tempPublished: boolean;
  retained?: boolean;
}

const previousStationHistory = new Map<string, (number | null)[][]>();

export async function getStationHistory(s: Station, _signal?: AbortSignal): Promise<StationHistory> {
  const key = s.id.replace(/^([^:]+):/, "$1|");
  const [hist, rain] = await Promise.all([getJson<Json>("data/station_history_24h.json", 300), getJson<Json>("data/rain_history.json", 300)]);
  const cut = Date.now() - 24 * 3600_000;
  const points = new Map<number, HistoryPoint>();
  const at = (t: number) => points.get(t) ?? points.set(t, { t, temp: null, rain: null }).get(t)!;
  // station_history_v1: [epoch_min, temp_tenths|null, rain_today_tenths|null] — real observation times
  const rawHistory = (hist.data?.series as Record<string, (number | null)[][]> | undefined)?.[key];
  const hs = rawHistory ?? previousStationHistory.get(key) ?? [];
  if (rawHistory) previousStationHistory.set(key, rawHistory);
  for (const [m, t10, r10] of hs) {
    const t = Number(m) * 60000;
    if (t < cut || t > Date.now()) continue;
    if (t10 != null) at(t).temp = t10 / 10;
    if (r10 != null) at(t).rain = r10 / 10;
  }
  let rainSource: string | null = hs.some((p) => p[2] != null) ? "station_history_24h.json" : null;
  {
    // daily_counter_timeseries_v1 (rain 48 h chain): [epoch_min, rain_today_tenths]
    const rs = ((rain.data?.series ?? {}) as Record<string, number[][]>);
    const series = rs[key] ?? rs[`${s.network}|${s.name}`] ?? [];
    for (const [m, r10] of series) { const t = m * 60000; if (t >= cut && t <= Date.now() && at(t).rain === null) at(t).rain = r10 / 10; }
    if (series.length) rainSource = rainSource ? `${rainSource}, rain_history.json` : "rain_history.json";
  }
  return {
    points: [...points.values()].sort((a, b) => a.t - b.t),
    tempSource: hs.some((p) => p[1] != null) ? "station_history_24h.json" : null, rainSource,
    generatedAt: (hist.data?.generated_at as string) ?? (rain.data?.generated_at as string) ?? null,
    tempPublished: !!hist.data, retained: hist.retained || rain.retained || !rawHistory,
  };
}

// ---------------------------------------------------------------- EUMETNET OPERA (RadarEU NIMBUS rain-rate tiles)
export const OPERA_TILE_BASE = "https://tiles.radareu.cz/tiles/nimbus/rate/";
export const operaStamp = (iso: string) => {
  const x = new Date(iso), p = (n: number) => String(n).padStart(2, "0");
  return `${x.getUTCFullYear()}${p(x.getUTCMonth() + 1)}${p(x.getUTCDate())}T${p(x.getUTCHours())}${p(x.getUTCMinutes())}`;
};
const operaProbe = (d: Date) => new Promise<boolean>((res) => {
  const im = new Image();
  const t = window.setTimeout(() => res(false), 4000);
  im.onload = () => { clearTimeout(t); res(im.naturalWidth > 0); };
  im.onerror = () => { clearTimeout(t); res(false); };
  im.src = `${OPERA_TILE_BASE}${operaStamp(d.toISOString())}/0/0/0.png?probe=${Math.floor(Date.now() / 60000)}`;
});

export async function getOpera(_signal?: AbortSignal): Promise<RadarFrames> {
  const step = 15 * 60000, start = Math.floor(Date.now() / step) * step;
  let latest: Date | null = null;
  for (let i = 0; i < 16 && !latest; i++) { const d = new Date(start - i * step); if (await operaProbe(d)) latest = d; }
  if (!latest) throw new Error("OPERA: nessun frame disponibile");
  const cands = Array.from({ length: 12 }, (_, i) => new Date(latest!.getTime() - (11 - i) * step));
  const ok = await Promise.all(cands.map((d, i) => (i === 11 ? true : operaProbe(d))));
  const frames = cands.filter((_, i) => ok[i]).map((d) => iso(d)!); // only frames that really exist
  return { product: "OPERA", latest_time: iso(latest)!, step_minutes: 15, frames };
}

// ---------------------------------------------------------------- EUMETSAT MTG
// Use the documented, shared EUMETView WMS endpoint for catalog discovery.
// Layer-specific endpoints remain in GetMap URLs. Coalesce catalog requests so
// stacked products and rapid toggles cannot fan out into one request per layer.
const EUMETVIEW_CAPABILITIES = "https://view.eumetsat.int/geoserver/ows?service=WMS&request=GetCapabilities&version=1.3.0";
let eumetCapabilitiesCache: { expiresAt: number; promise: Promise<Document> } | null = null;

async function getEumetCapabilities(): Promise<Document> {
  if (eumetCapabilitiesCache && eumetCapabilitiesCache.expiresAt > Date.now()) return eumetCapabilitiesCache.promise;
  const promise = fetch(EUMETVIEW_CAPABILITIES, { cache: "no-store", signal: AbortSignal.timeout(15_000) })
    .then(async (response) => {
      if (!response.ok) throw new Error(`EUMETView GetCapabilities HTTP ${response.status}`);
      const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
      if (xml.getElementsByTagName("parsererror").length || xml.documentElement?.localName?.toLowerCase() !== "wms_capabilities") {
        throw new Error("Risposta GetCapabilities EUMETView non valida");
      }
      return xml;
    });
  eumetCapabilitiesCache = { expiresAt: Date.now() + 60_000, promise };
  try {
    return await promise;
  } catch (error) {
    if (eumetCapabilitiesCache?.promise === promise) eumetCapabilitiesCache = null;
    throw error;
  }
}

const SAT: Record<string, [string, string, string, string, number, boolean]> = {
  truecolour: ["mtg_fd:rgb_truecolour", "MTG FCI True Colour RGB", "© EUMETSAT · MTG FCI True Colour RGB", "image/jpeg", 10, true],
  ir105: ["mtg_fd:ir105_hrfi", "MTG FCI IR10.5 µm HRFI", "© EUMETSAT · MTG FCI HRFI IR10.5 µm", "image/jpeg", 10, false],
  vis06: ["mtg_fd:vis06_hrfi", "MTG FCI VIS0.6 µm HRFI", "© EUMETSAT · MTG FCI HRFI VIS0.6 µm", "image/jpeg", 10, true],
  cloudphase: ["mtg_fd:rgb_cloudphase", "MTG Cloud Phase RGB", "© EUMETSAT · MTG FCI Cloud Phase RGB", "image/jpeg", 10, true],
  snowfog: ["mtg_fd:rgb_snow", "MTG Day Snow Fog RGB", "© EUMETSAT · MTG Day Snow Fog RGB", "image/jpeg", 10, true],
  preciprate: ["mtg_fd:h40b", "H SAF H40B Precipitation Rate", "© EUMETSAT / H SAF · H40B", "image/png", 10, false],
  li: ["mtg_fd:li_afa", "MTG LI · Area dei lampi (AFA)", "© EUMETSAT · MTG LI Accumulated Flash Area", "image/png", 5, false],
};

export function satelliteTimes(text: string, retentionMinutes: number, _stepMinutes: number): { frames: string[] } {
  const intervals: { start: number; end: number; step: number }[] = [];
  const isolated: number[] = [];
  let latest = Number.NEGATIVE_INFINITY;
  for (const part of text.split(",").map((value) => value.trim()).filter(Boolean)) {
    const [first, last, duration] = part.split("/");
    const start = Date.parse(first ?? "");
    if (!Number.isFinite(start)) continue;
    if (!last) { isolated.push(start); latest = Math.max(latest, start); continue; }
    const end = Date.parse(last);
    const match = duration?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
    if (!Number.isFinite(end) || !match) continue;
    const intervalMs = (Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)) * 1000;
    if (intervalMs <= 0 || end < start) continue;
    const lastPublished = start + Math.floor((end - start) / intervalMs) * intervalMs;
    intervals.push({ start, end: lastPublished, step: intervalMs });
    latest = Math.max(latest, lastPublished);
  }
  if (!Number.isFinite(latest)) return { frames: [] };
  const cutoff = latest - Math.max(0, retentionMinutes) * 60_000;
  const instants = new Set<number>(isolated.filter((at) => at >= cutoff && at <= latest));
  // Enumerate only source timestamps inside the requested window. EUMETSAT advertises
  // multi-year ranges, so expanding the entire archive can exhaust the browser stack.
  for (const { start, end, step } of intervals) {
    const firstIndex = Math.max(0, Math.ceil((cutoff - start) / step));
    const lastIndex = Math.floor((Math.min(end, latest) - start) / step);
    for (let index = firstIndex; index <= lastIndex; index++) instants.add(start + index * step);
  }
  return { frames: [...instants].sort((a, b) => a - b).map((at) => new Date(at).toISOString()) };
}

function satelliteDomain(xml: Document, layer: string): [number, number][] {
  const node = satelliteLayerNode(xml, layer);
  let current: Element | null = node ?? null;
  while (current) {
    const box = Array.from(current.children).find((c) => c.localName === "EX_GeographicBoundingBox");
    if (box) {
      const value = (name: string) => Number(Array.from(box.children).find((c) => c.localName === name)?.textContent);
      const w = value("westBoundLongitude"), e = value("eastBoundLongitude"), south = value("southBoundLatitude"), north = value("northBoundLatitude");
      if ([w,e,south,north].every(Number.isFinite) && w < e && south < north) return [[Math.max(-85, south),w],[Math.min(85,north),e]];
    }
    current = current.parentElement;
  }
  throw new Error("Estensione geografica satellitare non disponibile");
}

/** Resolve metadata from the requested WMS layer, including inherited times. */
function satelliteLayerNode(xml: Document, layer: string): Element | null {
  const layers = Array.from(xml.getElementsByTagNameNS("*", "Layer"));
  const nameOf = (node: Element) => Array.from(node.children).find((child) => child.localName === "Name")?.textContent?.trim();
  const exact = layers.find((node) => nameOf(node) === layer);
  if (exact) return exact;
  const suffix = layer.split(":").at(-1);
  return layers.find((node) => nameOf(node)?.split(":").at(-1) === suffix) ?? null;
}

function satelliteTimeDimension(xml: Document, layer: string): Element | null {
  let current = satelliteLayerNode(xml, layer);
  while (current) {
    const dimension = Array.from(current.children).find((child) =>
      (child.localName === "Dimension" || child.localName === "Extent") && child.getAttribute("name")?.toLowerCase() === "time");
    if (dimension) return dimension;
    current = current.parentElement;
  }
  return null;
}

const LI_AFA_WMS = "https://view.eumetsat.int/geoserver/mtg_fd/li_afa/ows";

async function getLightningAfa(_signal?: AbortSignal): Promise<SatelliteFrames> {
  // Empty transparent maps are valid observations, not missing frames.
  const xml = await getEumetCapabilities();
  const dimension = satelliteTimeDimension(xml, "mtg_fd:li_afa");
  const interval = dimension?.textContent?.trim().split("/") ?? [];
  const latest = dimension?.getAttribute("default") ?? interval[1];
  const end = Date.parse(latest ?? ""), start = Date.parse(interval[0] ?? "");
  if (!Number.isFinite(end) || interval[2] !== "PT5M") throw new Error("Catalogo temporale LI AFA non valido");
  const step = 5 * 60_000;
  const frames = Array.from({ length: 25 }, (_, i) => end - (24 - i) * step)
    .filter((time) => !Number.isFinite(start) || time >= start)
    .map((time) => new Date(time).toISOString());
  return { product: "li", label: "MTG LI · Area dei lampi (AFA)", layer: "li_afa",
    attribution: "© EUMETSAT · MTG LI Accumulated Flash Area", format: "image/png",
    step_minutes: 5, wms_url: LI_AFA_WMS, bounds: satelliteDomain(xml, "li_afa"),
    frames, latest: new Date(end).toISOString(), daytime_only: false };
}

async function getRgbSatellite(product: string, _signal?: AbortSignal): Promise<SatelliteFrames> {
  const cloud = product === "cloudtype";
  const layer = cloud ? "rgb_cloudtype" : "rgb_geocolour";
  const wms_url = `https://view.eumetsat.int/geoserver/mtg_fd/${layer}/ows`;
  const xml = await getEumetCapabilities();
  const dimension = satelliteTimeDimension(xml, `mtg_fd:${layer}`);
  const parts = dimension?.textContent?.trim().split("/") ?? [];
  const end = Date.parse(dimension?.getAttribute("default") ?? parts[1] ?? "");
  const minutes = Number(parts[2]?.match(/^PT(\d+)M$/)?.[1]);
  if (!Number.isFinite(end) || !minutes) throw new Error("Catalogo temporale RGB non valido");
  const label = cloud ? "MTG Cloud Type RGB" : "MTG GeoColour RGB";
  const frames = Array.from({ length: 19 }, (_, i) => new Date(end - (18-i)*minutes*60000).toISOString());
  return { product, label, layer, attribution: `© EUMETSAT · ${label}`, format: "image/png", step_minutes: minutes,
    wms_url, bounds: satelliteDomain(xml, layer), frames, latest: new Date(end).toISOString(), daytime_only: cloud };
}

async function getRdtSatellite(_signal?: AbortSignal): Promise<SatelliteFrames> {
  const wms_url = "https://view.eumetsat.int/geoserver/msg_fes/rdt/ows";
  const xml = await getEumetCapabilities();
  const dimension = satelliteTimeDimension(xml, "msg_fes:rdt");
  const parts = dimension?.textContent?.trim().split("/") ?? [];
  const end = Date.parse(dimension?.getAttribute("default") ?? parts[1] ?? "");
  const start = Date.parse(parts[0] ?? "");
  if (!Number.isFinite(end) || parts[2] !== "PT15M") throw new Error("Catalogo temporale RDT non valido");
  const frames = Array.from({ length: 13 }, (_, i) => end - (12 - i) * 15 * 60000)
    .filter((t) => !Number.isFinite(start) || t >= start).map((t) => new Date(t).toISOString());
  return { product: "rdt", label: "RDT · Celle temporalesche", layer: "rdt", attribution: "© EUMETSAT / NWC SAF · Rapidly Developing Thunderstorms",
    format: "image/png", step_minutes: 15, wms_url, bounds: satelliteDomain(xml, "rdt"), frames,
    latest: new Date(end).toISOString(), daytime_only: false };
}

async function getMsgRgbSatellite(product: "eview" | "airmass", _signal?: AbortSignal): Promise<SatelliteFrames> {
  const layer = product === "eview" ? "rgb_eview" : "rgb_airmass";
  const label = product === "eview" ? "MSG European HRV RGB" : "MSG Airmass RGB";
  const wms_url = `https://view.eumetsat.int/geoserver/msg_fes/${layer}/ows`;
  const xml = await getEumetCapabilities();
  const dimension = satelliteTimeDimension(xml, `msg_fes:${layer}`);
  const parts = dimension?.textContent?.trim().split("/") ?? [];
  const end = Date.parse(dimension?.getAttribute("default") ?? parts[1] ?? "");
  if (!Number.isFinite(end)) throw new Error("Catalogo temporale MSG RGB non valido");
  const frames = satelliteTimes(dimension?.textContent ?? "", 180, 15).frames.filter((time) => Date.parse(time) <= end);
  if (!frames.length) throw new Error("Nessun fotogramma MSG RGB disponibile nelle ultime tre ore");
  const cadence = frames.length > 1 ? Math.round((Date.parse(frames.at(-1)!) - Date.parse(frames.at(-2)!)) / 60000) : 15;
  return { product, label, layer, attribution: `© EUMETSAT · ${label}`,
    format: "image/png", step_minutes: cadence, wms_url, bounds: satelliteDomain(xml, layer), frames,
    latest: frames.at(-1) ?? null, daytime_only: false };
}

export async function getSatellite(product: string, signal?: AbortSignal): Promise<SatelliteFrames> {
  if (product === "sandwich") {
    const [infrared, visible] = await Promise.all([
      getSatellite("ir105", signal),
      getSatellite("vis06", signal),
    ]);
    const visibleTimes = new Set(visible.frames);
    const frames = infrared.frames.filter((time) => visibleTimes.has(time));
    if (!frames.length) throw new Error("Nessun orario comune per VIS 0,6 µm e IR 10,5 µm");
    const bounds: [number, number][] = [
      [Math.max(infrared.bounds[0][0], visible.bounds[0][0]), Math.max(infrared.bounds[0][1], visible.bounds[0][1])],
      [Math.min(infrared.bounds[1][0], visible.bounds[1][0]), Math.min(infrared.bounds[1][1], visible.bounds[1][1])],
    ];
    if (bounds[0][0] >= bounds[1][0] || bounds[0][1] >= bounds[1][1]) throw new Error("Estensione comune VIS/IR non valida");
    return {
      ...infrared,
      product: "sandwich",
      label: "MTG Sandwich · VIS 0,6 µm + IR 10,5 µm",
      attribution: "© EUMETSAT · MTG FCI HRFI VIS0.6 µm + IR10.5 µm",
      // Use the common WMS endpoint for this two-channel product. The
      // per-layer endpoint serves IR10.5 as grayscale even when the
      // EUMETSAT convective-temperature style is requested.
      wms_url: "https://view.eumetsat.int/geoserver/wms",
      format: "image/png",
      bounds,
      frames,
      latest: frames.at(-1) ?? null,
      daytime_only: false,
      sandwich_visible: {
        wms_url: "https://view.eumetsat.int/geoserver/wms",
        layer: visible.layer,
        format: visible.format,
      },
    };
  }
  if (product === "eview" || product === "airmass") return getMsgRgbSatellite(product, signal);
  if (product === "rdt") return getRdtSatellite(signal);
  if (product === "truecolour" || product === "cloudtype") return getRgbSatellite(product, signal);
  if (product === "li") return getLightningAfa(signal);
  const def = SAT[product];
  if (!def) throw new Error("Prodotto satellitare non supportato");
  const [layer, label, attribution, format, step, day] = def;
  const wms_url = `https://view.eumetsat.int/geoserver/mtg_fd/${layer.split(":").at(-1)}/ows`;
  const xml = await getEumetCapabilities();
  const domain = satelliteDomain(xml, layer);
  // Read published times directly: probing 25 images delayed the first useful frame.
  const dimension = satelliteTimeDimension(xml, layer);
  const parts = dimension?.textContent?.trim().split("/") ?? [];
  const end = Date.parse(dimension?.getAttribute("default") ?? parts[1] ?? "");
  const minutes = Number(parts[2]?.match(/^PT(\d+)M$/)?.[1]) || step;
  if (!Number.isFinite(end)) throw new Error("Catalogo temporale satellitare non valido");
  // Keep every timestamp enumerated by the source catalogue in the rolling 3-hour window.
  const frames = satelliteTimes(dimension?.textContent ?? "", 180, minutes).frames.filter((time) => Date.parse(time) <= end);
  if (!frames.length) throw new Error("Nessun fotogramma satellitare disponibile nelle ultime tre ore");
  const cadence = frames.length > 1 ? Math.round((Date.parse(frames.at(-1)!) - Date.parse(frames.at(-2)!)) / 60000) : minutes;
  return { product, label, layer, attribution, format, step_minutes: cadence, wms_url, bounds: domain, frames, latest: frames.at(-1) ?? null, daytime_only: day };
}
