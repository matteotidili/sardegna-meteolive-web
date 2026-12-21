import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("leaflet", () => ({ default: {} }));

import { getAlerts, getArome, getAromeComplete, getRadar, getSatellite, getStationHistory, getStations, getWindMeta, satelliteTimes } from "./clientData";
import { rainWindowPeriod, colorFor, PARAM_BY_KEY, stationParameterLabel, valueOf } from "./meteo";

const oldRun = "2026-11-10T18:00:00Z";
const newRun = "2026-11-11T03:00:00Z";

function manifests(run: string) {
  return {
    forecast: {
      run_time: run,
      forecast_horizon_hours: 1,
      bounds: [[37, -12], [47, 16]],
      product_path_template: "data/arome/products/{parameter}/h{lead:02d}.webp",
      frames: [{ lead_hours: 1, valid_time: new Date(Date.parse(run) + 3600000).toISOString(), image: "data/arome/precip_h01.png" }],
    },
    wind: {
      run_time: run,
      grid: { west: -12, east: 16, north: 47, south: 37, step_degrees: 0.1, width: 281, height: 101, encoding: "interleaved_signed_int16_little_endian", missing: -32768 },
      frames: [{ lead_hours: 1, valid_time: new Date(Date.parse(run) + 3600000).toISOString(), file: "data/arome/wind_vectors/h01.bin" }],
    },
  };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("combines new station history with earlier rain and retains good series through a malformed response", async () => {
  const minute = Math.floor(Date.now() / 60000);
  const key = "dpcn-sardegna|Example";
  const station = { id: "dpcn-sardegna:Example", network: "dpcn-sardegna", name: "Example" } as import("./types").Station;
  let malformed = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("station_history_24h.json")
    ? malformed ? { format: "station_history_v1", series: [] } : {
      format: "station_history_v1", series: { [key]: [[minute - 5, 103, 0], [minute + 20, 210, 2]] },
    }
    : { format: "daily_counter_timeseries_v1", series: { [key]: [[minute - 50, 21], [minute - 5, 14]] } })));
  const history = await getStationHistory(station);
  expect(history.points).toEqual([
    { t: (minute - 50) * 60000, temp: null, rain: 2.1 },
    { t: (minute - 5) * 60000, temp: 10.3, rain: 0 },
  ]);
  expect(history.rainSource).toBe("station_history_24h.json, rain_history.json");
  malformed = true;
  await expect(getStationHistory(station)).resolves.toMatchObject({ points: history.points, retained: true });
});

it("loads the six timelines from the archived manifest without browser-side EUMETSAT catalog requests", async () => {
  const recent = new Date(Date.now() - 10 * 60_000).toISOString();
  const products = ["ir105", "vis06", "sandwich", "rdt", "geocolour", "cloudtype"].map((product) => ({
    product, label: product, layer: product, attribution: "EUMETSAT", format: "image/png", step_minutes: 10,
    wms_url: "https://view.eumetsat.int/geoserver/wms", bounds: [[29.5, -8], [48.2, 37.5]],
    frames: [recent], latest: recent, daytime_only: false,
    ...(product === "sandwich" ? { sandwich_visible: { wms_url: "https://view.eumetsat.int/geoserver/wms", layer: "mtg_fd:vis06_hrfi", format: "image/jpeg" } } : {}),
  }));
  const fetcher = vi.fn(async (_url: string) => Response.json({ products }));
  vi.stubGlobal("fetch", fetcher);
  const catalogs = await Promise.all(products.map(({ product }) => getSatellite(product)));
  expect(fetcher).toHaveBeenCalledOnce();
  expect(String(fetcher.mock.calls[0][0])).toBe("https://sardegna-meteolive-arome.matteotidili.workers.dev/satellite-manifest");
  expect(catalogs.map(({ product }) => product)).toEqual(["ir105", "vis06", "sandwich", "rdt", "geocolour", "cloudtype"]);
  expect(catalogs.every(({ frames }) => frames.length === 1)).toBe(true);
});

it("keeps the last validated satellite frames when the Worker returns an empty manifest or is offline", async () => {
  const now = Date.now();
  const product = {
    product: "ir105", label: "MTG Infrarosso HD", layer: "mtg_fd:ir105_hrfi", attribution: "EUMETSAT",
    format: "image/jpeg", step_minutes: 10, wms_url: "https://view.eumetsat.int/geoserver/mtg_fd/ir105_hrfi/ows",
    bounds: [[29.5, -8], [48.2, 37.5]], frames: [new Date(now - 12 * 60_000).toISOString()],
    latest: new Date(now - 12 * 60_000).toISOString(), daytime_only: false,
  };
  const values = new Map<string, string>([["sardegna-meteolive:satellite-manifest:v1", JSON.stringify({ products: [product] })]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  });
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ generatedAt: new Date(now).toISOString(), products: [{ ...product, frames: [], latest: null }] }))
    .mockResolvedValueOnce(new Response("offline", { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  vi.spyOn(Date, "now").mockReturnValue(now + 31_000);

  const emptyFallback = await getSatellite("ir105");
  expect(emptyFallback.frames).toEqual(product.frames);
  expect(emptyFallback.catalogRetained).toBe(true);
  expect(emptyFallback.latestAgeMinutes).toBe(12);

  vi.spyOn(Date, "now").mockReturnValue(now + 62_000);
  const outageFallback = await getSatellite("ir105");
  expect(outageFallback.frames).toEqual(product.frames);
  expect(outageFallback.catalogRetained).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("rejects retired satellite products without requesting EUMETSAT metadata", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  for (const product of ["cloudphase", "snowfog", "preciprate", "li"]) {
    await expect(getSatellite(product)).rejects.toThrow("Prodotto satellitare non supportato");
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it("keeps the source-published satellite cadence and gaps in the rolling three-hour window", () => {
  const { frames } = satelliteTimes(
    "2026-11-28T12:00:00Z/2026-11-28T12:10:00Z/PT5M,2026-11-28T12:20:00Z/2026-11-28T15:00:00Z/PT5M",
    180,
    30,
  );
  expect(frames).toHaveLength(36);
  expect(frames[0]).toBe("2026-11-28T12:00:00.000Z");
  expect(frames).not.toContain("2026-11-28T12:15:00.000Z");
  expect(frames.at(-1)).toBe("2026-11-28T15:00:00.000Z");
});

it("does not expand multi-year satellite archives outside the rolling window", () => {
  const { frames } = satelliteTimes(
    "2022-03-29T00:00:00Z/2026-11-29T07:30:00Z/PT15M",
    180,
    15,
  );
  expect(frames).toHaveLength(13);
  expect(frames[0]).toBe("2026-11-29T04:30:00.000Z");
  expect(frames.at(-1)).toBe("2026-11-29T07:30:00.000Z");
});

describe("AROME model-run changes", () => {
  it("keeps all complete-run frames when the published palette-version path contains dots", async () => {
    const paletteRun = "2026-12-10T18:00:00Z";
    const forecast = {
      ...manifests(paletteRun).forecast,
      forecast_horizon_hours: 51,
      publication_status: "complete",
      palette_version: "2026.12.10.2",
      frames: Array.from({ length: 51 }, (_, index) => {
        const lead = index + 1;
        return {
          lead_hours: lead,
          valid_time: new Date(Date.parse(paletteRun) + lead * 3600000).toISOString(),
          image: `data/arome/runs/20261210T180000Z-p2026.12.10.2/precip_h${String(lead).padStart(2, "0")}.png`,
        };
      }),
    };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(forecast)));

    const result = await getAromeComplete();
    expect(result.frames).toHaveLength(51);
    expect(result.frames[0].precip_url).toContain("/20261210T180000Z-p2026.12.10.2/precip_h01.png");
    expect(result.frames.at(-1)?.lead_hours).toBe(51);
    expect(result.complete).toBe(true);
  });

  it("loads a partial forecast horizon and keeps the previous complete catalogue available", async () => {
    const partial = { ...manifests(newRun).forecast, forecast_horizon_hours: 51, publication_status: "partial",
      frames: [1, 2, 3].map((lead) => ({ lead_hours: lead, valid_time: new Date(Date.parse(newRun) + lead * 3600000).toISOString(), image: `data/arome/runs/run/precip_h${String(lead).padStart(2, "0")}.png` })) };
    const complete = { ...manifests(oldRun).forecast, publication_status: "complete" };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(
      url.includes("forecast-complete.json") ? complete : url.includes("forecast.json") ? partial : { url: "" },
    ))));

    const latest = await getArome();
    const fallback = await getAromeComplete();
    expect(latest.publication_status).toBe("partial");
    expect(latest.complete).toBe(false);
    expect(latest.frames.map((frame) => frame.lead_hours)).toEqual([1, 2, 3]);
    expect(latest.frames[0].precip_url).toContain("/runs/run/precip_h01.png");
    expect(fallback.run_time).toBe(oldRun);
    expect(fallback.complete).toBe(true);
  });

  it("reloads raster and wind assets when filenames are reused for a new run", async () => {
    let run = oldRun;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const snapshot = manifests(run);
      return new Response(JSON.stringify(url.includes("wind_vectors.json") ? snapshot.wind : snapshot.forecast));
    }));

    const rasterBefore = await getArome();
    const windBefore = await getWindMeta();
    run = newRun;
    const rasterAfter = await getArome();
    const windAfter = await getWindMeta();

    expect(rasterAfter.run_time).toBe(windAfter.run_time);
    expect(rasterAfter.frames[0].precip_url).not.toBe(rasterBefore.frames[0].precip_url);
    expect(rasterAfter.product_url_template).not.toBe(rasterBefore.product_url_template);
    expect(windAfter.frames[0].url).not.toBe(windBefore.frames[0].url);
    for (const url of [rasterAfter.frames[0].precip_url, rasterAfter.product_url_template, windAfter.frames[0].url]) {
      expect(new URL(url).searchParams.get("run")).toBe(newRun);
    }
    expect(rasterAfter.product_url_template).toContain("{parameter}/h{lead}.webp");
    expect(windAfter.grid).toEqual(windBefore.grid);
    expect(windAfter.frames[0].valid_time).toBe("2026-11-11T04:00:00.000Z");
  });

  it("rejects wind metadata with an invalid run time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      ...manifests(oldRun).wind, run_time: "invalid",
    }))));
    await expect(getWindMeta()).rejects.toThrow("Corsa dei vettori vento AROME non valida");
  });
});

describe("CEDOC station measurements", () => {
  const source = "https://www.sardegnacedoc.it/idrografico";
  const at = new Date("2026-11-26T00:20:00Z");
  const catalog = (station_id: string) => ({ station_id, name: `Sito ${station_id}`, lat: 39.30139, lon: 8.56361 });
  const measurement = (value: number, observed_at: string, retained = false) =>
    ({ value, observed_at, fetched_at: "2026-11-26T00:15:00Z", unit: "mm", status: "fresh", retained, source_url: `${source}/stazione/451800` });
  const report = (stations: object[], extra: object = {}) => ({ stations, generated_at: "2026-11-26T00:16:00Z", ...extra });

  afterEach(() => vi.useRealTimers());

  it("uses only verified rolling totals, with independent periods and no zero for missing data", async () => {
    vi.useFakeTimers({ now: at });
    const observed = "2026-11-26T00:15:00Z";
    const rolling = (value: number, hours: number, start: string) => ({
      value, unit: "mm", observed_at: observed, fetched_at: observed, local_day: "2026-11-26",
      window_kind: "rolling_hours", window_hours: hours, period_start: start,
      source_url: `${source}/elaborazioni/451800/35523/20207`, status: "fresh",
      observed_at_basis: "sensor_continuous_series",
    });
    const stations = [
      { ...catalog("451800"), variables: {
        rain_3d: rolling(0, 72, "2026-11-23T00:15:00Z"),
        rain_4d: rolling(203.4, 96, "2026-11-22T00:15:00Z"),
      } },
      { ...catalog("426400"), rain_48h: 50, last: observed, variables: {
        rain_3d: { value: 50, observed_at: observed, unit: "mm", window_kind: "calendar_days", calendar_days: 3, period_start: "2026-11-23T23:00:00Z" },
      } },
    ];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
      url.includes("/cedoc.json?") ? report(stations) :
      url.includes("/cedoc_sites.json?") ? report(stations.map(({ station_id, name, lat, lon }) => ({ station_id, name, lat, lon }))) :
      { stations: [] }
    )));
    const data = await getStations();
    const first = data.stations.find((s) => s.id === "cedoc:451800")!;
    const missing = data.stations.find((s) => s.id === "cedoc:426400")!;
    expect(valueOf(first, PARAM_BY_KEY.rain_3d)).toBe(0);
    expect(valueOf(first, PARAM_BY_KEY.rain_4d)).toBe(203.4);
    expect(first.cedoc?.rain_4d).toMatchObject({ window_hours: 96, period_start: "2026-11-22T00:15:00Z" });
    expect(rainWindowPeriod(first, PARAM_BY_KEY.rain_4d)).toContain("riferimento CEDOC");
    expect(valueOf(missing, PARAM_BY_KEY.rain_3d)).toBeNull();
    expect(valueOf(missing, PARAM_BY_KEY.rain_4d)).toBeNull();
    expect(colorFor(PARAM_BY_KEY.rain_4d, 200)).toBe("#B91C1C");
  });

  it("excludes expired retained totals and empty live rows from current coverage", async () => {
    vi.useFakeTimers({ now: at });
    const old = "2026-11-20T00:15:00Z";
    const variables = {
      rain_48h: measurement(0, old, true),
      rain_3d: { ...measurement(8, old, true), window_kind: "rolling_hours", window_hours: 72,
        period_start: "2026-11-17T00:15:00Z" },
      rain_4d: { ...measurement(12, old, true), window_kind: "rolling_hours", window_hours: 96,
        period_start: "2026-11-16T00:15:00Z" },
    };
    const saved = { ...catalog("451800"), variables };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
      url.includes("/cedoc.json?") ? report([saved, catalog("505900"),
        { ...catalog("426400"), variables: { rain_48h: measurement(0, at.toISOString()) } }]) :
      url.includes("/cedoc_last_valid.json?") ? report([saved]) : { stations: [] }
    )));
    const data = await getStations();
    expect(data.stations.find(s => s.id === "cedoc:451800")).toMatchObject({
      rain_48h: null, rain_3d: null, rain_4d: null,
    });
    expect(data.stations.find(s => s.id === "cedoc:426400")?.rain_48h).toBe(0);
    expect(data.networks.find(n => n.key === "cedoc")).toMatchObject({
      with_measure_count: 1, without_measure_count: 2,
    });
  });

  it("merges live, historical and catalog rows by code, with separate times for each variable", async () => {
    vi.useFakeTimers({ now: at });
    let live: object | null = report([
      { ...catalog("451800"), name: "Iglesias RF", sensor_id: "35523", variables: {
        rain_48h: measurement(53.8, "2026-11-25T22:50:00Z"),
      } },
    ], { status: "degraded", coverage: { censused: 3, unreachable: 1 } });
    const archived = report([
      { ...catalog("451800"), sensor_id: "35523", variables: {
        rain_today: measurement(7, "2026-11-25T22:45:00Z"),
        rain_48h: measurement(46.8, "2026-11-25T22:45:00Z"),
      } },
      { ...catalog("426400"), last: "2026-11-24T09:35:00Z", rain_48h: 0, source_url: `${source}/sensore/426400/33147/20207` },
    ]);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/cedoc.json?")) return live === null ? new Response("", { status: 503 }) : Response.json(live);
      if (url.includes("/cedoc_last_valid.json?")) return Response.json(archived);
      if (url.includes("/cedoc_sites.json?")) return Response.json(report([catalog("451800"), catalog("426400"), catalog("505900")]));
      return Response.json({ stations: [] });
    }));

    const result = await getStations();
    const iglesias = result.stations.find((s) => s.id === "cedoc:451800")!;
    expect(iglesias).toMatchObject({
      name: "Iglesias", rain_48h: 53.8, rain_today: null,
      cedoc: {
        rain_48h: { value: 53.8, freshness: "fresh", retained: false },
        rain_today: { value: 7, local_day: "2026-11-25", observed_at: "2026-11-25T22:45:00Z", freshness: "historic", retained: true },
      },
    });
    expect(stationParameterLabel(iglesias, PARAM_BY_KEY.rain_today)).toBe("Pioggia del 25/11/2026");
    expect(result.stations.find((s) => s.id === "cedoc:426400")).toMatchObject({ freshness: "historic", rain_48h: 0 });
    expect(result.stations.find((s) => s.id === "cedoc:505900")).toMatchObject({ freshness: "unavailable", rain_48h: null });
    expect(result.networks.find((n) => n.key === "cedoc")).toMatchObject({
      status: "degraded", with_measure_count: 2, without_measure_count: 1, unreachable_count: 1,
    });

    live = null;
    const outage = await getStations();
    expect(outage.stations.find((s) => s.id === iglesias.id)?.cedoc?.rain_48h).toMatchObject({
      value: 53.8, freshness: "stale", retained: true, observed_at: "2026-11-25T22:50:00Z",
    });
    live = { error: "Invalid JSON object for this feed" };
    expect((await getStations()).stations.find((s) => s.id === iglesias.id)?.rain_48h).toBe(53.8);
  });
});


it("uses advertised satellite instants without filling gaps or moving the interval grid", () => {
  const frames = satelliteTimes("2026-11-26T10:00:00Z/2026-11-26T10:25:00Z/PT10M, 2026-11-26T10:47:00Z", 180, 10);
  expect(frames.frames).toEqual([
    "2026-11-26T10:00:00.000Z", "2026-11-26T10:10:00.000Z", "2026-11-26T10:20:00.000Z", "2026-11-26T10:47:00.000Z",
  ]);
});

it("preserves the verified station timestamp on malformed HTTP 200 and rejects fake zeros", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-26T11:00:00Z") });
  const good = {
    station_id: "audit-zero", name: "Zero valido", lat: 40, lon: 9,
    last: "2026-11-26T10:58:00Z", rain_today: 0, rain_rate: " ",
  };
  let payload: object = { stations: [
    { ...good, last: "2026-11-26T10:30:00Z", rain_today: 3 }, good,
    { ...good, station_id: "future", last: "2026-11-26T13:00:00Z", rain_today: [], gust_kmh: 22 },
  ] };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("/am.json?")) return Response.json(payload);
    return Response.json({ stations: [] });
  }));
  try {
    let result = await getStations();
    expect(result.stations.find((s) => s.id.endsWith(":audit-zero"))).toMatchObject({
      last: good.last, rain_today: 0, rain_rate: null, freshness: "fresh",
    });
    expect(result.stations.find((s) => s.id.endsWith(":future"))).toMatchObject({ last: null, rain_today: null });
    payload = { stations: "unknown schema" };
    result = await getStations();
    expect(result.stations.find((s) => s.id.endsWith(":audit-zero"))).toMatchObject({
      freshness: "stale", last: good.last, rain_today: 0,
    });
    expect(result.networks.find((row) => row.key === "aeronautica-militare")).toMatchObject({
      status: "degraded", using_last_valid: true,
    });
  } finally { vi.useRealTimers(); }
});


it("flags old MeteoAlarm data and retains its original dates through a schema failure", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-26T11:00:00Z") });
  const generated = "2026-11-26T08:00:00Z";
  let payload: object = { generated_at: generated, feed_updated: generated, warnings: [] };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload)));
  try {
    expect(await getAlerts()).toMatchObject({ available: true, degraded: true, generated_at: generated });
    payload = { warnings: "malformed" };
    expect(await getAlerts()).toMatchObject({ available: true, degraded: true, generated_at: generated, warnings: [] });
  } finally { vi.useRealTimers(); }
});

it("rejects an absent DPC timestamp rather than generating a 1970 radar archive", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ lastProducts: [{ productType: "VMI", time: null }] })));
  await expect(getRadar("VMI")).rejects.toThrow("Timestamp del prodotto DPC");
});
