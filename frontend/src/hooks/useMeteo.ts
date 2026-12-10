import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { decodeWind } from "@/lib/windFlow";
import {
  getAlerts, getArome, getAromeComplete, getDemElevation, getFrp, getModelPoint, getOpera, getRadar, getRain48, getSatellite, getStationHistory,
  getAromePointValue, getAromeCloudLayerPointValues, getDpcAccumulationTime, getGustGrid, getStations, getWindMeta,
} from "@/lib/clientData";
import type { PointValue, RadarFrames, Station, WindGrid } from "@/lib/types";
import { fetchThermalAnalysis, fetchThermalContours } from "@/lib/thermalMaps";
import { readStationSnapshot, STATION_SNAPSHOT_KEY, writeStationSnapshot } from "@/lib/offlineStations";

async function getStationsWithOfflineFallback() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    try {
      const cached = readStationSnapshot(localStorage.getItem(STATION_SNAPSHOT_KEY));
      if (cached) return cached;
    } catch { /* storage may be disabled in private browsing */ }
  }
  const data = await getStations();
  if (typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const updated = writeStationSnapshot(data, localStorage.getItem(STATION_SNAPSHOT_KEY));
      if (updated) localStorage.setItem(STATION_SNAPSHOT_KEY, updated);
    } catch { /* keep live observations available when storage is disabled or full */ }
  }
  return data;
}

export interface AromePointRequest {
  lat: number; lon: number; url: string; bounds: [number, number][];
  key: string; label: string; unit: string; stops: [number, [number, number, number]][]; maskUrl?: string; leadHours: number;
}

export const useAromePoint = (request: AromePointRequest | null) => useQuery<PointValue>({
  queryKey: ["arome-point", request?.url, request?.key, request?.leadHours, request?.lat.toFixed(4), request?.lon.toFixed(4)],
  enabled: !!request,
  staleTime: Infinity,
  retry: false,
  queryFn: async () => {
    if (request!.key === "cloud_layers") return {
      key: request!.key, label: request!.label, unit: request!.unit, value: null, direction_deg: null,
      method: "Composizione RGB dei tre strati; i valori sono percentuali distinte, non una copertura totale.",
      components: await getAromeCloudLayerPointValues(request!.lat, request!.lon, request!.bounds, request!.leadHours),
    };
    return getAromePointValue(request!.lat, request!.lon, request!.url, request!.bounds,
      request!.key, request!.label, request!.unit, request!.stops, request!.maskUrl, request!.leadHours);
  },
});

export const useStationHistory = (s: Station | null) =>
  useQuery({ queryKey: ["history", s?.id, s?.last], queryFn: () => getStationHistory(s!), enabled: !!s, staleTime: 5 * 60_000, retry: 1 });

/** Only for stations with neither a network elevation nor a published DTM estimate. */
export const useDemElevation = (s: Station | null) =>
  useQuery({ queryKey: ["dem", s?.id], queryFn: () => getDemElevation(s!.lat, s!.lon), enabled: !!s && s.elev === null, staleTime: Infinity, retry: false });

// All data is read directly by the browser (works as a static site on GitHub Pages).
// Observations: fast polling while the app is open; immediate refetch on tab focus
// (mobile reopen) and on network reconnect.
export const useStations = () =>
  useQuery({
    queryKey: ["stations"],
    queryFn: getStationsWithOfflineFallback,
    networkMode: "always",
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    retry: 1,
  });

export const useThermalAnalysis = (enabled: boolean) => useQuery({
  queryKey: ["thermal-analysis"], queryFn: fetchThermalAnalysis,
  enabled, staleTime: 60_000, refetchInterval: enabled ? 5 * 60_000 : false,
  refetchOnWindowFocus: "always", refetchOnReconnect: "always", retry: 1,
});

export const useThermalContours = (path: string | null) => useQuery({
  queryKey: ["thermal-contours", path], queryFn: () => fetchThermalContours(path!),
  enabled: !!path, staleTime: Infinity, retry: 1,
});

export const useAlerts = () =>
  useQuery({ queryKey: ["alerts"], queryFn: getAlerts, refetchInterval: 5 * 60_000, refetchOnWindowFocus: "always", retry: 1 });

export const useArome = (enabled = true) =>
  useQuery({ queryKey: ["arome"], queryFn: getArome, refetchInterval: 5 * 60_000, refetchOnWindowFocus: "always", enabled, retry: 1 });

export const useAromeComplete = (enabled = true) =>
  useQuery({ queryKey: ["arome-complete"], queryFn: getAromeComplete, staleTime: 60_000, refetchInterval: 60_000, refetchOnWindowFocus: "always", refetchOnReconnect: "always", enabled, retry: 1 });

export const useDpcAccumulation = (product: string | null) =>
  useQuery({ queryKey: ["dpc-accumulation", product], queryFn: ({ signal }) => getDpcAccumulationTime(product!, signal), enabled: !!product,
    refetchInterval: 5 * 60_000, refetchOnWindowFocus: "always", retry: 1 });

export const useRadar = (product: string | null) =>
  useQuery({
    queryKey: ["radar", product],
    // OPERA: RadarEU tiles probed in the browser. DPC: direct API (allowed for GitHub Pages), /api as fallback.
    queryFn: ({ signal }) => (product === "OPERA" ? getOpera(signal) : getRadar(product!, signal).catch(() => {
      signal.throwIfAborted();
      return apiGet<RadarFrames>(`/radar/${product}`);
    })),
    enabled: !!product,
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });

export const useFrp = (enabled: boolean) =>
  useQuery({ queryKey: ["frp"], queryFn: getFrp, enabled, refetchInterval: 10 * 60_000, retry: 1 });

export const useRain48 = () => useQuery({ queryKey: ["rain48"], queryFn: getRain48, retry: 1 });

export const useWindMeta = (enabled: boolean) =>
  useQuery({ queryKey: ["windMeta"], queryFn: getWindMeta, enabled, refetchInterval: 15 * 60_000, retry: 1 });

/** Raw U/V binary for one lead (static file on the data repo). */
export const useWindField = (
  url: string | null, grid: WindGrid | undefined, gustUrl?: string | null,
  gustStops?: [number, [number, number, number]][], bounds?: [number, number][],
) =>
  useQuery({
    queryKey: ["windBin", url, gustUrl],
    enabled: !!url && !!grid,
    staleTime: Infinity,
    retry: 1,
    queryFn: async () => {
      const r = await fetch(url!);
      if (!r.ok) throw new Error(`vento ${r.status}`);
      const field = decodeWind(await r.arrayBuffer(), grid!);
      if (gustUrl && gustStops?.length && bounds?.length) {
        try {
          const gustKmh = await getGustGrid(gustUrl, grid!, bounds, gustStops);
          if (gustKmh) field.gustKmh = gustKmh;
        } catch { /* retain wind vectors if the gust raster is unavailable */ }
      }
      return field;
    },
  });

export const useModelPoint = (s: { lat: number; lon: number; last: string | null; id: string } | null) =>
  useQuery({
    queryKey: ["modelPoint", s?.id, s?.last],
    enabled: !!s?.last,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: () => getModelPoint(s!.lat, s!.lon, s!.last!),
  });

export const useSatellite = (product: string | null) =>
  useQuery({
    queryKey: ["satellite", product],
    queryFn: ({ signal }) => getSatellite(product!, signal),
    enabled: !!product,
    refetchInterval: 5 * 60_000,
    staleTime: 3 * 60_000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
