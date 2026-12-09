Warning: truncated output (original token count: 17729)
Total output lines: 954

import { TERRITORY_GROUPS, EMPTY_TERRITORY_GROUPS, type TerritoryGroup } from "@/lib/boundaries";
import { WEBCAMS } from "@/lib/webcams";
import { useSatelliteStack } from "@/hooks/useSatelliteStack";
import { createSatellitePrefetchScheduler, satelliteCache, satellitePrefetchBudget, satelliteStackUrl, satelliteSandwichUrl, sandwichDaylight } from "@/lib/satelliteImages";
import { preloadOverlayImage } from "@/lib/overlayImage";
import { prefetchDpcFrame } from "@/lib/dpcRadar";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { List, RefreshCw, Map as MapIcon, Plus, Minus, LocateFixed, Box, MonitorPlay, PanelLeftOpen, PanelLeftClose, Grid2x2, Radar, Satellite, CloudSun, MoreHorizontal } from "lucide-react";
import OpsClock from "@/components/OpsClock";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import MapView, { type Basemap, type MapViewState } from "@/components/MapView";
import { SAT_OPTIONS, type AnimLayer } from "@/lib/satelliteProducts";
import TimelinePlayer from "@/components/TimelinePlayer";
import AlertBanner from "@/components/AlertBanner";
import HealthDialog from "@/components/HealthDialog";
import { AromeLegend, DpcAccumulationLegend, LightningLegend, LiveWindLegend, OperaLegend, RadarLegend, StationLegend, ThermalMapLegend } from "@/components/Legends";
import { useAlerts, useAromeComplete, useAromePoint, useDpcAccumulation, useRadar, useRain48, useStations, useWindField, useWindMeta, useThermalAnalysis, useThermalContours } from "@/hooks/useMeteo";
import { useIsDesktop, usePersistentState } from "@/hooks/usePersistentState";
import { AROME_PRECIP_KEY, NETWORK_META, networkGroup, PARAMS, PARAM_BY_KEY, fmtDayTime, fmtTime, stationParameterLabel, type ParamKey } from "@/lib/meteo";
import { mercatorImage } from "@/lib/mercator";
import { useLightning } from "@/lib/lightning";
import { useLiveWind } from "@/lib/liveWind";
import { DEFAULT_CENTER, DEFAULT_ZOOM, MEDITERRANEAN_BOUNDS, mapControls } from "@/lib/mapControls";
import { regionalSatelliteUrl, satelliteArchiveUrl, satelliteDetailBounds, satelliteRegionBounds } from "@/lib/satelliteView";
import type { Station } from "@/lib/types";
import { cn } from "@/lib/utils";
import { radarFrameErrorKey, radarFrameKey } from "@/lib/radarFrame";
import RadarPointPanel from "@/components/RadarPointPanel";
import AromePointPanel from "@/components/AromePointPanel";
import { quantitativeRadarFrames, useRadarNumericManifest, type RadarPoint } from "@/lib/radarPoint";
import MarineControls, { MARINE_LABELS, MarineAttribution } from "@/components/MarineControls";
import MarineLegend from "@/components/MarineLegend";
import HydroLegend from "@/components/HydroLegend";
import SandwichLegend from "@/components/SandwichLegend";
import { useHydrometers } from "@/lib/hydro";
import { useMarineCatalog, useMarineVectors } from "@/hooks/useMarine";
import { marineImageUrl, type MarineForcing, type MarineModel, type MarineParameter } from "@/lib/marine";
import { marineViewportBounds } from "@/lib/marineViewport";
import { sampleThermalPoint, thermalBounds, thermalRasterUrl, type ThermalVariable } from "@/lib/thermalMaps";
import { PwaInstallControls } from "@/components/PwaLifecycle";

const MapView3D = lazy(() => import("@/components/MapView3D"));
const StationList = lazy(() => import("@/components/StationList"));
const StationCard = lazy(() => import("@/components/StationCard"));
const LayerPanel = lazy(() => import("@/components/LayerPanel"));

const BASEMAP_LABEL: Record<Basemap, string> = { dark: "Operativa scura", satellite: "Satellite", light: "Chiara", streets: "Stradale", relief: "Rilievo" };
const DEFAULT_VIEW: MapViewState = { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
const BASE_DELAY = 900; // ms per frame at 1×
const EMPTY_SATELLITE_FRAMES: string[] = [];
const satellitePrefetchScheduler = createSatellitePrefetchScheduler();

export default function Home() {
  const isDesktop = useIsDesktop();
  const [basemap, setBasemap] = usePersistentState<Basemap>("basemap", "dark");
  const [paramKey, setParamKey] = usePersistentState<ParamKey>("parameter", "temp");
  const [thermalEnabled, setThermalEnabled] = usePersistentState("thermalEnabled", false);
  const [thermalVariable, setThermalVariableState] = usePersistentState<ThermalVariable>("thermalVariable", "temp");
  const [thermalDisplay, setThermalDisplay] = usePersistentState<"stations"|"field"|"both">("thermalDisplay", "both");
  const [thermalOpacity, setThermalOpacity] = usePersistentState("thermalOpacity", 0.72);
  const [thermalContoursOn, setThermalContoursOn] = usePersistentState("thermalContours", true);
  const [thermalInterval, setThermalInterval] = usePersistentState<"0.5"|"1"|"2">("thermalInterval", "1");
  const [thermalConfidenceOn, setThermalConfidenceOn] = usePersistentState("thermalConfidence", false);
  const [thermalPoint, setThermalPoint] = useState<{lat:number;lon:number}|null>(null);
  const [networks, setNetworks] = usePersistentState<Record<string, boolean>>("networks", {});
  const [showIspraBuoys, setShowIspraBuoys] = useState<boolean>(false);
  const [showRonBuoys, setShowRonBuoys] = useState<boolean>(false);
  const [anim, setAnim] = usePersistentState<AnimLayer>("active-layer", "none");
  const [accumulation, setAccumulation] = useState<string | null>(null);
  const [aromeParam, setAromeParam] = usePersistentState<string>("aromeParam", AROME_PRECIP_KEY);
  const [marineModel, setMarineModel] = usePersistentState<MarineModel>("marineModel", "ww3");
  const [marineParameter, setMarineParameter] = usePersistentState<MarineParameter>("marineParameter", "hs");
  const [marineForcing, setMarineForcing] = usePersistentState<MarineForcing>("marineForcing", "ECMWF");
  const [marineArrows, setMarineArrows] = usePersistentState<boolean>("marineArrows", true);
  const [opacity, setOpacity] = usePersistentState<number>("opacity", 0.75);
  const [webcamsOn, setWebcamsOn] = useState<boolean>(false);
  const [hydrometersOn, setHydrometersOn] = useState<boolean>(false);
  const hydrometersQ = useHydrometers(hydrometersOn);
  const hydroStatus = hydrometersQ.data?.length
    ? `${hydrometersQ.data.length} sezioni · ${hydrometersQ.isError ? "ultimo dataset disponibile" : "dati ARPAS"}`
    : hydrometersOn && hydrometersQ.isLoading ? "Caricamento livelli idrometrici…"
    : hydrometersOn && hydrometersQ.isError ? "Servizio ARPAS non disponibile" : "Rete fiduciaria · livelli e soglie S1–S3";
  const [alertsOn, setAlertsOn] = useState<boolean>(false);
  const [view, setView] = usePersistentState<MapViewState>("view", DEFAULT_VIEW);
  const [mode3d, setMode3d] = usePersistentState<boolean>("mode3d", false);
  const [windOn, setWindOn] = useState<boolean>(false);
  const [lightningOn, setLightningOn] = useState<boolean>(false);
  const [boundariesOn, setBoundariesOn] = useState<boolean>(true);
  const [subregionsOn, setSubregionsOn] = useState<boolean>(false);
  const [municipalOn, setMunicipalOn] = useState<boolean>(false);
  const [territoriesOn, setTerritoriesOn] = useState(false);
  const [territoryGroups, setTerritoryGroups] = useState<TerritoryGroup[]>(() => TERRITORY_GROUPS.map(group => group.id));
  const [liveWindOn, setLiveWindOn] = useState<boolean>(false);
  const liveWindQ = useLiveWind(liveWindOn && !mode3d);
  const [stationArrowsOn, setStationArrowsOn] = usePersistentState<boolean>("stationArrows", true);
  const liveWindTime = liveWindQ.data?.time ? `${fmtTime(liveWindQ.data.time)} · ${new Date(liveWindQ.data.time).toISOString().slice(11, 16)} UTC` : null;
  const liveWindSub = liveWindQ.isError ? "Campo modellistico non disponibile · riprova più tardi"
    : liveWindQ.data
      ? `Vento 10 m · valido ${liveWindTime}${liveWindQ.cachedFallback ? " · ultimo campo disponibile" : liveWindQ.partial ? " · copertura parziale" : ""}`
      : liveWindOn ? "Caricamento campo del vento…" : "Previsione del vento valida per l'ora corrente";
  const [wall, setWall] = usePersistentState<boolean>("wallMode", false);
  const [wallLayers, setWallLayers] = useState(false);
  const wallOn = wall && isDesktop;

  // Big-screen mode: fullscreen + keep the display awake while the room is monitoring
  useEffect(() => {
    if (!wallOn) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const acquire = () => { if (document.visibilityState === "visible") nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {}); };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => { document.removeEventListener("visibilitychange", acquire); void lock?.release().catch(() => {}); };
  }, [wallOn]);
  const toggleWall = () => {
    const next = !wall;
    setWall(next);
    setWallLayers(false);
    if (next) void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  const [bbox, setBbox] = useState<[number, number, number, number] | null>(null);
  const [satSelection, setSatSelection] = useState<{ time: string; direction: number } | null>(null);
  const [preparedSatelliteDetail, setPreparedSatelliteDetail] = useState("");
  const aromePrefetching = useRef(new Map<string, AbortController>());
  const aromePrefetchQueue = useRef(Promise.resolve());
  const aromeFrameRequest = useRef<{ url: string; startedAt: number } | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flyTo, setFlyTo] = useState<{ lat: number; lon: number; seq: number } | null>(null);
  const [radarIdx, setRadarIdx] = useState<number | null>(null);
  const [radarPoint, setRadarPoint] = useState<RadarPoint | null>(null);
  const [aromePoint, setAromePoint] = useState<RadarPoint | null>(null);
  const [leadIdx, setLeadIdx] = useState<number | null>(null);
  const [marineIdx, setMarineIdx] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [sheetSnap, setSheetSnap] = useState<"compact" | "middle" | "expanded">("middle");
  const sheetTouchStart = useRef<number | null>(null);
  const renderer = useMemo(() => ({}), [mode3d, mode3d ? basemap : null]);
  const [readyFrame, setReadyFrame] = useState<{ renderer: object; key: string } | null>(null);
  const readyKey = readyFrame?.renderer === renderer ? readyFrame.key : "";

  const [sheet, setSheet] = useState<"none" | "stations" | "layers">("none");

  const param = PARAM_BY_KEY[paramKey] ?? PARAMS[0];
  const stationsQ = useStations();
  const thermalQ = useThermalAnalysis(thermalEnabled);
  const contourPath = thermalEnabled && thermalDisplay !== "stations" && thermalContoursOn
    ? thermalQ.data?.metadata.contours?.[thermalVariable]?.[thermalInterval] ?? null : null;
  const thermalContoursQ = useThermalContours(contourPath);
  const thermalFieldUrl = useMemo(() => thermalQ.data && thermalEnabled && thermalDisplay !== "stations"
    ? thermalRasterUrl(thermalQ.data,thermalVariable) : null,[thermalQ.data,thermalEnabled,thermalDisplay,thermalVariable]);
  const thermalConfidenceUrl = useMemo(() => thermalQ.data && thermalEnabled && thermalConfidenceOn && thermalDisplay !== "stations"
    ? thermalRasterUrl(thermalQ.data,thermalVariable,true) : null,[thermalQ.data,thermalEnabled,thermalConfidenceOn,thermalDisplay,thermalVariable]);
  const thermalLayer = useMemo(() => thermalQ.data && thermalFieldUrl ? {
    url:thermalFieldUrl,bounds:thermalBounds(thermalQ.data.metadata),confidenceUrl:thermalConfidenceUrl,
    contours:thermalContoursOn ? thermalContoursQ.data ?? null : null,
  } : null,[thermalQ.data,thermalFieldUrl,thermalConfidenceUrl,thermalContoursOn,thermalContoursQ.data]);
  const thermalSample = useMemo(() => thermalPoint && thermalQ.data
    ? sampleThermalPoint(thermalQ.data,thermalVariable,thermalPoint.lat,thermalPoint.lon) : null,[thermalPoint,thermalQ.data,thermalVariable]);
  const setThermalVariable = (value:ThermalVariable) => {setThermalVariableState(value);setParamKey(value);setThermalPoint(null);};
  const thermalInfo = thermalQ.isLoading ? "Caricamento della griglia e dei metadati…"
    : thermalQ.isError ? "Analisi non disponibile; le osservazioni delle stazioni restano operative."
    : thermalQ.data ? `${thermalQ.data.metadata.observations.filter(o=>o.values[thermalVariable]!=null).length} osservazioni${thermalVariable!=="temp"?` · ${thermalQ.data.metadata.observations.filter(o=>o.values[thermalVariable]!=null&&o.extrema_kind==="strumentale dichiarato dal provider").length} dichiarate dal provider, ${thermalQ.data.metadata.observations.filter(o=>o.values[thermalVariable]!=null&&o.extrema_kind!=="strumentale dichiarato dal provider").length} campionate/parziali`:""} · riferimento ${fmtTime(thermalQ.data.metadata.reference_time)} · generata ${fmtTime(thermalQ.data.metadata.generated_at)} · ${thermalQ.data.metadata.methods_selected[thermalVariable].replaceAll("_"," ")}${thermalQ.isFetching?" · aggiornamento in corso":""}`
    : "Attiva la modalità per caricare l’ultima analisi pubblicata.";
  const alertsQ = useAlerts();
  const radarProduct = anim.startsWith("radar-") ? anim.slice(6) : null;
  const radarQ = useRadar(radarProduct);
  const accumulationProduct = anim === "none" ? accumulation : null;
  const accumulationQ = useDpcAccumulation(accumulationProduct);
  const radarNumericQ = useRadarNumericManifest(!!radarProduct);
  const aromeCompleteQ = useAromeComplete(true);
  const arome = aromeCompleteQ.data;
  const rain48Q = useRain48();
  const requestedSatProduct = anim.startsWith("sat-") ? anim.slice(4) : null;
  const supportedSatellites = useMemo(() => new Set(SAT_OPTIONS.map(({ key }) => key)), []);
  const satProduct = requestedSatProduct && supportedSatellites.has(requestedSatProduct) ? requestedSatProduct : null;
  const [satellites, setSatellites] = useState<string[]>([]);
  const [satelliteOpacity, setSatelliteOpacity] = usePersistentState<Record<string, number>>("satellite-opacity", {});
  const activeSatellites = useMemo(() => {
    const allowed = supportedSatellites;
    const saved = satellites.filter((key) => allowed.has(key));
    return saved.length ? saved : satProduct && allowed.has(satProduct) ? [satProduct] : [];
  }, [satellites, satProduct, supportedSatellites]);
  const satQ = useSatelliteStack(activeSatellites, !!satProduct);
  useEffect(() => {
    if (requestedSatProduct && !satProduct) setAnim("none");
  }, [requestedSatProduct, satProduct, setAnim]);
  const toggleSatellite = (key: string) => {
    const selected = satProduct ? activeSatellites : [];
    const next = selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key];
    setSatellites(next);
    if (!selected.includes(key) && next.length > 1 && satelliteOpacity[key] === undefined) setSatelliteOpacity({ ...satelliteOpacity, [key]: key === "rdt" ? 1 : 0.5 });
    setAnim(next.length ? `sat-${next[0]}` : "none");
    setPlaying(false);
  };
  const lightning = useLightning(lightningOn, bbox);
  const marineOn = anim === "marine";
  const marineQ = useMarineCatalog(marineModel, marineForcing, marineOn);
  const marine = marineQ.data?.model === marineModel ? marineQ.data : undefined;
  const marineParam: MarineParameter = marineModel === "shyfem" ? "wl" : marineParameter === "t01" ? "t01" : "hs";

  const all = useMemo(() => (stationsQ.data?.stations ?? []).filter(
    (station) => station.name.trim().toLocaleLowerCase("it-IT") !== "agro di aratha",
  ), [stationsQ.data]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    all.forEach((s) => { const group = networkGroup(s.network); c[group] = (c[group] ?? 0) + 1; });
    return c;
  }, [all]);
  const marineView = showIspraBuoys || showRonBuoys;
  const visible = useMemo(
    () => all.filter((s) => {
      const isIspra = s.network === "mareografico";
      const isRon = s.network === "ron";
      if (isIspra || isRon) return (isIspra && showIspraBuoys || isRon && showRonBuoys) && networks[networkGroup(s.network)] !== false;
      return !marineView && networks[networkGroup(s.network)] !== false && (param.rain || !s.rain_only);
    }),
    [all, networks, param.rain, marineView, showIspraBuoys, showRonBuoys],
  );
  const selected = all.find((s) => s.id === selectedId) ?? null;

  // ---- timeline state ----
  // The displayed image and point value must share the exact scan timestamp.
  const radarFrames = useMemo(() => quantitativeRadarFrames(
    radarQ.data?.frames ?? [], radarNumericQ.data, radarProduct,
  ), [radarQ.data, radarNumericQ.data, radarProduct]);
  const rIdx = radarFrames.length ? Math.min(radarIdx ?? radarFrames.length - 1, radarFrames.length - 1) : 0;
  const aromeFrames = arome?.frames ?? [];
  const defaultLead = useMemo(() => {
    const now = Date.now();
    const i = aromeFrames.findIndex((f) => Date.parse(f.valid_time) >= now);
    return i < 0 ? 0 : i;
  }, [aromeFrames]);
  const lIdx = aromeFrames.length ? Math.min(leadIdx ?? defaultLead, aromeFrames.length - 1) : 0;
  const aromeSelectionRef = useRef<{ runTime: string; validTime: string | null } | null>(null);
  useEffect(() => {
    if (!arome || !aromeFrames.length) return;
    const previous = aromeSelectionRef.current;
    if (previous && previous.runTime !== arome.run_time) {
      const sameValidTime = previous.validTime ? aromeFrames.findIndex((frame) => frame.valid_time === previous.validTime) : -1;
      setLeadIdx(sameValidTime >= 0 ? sameValidTime : null);
      setPlaying(false);
    }
    aromeSelectionRef.current = { runTime: arome.run_time, validTime: aromeFrames[lIdx]?.valid_time ?? null };
  }, [arome?.run_time, aromeFrames, lIdx]);
  const aromeUrlAt = useCallback((i: number) => {
    const f = aromeFrames[i];
    if (!f || !arome) return null;
    if (aromeParam === AROME_PRECIP_KEY) return f.precip_url;
    return arome.product_url_template.replace("{parameter}", aromeParam).replace("{lead}", String(f.lead_hours).padStart(2, "0"));
  }, [aromeFrames, arome, aromeParam]);

  const radarLayer = radarProduct && radarFrames.length ? { product: radarProduct, time: radarFrames[rIdx] } : null;
  const accumulationLayer = accumulationProduct && accumulationQ.data ? { product: accumulationProduct, time: accumulationQ.data } : null;
  const mapRadarLayer = radarLayer ?? accumulationLayer;
  const aromeUrl = anim === "arome" ? aromeUrlAt(lIdx) : null;
  useEffect(() => {
    aromeFrameRequest.current = aromeUrl ? { url: aromeUrl, startedAt: performance.now() } : null;
  }, [aromeUrl]);
  const sat = satProduct ? satQ.data : undefined;
  const [retainedSat, setRetainedSat] = useState<typeof sat>(undefined);
  const [satellitePlaybackError, setSatellitePlaybackError] = useState(false);
  useEffect(() => { if (sat) setRetainedSat(sat); }, [sat]);
  const timelineSat = sat ?? retainedSat;
  const satFrames = sat?.frames ?? timelineSat?.frames ?? EMPTY_SATELLITE_FRAMES;
  const satelliteLabels = useMemo(() => satFrames.map((time) => fmtTime(time)), [satFrames]);
  const selectionIndex = satSelection ? satFrames.findIndex((time) => Date.parse(time) >= Date.parse(satSelection.time)) : -1;
  const sIdx = selectionIndex < 0 ? Math.max(0, satFrames.length - 1) : selectionIndex;
  const satDomainBounds = useMemo(() => sat ? satelliteRegionBounds(sat.bounds) : null, [sat]);
  // Keep a broad raster coverage so zooming out never exposes the rectangular
  // edge of a Sardinia-only WMS request. The WMS request stays stable across
  // zoom and pan, avoiding abrupt switches between differently sized rasters.
  const satRenderBounds = useMemo(() => sat ? satelliteRegionBounds(sat.bounds) :…7729 tokens truncated…tning={setLightningOn} lightningStatus={lightning.status} strokeCount={lightning.strokes.length}
      liveWind={liveWindOn} setLiveWind={setLiveWindOn} liveWindSub={liveWindSub}
      stationArrows={stationArrowsOn} setStationArrows={setStationArrowsOn}
      arrowCount={visible.filter((s) => s.wind_kmh != null && s.wind_dir != null && s.freshness !== "unavailable").length}
      boundaries={boundariesOn} setBoundaries={setBoundariesOn} subregions={subregionsOn} setSubregions={setSubregionsOn}
      municipalities={municipalOn} setMunicipalities={setMunicipalOn}
      territories={territoriesOn} setTerritories={setTerritoriesOn} territoryGroups={territoryGroups}
      toggleTerritoryGroup={(id) => setTerritoryGroups(current => current.includes(id) ? current.filter(group => group !== id) : [...current, id])} />
    </Suspense>
  );
  const stationList = (
    <Suspense fallback={<div className="p-3 text-xs text-slate-400" role="status">Caricamento delle stazioni…</div>}>
    <StationList cedocStatus={stationsQ.data?.networks.find((n) => n.key === "cedoc")} stations={visible} param={param} selectedId={selectedId} onPick={pick} networks={networks}
      onToggleNetwork={(k) => setNetworks((n) => ({ ...n, [k]: n[k] === false }))}
      onSetAllNetworks={(enabled) => {
        setNetworks((current) => {
          const next = { ...current };
          for (const key of new Set([...Object.keys(NETWORK_META), ...Object.keys(counts), ...Object.keys(current)])) next[key] = enabled;
          return next;
        });
        if (!enabled) setSelectedId(null);
      }}
      counts={counts} loading={stationsQ.isLoading} />
    </Suspense>
  );
  const mobileActions = [
    { key: "stations", label: "Stazioni", icon: List, active: sheet === "stations", run: () => { setSheetSnap("middle"); setSheet("stations"); } },
    { key: "thermal", label: "Mappe", icon: Grid2x2, active: thermalEnabled, run: () => { setThermalEnabled((enabled) => !enabled); if (!thermalEnabled) setMode3d(false); if (thermalEnabled) setThermalPoint(null); } },
    { key: "radar", label: "Radar", icon: Radar, active: !!radarProduct, run: () => { setAnim(anim === "radar-VMI" ? "none" : "radar-VMI"); setAccumulation(null); setPlaying(false); } },
    { key: "satellite", label: "Satellite", icon: Satellite, active: !!satProduct, run: () => { if (satProduct) setSheet("layers"); else toggleSatellite("vis06"); } },
    { key: "model", label: "Modelli", icon: CloudSun, active: anim === "arome", run: () => { setAnim(anim === "arome" ? "none" : "arome"); setPlaying(false); } },
    { key: "more", label: "Altro", icon: MoreHorizontal, active: sheet === "layers", run: () => { setSheetSnap("middle"); setSheet("layers"); } },
  ];
  const mapProps = {
    satelliteBounds: satProduct ? satDomainBounds ?? shownSat?.overlay.bounds ?? MEDITERRANEAN_BOUNDS : null,
    basemap, stations: visible, param, selectedId, onSelect: setSelectedId, radar: mapRadarLayer,
    radarPoint: radarLayer ? radarPoint : null,
    onRadarPoint: (point: RadarPoint) => { setRadarPoint(point); setAromePoint(null); },
    aromePointEnabled: anim === "arome" && !!aromeUrl && readyKey === `overlay:${aromeUrl}` && !mode3d,
    onAromePoint: (point: RadarPoint) => { setAromePoint(point); setRadarPoint(null); },
    overlay, opacity,
    onLayerReady, fires: null,
    webcams: webcamsOn ? WEBCAMS : [],
    hydrometers: hydrometersOn ? hydrometersQ.data ?? null : null,
    alerts: alertsOn && !alertsQ.isError ? alertsQ.data?.warnings ?? null : null,
    strokes: lightningOn ? lightning.strokes : null, initialView: view, onViewChange: setView, onBounds: setBbox, flyTo, boundaries: boundariesOn,
    subregions: subregionsOn, municipalities: municipalOn, territoryGroups: territoriesOn ? territoryGroups : EMPTY_TERRITORY_GROUPS, marineVectors: visibleMarineVectors,
    thermal:thermalLayer, thermalOpacity, showStations:!thermalEnabled||thermalDisplay!=="field", onThermalPoint:setThermalPoint,
  };
  const legends = (
    <>
      {thermalEnabled && thermalDisplay!=="stations" && <div className="mb-1"><ThermalMapLegend title={thermalVariable==="temp"?"Temperatura interpolata":thermalVariable==="tmin"?"Minima giornaliera interpolata":"Massima giornaliera interpolata"} /></div>}
      <StationLegend param={param} showHistoricDay={param.key === "rain_today" && visible.some((station) => stationParameterLabel(station, param) !== param.label)} />
      {hydrometersOn && <HydroLegend count={hydrometersQ.data?.length ?? 0} />}
      {accumulationLayer && <DpcAccumulationLegend product={accumulationLayer.product} time={accumulationLayer.time} />}
      {liveWindOn && !mode3d && <LiveWindLegend time={liveWindQ.isError ? "non disponibile" : liveWindTime} />}
      {lightningOn && <LightningLegend live={lightning.status === "live"} count={lightning.strokes.length} />}
    </>
  );

  return (
    <div data-testid="app-root" data-wall={wallOn ? "on" : "off"} className={cn("app-shell fixed inset-0 h-[100dvh] overflow-hidden bg-[#0B0F17]", wallOn && "wall")}>
      {mode3d
        ? <Suspense fallback={<div className="fixed inset-0 grid place-items-center text-sm text-slate-300" role="status">Caricamento vista 3D…</div>}>
          <MapView3D key={`3d-${basemap}`} {...mapProps} onUnavailable={() => setMode3d(false)} />
        </Suspense>
        : <MapView key="2d" {...mapProps} liveWind={liveWindOn ? liveWindQ.data?.field ?? null : null} stationArrows={liveWindOn && stationArrowsOn} wind={anim === "arome" && windOn ? windQ.data ?? null : null} />}

      {thermalEnabled && thermalPoint && <div className="pointer-events-auto fixed bottom-20 left-1/2 z-[45] w-[min(360px,calc(100vw-24px))] -translate-x-1/2 rounded-xl border border-cyan-800/80 bg-slate-950/95 p-3 text-slate-100 shadow-xl backdrop-blur" data-testid="thermal-point-panel">
        <div className="flex items-start justify-between gap-3"><div><div className="text-[10px] uppercase tracking-wider text-cyan-300">Stima interpolata · {thermalVariable==="temp"?"temperatura attuale":thermalVariable==="tmin"?"minima giornaliera":"massima giornaliera"}</div>
          {thermalSample?<><div className="mt-1 font-num text-2xl font-semibold">{thermalSample.value.toFixed(1)}°C</div><div className="text-[11px] text-slate-300">Quota terreno {thermalSample.elevation_m} m · supporto {thermalSample.support}/100</div>
            <div className="text-[10px] text-slate-400">Misurata più vicina: {thermalSample.nearest_name}, {thermalSample.nearest_value.toFixed(1)}°C ({thermalSample.nearest_kind}) · {thermalSample.nearest_km.toFixed(1)} km{thermalSample.nearest_time?` · ${fmtTime(thermalSample.nearest_time)}`:""}</div>
            <div className="mt-1 text-[10px] text-slate-400">Riferimento {fmtTime(thermalSample.reference_time)} · valore stimato dalla griglia, non misurato al punto.</div></>
            :<div className="mt-2 text-xs text-amber-200">Nessuna stima disponibile in questa cella terrestre.</div>}</div>
          <button type="button" aria-label="Chiudi interrogazione interpolata" onClick={()=>setThermalPoint(null)} className="rounded-md px-2 py-1 text-slate-300 hover:bg-slate-800">×</button></div>
      </div>}

      {satProduct === "sandwich" && sat && <SandwichLegend
        time={shownSat?.time ?? satFrames[sIdx]}
        daylight={sandwichDaylight(shownSat?.time ?? satFrames[sIdx] ?? "")}
      />}

      {displayedRadar && radarPoint && (
        <div className="pointer-events-none fixed right-3 top-[115px] z-40 w-[min(360px,calc(100vw-24px))] md:right-4 md:top-[92px]">
          <RadarPointPanel product={displayedRadar.product} time={displayedRadar.time}
            point={radarPoint} onClose={() => setRadarPoint(null)} />
        </div>
      )}
      {anim === "arome" && aromeUrl && readyKey === `overlay:${aromeUrl}` && aromePoint && (
        <div className="pointer-events-none fixed right-3 top-[115px] z-40 w-[min(360px,calc(100vw-24px))] md:right-4 md:top-[92px]">
          <AromePointPanel point={aromePoint} time={aromeFrames[lIdx]?.valid_time ?? ""}
            value={aromePointQ.data} loading={aromePointQ.isLoading || aromePointQ.isFetching}
            error={aromePointQ.isError} onClose={() => setAromePoint(null)} />
        </div>
      )}

      {/* ---------- top HUD ---------- */}
      <header className="pointer-events-none fixed inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-30 flex flex-col gap-2 md:inset-x-4 md:top-3">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 shadow-2xl shadow-black/50 backdrop-blur-xl md:px-3">
          <div data-testid="app-header-brand" className="flex shrink-0 items-center gap-2 pr-1">
            <div className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-cyan-700 font-heading text-sm font-bold text-white shadow-lg shadow-sky-900/50">SM</div>
            <div className="hidden leading-tight sm:block">
              <div className="font-heading text-[15px] font-semibold tracking-tight">Sardegna MeteoLive</div>
              <div data-testid="app-header-subtitle" className="text-[10px] uppercase tracking-[0.18em] text-slate-400">Sala operativa · Nowcasting</div>
            </div>
          </div>
          <div data-testid="parameter-selector-bar" className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-lg border border-slate-800/80 bg-slate-950/60 p-1">
            {PARAMS.filter((p) => !p.marine).map((p) => (
              <button key={p.key} data-testid={`parameter-chip-${p.key}`} aria-pressed={p.key === paramKey} onClick={() => { setShowIspraBuoys(false); setShowRonBuoys(false); setParamKey(p.key); }}
                className={cn("shrink-0 rounded-md px-2.5 py-1 text-xs transition-colors duration-150",
                  p.key === paramKey ? "bg-sky-600 font-medium text-white shadow-sm shadow-sky-500/30" : "text-slate-300 hover:bg-slate-800 hover:text-slate-100")}>
                {p.label}
              </button>
            ))}
          </div>
          {wallOn && <OpsClock />}
          <div className="flex shrink-0 items-center gap-1.5">
            {isDesktop && (
              <button data-testid="wall-mode-toggle" aria-pressed={wallOn} onClick={toggleWall} title={wallOn ? "Esci dalla modalità sala" : "Modalità sala: schermo intero per monitor di sala operativa"}
                className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors",
                  wallOn ? "border-sky-600 bg-sky-600/20 text-sky-200 hover:bg-sky-600/30" : "border-slate-700 bg-slate-950/50 text-slate-300 hover:bg-slate-800 hover:text-sky-300")}>
                <MonitorPlay className="size-3.5" /><span className="hidden xl:inline">{wallOn ? "Esci sala" : "Modalità sala"}</span>
              </button>
            )}
            <Select value={basemap} onValueChange={(v: string) => setBasemap(v as Basemap)}>
              <SelectTrigger data-testid="basemap-selector-dropdown" size="sm" className="h-8 border-slate-700 bg-slate-950/50 text-xs">
                <MapIcon className="size-3.5" />
                <span className="hidden md:inline"><SelectValue>{(v) => BASEMAP_LABEL[v as Basemap]}</SelectValue></span>
              </SelectTrigger>
              <SelectContent className="border-slate-700 bg-slate-900">
                {(Object.keys(BASEMAP_LABEL) as Basemap[]).map((b) => (
                  <SelectItem key={b} value={b} data-testid={`basemap-option-${b}`}>{BASEMAP_LABEL[b]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <HealthDialog networks={stationsQ.data?.networks} stationsError={stationsQ.isError} arome={arome} alerts={alertsQ.data}
              radar={radarQ.data} rain48={rain48Q.data} serverTime={stationsQ.data?.server_time} updatedAt={stationsQ.dataUpdatedAt} />
            <button data-testid="refresh-data-btn" onClick={() => void stationsQ.refetch()} aria-label="Aggiorna dati"
              className="hidden h-8 items-center rounded-lg border border-slate-700 bg-slate-950/50 px-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-sky-300 sm:inline-flex">
              <RefreshCw className={cn("size-3.5", stationsQ.isFetching && "animate-spin")} />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AlertBanner data={alertsQ.isError ? { source: "", feed_updated: null, generated_at: null, active_count: 0, upcoming_count: 0, max_level: 0, warnings: [], available: false } : alertsQ.data} />
        </div>
      </header>

      {/* ---------- desktop panels ---------- */}
      {isDesktop && (
        <>
          {wallOn && (
            <button data-testid="wall-layers-toggle" aria-pressed={wallLayers} onClick={() => setWallLayers(!wallLayers)}
              className="fixed left-4 top-[124px] z-30 inline-flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/92 px-3 text-xs text-slate-200 shadow-xl backdrop-blur-xl transition-colors hover:border-sky-700 hover:text-sky-200">
              {wallLayers ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />} Layer {anim !== "none" && <span className="size-1.5 rounded-full bg-sky-400" />}
            </button>
          )}
          {(!wallOn || wallLayers) && <aside className={cn("thin-scroll fixed bottom-4 left-4 z-20 w-72", "overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/92 p-3 shadow-2xl shadow-black/60 backdrop-blur-xl", wallOn ? "top-[170px]" : "top-[124px]")} data-testid="desktop-layer-panel" style={{ maxHeight: wallOn ? "calc(100vh - 186px - 90px)" : "calc(100vh - 140px - 90px)" }}>
            {layerPanel}
          </aside>}
          <aside className="fixed bottom-4 right-4 top-[124px] z-20 flex w-[340px] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/92 shadow-2xl shadow-black/60 backdrop-blur-xl" data-testid="desktop-station-panel">
            {selected && <Suspense fallback={null}><StationCard station={selected} param={param} onClose={() => setSelectedId(null)} className="m-2 mb-0 shrink-0 rounded-xl" /></Suspense>}
            {stationList}
          </aside>
          <div className="fixed bottom-4 left-4 z-20 w-72">{legends}</div>
          <div className="pointer-events-none fixed bottom-4 left-[316px] right-[372px] z-20 flex justify-center">
            <div className="w-full max-w-2xl">{timeline}</div>
          </div>
        </>
      )}

      {/* ---------- mobile ---------- */}
      {!isDesktop && (
        <>
          <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-2 right-2 z-20 flex flex-col gap-2" data-testid="mobile-map-controls">
            {selected && <Suspense fallback={null}><StationCard station={selected} param={param} onClose={() => setSelectedId(null)} className="max-h-[45vh] overflow-y-auto" /></Suspense>}
            {timeline}
            {!selected && !timeline && <div className="self-start">{legends}</div>}
            {sheet !== "none" && <Sheet open onOpenChange={(open) => { if (!open) setSheet("none"); }}>
              <SheetContent side="bottom" data-testid="mobile-bottom-sheet" data-snap={sheetSnap} className={cn("mobile-bottom-sheet overflow-hidden rounded-t-2xl border-slate-800 bg-slate-900 p-0 text-slate-100", sheet === "stations" ? "flex flex-col" : "overflow-y-auto")}>
                <div className="mobile-sheet-grab-zone px-4 pt-2" onTouchStart={(event) => { sheetTouchStart.current = event.touches[0]?.clientY ?? null; }} onTouchEnd={(event) => {
                  const start = sheetTouchStart.current; const end = event.changedTouches[0]?.clientY ?? start;
                  if (start === null || end === null || Math.abs(end - start) < 32) return;
                  if (end < start) setSheetSnap((current) => current === "compact" ? "middle" : "expanded");
                  else if (sheetSnap === "compact") setSheet("none");
                  else setSheetSnap((current) => current === "expanded" ? "middle" : "compact");
                }}>
                  <div className="mx-auto h-1 w-10 rounded-full bg-slate-600" />
                  <SheetHeader className="flex-row items-center justify-between p-0 py-3">
                    <SheetTitle className="font-heading">{sheet === "stations" ? `Stazioni · ${param.label}` : "Layer meteorologici"}</SheetTitle>
                    <div className="mr-9 flex gap-1" role="group" aria-label="Dimensione del pannello">
                      {(["compact", "middle", "expanded"] as const).map((snap, index) => <button key={snap} type="button" aria-label={["Compatto", "Intermedio", "Espanso"][index]} aria-pressed={sheetSnap === snap} onClick={() => setSheetSnap(snap)} className={cn("size-7 rounded-md text-[10px]", sheetSnap === snap ? "bg-sky-700 text-white" : "text-slate-400 hover:bg-slate-800")}>{["½", "¾", "↗"][index]}</button>)}
                    </div>
                  </SheetHeader>
                </div>
                <div className={cn("thin-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]", sheet === "stations" && "px-0 pb-0")}>
                  {sheet === "stations" ? stationList : <><PwaInstallControls />{layerPanel}</>}
                </div>
              </SheetContent>
            </Sheet>}
          </div>
          <nav className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-slate-800 bg-slate-950/98 px-1 pb-[env(safe-area-inset-bottom)] pt-1" aria-label="Navigazione principale" data-testid="mobile-bottom-nav">
            {mobileActions.map(({ key, label, icon: Icon, active, run }) => <button key={key} type="button" data-testid={`mobile-nav-${key}`} title={key === "thermal" ? "Mappe interpolate" : label} aria-label={key === "thermal" ? "Mappe interpolate" : label} aria-pressed={active} onClick={run} className={cn("flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-slate-400 active:bg-slate-800", active && "text-sky-300")}>
              <Icon className="size-[18px]" /><span className="text-[9px] font-medium leading-none">{label}</span>
              {key === "stations" && <span className="sr-only">{visible.length} centraline visibili</span>}
            </button>)}
          </nav>
        </>
      )}

      {/* zoom controls */}
      <div className={cn("fixed z-20 flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/90 shadow-xl backdrop-blur-xl",
        isDesktop ? "right-[372px] top-[124px]" : "right-2 top-[calc(env(safe-area-inset-top)+7.25rem)]")}>
        <button data-testid="map-zoom-in" aria-label="Zoom avanti" onClick={() => mapControls.zoomIn()} className="p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-sky-300"><Plus className="size-4" /></button>
        <button data-testid="map-zoom-out" aria-label="Zoom indietro" onClick={() => mapControls.zoomOut()} className="border-t border-slate-800 p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-sky-300"><Minus className="size-4" /></button>
        <button data-testid="map-reset-view" aria-label="Centra sulla Sardegna" onClick={() => mapControls.reset()} className="border-t border-slate-800 p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-sky-300"><LocateFixed className="size-4" /></button>
        <button data-testid="map-mode-toggle" aria-pressed={mode3d} aria-label="Vista 2D/3D" onClick={() => setMode3d(!mode3d)}
          className={cn("border-t border-slate-800 p-2 font-num text-[11px] font-semibold transition-colors hover:bg-slate-800", mode3d ? "text-sky-300" : "text-slate-300")}>
          <Box className="mx-auto size-4" />{mode3d ? "3D" : "2D"}
        </button>
      </div>
      <span className="hidden" data-testid="map-view-state">{view.zoom}</span>
    </div>
  );
}

