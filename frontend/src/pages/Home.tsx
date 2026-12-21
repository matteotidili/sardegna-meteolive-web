import { TERRITORY_GROUPS, EMPTY_TERRITORY_GROUPS, type TerritoryGroup } from "@/lib/boundaries";
import { WEBCAMS } from "@/lib/webcams";
import { useSatelliteStack } from "@/hooks/useSatelliteStack";
import { createSatellitePrefetchScheduler, satelliteCache, satellitePrefetchBudget, satelliteStackUrl, satelliteSandwichUrl, sandwichDaylight } from "@/lib/satelliteImages";
import { preloadOverlayImage } from "@/lib/overlayImage";
import { prefetchDpcFrame } from "@/lib/dpcRadar";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Settings2, List, RefreshCw, Map as MapIcon, Plus, Minus, LocateFixed, Box, MonitorPlay, PanelLeftOpen, PanelLeftClose, Grid2x2, Radar, Satellite, CloudSun, MoreHorizontal, X } from "lucide-react";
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
import { AROME_PRECIP_KEY, NETWORK_META, isMultiDayRain, networkGroup, PARAMS, PARAM_BY_KEY, fmtDayTime, fmtTime, stationParameterLabel, type ParamKey } from "@/lib/meteo";
import { mercatorImage } from "@/lib/mercator";
import { useLightning } from "@/lib/lightning";
import { useLiveWind } from "@/lib/liveWind";
import { windPoint as sampleWindPoint } from "@/lib/windPoint";
import { DEFAULT_CENTER, DEFAULT_ZOOM, MEDITERRANEAN_BOUNDS, mapControls } from "@/lib/mapControls";
import { regionalSatelliteUrl, satelliteArchiveBoundsForView, satelliteArchiveUrl, satelliteDetailBounds, satelliteDetailProxyUrl, satelliteRegionBounds } from "@/lib/satelliteView";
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
import { useMarineCatalog, useMarinePoint, useMarineVectors } from "@/hooks/useMarine";
import { marineImageUrl, type MarineForcing, type MarineModel, type MarineParameter } from "@/lib/marine";
import { marineViewportBounds } from "@/lib/marineViewport";
import { sampleThermalPoint, thermalBounds, thermalRasterUrl, type ThermalVariable } from "@/lib/thermalMaps";
import { PwaInstallControls } from "@/components/PwaLifecycle";
import { AccessibilitySettings, SimpleExperience, SimpleWeatherCard } from "@/components/SimpleExperience";
import MUNICIPALITIES from "@/data/sardegna-comuni.json";
import { distanceKm, searchPlaces, type Municipality, type SearchPlace } from "@/lib/localitySearch";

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
  const [experienceMode, setExperienceMode] = usePersistentState<"simple" | "advanced">("experience-mode", isDesktop ? "advanced" : "simple");
  const [simpleTextSize, setSimpleTextSize] = usePersistentState<"standard" | "large" | "xlarge">("simple-text-size", "standard");
  const [simpleHighContrast, setSimpleHighContrast] = usePersistentState("simple-high-contrast", false);
  const [simpleLargeMarkers, setSimpleLargeMarkers] = usePersistentState("simple-large-markers", false);
  const [simpleReducedMotion, setSimpleReducedMotion] = usePersistentState("simple-reduced-motion", typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [simplePlace, setSimplePlace] = useState<SearchPlace | null>(null);
  const [simpleSearch, setSimpleSearch] = useState("");
  const [simpleError, setSimpleError] = useState("");
  const [simpleFavorites, setSimpleFavorites] = usePersistentState<SearchPlace[]>("simple-favorites", []);
  const [simplePrimaryFavoriteId, setSimplePrimaryFavoriteId] = usePersistentState<string | null>("simple-primary-favorite", null);
  const primaryFavoriteInitialized = useRef(false);
  const [accessibilityOpen, setAccessibilityOpen] = useState(false);
  const [basemap, setBasemap] = usePersistentState<Basemap>("basemap", "dark");
  const [paramKey, setParamKey] = usePersistentState<ParamKey>("parameter", "temp");
  const [stationsVisible, setStationsVisible] = usePersistentState<boolean>("stationsVisible", true);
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
  const [marinePoint, setMarinePoint] = useState<RadarPoint | null>(null);
  const [windPoint, setWindPoint] = useState<RadarPoint | null>(null);
  const [leadIdx, setLeadIdx] = useState<number | null>(null);
  const [marineIdx, setMarineIdx] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [sheetSnap, setSheetSnap] = useState<"compact" | "middle" | "expanded">("middle");
  const sheetTouchStart = useRef<number | null>(null);
  const renderer = useMemo(() => ({}), [mode3d, mode3d ? basemap : null]);
  const [readyFrame, setReadyFrame] = useState<{ renderer: object; key: string } | null>(null);
  const readyKey = readyFrame?.renderer === renderer ? readyFrame.key : "";

  type MobileSheet = "none" | "stations" | "maps" | "radar" | "satellite" | "models" | "more";
  const [sheet, setSheet] = useState<MobileSheet>("none");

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
  const setThermalVariable = (value:ThermalVariable) => {setThermalVariableState(value);setParamKey(value);};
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
      if (param.cedocOnly && s.network !== "cedoc") return false;
      const isIspra = s.network === "mareografico";
      const isRon = s.network === "ron";
      if (isIspra || isRon) return (isIspra && showIspraBuoys || isRon && showRonBuoys) && networks[networkGroup(s.network)] !== false;
      return !marineView && networks[networkGroup(s.network)] !== false && (param.rain || !s.rain_only);
    }),
    [all, networks, param.rain, param.cedocOnly, marineView, showIspraBuoys, showRonBuoys],
  );
  const selected = all.find((s) => s.id === selectedId) ?? null;
  const simpleSearchResults = useMemo(() => searchPlaces(simpleSearch, MUNICIPALITIES as Municipality[], all), [simpleSearch, all]);
  const simpleNearby = useMemo(() => {
    if (!simplePlace) return [];
    const municipalityName = simplePlace.kind === "comune" ? simplePlace.name : "";
    return all.filter((station) => station.temp != null && !station.rain_only && station.freshness !== "unavailable")
      .map((station) => ({ station, distance: distanceKm(simplePlace.lat, simplePlace.lon, station.lat, station.lon),
        sameTown: municipalityName !== "" && station.name.toLocaleLowerCase("it-IT").startsWith(municipalityName.toLocaleLowerCase("it-IT")) }))
      .sort((a, b) => Number(b.sameTown) - Number(a.sameTown) || a.distance - b.distance || (a.station.age_min ?? Infinity) - (b.station.age_min ?? Infinity))
      .slice(0, 5).map(({ station, distance }) => ({ station, distance }));
  }, [simplePlace, all]);
  const simpleSelectedPlace = simplePlace ?? (selected ? {
    id: `station:${selected.id}`, name: selected.name, lat: selected.lat, lon: selected.lon,
    kind: "centralina" as const, subtitle: "Centralina meteorologica", stationId: selected.id,
  } : null);
  const simpleCardStation = simpleSelectedPlace?.kind === "centralina"
    ? all.find((station) => station.id === simpleSelectedPlace.stationId) ?? null
    : simpleNearby[0] && simpleNearby[0].distance <= 20 ? simpleNearby[0].station : null;
  const simpleCardDistance = simpleCardStation && simpleSelectedPlace?.kind === "comune"
    ? distanceKm(simpleSelectedPlace.lat, simpleSelectedPlace.lon, simpleCardStation.lat, simpleCardStation.lon) : null;
  const simpleCardNearby = simpleCardStation ? simpleNearby.filter((item) => item.station.id !== simpleCardStation.id) : simpleNearby;
  const simpleCardTime = simpleCardStation?.last ? fmtTime(simpleCardStation.last) : "n.d.";
  const chooseSimplePlace = useCallback((place: SearchPlace) => {
    setSimplePlace(place); setSimpleError("");
    const station = place.stationId ? all.find((item) => item.id === place.stationId) : all
      .filter((item) => item.temp != null && !item.rain_only && item.freshness !== "unavailable")
      .map((item) => ({ item, distance: distanceKm(place.lat, place.lon, item.lat, item.lon), sameTown: item.name.toLocaleLowerCase("it-IT").startsWith(place.name.toLocaleLowerCase("it-IT")) }))
      .sort((a, b) => Number(b.sameTown) - Number(a.sameTown) || a.distance - b.distance || (a.item.age_min ?? Infinity) - (b.item.age_min ?? Infinity))
      .find((item) => item.distance <= 20)?.item;
    setSelectedId(station?.id ?? null);
    setFlyTo({ lat: place.lat, lon: place.lon, seq: Date.now() });
    if (!isDesktop) setSheet("none");
  }, [all, isDesktop]);
  useEffect(() => {
    if (primaryFavoriteInitialized.current) return;
    primaryFavoriteInitialized.current = true;
    const primary = simpleFavorites.find((place) => place.id === simplePrimaryFavoriteId);
    if (primary) chooseSimplePlace(primary);
  }, [simpleFavorites, simplePrimaryFavoriteId, chooseSimplePlace]);
  const useSimpleGeolocation = () => {
    if (!navigator.geolocation) { setSimpleError("La posizione non è disponibile in questo browser."); return; }
    setSimpleError("Ricerca della posizione in corso…");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const town = (MUNICIPALITIES as Municipality[]).map((item) => ({ item, distance: distanceKm(coords.latitude, coords.longitude, item.lat, item.lon) }))
        .sort((a, b) => a.distance - b.distance)[0];
      if (!town || town.distance > 45 || coords.latitude < 38.5 || coords.latitude > 41.7 || coords.longitude < 7.7 || coords.longitude > 10.1) {
        setSimpleError("La posizione rilevata è fuori dalla Sardegna o troppo lontana da un comune catalogato."); return;
      }
      chooseSimplePlace({ id: `municipality:${town.item.code}`, name: town.item.name, lat: coords.latitude, lon: coords.longitude, kind: "comune", subtitle: `Posizione attuale · ${town.item.province}` });
    }, () => setSimpleError("Posizione non disponibile. Puoi cercare il comune manualmente."), { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };
  const toggleSimpleFavorite = (place: SearchPlace) => {
    const saved = simpleFavorites.some((item) => item.id === place.id);
    setSimpleFavorites((current) => saved ? current.filter((item) => item.id !== place.id) : [...current, place]);
    if (saved && simplePrimaryFavoriteId === place.id) setSimplePrimaryFavoriteId(null);
  };
  const setPrimarySimpleFavorite = (place: SearchPlace) => {
    setSimpleFavorites((current) => current.some((item) => item.id === place.id) ? current : [...current, place]);
    setSimplePrimaryFavoriteId(place.id);
  };
  const simpleFavoriteSummaries = useMemo(() => Object.fromEntries(simpleFavorites.map((place) => {
    const candidate = place.stationId ? all.find((item) => item.id === place.stationId)
      ? { item: all.find((item) => item.id === place.stationId)!, distance: 0 }
      : undefined : all
      .filter((item) => item.temp != null && !item.rain_only && item.freshness !== "unavailable")
      .map((item) => ({ item, distance: distanceKm(place.lat, place.lon, item.lat, item.lon), sameTown: place.kind === "comune" && item.name.toLocaleLowerCase("it-IT").startsWith(place.name.toLocaleLowerCase("it-IT")) }))
      .sort((a, b) => Number(b.sameTown) - Number(a.sameTown) || a.distance - b.distance || (a.item.age_min ?? Infinity) - (b.item.age_min ?? Infinity))
      .find((item) => item.distance <= 20);
    const station = candidate?.item;
    return [place.id, station ? {
      current: station.temp == null ? "n.d." : `${station.temp.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°C`,
      min: station.is_today && station.tmin != null ? `${station.tmin.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°C${station.tmin_provisional ? station.extrema_source?.includes("network_sampled_10min") ? " · camp." : " · prov." : ""}` : "n.d.",
      max: station.is_today && station.tmax != null ? `${station.tmax.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°C${station.tmax_provisional ? station.extrema_source?.includes("network_sampled_10min") ? " · camp." : " · prov." : ""}` : "n.d.",
      time: station.last ? `Osservazione delle ${fmtTime(station.last)}` : "Orario dell’osservazione non disponibile",
      source: `${place.kind === "centralina" || candidate!.distance < 1 ? `Osservazione da ${station.name}`
        : `Da ${station.name} · ${candidate!.distance.toLocaleString("it-IT", { maximumFractionDigits: 1 })} km`}${station.extrema_source?.includes("network_sampled_10min") ? " · estremi campionati" : ""}`,
    } : null] as const;
  })), [simpleFavorites, all]);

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
  const satRenderBounds = useMemo(() => sat ? satelliteArchiveBoundsForView(bbox) : null, [sat, bbox]);
  const satDetailBounds = useMemo(() => sat
    ? satelliteDetailBounds(sat.bounds, bbox, view.zoom) : null,
  [sat, satProduct, bbox, view.zoom]);
  const satUrls = useMemo(() => sat && satRenderBounds ? sat.frames.map((time) =>
    satelliteStackUrl(satQ.catalogs.map((catalog) => {
      const style = catalog.product === "sandwich" ? "mtg_fd_ir105_hrfi_style_02" : "";
      const directIr = regionalSatelliteUrl(catalog.wms_url, catalog.layer, catalog.format, satRenderBounds, time, isDesktop, style);
      const ir = satelliteArchiveUrl(catalog.layer, style, satRenderBounds, time, directIr, catalog.format)
        ?? satelliteDetailProxyUrl(catalog.layer, style, satRenderBounds, time, catalog.format) ?? "";
      const visible = catalog.sandwich_visible;
      const daylight = visible ? sandwichDaylight(time) : 0;
      const directVisible = visible ? regionalSatelliteUrl(visible.wms_url, visible.layer, visible.format, satRenderBounds, time, isDesktop) : "";
      const visibleUrl = visible ? satelliteArchiveUrl(visible.layer, "", satRenderBounds, time, directVisible, visible.format)
        ?? satelliteDetailProxyUrl(visible.layer, "", satRenderBounds, time, visible.format) ?? "" : "";
      const url = visible && daylight > 0.02
        ? satelliteSandwichUrl(visibleUrl, ir, daylight)
        : ir;
      return { url, opacity: satelliteOpacity[catalog.product] ?? 1 };
    }))) : [], [sat, satRenderBounds, satQ.catalogs, satelliteOpacity, isDesktop]);
  const satUrl = satUrls[sIdx];
  const satDetailUrls = useMemo(() => {
    if (!sat || !satDetailBounds) return [];
    return sat.frames.map((time) => satelliteStackUrl(satQ.catalogs.map((catalog) => {
      const style = catalog.product === "sandwich" ? "mtg_fd_ir105_hrfi_style_02" : "";
      const directIr = regionalSatelliteUrl(catalog.wms_url, catalog.layer, catalog.format, satDetailBounds, time, isDesktop, style);
      const ir = satelliteArchiveUrl(catalog.layer, style, satDetailBounds, time, directIr, catalog.format)
        ?? satelliteDetailProxyUrl(catalog.layer, style, satDetailBounds, time, catalog.format) ?? "";
      const visible = catalog.sandwich_visible;
      const daylight = visible ? sandwichDaylight(time) : 0;
      const directVisible = visible ? regionalSatelliteUrl(visible.wms_url, visible.layer, visible.format, satDetailBounds, time, isDesktop) : "";
      const visibleUrl = visible ? satelliteArchiveUrl(visible.layer, "", satDetailBounds, time, directVisible, visible.format)
        ?? satelliteDetailProxyUrl(visible.layer, "", satDetailBounds, time, visible.format) ?? "" : "";
      const url = visible && daylight > 0.02
        ? satelliteSandwichUrl(visibleUrl, ir, daylight)
        : ir;
      return { url, opacity: satelliteOpacity[catalog.product] ?? 1 };
    })));
  }, [sat, satDetailBounds, satQ.catalogs, satelliteOpacity, isDesktop]);
  const satDetailUrl = satDetailUrls[sIdx] ?? null;
  useEffect(() => {
    if (!mode3d || !satUrl) return;
    // Start the selected frame alongside the WebGL chunk, basemap and terrain.
    const controller = new AbortController();
    void satelliteCache.prepare(satUrl, controller.signal).catch(() => {});
    return () => controller.abort();
  }, [mode3d, satUrl]);
  useEffect(() => {
    if (!satDetailUrl) { setPreparedSatelliteDetail(""); return; }
    if (satelliteCache.isPrepared(satDetailUrl)) { setPreparedSatelliteDetail(satDetailUrl); return; }
    const controller = new AbortController();
    void satelliteCache.prepare(satDetailUrl, controller.signal).then(() => {
      if (!controller.signal.aborted) setPreparedSatelliteDetail(satDetailUrl);
    }).catch(() => {});
    return () => controller.abort();
  }, [satDetailUrl]);
  // Display one high-detail WMS image for the current viewport. Fetching both
  // the panorama and the crop for every timestamp doubles upstream render work;
  // the buffered crop covers the viewport and the previous frame stays mounted
  // until its replacement has decoded.
  const satFrameBounds = satDetailBounds ?? satRenderBounds;
  const satFrameUrl = satDetailUrl ?? satUrl;
  const satCandidate = sat && satFrameBounds && satFrameUrl ? {
    url: satFrameUrl, bounds: satFrameBounds, warp: false, attribution: sat.attribution, group: "satellite",
  } : null;
  const [shownSatellite, setShownSatellite] = useState<{
    renderer: object; overlay: NonNullable<typeof satCandidate>; time: string; label: string;
  } | null>(null);
  const shownSat = satProduct && shownSatellite?.renderer === renderer ? shownSatellite : null;
  const [shownRadar, setShownRadar] = useState<{ renderer: object; product: string; time: string } | null>(null);
  const displayedRadar = radarProduct && shownRadar?.renderer === renderer && shownRadar.product === radarProduct
    ? shownRadar : null;
  const selectSatellite = useCallback((index: number, direction = Math.sign(index - sIdx)) => {
    if (!satFrames[index]) return;
    setSatSelection({ time: satFrames[index], direction: direction || satSelection?.direction || -1 });
    if (readyKey.startsWith("overlay-error:")) setReadyFrame(null);
  }, [satFrames, sIdx, satSelection?.direction, readyKey]);
  const marineFrames = marine?.frames ?? [];
  const defaultMarineIdx = useMemo(() => {
    const idx = marineFrames.findIndex((time) => Date.parse(time) >= Date.now());
    return idx < 0 ? Math.max(0, marineFrames.length - 1) : idx;
  }, [marineFrames]);
  const mIdx = marineFrames.length ? Math.min(marineIdx ?? defaultMarineIdx, marineFrames.length - 1) : 0;
  const marineTime = marineOn ? marineFrames[mIdx] ?? null : null;
  const marineRenderCatalog = useMemo(() => marine ? { ...marine, bounds: marineViewportBounds(marine.bounds, bbox) } : undefined, [marine, bbox]);
  const marineUrlAt = useCallback((idx: number) => marineRenderCatalog && marineFrames[idx]
    ? marineImageUrl(marineRenderCatalog, marineParam, marineFrames[idx], isDesktop ? 1600 : 1100) : null,
  [marineRenderCatalog, marineFrames, marineParam, isDesktop]);
  const marineUrl = marineOn ? marineUrlAt(mIdx) : null;
  const marinePointQ = useMarinePoint(marineUrl && readyKey === `overlay:${marineUrl}` ? marineUrl : null, marinePoint);
  useEffect(() => {
    if (anim !== "arome") setAromePoint(null);
    if (anim !== "marine") setMarinePoint(null);
  }, [anim]);
  const marineDirections = marineOn && marineModel === "ww3" && marineArrows;
  const marineVectorsQ = useMarineVectors(marineTime, Math.round(view.zoom), marineDirections, marine?.run_time);
  const marineGroup = marineUrl && marine ? `marine:${marine.model}:${marineParam}:${marine.forcing ?? ""}:${marine.run_time}` : null;
  const aromeGroup = aromeUrl && arome ? `arome:${aromeParam}:${arome.run_time}` : null;
  const modelGroup = marineGroup ?? aromeGroup;
  const marineLabels = marine ? marineFrames.map((time) =>
    `H+${String(Math.round((Date.parse(time) - Date.parse(marine.run_time)) / 3600000)).padStart(2, "0")} · ${fmtDayTime(time)}`) : [];
  const aromeLabels = aromeFrames.map((f) => `H+${String(f.lead_hours).padStart(2, "0")} · ${fmtDayTime(f.valid_time)}`);
  const overlay = marineUrl && marine
    ? { url: marineUrl, bounds: marineRenderCatalog!.bounds, warp: false, attribution: marine.attribution,
        group: marineGroup! }
    : aromeUrl && arome
    ? { url: aromeUrl, bounds: arome.bounds, warp: true, attribution: "AROME-France HD © Météo-France (Licence Ouverte 2.0)", group: aromeGroup! }
    : satCandidate ?? shownSat?.overlay ?? null;
  const [shownModel, setShownModel] = useState<{ renderer: object; group: string; label: string } | null>(null);
  const displayedModelLabel = shownModel?.renderer === renderer && shownModel.group === modelGroup ? shownModel.label : null;
  const onLayerReady = (key: string) => {
    setReadyFrame({ renderer, key });
    if (radarLayer && key === radarFrameKey(radarLayer)) setShownRadar({ renderer, ...radarLayer });
    if (satCandidate && key === `overlay:${satCandidate.url}`) {
      setShownSatellite({ renderer, overlay: satCandidate, time: satFrames[sIdx], label: sat!.label });
      setSatellitePlaybackError(false);
    }
    if (modelGroup && overlay && key === `overlay:${overlay.url}`) {
      setShownModel({ renderer, group: modelGroup, label: marineGroup ? marineLabels[mIdx] : aromeLabels[lIdx] });
      const request = aromeFrameRequest.current;
      if (aromeUrl && key === `overlay:${aromeUrl}` && request?.url === aromeUrl
        && new URLSearchParams(window.location.search).get("diagnostica") === "arome") {
        const milliseconds = Math.max(0, performance.now() - request.startedAt);
        const rows = ((window as Window & { __AROME_FRAME_METRICS__?: { ms: number; url: string; time: string }[] }).__AROME_FRAME_METRICS__ ??= []);
        rows.push({ ms: Math.round(milliseconds * 100) / 100, url: aromeUrl, time: aromeFrames[lIdx]?.valid_time ?? "" });
        if (rows.length > 200) rows.splice(0, rows.length - 200);
        const sorted = rows.map((row) => row.ms).sort((a, b) => a - b);
        const percentile = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
        console.info("AROME frame-ready", JSON.stringify({
          ms: rows.at(-1)?.ms, n: sorted.length,
          median_ms: percentile(0.5), p95_ms: percentile(0.95),
          cache: (performance.getEntriesByName(aromeUrl).at(-1) as PerformanceResourceTiming | undefined)?.transferSize === 0
            ? "browser-cache-or-cross-origin-hidden" : "network-or-uncached",
          valid_time: aromeFrames[lIdx]?.valid_time,
        }));
      }
    }
    if (satCandidate && key.endsWith(satCandidate.url) && new URLSearchParams(window.location.search).get("diagnostica") === "satellite") {
      console.info("EUMETSAT", JSON.stringify({ frame: satFrames[sIdx], ...satelliteCache.snapshot() }));
    }
  };
  const currentKey = radarLayer ? radarFrameKey(radarLayer) : overlay ? `overlay:${overlay.url}` : "";
  const frameFailed = radarLayer ? readyKey === radarFrameErrorKey(radarLayer)
    : !!overlay && readyKey === `overlay-error:${overlay.url}`;
  const frameReady = (!satProduct || !!satCandidate) && currentKey !== "" && (readyKey === currentKey || frameFailed)
    && (!satDetailUrl || preparedSatelliteDetail === satDetailUrl)
    && (!marineDirections || !!marineVectorsQ.data || marineVectorsQ.isError || frameFailed);
  useEffect(() => {
    if (!satCandidate || !satDetailUrl || preparedSatelliteDetail !== satDetailUrl
      || readyKey !== `overlay:${satCandidate.url}` || !sat) return;
    setShownSatellite({ renderer, overlay: satCandidate, time: satFrames[sIdx], label: sat.label });
  }, [satCandidate?.url, satDetailUrl, preparedSatelliteDetail, readyKey, renderer, sIdx, sat?.label]);
  const visibleMarineVectors = marineDirections && marineUrl && readyKey === `overlay:${marineUrl}`
    ? marineVectorsQ.data ?? null : null;

  // AROME wind streamlines: only with the same run as the displayed AROME field, synced to its lead
  const windMetaQ = useWindMeta(anim === "arome" && windOn && !mode3d);
  const windMeta = windMetaQ.data;
  const windRunOk = !!windMeta && !!arome && windMeta.run_time === arome.run_time;
  const windFrame = windRunOk ? windMeta!.frames.find((f) => f.lead_hours === aromeFrames[lIdx]?.lead_hours) : undefined;
  const gustParam = arome?.parameters.find((p) => p.key === "gust10");
  const gustUrl = arome && windFrame
    ? arome.product_url_template.replace("{parameter}", "gust10").replace("{lead}", String(windFrame.lead_hours).padStart(2, "0")) : null;
  const windQ = useWindField(
    anim === "arome" && windOn && !mode3d && windFrame ? windFrame.url : null,
    windMeta?.grid,
    anim === "arome" && windOn && !mode3d && windFrame ? gustUrl : null,
    gustParam?.stops,
    arome?.bounds,
  );
  const windWarning = !windOn || anim !== "arome" ? null
    : windMetaQ.isError ? "Vettori vento non disponibili."
    : windMeta && arome && !windRunOk ? `Vettori della corsa ${fmtTime(windMeta.run_time)} diversa dal campo AROME mostrato: linee non visualizzate.`
    : windMeta && !windFrame ? "Scadenza senza vettori vento pubblicati." : windQ.isError ? "File vettoriale non valido." : null;

  // reset timeline when the animated layer changes
  useEffect(() => { setPlaying(false); setRadarIdx(null); }, [anim]);
  useEffect(() => { if (!modelGroup) setShownModel(null); }, [modelGroup]);
  useEffect(() => { if (!radarProduct) setShownRadar(null); }, [radarProduct]);
  useEffect(() => {
    if (!satProduct) { setSatSelection(null); setShownSatellite(null); setSatellitePlaybackError(false); }
  }, [satProduct]);
  // SRI is no longer offered as a display layer. Clear a saved selection from
  // older sessions so it cannot remain active invisibly in the background.
  useEffect(() => { if (anim === "radar-SRI") setAnim("none"); }, [anim, setAnim]);
  useEffect(() => { if ((anim as string) === "icon2i") setAnim("none"); }, [anim, setAnim]);
  // Il punto resta fisso durante l'animazione e la timeline. Fuori dal
  // contesto radar il pannello non deve sovrapporsi agli altri layer.
  useEffect(() => { if (!radarProduct) setRadarPoint(null); }, [radarProduct]);
  useEffect(() => { setPlaying(false); setMarineIdx(null); }, [marineModel, marineParam, marineForcing, marine?.run_time]);

  // Stop frame decoding and animation work while the app is backgrounded.
  useEffect(() => {
    const pauseWhenHidden = () => { if (document.visibilityState !== "visible") setPlaying(false); };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => document.removeEventListener("visibilitychange", pauseWhenHidden);
  }, []);

  // Preload the next DPC scan's visible tiles through the same image cache as the layer.
  useEffect(() => {
    if (!radarProduct || radarProduct === "OPERA" || !radarFrames.length) return;
    const controller = new AbortController();
    const nextFrames = [1, 2].map((step) => radarFrames[(rIdx + step) % radarFrames.length]);
    void Promise.allSettled(nextFrames.map((time) => prefetchDpcFrame(radarProduct, time, bbox ?? [48, 20, 35, 5])));
    return () => controller.abort();
  }, [radarProduct, radarFrames, rIdx, bbox]);

  // Prepare the next frame before changing the selected timestamp.
  useEffect(() => {
    if (!playing || !frameReady) return;
    let cancelled = false;
    let timer: number | undefined;
    const controller = new AbortController();
    const marineNext = marineUrl ? (mIdx + 1) % marineFrames.length : -1;
    const aromeNext = aromeUrl ? (lIdx + 1) % aromeFrames.length : -1;
    const nextUrl = marineUrl ? marineUrlAt(marineNext) : aromeUrl ? aromeUrlAt(aromeNext) : null;
    const satellitePlayback = !marineUrl && !aromeUrl && !radarLayer && satFrames.length > 1;
    const prepare = async () => {
      try {
        if (marineUrl && nextUrl) await preloadOverlayImage(nextUrl, controller.signal);
        else if (aromeUrl && nextUrl && arome) {
          const projected = await mercatorImage(nextUrl, arome.bounds[0][0], arome.bounds[1][0]);
          if (projected) await preloadOverlayImage(projected, controller.signal);
        } else if (satellitePlayback) {
          const frames = satDetailUrls.length ? satDetailUrls : satUrls;
          const url = frames[(sIdx + 1) % frames.length];
          if (url) await satelliteCache.prepare(url, controller.signal);
        }
        if (cancelled) return;
        timer = window.setTimeout(() => {
          if (cancelled) return;
          if (marineUrl) setMarineIdx(marineNext);
          else if (radarLayer) setRadarIdx((rIdx + 1) % radarFrames.length);
          else if (aromeUrl) setLeadIdx(aromeNext);
          else if (satellitePlayback) selectSatellite((sIdx + 1) % satFrames.length, 1);
        }, Math.max(0, BASE_DELAY / speed));
      } catch {
        if (cancelled || controller.signal.aborted || !satellitePlayback) return;
        // Keep the last valid image on screen, report the temporary source error
        // in the fixed status slot, then skip this unavailable frame once.
        setSatellitePlaybackError(true);
        timer = window.setTimeout(() => {
          if (cancelled) return;
          selectSatellite((sIdx + 1) % satFrames.length, 1);
        }, Math.max(BASE_DELAY, BASE_DELAY / speed));
      }
    };
    void prepare();
    return () => { cancelled = true; controller.abort(); if (timer !== undefined) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, frameReady, speed, rIdx, lIdx, sIdx, mIdx, currentKey, satUrls, satDetailUrls]);

  // One shared priority scheduler serves scrubbing, playback and archive filling.
  // It keeps in-flight WMS renders across index updates, reprioritizes queued work,
  // and only aborts work when its product/viewport leaves the active archive.
  const satelliteFrameUrls = satDetailUrls.length ? satDetailUrls : satUrls;
  const satellitePrefetchScope = useMemo(() => satProduct ? JSON.stringify([
    satProduct, satDetailBounds ?? satRenderBounds, isDesktop,
    satQ.catalogs.map((catalog) => [catalog.wms_url, catalog.layer, catalog.format]),
  ]) : "", [satProduct, satDetailBounds, satRenderBounds, isDesktop, satQ.catalogs]);
  useEffect(() => {
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
      deviceMemory?: number;
    };
    const connection = nav.connection;
    const conserve = connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType ?? "");
    const concurrency = satellitePrefetchBudget({
      deviceMemoryGb: nav.deviceMemory,
      smallViewport: window.matchMedia("(max-width: 700px)").matches,
      saveData: !!conserve,
      playing,
    });
    satellitePrefetchScheduler.update({
      scope: satellitePrefetchScope,
      urls: satelliteFrameUrls,
      index: sIdx,
      direction: satSelection?.direction ?? -1,
      playing,
      concurrency,
    });
  }, [satProduct, satellitePrefetchScope, satelliteFrameUrls, sIdx, satSelection?.direction, playing]);
  useEffect(() => () => satellitePrefetchScheduler.cancel(), []);

  useEffect(() => {
    const active = aromePrefetching.current;
    const prefetchOrder: number[] = [];
    if (aromeFrames.length > 1) {
      for (let distance = 1; distance < aromeFrames.length; distance++) {
        prefetchOrder.push((lIdx + distance) % aromeFrames.length);
        if (lIdx - distance >= 0) prefetchOrder.push(lIdx - distance);
      }
    }
    const urls = anim === "arome" && arome && aromeFrames.length
      ? prefetchOrder.map((index) => aromeUrlAt(index)).filter((url): url is string => !!url)
      : [];
    const wanted = new Set(urls);
    for (const [url, controller] of active) {
      if (!wanted.has(url)) { controller.abort(); active.delete(url); }
    }
    if (!arome) return;
    for (const url of urls) {
      if (active.has(url)) continue;
      const controller = new AbortController();
      active.set(url, controller);
      // Prepare every available lead for the selected field, progressively.
      // Keep the current frame interactive; queued work is cancelled when the
      // run, parameter or playback selection changes.
      aromePrefetchQueue.current = aromePrefetchQueue.current.then(async () => {
        if (controller.signal.aborted) return;
        await new Promise<void>((resolve) => {
          const w = window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number };
          if (w.requestIdleCallback) w.requestIdleCallback(() => resolve(), { timeout: 500 });
          else window.setTimeout(resolve, 32);
        });
        if (controller.signal.aborted) return;
        const projected = await mercatorImage(url, arome.bounds[0][0], arome.bounds[1][0]);
        if (projected && !controller.signal.aborted) await preloadOverlayImage(projected, controller.signal);
      }).catch(() => {}).finally(() => {
        if (active.get(url) === controller) active.delete(url);
      });
    }
  }, [anim, arome, aromeFrames.length, lIdx, aromeUrlAt]);
  useEffect(() => () => {
    for (const controller of aromePrefetching.current.values()) controller.abort();
    aromePrefetching.current.clear();
  }, []);

  const pick = (s: Station) => {
    if (isMultiDayRain(param)) setSimplePlace(null);
    setSelectedId(s.id);
    setFlyTo({ lat: s.lat, lon: s.lon, seq: Date.now() });
    if (!isDesktop) setSheet("none");
  };

  // `precip_1h` is the UI alias for the manifest parameter `rain_1h`.
  // Resolve the alias before reading palette metadata so raster, point query,
  // and legend all use the same published parameter definition.
  const aromeManifestParam = aromeParam === AROME_PRECIP_KEY ? "rain_1h" : aromeParam;
  const aromeMeta = arome?.parameters.find((p) => p.key === aromeManifestParam);
  const aromePointRequest = useMemo(() => {
    if (!aromePoint || anim !== "arome" || !aromeUrl || readyKey !== `overlay:${aromeUrl}` || !arome) return null;
    return {
      ...aromePoint, key: aromeParam, runTime: arome.run_time, fields: arome.numeric_fields,
      label: aromeParam === AROME_PRECIP_KEY ? "Precipitazione oraria" : aromeMeta?.label ?? aromeParam,
      unit: aromeParam === AROME_PRECIP_KEY ? "mm" : aromeMeta?.unit ?? "",
      leadHours: aromeFrames[lIdx]?.lead_hours ?? 0,
    };
  }, [aromePoint, anim, aromeUrl, readyKey, arome, aromeParam, aromeMeta, aromeFrames, lIdx]);
  const aromePointQ = useAromePoint(aromePointRequest);
  // The selected manifest palette is the legend for the selected AROME layer
  // while its frame loads too; don't leave the unrelated station legend there.
  const aromeLegend = anim === "arome" && !!arome && !!aromeMeta
    ? <AromeLegend meta={aromeMeta} isPrecip={aromeParam === AROME_PRECIP_KEY} paletteVersion={arome.palette_version} />
    : null;
  const satelliteLegend = useMemo<React.ReactNode>(() => {
    if (satProduct === "sandwich") return undefined;
    if (satProduct === "rdt") return <div className="text-[10px] text-slate-200"><span className="mr-1 inline-block h-3 w-3 border-2 border-red-500" />Contorni delle celle convettive identificate dal satellite · RDT (NWC SAF)</div>;
    if (satProduct !== "cloudtype") return undefined;
    return <details className="text-[10px] text-slate-200"><summary className="cursor-pointer">Legenda Cloud Type RGB · italiano</summary><div className="grid grid-cols-2 gap-1 py-2">{[
      ["#df2929", "Cirri sottili; rosso più scuro sul mare"],
      ["#ffee35", "Nubi spesse di ghiaccio; ghiaccio alla sommità"],
      ["#6752b3", "Terra emersa (blu/viola)"],
      ["#a4ecf2", "Nubi d’acqua basse e medie"],
      ["#41964b", "Nubi a fase mista basse e medie"],
      ["#ed58c1", "Nubi d’acqua alte e sottili; aranciate con ghiaccio"],
      ["#ffffff", "Nubi d’acqua sopraffusa"],
      ["#71ff28", "Neve e ghiaccio al suolo"],
    ].map(([color, text]) => <div key={text} className="flex items-center gap-1"><span className="h-3 w-3 shrink-0 rounded" style={{ backgroundColor: color }} />{text}</div>)}</div><p>Colori indicativi · prodotto diurno.</p><a href="https://user.eumetsat.int/s3/eup-strapi-media/QG_Cloud_Type_RGB_ab06957dd1.pdf" target="_blank" rel="noreferrer">Guida EUMETSAT / EUMeTrain</a></details>;
  }, [satProduct]);
  const satelliteNote = useMemo(() => {
    if (!timelineSat) return "";
    const latestMs = timelineSat.latest ? Date.parse(timelineSat.latest) : NaN;
    const ageMinutes = Number.isFinite(latestMs) ? Math.max(0, Math.floor((Date.now() - latestMs) / 60_000)) : null;
    const latestUtc = Number.isFinite(latestMs) ? new Intl.DateTimeFormat("it-IT", {
      timeZone: "UTC", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(latestMs)) : null;
    const delay = ageMinutes !== null && ageMinutes >= 20
      ? ` · ritardo ${ageMinutes >= 60 ? `${Math.floor(ageMinutes / 60)} h ${ageMinutes % 60} min` : `${ageMinutes} min`}` : "";
    const freshness = latestUtc ? `Ultimo frame archiviato ${latestUtc} UTC${delay}. ` : "";
    const retained = timelineSat.catalogRetained ? "Catalogo non raggiungibile · visualizzo l'archivio in cache. " : "";
    return `${freshness}${retained}${timelineSat.attribution} · Mediterraneo · passo ${timelineSat.step_minutes} min.${timelineSat.daytime_only ? " Prodotto diurno: di notte l'immagine è scura." : ""}`;
  }, [timelineSat?.attribution, timelineSat?.step_minutes, timelineSat?.latest, timelineSat?.catalogRetained, timelineSat?.daytime_only]);
  const satelliteStatus = satProduct && (satQ.isError || frameFailed || satellitePlaybackError) ? "Fonte satellitare temporaneamente non disponibile" : undefined;
  const timeline = marineOn ? marine && marineUrl ? (
    <TimelinePlayer
      title={`${marine.model === "ww3" ? "WW3 MEDITA" : `SHYFEM · ${marine.forcing === "ICON" ? "ICON-2I" : marine.forcing}`} · ${MARINE_LABELS[marineParam].short} (${MARINE_LABELS[marineParam].unit})`}
      labels={marineLabels}
      index={mIdx} setIndex={setMarineIdx} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed}
      loading={!frameReady} displayedLabel={displayedModelLabel} legend={<MarineLegend parameter={marineParam} />}
      note={`Corsa ${new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(marine.run_time))} UTC · orari della timeline locali · ${marineFrames.length} scadenze pubblicate.${Date.now() - Date.parse(marine.run_time) > 36 * 3600000 ? " Corsa meno recente: verificare l’ora di emissione." : ""}${marineQ.isError ? " Aggiornamento non riuscito: ultima corsa verificata." : ""}${frameFailed ? " Fotogramma non caricato: resta l’ultimo caricato, se presente." : ""}${marineDirections && marineVectorsQ.isError ? " Direzioni delle onde non disponibili per questo orario." : ""}`}
    >
      <MarineAttribution catalog={marine} />
    </TimelinePlayer>
  ) : (
    <div data-testid="marine-status" className="pointer-events-auto rounded-xl border border-slate-700 bg-slate-900/95 p-3 text-xs text-slate-200">
      {marineQ.isLoading ? "Verifica delle previsioni marine disponibili…" : "Previsioni marine momentaneamente non disponibili."}
      {marineQ.isError && <button data-testid="marine-retry" onClick={() => void marineQ.refetch()} className="ml-2 text-sky-300 underline">Riprova</button>}
    </div>
  ) : radarLayer ? (
    <TimelinePlayer
      title={radarProduct === "OPERA" ? "Radar Europa EUMETNET OPERA · osservato" : `Radar DPC ${radarProduct} · osservato`}
      labels={radarFrames.map((t) => fmtTime(t))}
      index={rIdx} setIndex={setRadarIdx} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed}
      loading={!frameReady} displayedLabel={displayedRadar ? fmtTime(displayedRadar.time) : null} legend={radarProduct === "OPERA" ? <OperaLegend /> : <RadarLegend product={radarProduct!} />}
      note={(radarProduct === "OPERA"
        ? `Ultime 3 ore, passo 15 min, ${radarFrames.length} frame verificati. NIMBUS rain rate (Z–R Marshall–Palmer) · EUMETNET OPERA CC BY 4.0 · tiles RadarEU.`
        : "Ultime 3 ore, passo 5 min. © Dipartimento della Protezione Civile.")
        + (frameFailed ? " Fotogramma non caricato: resta visibile l’ultimo disponibile, se presente." : "")}
    />
  ) : aromeUrl && arome ? (
    <TimelinePlayer
      title={`AROME HD · previsione · ${aromeParam === AROME_PRECIP_KEY ? "precipitazione oraria" : aromeMeta?.label ?? aromeParam}`}
      labels={aromeLabels}
      index={lIdx} setIndex={setLeadIdx} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed}
      loading={!frameReady} displayedLabel={displayedModelLabel}
      note={windQ.data && windOn && !mode3d ? `Flussi 10 m animati in base alle raffiche previste.${frameFailed ? " Frame non disponibile." : ""}` : frameFailed ? "Frame non disponibile." : undefined}
    />
  ) : satProduct && timelineSat ? (
    <TimelinePlayer
      title={`${timelineSat.label} · osservato`}
      labels={satelliteLabels}
      index={sIdx} setIndex={selectSatellite} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed}
      loading={false}
      stable
      status={satelliteStatus}
      displayedLabel={shownSat ? `${fmtTime(shownSat.time)}${shownSat.label === timelineSat.label ? "" : ` · ${shownSat.label}`}` : null}
      legend={satelliteLegend}
      note={satelliteNote}
    />
  ) : satProduct && (satQ.isError || satQ.isLoading) ? (
    <div className="pointer-events-auto rounded-xl border border-slate-700 bg-slate-900/95 p-3 text-xs text-slate-300" data-testid="satellite-status">
      {satQ.isLoading ? "Verifica dei frame EUMETSAT disponibili…" : "Archivio satellitare indisponibile: nessun fotogramma archiviato consultabile."}
      {shownSat && <div>In vista {shownSat.label} · {fmtTime(shownSat.time)}</div>}
    </div>
  ) : radarProduct ? (
    <div role="status" className="pointer-events-auto rounded-xl border border-slate-700 bg-slate-900/95 p-3 text-xs text-slate-200" data-testid="radar-unavailable">
      {radarQ.isError ? "Radar: ultimo prodotto non disponibile."
        : radarNumericQ.isError ? "Radar: archivio dei valori puntuali non disponibile."
        : radarQ.isLoading || radarNumericQ.isLoading ? "Radar: verifica dei fotogrammi e dei valori puntuali…"
        : "Radar: nessun orario comune fra immagini e valori puntuali."}
    </div>
  ) : null;

  type MobileCategory = Exclude<MobileSheet, "none" | "stations">;
  const activateSimpleProduct = (category: MobileCategory | "stations") => {
    if (experienceMode !== "simple") return;
    setSelectedId(null);
    setRadarPoint(null);
    if (category !== "models") { setAromePoint(null); setMarinePoint(null); }
    if (category !== "maps") setThermalPoint(null);
    if (category !== "radar") setRadarIdx(null);
    setPlaying(false);
    if (category === "stations") {
      setAnim("none");
      setAccumulation(null);
      setThermalEnabled(false);
    } else if (category === "maps") {
      // A newly enabled interpolated map replaces the previous main product.
      // Turning it off leaves the map without a main meteorological overlay.
      if (!thermalEnabled) {
        setAnim("none");
        setAccumulation(null);
      }
    } else {
      // The selected control already chose the new animated product (or DPC
      // accumulation). Remove the previous interpolated field and its query.
      setThermalEnabled(false);
      if (category !== "radar") setAccumulation(null);
    }
  };
  const layerPanel = (category?: MobileCategory, onProductSelected?: () => void) => (
    <Suspense fallback={<div className="p-3 text-xs text-slate-400" role="status">Caricamento dei controlli…</div>}>
    <LayerPanel category={category} onProductSelected={onProductSelected} thermalEnabled={thermalEnabled} setThermalEnabled={(value)=>{setThermalEnabled(value);if(value)setMode3d(false);if(!value)setThermalPoint(null);}}
      thermalVariable={thermalVariable} setThermalVariable={setThermalVariable} thermalDisplay={thermalDisplay} setThermalDisplay={setThermalDisplay}
      thermalOpacity={thermalOpacity} setThermalOpacity={setThermalOpacity} thermalContours={thermalContoursOn} setThermalContours={setThermalContoursOn}
      thermalInterval={thermalInterval} setThermalInterval={setThermalInterval} thermalConfidence={thermalConfidenceOn} setThermalConfidence={setThermalConfidenceOn} thermalInfo={thermalInfo}
      satellites={activeSatellites} toggleSatellite={toggleSatellite} selectSatellite={(key) => { setSatellites([key]); setAnim(`sat-${key}` as AnimLayer); setPlaying(false); }} satelliteOpacity={satelliteOpacity} setSatelliteOpacity={(key, value) => setSatelliteOpacity({ ...satelliteOpacity, [key]: value })} anim={anim} accumulation={accumulationProduct} setAccumulation={setAccumulation}
      accumulationStatus={accumulationProduct ? accumulationQ.isFetching && !accumulationQ.data ? "Ricerca dell'ultimo prodotto DPC…" : accumulationQ.isError && !accumulationQ.data ? "Prodotto DPC temporaneamente non disponibile." : accumulationQ.data ? `Aggiornato: ${fmtDayTime(accumulationQ.data)} · Protezione Civile` : "" : ""}
      setAnim={(next) => {
      setAnim(next);
      if (next !== "none") setAccumulation(null);
      if (next === "marine" && anim !== "marine") requestAnimationFrame(() => mapControls.fitMediterranean());
    }} aromeParam={aromeParam} setAromeParam={setAromeParam} arome={arome}
      showIspraBuoys={showIspraBuoys} setShowIspraBuoys={(on) => {
        setShowIspraBuoys(on);
        if (on) setParamKey("water_temp_c");
        else if (!showRonBuoys) setParamKey("temp");
      }}
      showRonBuoys={showRonBuoys} setShowRonBuoys={(on) => {
        setShowRonBuoys(on);
        if (on) setParamKey("water_temp_c");
        else if (!showIspraBuoys) setParamKey("temp");
      }}
      marineControls={<MarineControls model={marineModel} onModel={(model) => {
        setMarineModel(model); setMarineParameter(model === "shyfem" ? "wl" : "hs");
      }} parameter={marineParam} onParameter={setMarineParameter} forcing={marineForcing} onForcing={setMarineForcing}
        catalog={marine} loading={marineQ.isFetching} error={marineQ.isError} arrows={marineArrows} onArrows={setMarineArrows}
        onMediterranean={() => { setSheet("none"); mapControls.fitMediterranean(); }}
        onSardinia={() => { setSheet("none"); mapControls.fitSardinia(); }} />}
      opacity={opacity} setOpacity={setOpacity} alerts={alertsOn} setAlerts={setAlertsOn}
      webcams={webcamsOn} setWebcams={setWebcamsOn} webcamCount={WEBCAMS.length}
      hydrometers={hydrometersOn} setHydrometers={setHydrometersOn} hydroStatus={hydroStatus}
      wind={windOn} setWind={setWindOn} windWarning={windWarning}
      is3d={mode3d} lightning={lightningOn} setLightning={setLightningOn} lightningStatus={lightning.status} strokeCount={lightning.strokes.length}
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
    <StationList embedded={!isDesktop} cedocStatus={stationsQ.data?.networks.find((n) => n.key === "cedoc")} stations={visible} param={param} selectedId={selectedId} onPick={(station) => { pick(station); if (!isDesktop) setSheet("none"); }} networks={networks}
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
  const openMobileCategory = (category: Exclude<MobileSheet, "none">) => {
    setSheet((current) => current === category ? "none" : category);
    setSheetSnap("middle");
  };
  const mobileActions = [
    { key: "stations", label: "Stazioni", icon: List, active: sheet === "stations", run: () => openMobileCategory("stations") },
    { key: "thermal", label: "Mappe", icon: Grid2x2, active: sheet === "maps", run: () => openMobileCategory("maps") },
    { key: "radar", label: "Radar", icon: Radar, active: sheet === "radar", run: () => openMobileCategory("radar") },
    { key: "satellite", label: "Satellite", icon: Satellite, active: sheet === "satellite", run: () => openMobileCategory("satellite") },
    { key: "model", label: "Modelli", icon: CloudSun, active: sheet === "models", run: () => openMobileCategory("models") },
    { key: "more", label: "Altro", icon: MoreHorizontal, active: sheet === "more", run: () => openMobileCategory("more") },
  ];
  const simpleFocus = useMemo(() => experienceMode === "simple" && simpleSelectedPlace
    ? { lat: simpleSelectedPlace.lat, lon: simpleSelectedPlace.lon, name: simpleSelectedPlace.name } : null,
  [experienceMode, simpleSelectedPlace?.id, simpleSelectedPlace?.lat, simpleSelectedPlace?.lon, simpleSelectedPlace?.name]);
  const stationsLayerVisible = stationsVisible && (!thermalEnabled || thermalDisplay !== "field");
  const windPointEnabled = liveWindOn && !mode3d && !!liveWindQ.data && anim === "none" && !thermalEnabled && !radarLayer && !accumulationLayer;
  const windSample = windPoint && windPointEnabled && liveWindQ.data ? sampleWindPoint(liveWindQ.data, windPoint.lat, windPoint.lon) : null;
  useEffect(() => { if (!windPointEnabled) setWindPoint(null); }, [windPointEnabled]);
  const mapProps = {
    satelliteBounds: satProduct ? satDomainBounds ?? shownSat?.overlay.bounds ?? MEDITERRANEAN_BOUNDS : null,
    basemap, stations: visible, param, selectedId, onSelect: (id: string | null) => {
      if (id && isMultiDayRain(param)) setSimplePlace(null);
      setSelectedId(id);
    }, radar: mapRadarLayer,
    radarPoint: radarLayer ? radarPoint : null,
    onRadarPoint: (point: RadarPoint) => { setRadarPoint(point); setAromePoint(null); },
    aromePointEnabled: anim === "arome" && !!aromeUrl && readyKey === `overlay:${aromeUrl}`,
    marinePointEnabled: marineOn && !!marineUrl && readyKey === `overlay:${marineUrl}`,
    windPointEnabled, onWindPoint: setWindPoint,
    selectedQueryPoint: thermalEnabled && thermalLayer ? thermalPoint : marineOn ? marinePoint : anim === "arome" ? aromePoint : radarLayer ? radarPoint : windPointEnabled ? windPoint : null,
    onAromePoint: (point: RadarPoint) => { setAromePoint(point); setRadarPoint(null); },
    onMarinePoint: (point: RadarPoint) => { setMarinePoint(point); setRadarPoint(null); },
    overlay, opacity,
    onLayerReady, fires: null,
    webcams: webcamsOn ? WEBCAMS : [],
    hydrometers: hydrometersOn ? hydrometersQ.data ?? null : null,
    alerts: alertsOn && !alertsQ.isError ? alertsQ.data?.warnings ?? null : null,
    strokes: lightningOn ? lightning.strokes : null, initialView: view, onViewChange: setView, onBounds: setBbox, flyTo, boundaries: boundariesOn,
    subregions: subregionsOn, municipalities: municipalOn, territoryGroups: territoriesOn ? territoryGroups : EMPTY_TERRITORY_GROUPS, marineVectors: visibleMarineVectors,
    focusPlace: simpleFocus,
    simpleMode: experienceMode === "simple", largeMarkers: simpleLargeMarkers,
    thermal:thermalLayer, thermalOpacity,
    showStations:stationsLayerVisible && (experienceMode !== "simple" || (anim === "none" && !thermalEnabled && !accumulationProduct)),
    onThermalPoint:setThermalPoint,
  };
  const legends = (
    <>
      {thermalLayer && thermalEnabled && thermalDisplay !== "stations" && <div className="mb-1"><ThermalMapLegend title={thermalVariable==="temp"?"Temperatura interpolata":thermalVariable==="tmin"?"Minima giornaliera interpolata":"Massima giornaliera interpolata"} /></div>}
      {anim === "arome" ? aromeLegend : stationsLayerVisible && <StationLegend param={param} showHistoricDay={(param.key === "rain_today" || isMultiDayRain(param)) && visible.some((station) => stationParameterLabel(station, param) !== param.label)} />}
      {hydrometersOn && <HydroLegend count={hydrometersQ.data?.length ?? 0} />}
      {accumulationLayer && <DpcAccumulationLegend product={accumulationLayer.product} time={accumulationLayer.time} />}
      {liveWindOn && !mode3d && <LiveWindLegend time={liveWindQ.isError ? "non disponibile" : liveWindTime} />}
      {lightningOn && <LightningLegend live={lightning.status === "live"} count={lightning.strokes.length} />}
    </>
  );

  const simpleStationParameters = (onSelected: () => void) => (
    <div className="space-y-3" data-testid="simple-station-parameters">
      <p className="text-sm text-slate-300">Scegli quale dato mostrare sulla mappa.</p>
      <div className="grid grid-cols-2 gap-2">{PARAMS.map((item) => <button key={item.key} type="button" data-testid={`simple-param-${item.key}`} aria-pressed={paramKey === item.key} onClick={() => {
        activateSimpleProduct("stations");
        if (item.marine) {
          const isIspraParameter = item.key === "water_temp_c" || item.key === "sea_level_m";
          setShowIspraBuoys(isIspraParameter); setShowRonBuoys(!isIspraParameter);
        } else { setShowIspraBuoys(false); setShowRonBuoys(false); }
        setParamKey(item.key); onSelected();
      }} className={cn("min-h-12 rounded-xl border px-3 text-left text-sm font-semibold", paramKey === item.key ? "border-sky-400 bg-sky-700 text-white" : "border-slate-600 bg-slate-900 text-slate-100")}>{item.label}</button>)}</div>
      <div className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-900 px-3 py-2"><span className="text-sm">Mostra i valori delle centraline</span><button type="button" data-testid="simple-stations-visibility" aria-pressed={stationsVisible} onClick={() => setStationsVisible((value) => !value)} className="min-h-11 min-w-16 rounded-lg border border-slate-600 px-3 font-semibold">{stationsVisible ? "Sì" : "No"}</button></div>
    </div>
  );
  const simpleProductControls = (category: Exclude<MobileCategory, "stations">, onProductSelected: () => void) =>
    layerPanel(category, () => { activateSimpleProduct(category); onProductSelected(); });
  const simplePreferences = {
    text: simpleTextSize, contrast: simpleHighContrast, markers: simpleLargeMarkers, reduceMotion: simpleReducedMotion,
  };

  return (
    <div data-testid="app-root" data-wall={wallOn ? "on" : "off"} data-experience-mode={experienceMode} className={cn("app-shell fixed inset-0 h-[100dvh] overflow-hidden bg-[#0B0F17]", wallOn && "wall", `accessibility-text-${simpleTextSize}`, simpleHighContrast && "accessibility-high-contrast", simpleLargeMarkers && "accessibility-large-markers", simpleReducedMotion && "accessibility-reduced-motion")}>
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
        <div className="pointer-events-none fixed right-3 top-[115px] z-40 w-[min(270px,calc(100vw-24px))] md:right-4 md:top-[92px] md:w-[360px]">
          <AromePointPanel point={aromePoint} time={aromeFrames[lIdx]?.valid_time ?? ""}
            parameterKey={aromeParam} parameterLabel={aromePointRequest?.label}
            value={aromePointQ.data} loading={aromePointQ.isLoading || aromePointQ.isFetching}
            error={aromePointQ.isError} onClose={() => setAromePoint(null)} />
        </div>
      )}
      {marineOn && marine && marineTime && marineUrl && readyKey === `overlay:${marineUrl}` && marinePoint && (
        <div className="pointer-events-none fixed right-3 top-[115px] z-40 w-[min(270px,calc(100vw-24px))] md:right-4 md:top-[92px] md:w-[360px]">
          <AromePointPanel point={marinePoint} time={marineTime}
            title={marine.model === "ww3" ? "WW3 MEDITA · previsione puntuale" : "SHYFEM · previsione puntuale"}
            description="Dato numerico dal servizio del modello" testId="marine-point-panel"
            value={{ key: marineParam, label: MARINE_LABELS[marineParam].label, unit: MARINE_LABELS[marineParam].unit,
              value: marinePointQ.data ?? null, direction_deg: null, method: "Servizio WMS GetFeatureInfo · scadenza della mappa." }}
            loading={marinePointQ.isLoading} error={marinePointQ.isError} onClose={() => setMarinePoint(null)} />
        </div>
      )}
      {windPointEnabled && windPoint && (
        <div className="pointer-events-none fixed right-3 top-[115px] z-40 w-[min(270px,calc(100vw-24px))] md:right-4 md:top-[92px] md:w-[360px]">
          <AromePointPanel point={windPoint} time={windSample?.time || ""} title={`${windSample?.model ?? "Vento modellistico"} · previsione puntuale`}
            description="Vento a 10 m · griglia campionata" testId="wind-point-panel" value={windSample?.value}
            loading={false} error={false} onClose={() => setWindPoint(null)} />
        </div>
      )}

      {/* ---------- top HUD ---------- */}
      {experienceMode === "advanced" && <header className="pointer-events-none fixed inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-30 flex flex-col gap-2 md:inset-x-4 md:top-3">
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
            <button type="button" data-testid="advanced-accessibility-open" aria-label="Impostazioni di accessibilità" onClick={() => setAccessibilityOpen(true)} className="grid size-11 place-items-center rounded-lg border border-slate-600 bg-slate-950/70 text-slate-100 hover:border-sky-400"><Settings2 className="size-5" /></button>
            <button type="button" data-testid="advanced-simple-toggle" onClick={() => { setExperienceMode("simple"); setSheet("none"); }} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-600 bg-slate-950/70 px-2 text-sm text-slate-100 hover:border-sky-400"><span>Semplice</span></button>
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
      </header>}

      <Sheet open={accessibilityOpen && experienceMode === "advanced"} onOpenChange={setAccessibilityOpen}>
        <SheetContent side="bottom" data-testid="advanced-accessibility-sheet" showCloseButton={false} className="simple-sheet max-h-[84dvh] gap-0 overflow-y-auto rounded-t-2xl border-slate-700 bg-slate-950 p-4 pb-[env(safe-area-inset-bottom)] text-white md:inset-x-auto md:right-5 md:bottom-5 md:top-auto md:max-h-[80vh] md:w-[min(28rem,calc(100vw-2rem))] md:rounded-2xl">
          <SheetHeader className="flex-row items-center justify-between p-0 pb-4"><SheetTitle className="text-lg text-white">Accessibilità</SheetTitle><button type="button" aria-label="Chiudi impostazioni" onClick={() => setAccessibilityOpen(false)} className="grid size-11 place-items-center rounded-xl border border-slate-700"><X className="size-5" /></button></SheetHeader>
          <AccessibilitySettings preferences={simplePreferences} onChange={(name, value) => {
            if (name === "text") setSimpleTextSize(value as "standard" | "large" | "xlarge");
            if (name === "contrast") setSimpleHighContrast(Boolean(value));
            if (name === "markers") setSimpleLargeMarkers(Boolean(value));
            if (name === "reduceMotion") setSimpleReducedMotion(Boolean(value));
          }} />
        </SheetContent>
      </Sheet>

      {/* ---------- desktop panels ---------- */}
      {experienceMode === "advanced" && isDesktop && (
        <>
          {wallOn && (
            <button data-testid="wall-layers-toggle" aria-pressed={wallLayers} onClick={() => setWallLayers(!wallLayers)}
              className="fixed left-4 top-[124px] z-30 inline-flex h-9 items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/92 px-3 text-xs text-slate-200 shadow-xl backdrop-blur-xl transition-colors hover:border-sky-700 hover:text-sky-200">
              {wallLayers ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />} Layer {anim !== "none" && <span className="size-1.5 rounded-full bg-sky-400" />}
            </button>
          )}
          {(!wallOn || wallLayers) && <aside className={cn("thin-scroll fixed bottom-4 left-4 z-20 w-72", "overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/92 p-3 shadow-2xl shadow-black/60 backdrop-blur-xl", wallOn ? "top-[170px]" : "top-[124px]")} data-testid="desktop-layer-panel" style={{ maxHeight: wallOn ? "calc(100vh - 186px - 90px)" : "calc(100vh - 140px - 90px)" }}>
            {layerPanel()}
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
      {!isDesktop && experienceMode === "advanced" && (
        <>
          <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-2 right-2 z-20 flex flex-col gap-2" data-testid="mobile-map-controls">
            {selected && <Suspense fallback={null}><StationCard station={selected} param={param} onClose={() => setSelectedId(null)} className="max-h-[45vh] overflow-y-auto" /></Suspense>}
            {timeline}
            {!selected && <div className="self-start">{legends}</div>}
            {sheet !== "none" && <Sheet open modal={false} onOpenChange={(open) => { if (!open) setSheet("none"); }}>
              <SheetContent side="bottom" showCloseButton={false} data-testid="mobile-bottom-sheet" data-category={sheet} data-snap={sheetSnap} className="mobile-bottom-sheet overflow-hidden rounded-t-2xl border-slate-800 bg-slate-900 p-0 text-slate-100">
                <div className="mobile-sheet-grab-zone px-4 pt-2" onTouchStart={(event) => { sheetTouchStart.current = event.touches[0]?.clientY ?? null; }} onTouchEnd={(event) => {
                  const start = sheetTouchStart.current; const end = event.changedTouches[0]?.clientY ?? start;
                  if (start === null || end === null || Math.abs(end - start) < 32) return;
                  if (end < start) setSheetSnap((current) => current === "compact" ? "middle" : "expanded");
                  else if (sheetSnap === "compact") setSheet("none");
                  else setSheetSnap((current) => current === "expanded" ? "middle" : "compact");
                }}>
                  <div className="mx-auto h-1 w-10 rounded-full bg-slate-600" />
                  <SheetHeader className="flex-row items-center justify-between p-0 py-3">
                    <SheetTitle className="font-heading">{{stations: "Stazioni", maps: "Mappe interpolate", radar: "Radar", satellite: "Satellite", models: "Modelli", more: "Altro"}[sheet]}</SheetTitle>
                    <div className="flex items-center gap-1" role="group" aria-label="Dimensione del pannello">
                      {(["compact", "middle", "expanded"] as const).map((snap, index) => <button key={snap} type="button" aria-label={["Compatto", "Intermedio", "Espanso"][index]} aria-pressed={sheetSnap === snap} onClick={() => setSheetSnap(snap)} className={cn("size-7 rounded-md text-[10px]", sheetSnap === snap ? "bg-sky-700 text-white" : "text-slate-400 hover:bg-slate-800")}>{["½", "¾", "↗"][index]}</button>)}
                      <button type="button" aria-label="Chiudi pannello" onClick={() => setSheet("none")} className="grid size-9 place-items-center rounded-lg text-slate-300 hover:bg-slate-800"><X className="size-4" /></button>
                    </div>
                  </SheetHeader>
                </div>
                <div className={cn("thin-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+5rem)]", sheet === "stations" && "px-0 pb-3")}>
                  {sheet === "stations" ? <>
                    <div className="space-y-3 px-4 pb-3">
                      <section aria-label="Parametro meteorologico">
                        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Parametro</div>
                        {[["Atmosfera e precipitazioni", PARAMS.filter((item) => !item.marine)], ["Parametri marini", PARAMS.filter((item) => item.marine)]].map(([group, items]) => <div key={group as string} className="mb-2 last:mb-0">
                          <div className="mb-1 text-[10px] text-slate-500">{group as string}</div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(items as typeof PARAMS).map((item) => <button key={item.key} type="button" data-testid={`mobile-station-param-${item.key}`} aria-pressed={paramKey === item.key}
                              onClick={() => {
                                if (item.marine) {
                                  const isIspraParameter = item.key === "water_temp_c" || item.key === "sea_level_m";
                                  setShowIspraBuoys(isIspraParameter); setShowRonBuoys(!isIspraParameter);
                                } else { setShowIspraBuoys(false); setShowRonBuoys(false); }
                                setParamKey(item.key);
                              }}
                              className={cn("min-h-11 rounded-lg border px-2 text-left text-xs", paramKey === item.key ? "border-sky-500 bg-sky-600/20 text-sky-100" : "border-slate-700 bg-slate-950/50 text-slate-300")}>{item.label}</button>)}
                          </div>
                        </div>)}
                      </section>
                      <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2">
                        <span className="text-xs text-slate-200">Mostra centraline sulla mappa</span>
                        <button type="button" data-testid="mobile-stations-visibility" aria-pressed={stationsVisible} onClick={() => setStationsVisible((value) => !value)} className={cn("min-h-11 min-w-14 rounded-lg border px-3 text-xs font-medium", stationsVisible ? "border-sky-500 bg-sky-600 text-white" : "border-slate-700 text-slate-300")}>{stationsVisible ? "ON" : "OFF"}</button>
                      </div>
                      <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2">
                        <span className="text-xs text-slate-200">Frecce del vento misurato</span>
                        <button type="button" data-testid="mobile-station-arrows" aria-pressed={stationArrowsOn} onClick={() => setStationArrowsOn((value) => !value)} className={cn("min-h-11 min-w-14 rounded-lg border px-3 text-xs font-medium", stationArrowsOn ? "border-sky-500 bg-sky-600 text-white" : "border-slate-700 text-slate-300")}>{stationArrowsOn ? "ON" : "OFF"}</button>
                      </div>
                    </div>
                    {stationList}
                  </> : <>
                    {sheet === "more" && <PwaInstallControls />}
                    {layerPanel(sheet, () => setSheet("none"))}
                  </>}
                </div>
              </SheetContent>
            </Sheet>}
          </div>
          <nav className={cn("mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-slate-800 bg-slate-950/98 px-1 pb-[env(safe-area-inset-bottom)] pt-1", sheet !== "none" && "z-[60]")} aria-label="Navigazione principale" data-testid="mobile-bottom-nav">
            {mobileActions.map(({ key, label, icon: Icon, active, run }) => <button key={key} type="button" data-testid={`mobile-nav-${key}`} title={key === "thermal" ? "Mappe interpolate" : label} aria-label={key === "thermal" ? "Mappe interpolate" : label} aria-pressed={active} onClick={run} className={cn("flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-slate-400 active:bg-slate-800", active && "text-sky-300")}>
              <Icon className="size-[18px]" /><span className="text-[9px] font-medium leading-none">{label}</span>
              {key === "stations" && <span className="sr-only">{visible.length} centraline visibili</span>}
            </button>)}
          </nav>
        </>
      )}

      {experienceMode === "simple" && <SimpleExperience
        results={simpleSearchResults}
        favorites={simpleFavorites}
        favoriteSummaries={simpleFavoriteSummaries}
        primaryFavoriteId={simplePrimaryFavoriteId}
        onSetPrimary={setPrimarySimpleFavorite}
        onSearch={setSimpleSearch}
        onPick={chooseSimplePlace}
        onNearMe={useSimpleGeolocation}
        onToggleFavorite={toggleSimpleFavorite}
        onAdvanced={() => setExperienceMode("advanced")}
        renderStationParameters={simpleStationParameters}
        renderProductControls={simpleProductControls}
        onPreferences={(name, value) => {
          if (name === "text") setSimpleTextSize(value as "standard" | "large" | "xlarge");
          if (name === "contrast") setSimpleHighContrast(Boolean(value));
          if (name === "markers") setSimpleLargeMarkers(Boolean(value));
          if (name === "reduceMotion") setSimpleReducedMotion(Boolean(value));
        }}
        preferences={simplePreferences}
        basemap={basemap}
        basemapOptions={Object.entries(BASEMAP_LABEL).map(([id, label]) => ({ id: id as Basemap, label }))}
        onBasemapChange={setBasemap}
        onResetMap={() => mapControls.fitSardinia()}
      >
        <div className="pointer-events-none fixed inset-x-2 bottom-[calc(4.2rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-h-[43dvh] max-w-2xl flex-col gap-2 md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:right-6 md:left-auto md:max-h-[48dvh] md:w-[min(34rem,calc(100vw-3rem))]">
          {simpleSelectedPlace && <SimpleWeatherCard place={simpleSelectedPlace} station={simpleCardStation} param={param} distanceKm={simpleCardDistance} timeLabel={simpleCardTime}
            favorite={simpleFavorites.some((item) => item.id === simpleSelectedPlace.id)} onFavorite={() => toggleSimpleFavorite(simpleSelectedPlace)}
            onClose={() => { setSimplePlace(null); setSelectedId(null); }} nearby={simpleCardNearby} onPickStation={(station) => chooseSimplePlace({
              id: `station:${station.id}`, name: station.name, lat: station.lat, lon: station.lon, kind: "centralina", subtitle: `Centralina · ${station.network}`, stationId: station.id,
            })} />}
          {isMultiDayRain(param) && stationsLayerVisible && anim === "none" && !thermalEnabled && !accumulationProduct && <div className="pointer-events-auto"><StationLegend param={param} /></div>}
          {timeline && <div className="pointer-events-auto">{timeline}</div>}
          {aromeLegend && <div className="pointer-events-auto">{aromeLegend}</div>}
          {simpleError && <div role="status" className="pointer-events-auto rounded-xl border border-amber-400 bg-slate-950 p-3 text-sm text-amber-100">{simpleError}</div>}
        </div>
      </SimpleExperience>}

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

