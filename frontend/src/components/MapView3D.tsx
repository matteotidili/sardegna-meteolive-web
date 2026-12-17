import { webcamLink, type Webcam } from "@/lib/webcams";
import { useEffect, useRef } from "react";
import { satelliteBoundsArea, satelliteMinZoom } from "@/lib/satelliteView";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { BASEMAPS, type Basemap, type MapViewState } from "@/components/MapView";
import { BOUNDARY_HALO, BOUNDARY_LINE, TERRITORY_HALO, TERRITORY_LINE, filterCompetenceTerritories, type TerritoryGroup, MUNICIPAL_LINE, MUNICIPAL_MIN_ZOOM, SUBREGION_LABEL_MIN_ZOOM, SUBREGION_LINE, labelPoints, loadBoundaries, loadMunicipalities, loadSubregions } from "@/lib/boundaries";
import type { AlertWarning, FireDetection, Station, Stroke } from "@/lib/types";
import { colorFor, freshnessFor, stationMarkerValue, valueOf, type ParamDef } from "@/lib/meteo";
import { dpcTilePng } from "@/lib/dpcRadar";
import type { RadarPoint } from "@/lib/radarPoint";
import { Radar3D } from "@/lib/radar3d";
import { mercatorImage } from "@/lib/mercator";
import { preloadOverlayImage } from "@/lib/overlayImage";
import { declutterMarineVectors, marineArrowFeatures } from "@/lib/marineVectors";
import { lightningColor } from "@/lib/lightning";
import { fetchHydroHistory, hydroColor, hydroPopupHtml, type HydroStation } from "@/lib/hydro";
import { stationMarkerTextColor } from "@/lib/stationMarkerStyle";
import { DEFAULT_CENTER, DEFAULT_ZOOM, MEDITERRANEAN_BOUNDS, mapControls, mapFitPadding } from "@/lib/mapControls";
import { OPERA_TILE_BASE, operaStamp } from "@/lib/clientData";

/*
 * 3D view (MapLibre GL + Mapterhorn terrain). MapLibre zoom = Leaflet zoom − 1 (512 px tiles).
 * Same data and rules as 2D: badges always shown, radar decoded, AROME warped, satellites in EPSG:3857.
 * Wind streamlines are 2D-only.
 */
let protocolReady = false;
let overlayImageSequence = 0;
const overlayImages = new Map<string, HTMLImageElement>();
function ensureProtocol() {
  if (protocolReady) return;
  protocolReady = true;
  maplibregl.addProtocol("dpc", async (params, abort) => {
    const m = params.url.match(/^dpc:\/\/(\w+)\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/);
    if (!m) throw new Error("bad dpc url");
    const data = await dpcTilePng(m[1], decodeURIComponent(m[2]), +m[3], +m[4], +m[5], abort.signal);
    return { data };
  });
  maplibregl.addProtocol("meteo-overlay", async (params, abort) => {
    abort.signal.throwIfAborted();
    const image = overlayImages.get(params.url);
    if (!image) throw new DOMException("Immagine della mappa annullata", "AbortError");
    overlayImages.delete(params.url);
    return { data: image };
  });
}

const tiles = (u: string) => (u.includes("{s}") ? ["a", "b", "c", "d"].map((s) => u.replace("{s}", s)) : [u]).map((t) => t.replace("{r}", ""));
const ALERT_COLORS: Record<number, string> = { 2: "#EAB308", 3: "#F97316", 4: "#DC2626" };
const FRESH_PRIORITY = { fresh: 0, stale: 1, historic: 2, unavailable: 3 } as const;
const NET_PRIORITY: Record<string, number> = { "aeronautica-militare": 0, "dpcn-sardegna": 1, ecowitt: 2, meteonetwork: 3, cedoc: 4 };
const EMPTY = { type: "FeatureCollection" as const, features: [] as GeoJSON.Feature[] };
const EMPTY_OVERLAY = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const STATION_LAYER = "station-badges";

function mixColor(foreground: string, background: string, foregroundWeight: number) {
  const a = foreground.match(/^#([\da-f]{6})$/i)?.[1];
  const b = background.match(/^#([\da-f]{6})$/i)?.[1];
  if (!a || !b) return foreground;
  const channels = [0, 2, 4].map((offset) => Math.round(
    Number.parseInt(a.slice(offset, offset + 2), 16) * foregroundWeight
    + Number.parseInt(b.slice(offset, offset + 2), 16) * (1 - foregroundWeight),
  ));
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function stationBadgeSdf() {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D non disponibile per i marker delle stazioni");
  context.fillStyle = "white";
  context.beginPath();
  context.roundRect(4, 4, size - 8, size - 8, 14);
  context.fill();
  return context.getImageData(0, 0, size, size);
}

interface Props {
  satelliteBounds: [number, number][] | null;
  onUnavailable: () => void;
  basemap: Basemap;
  stations: Station[];
  param: ParamDef;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  radar: { product: string; time: string } | null;
  radarPoint: RadarPoint | null;
  onRadarPoint: (point: RadarPoint) => void;
  aromePointEnabled: boolean;
  onAromePoint: (point: RadarPoint) => void;
  marinePointEnabled: boolean;
  onMarinePoint: (point: RadarPoint) => void;
  selectedQueryPoint: RadarPoint | null;
  overlay: { url: string; bounds: [number, number][]; warp: boolean; attribution: string; group?: string; detail?: { url: string; bounds: [number, number][] } } | null;
  marineVectors: GeoJSON.FeatureCollection | null;
  opacity: number;
  onLayerReady: (key: string) => void;
  fires: FireDetection[] | null;
  alerts: AlertWarning[] | null;
  webcams: Webcam[];
  hydrometers: HydroStation[] | null;
  strokes: Stroke[] | null;
  initialView: MapViewState;
  onViewChange: (v: MapViewState) => void;
  onBounds: (b: [number, number, number, number]) => void;
  flyTo: { lat: number; lon: number; seq: number } | null;
  focusPlace: { lat: number; lon: number; name: string } | null;
  simpleMode: boolean;
  largeMarkers: boolean;
  boundaries: boolean;
  subregions: boolean;
  municipalities: boolean;
  territoryGroups: readonly TerritoryGroup[];
  thermal: { url: string; bounds: [[number, number], [number, number]]; confidenceUrl?: string | null; contours?: GeoJSON.FeatureCollection | null } | null;
  thermalOpacity: number;
  showStations: boolean;
  onThermalPoint: (point: { lat: number; lon: number }) => void;
}

export default function MapView3D(props: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const subLabelsRef = useRef<maplibregl.Marker[]>([]);
  const webcamsRef = useRef<maplibregl.Marker[]>([]);
  const markersRef = useRef(new Map<string, { signature: string; selected: boolean; lat: number; lon: number }>());
  const radarRef = useRef<Radar3D | null>(null);
  const radarPointRef = useRef<maplibregl.Marker | null>(null);
  const tokenRef = useRef(0);
  const overlayLoadRef = useRef<AbortController | null>(null);
  const overlayWatchRef = useRef<(() => void) | null>(null);
  const overlayGroupRef = useRef<string | null>(null);
  const overlayFrontRef = useRef<"overlay" | "overlay-next" | null>(null);
  const overlayFrontBoundsRef = useRef<[number, number][] | null>(null);
  const detailFrontRef = useRef<"overlay-detail" | "overlay-detail-next" | null>(null);
  const detailFrontUrlRef = useRef<string | null>(null);
  const satelliteBaseReadyUrlRef = useRef<string | null>(null);
  const detailLoadRef = useRef<AbortController | null>(null);
  const detailWatchRef = useRef<(() => void) | null>(null);
  const detailTokenRef = useRef(0);
  const marineRafRef = useRef(0);
  const cb = useRef(props);
  cb.current = props;

  useEffect(() => {
    if (!el.current) return;
    ensureProtocol();
    const b = BASEMAPS[props.basemap];
    const fullPixelRatio = window.devicePixelRatio || 1;
    const navigationPixelRatio = Math.max(0.85, Math.round(fullPixelRatio * 0.7 * 100) / 100);
    let restorePixelRatioTimer: number | null = null;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
      container: el.current,
      center: [props.initialView.center[1], props.initialView.center[0]],
      zoom: props.initialView.zoom - 1, minZoom: 2, maxZoom: 18, pitch: 62, bearing: -12, maxPitch: 75,
      pixelRatio: fullPixelRatio,
      attributionControl: { compact: true },
      style: {
        version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
        sources: {
          base: { type: "raster", tiles: tiles(b.url), tileSize: 256, attribution: b.attr, maxzoom: 19 },
          ...(b.labels ? { labels: { type: "raster" as const, tiles: tiles(b.labels), tileSize: 256, maxzoom: 19 } } : {}),
          terrain: { type: "raster-dem", url: "https://tiles.mapterhorn.com/tilejson.json" },
          stations: { type: "geojson", data: EMPTY, promoteId: "id" },
          "simple-focus": { type: "geojson", data: EMPTY },
        },
        layers: [
          { id: "base", type: "raster", source: "base" },
          { id: "hillshade", type: "hillshade", source: "terrain", paint: { "hillshade-exaggeration": 0.68, "hillshade-shadow-color": "#111820", "hillshade-highlight-color": "#f4f6ef", "hillshade-illumination-direction": 315, "hillshade-illumination-anchor": "viewport" } },
          ...(b.labels ? [{ id: "labels", type: "raster" as const, source: "labels" }] : []),
        ],
      },
      });
    } catch {
      // Keep the regional map usable on browsers/devices without WebGL.
      cb.current.onUnavailable();
      return;
    }
    mapRef.current = m;
    const mapContainer = m.getContainer();
    mapContainer.dataset.renderScale = String(fullPixelRatio);
    const restorePixelRatio = () => {
      if (restorePixelRatioTimer !== null) window.clearTimeout(restorePixelRatioTimer);
      restorePixelRatioTimer = window.setTimeout(() => {
        restorePixelRatioTimer = null;
        if (mapRef.current !== m || m.getPixelRatio() === fullPixelRatio) return;
        m.setPixelRatio(fullPixelRatio);
        mapContainer.dataset.renderScale = String(fullPixelRatio);
      }, 250);
    };
    const lowerPixelRatio = () => {
      if (restorePixelRatioTimer !== null) window.clearTimeout(restorePixelRatioTimer);
      restorePixelRatioTimer = null;
      if (fullPixelRatio > navigationPixelRatio && m.getPixelRatio() !== navigationPixelRatio) {
        m.setPixelRatio(navigationPixelRatio);
        mapContainer.dataset.renderScale = String(navigationPixelRatio);
      }
    };
    const onWheel = () => {
      lowerPixelRatio();
      restorePixelRatio();
    };
    mapContainer.addEventListener("wheel", onWheel, { passive: true });
    m.on("movestart", lowerPixelRatio);
    m.on("moveend", restorePixelRatio);
    m.on("load", () => {
      readyRef.current = true;
      // terrain only after load: an easing frame before the DEM exists crashes MapLibre's elevation lookup
      m.setTerrain({ source: "terrain", exaggeration: 1.6 });
      for (const id of ["overlay", "overlay-next"]) {
        m.addSource(id, { type: "image", url: EMPTY_OVERLAY, coordinates: [[0, 1], [1, 1], [1, 0], [0, 0]] });
        m.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": 0, "raster-fade-duration": 0, "raster-resampling": "linear" } }, b.labels ? "labels" : undefined);
        m.setPaintProperty(id, "raster-opacity-transition", { duration: 0 });
      }
      for (const id of ["overlay-detail", "overlay-detail-next"]) {
        m.addSource(id, { type: "image", url: EMPTY_OVERLAY, coordinates: [[0, 1], [1, 1], [1, 0], [0, 0]] });
        m.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": 0, "raster-fade-duration": 0, "raster-resampling": "linear" } }, b.labels ? "labels" : undefined);
        m.setPaintProperty(id, "raster-opacity-transition", { duration: 0 });
      }
      m.addSource("marine-vectors", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "marine-vector-casing", type: "line", source: "marine-vectors",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#0B0F17", "line-width": 3.5, "line-opacity": 0.85 } }, b.labels ? "labels" : undefined);
      m.addLayer({ id: "marine-vector-lines", type: "line", source: "marine-vectors",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#F8FAFC", "line-width": 1.5, "line-opacity": 0.95 } }, b.labels ? "labels" : undefined);
      radarRef.current = new Radar3D(m, (r) => {
        const opera = r.product === "OPERA";
        const tile = opera ? `${OPERA_TILE_BASE}${operaStamp(r.time)}/{z}/{x}/{y}.png`
          : `dpc://${r.product}/${encodeURIComponent(r.time)}/{z}/{x}/{y}`;
        // Inline TileJSON avoids MapLibre deferring metadata to a separate animation frame.
        const url = `data:application/json,${encodeURIComponent(JSON.stringify({ tilejson: "3.0.0", tiles: [tile] }))}`;
        return { type: "raster", url, tileSize: 256, maxzoom: 7, bounds: opera ? [-15, 30, 28, 55] : [5, 35, 20, 48],
          attribution: opera ? "EUMETNET OPERA NIMBUS · CC BY 4.0" : "Radar © Dipartimento della Protezione Civile" };
      }, (key) => cb.current.onLayerReady(key));
      m.addSource("competence", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "competence-halo", type: "line", source: "competence", layout: { visibility: "none" }, paint: { "line-color": TERRITORY_HALO.color, "line-width": TERRITORY_HALO.weight, "line-opacity": TERRITORY_HALO.opacity } });
      m.addLayer({ id: "competence-line", type: "line", source: "competence", layout: { visibility: "none" }, paint: { "line-color": TERRITORY_LINE.color, "line-width": TERRITORY_LINE.weight, "line-opacity": TERRITORY_LINE.opacity } });
      m.addSource("municipal", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "municipal-line", type: "line", source: "municipal", minzoom: MUNICIPAL_MIN_ZOOM - 1, paint: { "line-color": MUNICIPAL_LINE.color, "line-width": MUNICIPAL_LINE.weight, "line-opacity": MUNICIPAL_LINE.opacity } });
      m.addSource("subregions", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "subregions-line", type: "line", source: "subregions", paint: { "line-color": SUBREGION_LINE.color, "line-width": 2.4, "line-opacity": SUBREGION_LINE.opacity, "line-dasharray": [3, 2] } });
      m.addSource("bounds", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "bounds-halo", type: "line", source: "bounds", paint: { "line-color": BOUNDARY_HALO.color, "line-width": BOUNDARY_HALO.weight, "line-opacity": BOUNDARY_HALO.opacity } });
      m.addLayer({ id: "bounds-line", type: "line", source: "bounds", paint: { "line-color": BOUNDARY_LINE.color, "line-width": BOUNDARY_LINE.weight, "line-opacity": BOUNDARY_LINE.opacity } });
      m.addSource("alerts", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "alerts-fill", type: "fill", source: "alerts", paint: { "fill-color": ["get", "c"], "fill-opacity": 0.14 } });
      m.addLayer({ id: "alerts-line", type: "line", source: "alerts", paint: { "line-color": ["get", "c"], "line-width": 2 } });
      m.addSource("fires", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "fires", type: "circle", source: "fires", paint: { "circle-radius": 6, "circle-color": "#F97316", "circle-stroke-color": "#FEF3C7", "circle-stroke-width": 2 } });
      m.addSource("strokes", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "strokes", type: "circle", source: "strokes", paint: { "circle-radius": ["get", "r"], "circle-color": ["get", "c"], "circle-stroke-color": "#111", "circle-stroke-width": 1 } });
      m.addSource("hydrometers", { type: "geojson", data: EMPTY });
      m.addLayer({ id: "hydrometers-points", type: "circle", source: "hydrometers",
        paint: { "circle-radius": 8, "circle-color": ["get", "c"], "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.8, "circle-opacity": 0.96 } });
      m.addImage("station-badge", stationBadgeSdf(), { pixelRatio: 2, sdf: true });
      m.addLayer({ id: STATION_LAYER, type: "symbol", source: "stations",
        layout: {
          "icon-image": "station-badge", "icon-text-fit": "both", "icon-text-fit-padding": [6, 8, 6, 8],
          "icon-size": ["case", ["boolean", ["get", "largeMarkers"], false], 1.65, ["boolean", ["get", "simpleMode"], false], 1.35, 1],
          "text-field": ["get", "text"], "text-font": ["Noto Sans Regular"],
          "text-size": ["case", ["boolean", ["get", "largeMarkers"], false], 22, ["boolean", ["get", "simpleMode"], false], 18, ["interpolate", ["linear"], ["zoom"], 2, 9.24, 6.99, 9.24, 7, 9.8, 8.99, 9.8, 9, 11.9, 18, 11.9]],
          "text-allow-overlap": true, "text-ignore-placement": true,
          "icon-anchor": "center", "icon-pitch-alignment": "viewport", "icon-rotation-alignment": "viewport",
          "icon-allow-overlap": true, "icon-ignore-placement": true, "symbol-sort-key": ["get", "priority"],
        },
        paint: {
          "icon-color": ["get", "color"], "icon-halo-color": ["case", ["boolean", ["get", "thermalLight"], false], "#64748b", "rgba(255,255,255,.82)"],
          "icon-halo-width": ["case", ["get", "selected"], 1.5, 0.65],
          "text-color": ["get", "textColor"], "text-halo-color": "rgba(0,0,0,.22)", "text-halo-width": 0.45,
          "icon-opacity": ["case", ["boolean", ["get", "visible"], true], 1, 0], "text-opacity": ["case", ["boolean", ["get", "visible"], true], 1, 0],
        },
      });
      m.addLayer({ id: "simple-focus-ring", type: "circle", source: "simple-focus", paint: { "circle-radius": 15, "circle-color": "rgba(14,165,233,.2)", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      m.addLayer({ id: "simple-focus-dot", type: "circle", source: "simple-focus", paint: { "circle-radius": 6, "circle-color": "#0284c7", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
      m.addLayer({ id: "simple-focus-label", type: "symbol", source: "simple-focus", layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 14, "text-offset": [0, 1.8], "text-anchor": "top", "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#fff", "text-halo-color": "#0b1724", "text-halo-width": 2 } });
      m.on("click", STATION_LAYER, (e) => {
        const id = String(e.features?.[0]?.properties?.id ?? "");
        if (id) cb.current.onSelect(id);
      });
      m.on("mouseenter", STATION_LAYER, () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", STATION_LAYER, () => { m.getCanvas().style.cursor = ""; });
      m.on("click", "hydrometers-points", (e) => {
        if (m.queryRenderedFeatures(e.point, { layers: [STATION_LAYER] }).length) return;
        const id = String(e.features?.[0]?.properties?.id ?? "");
        const station = cb.current.hydrometers?.find((s) => s.id === id);
        if (!station) return;
        const popup = new maplibregl.Popup({ closeButton: true, offset: 12, maxWidth: "360px" })
          .setLngLat([station.lon, station.lat]).setHTML(hydroPopupHtml(station)).addTo(m);
        void fetchHydroHistory(station.id).then((history) => {
          if (popup.isOpen()) popup.setHTML(hydroPopupHtml(station, history));
        }).catch(() => {
          if (popup.isOpen()) popup.setHTML(hydroPopupHtml(station, null, true));
        });
      });
      m.on("mouseenter", "hydrometers-points", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "hydrometers-points", () => { m.getCanvas().style.cursor = ""; });
      syncAll();
    });
    const emit = () => {
      const c = m.getCenter(), bb = m.getBounds(), r = (v: number) => Math.round(v * 10) / 10;
      cb.current.onViewChange({ center: [+c.lat.toFixed(4), +c.lng.toFixed(4)], zoom: Math.round(m.getZoom() + 1) });
      cb.current.onBounds([r(bb.getNorth()), r(bb.getEast()), r(bb.getSouth()), r(bb.getWest())]);
      queueMarineVectors();
    };
    m.on("moveend", () => { syncMarkers(); emit(); });
    m.on("zoomend", () => {
      syncMarkers();
      syncStationDensity();
      syncSubLabels();
      const bb = m.getBounds(), r = (v: number) => Math.round(v * 10) / 10;
      cb.current.onBounds([r(bb.getNorth()), r(bb.getEast()), r(bb.getSouth()), r(bb.getWest())]);
    });
    m.on("resize", queueMarineVectors);
    m.on("click", (e) => {
      if ((e.originalEvent.target as HTMLElement).closest(".stn")) return;
      if (m.getLayer(STATION_LAYER) && m.queryRenderedFeatures(e.point, { layers: [STATION_LAYER] }).length) return;
      // Non attivare l'interrogazione radar cliccando sugli idrometri ARPAS.
      if (m.getLayer("hydrometers-points") &&
          m.queryRenderedFeatures(e.point, { layers: ["hydrometers-points"] }).length) return;
      if (cb.current.thermal) {
        cb.current.onSelect(null);
        cb.current.onThermalPoint({lat:e.lngLat.lat,lon:e.lngLat.lng});
      } else if (cb.current.radar) {
        cb.current.onSelect(null);
        cb.current.onRadarPoint({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      } else if (cb.current.aromePointEnabled) {
        cb.current.onSelect(null);
        cb.current.onAromePoint({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      } else if (cb.current.marinePointEnabled) {
        cb.current.onSelect(null);
        cb.current.onMarinePoint({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      } else cb.current.onSelect(null);
    });
    mapControls.zoomIn = () => m.zoomIn();
    mapControls.zoomOut = () => m.zoomOut();
    mapControls.reset = () => { if (readyRef.current) m.flyTo({ center: [DEFAULT_CENTER[1], DEFAULT_CENTER[0]], zoom: DEFAULT_ZOOM - 1, pitch: 55, bearing: -12 }); };
    mapControls.fitSardinia = () => mapControls.reset();
    mapControls.fitMediterranean = () => {
      const container = m.getContainer(), padding = mapFitPadding(container.clientWidth, container.clientHeight);
      const [[s, w], [n, e]] = MEDITERRANEAN_BOUNDS;
      // A flat overview keeps the whole basin in view, including on narrow screens.
      m.fitBounds([[w, s], [e, n]], { padding, pitch: 0, bearing: 0, duration: readyRef.current ? 600 : 0 });
    };
    return () => {
      if (restorePixelRatioTimer !== null) window.clearTimeout(restorePixelRatioTimer);
      mapContainer.removeEventListener("wheel", onWheel);
      readyRef.current = false;
      ++tokenRef.current;
      overlayLoadRef.current?.abort(); overlayLoadRef.current = null;
      detailLoadRef.current?.abort(); detailLoadRef.current = null;
      detailWatchRef.current?.(); detailWatchRef.current = null;
      overlayWatchRef.current?.(); overlayWatchRef.current = null;
      cancelAnimationFrame(marineRafRef.current); marineRafRef.current = 0;
      radarPointRef.current?.remove(); radarPointRef.current = null;
      radarRef.current?.destroy();
      radarRef.current = null;
      markersRef.current.clear();
      subLabelsRef.current.forEach((x) => x.remove());
      subLabelsRef.current = [];
      m.remove();
      mapRef.current = null;
    };
    // basemap change remounts (key in parent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m=mapRef.current;if(!m)return;
    const install=()=>{
      if(mapRef.current!==m||!m.isStyleLoaded())return;
      for(const id of ["thermal-contour-labels","thermal-contour-lines","thermal-support","thermal-field"]){if(m.getLayer(id))m.removeLayer(id);}
      for(const id of ["thermal-contours","thermal-support","thermal-field"]){if(m.getSource(id))m.removeSource(id);}
      if(m.getLayer(STATION_LAYER))m.setLayoutProperty(STATION_LAYER,"visibility",props.showStations?"visible":"none");
      if(!props.thermal)return;
      const [[s,w],[n,e]]=props.thermal.bounds,coordinates:[[number,number],[number,number],[number,number],[number,number]]=[[w,n],[e,n],[e,s],[w,s]];
      m.addSource("thermal-field",{type:"image",url:props.thermal.url,coordinates});
      m.addLayer({id:"thermal-field",type:"raster",source:"thermal-field",paint:{"raster-opacity":props.thermalOpacity,"raster-resampling":"linear"}},m.getLayer(STATION_LAYER)?STATION_LAYER:undefined);
      if(props.thermal.confidenceUrl){
        m.addSource("thermal-support",{type:"image",url:props.thermal.confidenceUrl,coordinates});
        m.addLayer({id:"thermal-support",type:"raster",source:"thermal-support",paint:{"raster-opacity":0.48,"raster-resampling":"linear"}},m.getLayer(STATION_LAYER)?STATION_LAYER:undefined);
      }
      if(props.thermal.contours){
        m.addSource("thermal-contours",{type:"geojson",data:props.thermal.contours});
        m.addLayer({id:"thermal-contour-lines",type:"line",source:"thermal-contours",paint:{"line-color":"#18212c","line-width":1.35,"line-opacity":0.76}},m.getLayer(STATION_LAYER)?STATION_LAYER:undefined);
        m.addLayer({id:"thermal-contour-labels",type:"symbol",source:"thermal-contours",filter:["==",["get","label"],true],layout:{"symbol-placement":"line","text-field":["concat",["to-string",["get","value_c"]],"°C"],"text-font":["Noto Sans Regular"],"text-size":10,"text-allow-overlap":false,"text-ignore-placement":false},paint:{"text-color":"#17212b","text-halo-color":"rgba(255,255,255,.92)","text-halo-width":1.25}},m.getLayer(STATION_LAYER)?STATION_LAYER:undefined);
      }
    };
    if(m.isStyleLoaded())install();else m.once("load",install);
    return ()=>{m.off("load",install);};
  },[props.thermal,props.thermalOpacity,props.showStations]);

  const satelliteBoundsKey = JSON.stringify(props.satelliteBounds);
  useEffect(() => {
    const m = mapRef.current, bounds = props.satelliteBounds;
    if (!m || !bounds) return;
    const previous = { bounds: m.getMaxBounds(), minZoom: m.getMinZoom(), maxPitch: m.getMaxPitch(), pitch: m.getPitch(), bearing: m.getBearing(), rotate: m.dragRotate.isEnabled() };
    // A flat satellite camera has no horizon beyond the finite regional raster.
    m.stop();
    m.setMaxPitch(0);
    m.jumpTo({ pitch: 0, bearing: 0 });
    m.dragRotate.disable();
    m.touchZoomRotate.disableRotation();
    m.setMaxBounds([[bounds[0][1], bounds[0][0]], [bounds[1][1], bounds[1][0]]]);
    const constrain = () => {
      const container = m.getContainer();
      m.setMinZoom(satelliteMinZoom(bounds, container.clientWidth, container.clientHeight, 512));
    };
    constrain();
    m.on("resize", constrain);
    return () => {
      m.off("resize", constrain);
      if (mapRef.current !== m) return;
      m.setMinZoom(previous.minZoom);
      m.setMaxBounds(previous.bounds);
      m.setMaxPitch(previous.maxPitch);
      if (previous.rotate) m.dragRotate.enable();
      m.touchZoomRotate.enableRotation();
      m.jumpTo({ pitch: previous.pitch, bearing: previous.bearing });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [satelliteBoundsKey]);

  function syncAll() { syncMarkers(); syncOverlay(); syncSatelliteDetail(); syncRadar(); syncRadarPoint(); syncGeo(); syncHydro(); syncWebcams(); syncBounds(); syncSubregions(); syncMunicipal(); syncCompetence(); syncMarineVectors(); }

  function queueMarineVectors() {
    if (marineRafRef.current) return;
    marineRafRef.current = requestAnimationFrame(() => { marineRafRef.current = 0; syncMarineVectors(); });
  }

  function syncMarineVectors() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const source = m.getSource("marine-vectors") as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    const bounds = m.getBounds();
    const container = m.getContainer();
    const arrows = declutterMarineVectors(cb.current.marineVectors,
      [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
      (center) => {
        const p = m.project(center);
        return p.x >= -16 && p.x <= container.clientWidth + 16 && p.y >= -16 && p.y <= container.clientHeight + 16 ? p : null;
      });
    source.setData(marineArrowFeatures(arrows,
      (p) => m.project(p), (p) => { const c = m.unproject([p.x, p.y]); return [c.lng, c.lat]; }));
  }

  function setVis(ids: string[], on: boolean) {
    const m = mapRef.current;
    if (!m) return;
    ids.forEach((id) => m.getLayer(id) && m.setLayoutProperty(id, "visibility", on ? "visible" : "none"));
  }

  function syncSubregions() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    setVis(["subregions-line"], cb.current.subregions);
    syncSubLabels();
    if (cb.current.subregions && !subLabelsRef.current.length) loadSubregions().then((fc) => {
      if (mapRef.current !== m || !readyRef.current || subLabelsRef.current.length) return;
      (m.getSource("subregions") as maplibregl.GeoJSONSource | undefined)?.setData(fc);
      // HTML labels (no glyph server needed), same look as 2D
      subLabelsRef.current = labelPoints(fc).features.map((f) => {
        const div = document.createElement("div");
        div.className = "subregions-label subregions-label-3d";
        div.textContent = String((f.properties as { nome?: string })?.nome ?? "");
        return new maplibregl.Marker({ element: div }).setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number]);
      });
      syncSubLabels();
    }).catch((e) => console.warn("Subregioni storiche", e));
  }

  function syncSubLabels() {
    const m = mapRef.current;
    if (!m) return;
    const show = cb.current.subregions && m.getZoom() >= SUBREGION_LABEL_MIN_ZOOM; // same 3D threshold as the original app
    subLabelsRef.current.forEach((mk) => (show ? mk.addTo(m) : mk.remove()));
  }

  function syncCompetence() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    setVis(["competence-halo", "competence-line"], cb.current.territoryGroups.length > 0);
    if (!cb.current.territoryGroups.length) return;
    loadMunicipalities().then(fc => {
      if (mapRef.current !== m || !readyRef.current) return;
      (m.getSource("competence") as maplibregl.GeoJSONSource | undefined)?.setData(
        filterCompetenceTerritories(fc, cb.current.territoryGroups));
    }).catch(e => console.warn("Territori di competenza", e));
  }

  function syncMunicipal() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    setVis(["municipal-line"], cb.current.municipalities);
    if (cb.current.municipalities) loadMunicipalities().then((fc) => {
      if (mapRef.current === m && readyRef.current) (m.getSource("municipal") as maplibregl.GeoJSONSource | undefined)?.setData(fc);
    }).catch((e) => console.warn("Confini comunali", e));
  }

  function syncBounds() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const vis = cb.current.boundaries ? "visible" : "none";
    m.setLayoutProperty("bounds-halo", "visibility", vis);
    m.setLayoutProperty("bounds-line", "visibility", vis);
    if (cb.current.boundaries) loadBoundaries().then((fc) => {
      if (mapRef.current === m && readyRef.current) (m.getSource("bounds") as maplibregl.GeoJSONSource | undefined)?.setData(fc);
    }).catch((e) => console.warn(e));
  }

  function syncMarkers() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const p = cb.current.param, sel = cb.current.selectedId;
    const items = cb.current.stations
      .map((s) => ({ s, v: valueOf(s, p), f: freshnessFor(s, p) }))
      .filter((x) => x.v !== null && x.f !== "unavailable")
      .sort((a, b) => (b.s.id === sel ? 1 : 0) - (a.s.id === sel ? 1 : 0) || FRESH_PRIORITY[a.f] - FRESH_PRIORITY[b.f] ||
        (NET_PRIORITY[a.s.network] ?? 9) - (NET_PRIORITY[b.s.network] ?? 9));
    const visibleIds = new Set<string>();
    if (!cb.current.simpleMode || m.getZoom() >= 9) items.forEach(({ s }) => visibleIds.add(s.id));
    else {
      const cell = m.getZoom() < 5.5 ? 105 : m.getZoom() < 7.5 ? 88 : 72;
      const occupied = new Set<string>();
      for (const { s } of items) {
        const point = m.project([s.lon, s.lat]);
        const key = `${Math.floor(point.x / cell)}:${Math.floor(point.y / cell)}`;
        if (s.id === sel || !occupied.has(key)) { visibleIds.add(s.id); occupied.add(key); }
      }
    }
    const source = m.getSource("stations") as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    const active = new Set(items.map(({ s }) => s.id));
    const removed: string[] = [];
    for (const id of markersRef.current.keys()) {
      if (active.has(id)) continue;
      removed.push(id);
      markersRef.current.delete(id);
    }
    const add: GeoJSON.Feature[] = [];
    const update: Array<{
      id: string;
      newGeometry?: GeoJSON.Geometry;
      addOrUpdateProperties?: Array<{ key: string; value: unknown }>;
    }> = [];
    items.forEach(({ s, v, f }) => {
      const color = v === null ? "#64748B" : colorFor(p, v);
      const thermal = p.key === "temp" || p.key === "tmin" || p.key === "tmax";
      const text = stationMarkerValue(s, p, v);
      const selected = s.id === sel;
      const current = markersRef.current.get(s.id);
      const muted = f === "stale" ? mixColor(color, "#0B0F17", 0.85)
        : f === "historic" ? mixColor(color, "#1F2937", 0.82) : color;
      const badgeColor = thermal && f === "fresh" && v !== null ? color : mixColor(muted, "#111827", 0.91);
      const textColor = stationMarkerTextColor(thermal ? badgeColor : color);
      const thermalLight = thermal && v !== null && v >= 40;
      const visible = visibleIds.has(s.id);
      const signature = `${text}|${badgeColor}|${textColor}|${f}|${selected}|${thermalLight}|${cb.current.simpleMode}|${cb.current.largeMarkers}|${visible}`;
      if (!current) {
        add.push({
          type: "Feature", id: s.id,
          geometry: { type: "Point", coordinates: [s.lon, s.lat] },
          properties: { id: s.id, text, color: badgeColor, textColor, thermalLight, selected, priority: selected ? 1 : 0, simpleMode: cb.current.simpleMode, largeMarkers: cb.current.largeMarkers, visible },
        });
        markersRef.current.set(s.id, { signature, selected, lat: s.lat, lon: s.lon });
        return;
      }
      const changes: Array<{ key: string; value: unknown }> = [];
      const geometryChanged = current.lat !== s.lat || current.lon !== s.lon;
      if (current.selected !== selected) {
        changes.push({ key: "selected", value: selected }, { key: "priority", value: selected ? 1 : 0 });
      }
      if (current.signature !== signature) {
        current.signature = signature;
        changes.push({ key: "text", value: text }, { key: "color", value: badgeColor }, { key: "textColor", value: textColor }, { key: "thermalLight", value: thermalLight }, { key: "simpleMode", value: cb.current.simpleMode }, { key: "largeMarkers", value: cb.current.largeMarkers }, { key: "visible", value: visible });
      }
      if (geometryChanged) {
        current.lat = s.lat;
        current.lon = s.lon;
      }
      if (changes.length || geometryChanged) update.push({
        id: s.id,
        ...(geometryChanged ? { newGeometry: { type: "Point", coordinates: [s.lon, s.lat] } as GeoJSON.Point } : {}),
        ...(changes.length ? { addOrUpdateProperties: changes } : {}),
      });
      current.selected = selected;
    });
    if (add.length || update.length || removed.length) source.updateData({ add, update, remove: removed });
    m.getContainer().dataset.stationCount = String(active.size);
    m.getContainer().dataset.stationRenderer = "webgl-symbol";
    syncStationDensity();
  }

  function syncStationDensity() {
    const map = mapRef.current;
    if (!map) return;
    const container = map.getContainer();
    container.classList.toggle("stations-compact", map.getZoom() < 7);
    container.classList.toggle("stations-medium", map.getZoom() >= 7 && map.getZoom() < 9);
    container.classList.toggle("stations-detailed", map.getZoom() >= 9);
    container.classList.toggle("simple-map-mode", cb.current.simpleMode);
    container.classList.toggle("simple-map-large-markers", cb.current.largeMarkers);
  }

  function syncOverlay() {
    const m = mapRef.current, ov = cb.current.overlay;
    if (!m || !readyRef.current) return;
    const token = ++tokenRef.current;
    overlayLoadRef.current?.abort(); overlayLoadRef.current = null;
    overlayWatchRef.current?.(); overlayWatchRef.current = null;
    const clear = () => {
      overlayFrontRef.current = null;
      overlayFrontBoundsRef.current = null;
      for (const id of ["overlay", "overlay-next"]) m.setPaintProperty(id, "raster-opacity", 0);
    };
    if (!ov) {
      if (overlayGroupRef.current !== null) clear();
      overlayGroupRef.current = null;
      return;
    }
    const nextGroup = ov.group ?? "default";
    if (nextGroup === "satellite") satelliteBaseReadyUrlRef.current = null;
    if (overlayGroupRef.current !== nextGroup) clear();
    overlayGroupRef.current = nextGroup;
    const previousFront = overlayFrontRef.current;
    const previousBounds = overlayFrontBoundsRef.current;
    const expandingSatellite = nextGroup === "satellite" && !!previousFront && !!previousBounds
      && satelliteBoundsArea(ov.bounds) > satelliteBoundsArea(previousBounds) * 1.5;
    if (previousFront) {
      m.setPaintProperty(previousFront, "raster-opacity-transition", { duration: expandingSatellite ? 180 : 0 });
      if (expandingSatellite) m.setPaintProperty(previousFront, "raster-opacity", 0);
      else m.setPaintProperty(previousFront, "raster-opacity", cb.current.opacity);
    }
    const back = overlayFrontRef.current === "overlay" ? "overlay-next" : "overlay";
    const source = m.getSource(back) as maplibregl.ImageSource;
    const [[s, w], [n, e]] = ov.bounds;
    const controller = new AbortController();
    overlayLoadRef.current = controller;
    const current = () => !controller.signal.aborted && token === tokenRef.current && mapRef.current === m && cb.current.overlay?.url === ov.url;
    void preloadOverlayImage(ov.warp ? mercatorImage(ov.url, s, n) : ov.url, controller.signal).then((image) => {
      if (!current()) return;
      // Give MapLibre the raster that was already decoded by the shared loader.
      const url = `meteo-overlay://image/${++overlayImageSequence}`;
      overlayImages.set(url, image);
      let finished = false;
      const finish = (success: boolean) => {
        if (finished || !current()) return;
        finished = true;
        unwatch();
        if (overlayWatchRef.current === unwatch) overlayWatchRef.current = null;
        if (overlayLoadRef.current === controller) overlayLoadRef.current = null;
        cb.current.onLayerReady(`${success ? "overlay" : "overlay-error"}:${ov.url}`);
      };
      const rendered = () => finish(true);
      const data = (event: { sourceId?: string; sourceDataType?: string }) => {
        // Metadata follows the image decode and precedes the next WebGL paint.
        if (event.sourceId !== back || event.sourceDataType !== "metadata" || !current()) return;
        m.off("sourcedata", data);
        if (overlayFrontRef.current) m.setPaintProperty(overlayFrontRef.current, "raster-opacity", 0);
        m.setPaintProperty(back, "raster-opacity-transition", { duration: expandingSatellite ? 180 : 0 });
        m.setPaintProperty(back, "raster-opacity", cb.current.opacity);
        overlayFrontRef.current = back;
        overlayFrontBoundsRef.current = ov.bounds;
        if (nextGroup === "satellite") {
          satelliteBaseReadyUrlRef.current = ov.url;
          if (detailFrontUrlRef.current === cb.current.overlay?.detail?.url && detailFrontRef.current)
            m.setPaintProperty(detailFrontRef.current, "raster-opacity", cb.current.opacity);
        }
        if (expandingSatellite) setTimeout(() => {
          if (mapRef.current === m && m.getLayer(back)) m.setPaintProperty(back, "raster-opacity-transition", { duration: 0 });
        }, 220);
        m.on("render", rendered);
        m.triggerRepaint();
      };
      const error = (event: { sourceId?: string; error?: Error }) => {
        if (event.sourceId === back && event.error?.name !== "AbortError") finish(false);
      };
      const timer = setTimeout(() => finish(false), 20_000);
      const unwatch = () => {
        clearTimeout(timer);
        overlayImages.delete(url);
        m.off("render", rendered);
        m.off("sourcedata", data);
        m.off("error", error);
      };
      overlayWatchRef.current = unwatch;
      m.on("sourcedata", data);
      m.on("error", error);
      try {
        source.updateImage({ url, coordinates: [[w, n], [e, n], [e, s], [w, s]] });
      } catch { finish(false); }
    }).catch(() => {
      if (overlayLoadRef.current === controller) overlayLoadRef.current = null;
      if (current()) cb.current.onLayerReady(`overlay-error:${ov.url}`);
    });
  }

  function syncSatelliteDetail() {
    const m = mapRef.current, detail = cb.current.overlay?.detail;
    if (!m || !readyRef.current) return;
    const token = ++detailTokenRef.current;
    detailLoadRef.current?.abort(); detailLoadRef.current = null;
    detailWatchRef.current?.(); detailWatchRef.current = null;
    if (!detail || cb.current.overlay?.group !== "satellite") {
      detailFrontRef.current = null;
      detailFrontUrlRef.current = null;
      for (const id of ["overlay-detail", "overlay-detail-next"]) m.setPaintProperty(id, "raster-opacity", 0);
      return;
    }
    const front = detailFrontRef.current;
    const back = front === "overlay-detail" ? "overlay-detail-next" : "overlay-detail";
    const source = m.getSource(back) as maplibregl.ImageSource;
    const [[s, w], [n, e]] = detail.bounds;
    const controller = new AbortController(); detailLoadRef.current = controller;
    const current = () => !controller.signal.aborted && token === detailTokenRef.current && mapRef.current === m
      && cb.current.overlay?.detail?.url === detail.url;
    void preloadOverlayImage(detail.url, controller.signal).then((image) => {
      if (!current()) return;
      const url = `meteo-overlay://image/${++overlayImageSequence}`;
      overlayImages.set(url, image);
      let finished = false;
      const finish = (ok: boolean) => {
        if (finished || !current()) return;
        finished = true; unwatch();
        if (detailWatchRef.current === unwatch) detailWatchRef.current = null;
        if (detailLoadRef.current === controller) detailLoadRef.current = null;
        if (ok) detailFrontRef.current = back;
      };
      const previous = detailFrontRef.current;
      const rendered = () => {
        if (!current()) return;
        if (previous && previous !== back) m.setPaintProperty(previous, "raster-opacity", 0);
        finish(true);
      };
      const data = (event: { sourceId?: string; sourceDataType?: string }) => {
        if (event.sourceId !== back || event.sourceDataType !== "metadata" || !current()) return;
        m.off("sourcedata", data);
        m.setPaintProperty(back, "raster-opacity", satelliteBaseReadyUrlRef.current === cb.current.overlay?.url ? cb.current.opacity : 0);
        detailFrontUrlRef.current = detail.url;
        m.on("render", rendered); m.triggerRepaint();
      };
      const error = (event: { sourceId?: string; error?: Error }) => {
        if (event.sourceId === back && event.error?.name !== "AbortError") finish(false);
      };
      const timer = setTimeout(() => finish(false), 20_000);
      const unwatch = () => { clearTimeout(timer); overlayImages.delete(url); m.off("render", rendered); m.off("sourcedata", data); m.off("error", error); };
      detailWatchRef.current = unwatch; m.on("sourcedata", data); m.on("error", error);
      try { source.updateImage({ url, coordinates: [[w, n], [e, n], [e, s], [w, s]] }); }
      catch { finish(false); }
    }).catch(() => { if (detailLoadRef.current === controller) detailLoadRef.current = null; });
  }

  function syncRadarPoint() {
    const m = mapRef.current;
    if (!m) return;
    radarPointRef.current?.remove();
    radarPointRef.current = null;
    const point = cb.current.selectedQueryPoint;
    if (!point) return;
    const div = document.createElement("div");
    div.dataset.testid = "selected-query-marker-3d";
    div.style.cssText = "pointer-events:none;width:13px;height:13px;border-radius:50%;background:#0ea5e9;border:2px solid white;box-shadow:0 0 8px #000";
    radarPointRef.current = new maplibregl.Marker({ element: div, anchor: "center" })
      .setLngLat([point.lon, point.lat]).addTo(m);
  }

  function syncRadar() {
    radarRef.current?.setOpacity(cb.current.opacity);
    radarRef.current?.set(cb.current.radar);
  }

  function syncWebcams() {
    webcamsRef.current.forEach((marker) => { marker.getPopup()?.remove(); marker.remove(); });
    webcamsRef.current = [];
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    webcamsRef.current = cb.current.webcams.map((webcam) => {
      return new maplibregl.Marker({ element: webcamLink(webcam) }).setLngLat([webcam.lon, webcam.lat]).addTo(m);
    });
  }

  function syncHydro() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const source = m.getSource("hydrometers") as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    source.setData({
      type: "FeatureCollection",
      features: (cb.current.hydrometers ?? []).map((s) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [s.lon, s.lat] },
        properties: { id: s.id, c: hydroColor(s) },
      })),
    });
  }

  function syncGeo() {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    const p = cb.current;
    (m.getSource("alerts") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: (p.alerts ?? []).filter((a) => a.geometry).map((a) => ({ type: "Feature", geometry: a.geometry!, properties: { c: ALERT_COLORS[a.level] ?? "#EAB308" } })),
    });
    (m.getSource("fires") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: (p.fires ?? []).map((f) => ({ type: "Feature", geometry: { type: "Point", coordinates: [f.lon, f.lat] }, properties: {} })),
    });
    const now = Date.now();
    (m.getSource("strokes") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: (p.strokes ?? []).map((s) => {
        const age = (now - s.time) / 60000;
        return { type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { c: lightningColor(age), r: age < 5 ? 5 : 3.5 } };
      }),
    });
  }

  useEffect(syncMarkers, [props.stations, props.param, props.selectedId, props.simpleMode, props.largeMarkers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncOverlay, [props.overlay?.url, props.overlay?.group, props.overlay?.bounds.flat().join(","), props.overlay?.warp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncSatelliteDetail, [props.overlay?.detail?.url, props.overlay?.detail?.bounds.flat().join(","), props.overlay?.group]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncMarineVectors, [props.marineVectors]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncRadar, [props.radar?.product, props.radar?.time]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncRadarPoint, [props.selectedQueryPoint]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncGeo, [props.alerts, props.fires, props.strokes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncWebcams, [props.webcams]);
  useEffect(() => () => { webcamsRef.current.forEach((marker) => { marker.getPopup()?.remove(); marker.remove(); }); }, []);
  useEffect(syncHydro, [props.hydrometers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncBounds, [props.boundaries]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncSubregions, [props.subregions]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncCompetence, [props.territoryGroups]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncMunicipal, [props.municipalities]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !readyRef.current) return;
    if (overlayFrontRef.current) m.setPaintProperty(overlayFrontRef.current, "raster-opacity", props.opacity);
    radarRef.current?.setOpacity(props.opacity);
  }, [props.opacity]); // eslint-disable-line react-hooks/exhaustive-deps
  const flySeqRef = useRef(props.flyTo?.seq ?? 0); // ignore a fly request that predates this mount
  useEffect(() => {
    const m = mapRef.current;
    if (!props.flyTo || !m || props.flyTo.seq === flySeqRef.current) return;
    flySeqRef.current = props.flyTo.seq;
    const go = () => m.flyTo({ center: [props.flyTo!.lon, props.flyTo!.lat], zoom: Math.max(m.getZoom(), 9) });
    if (readyRef.current) go(); else m.once("load", go);
  }, [props.flyTo]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const update = () => {
      const source = m.getSource("simple-focus") as maplibregl.GeoJSONSource | undefined;
      if (!source) return;
      source.setData(props.focusPlace ? {
        type: "FeatureCollection",
        features: [{ type: "Feature", geometry: { type: "Point", coordinates: [props.focusPlace.lon, props.focusPlace.lat] }, properties: { name: props.focusPlace.name } }],
      } : EMPTY);
    };
    if (readyRef.current) update(); else m.once("load", update);
    return () => { m.off("load", update); };
  }, [props.focusPlace]);

  return (
    <div className="absolute inset-0 z-0">
      {/* maplibre CSS forces position:relative on its container — keep it inside a sized wrapper */}
      <div ref={el} className="h-full w-full" data-testid="map-canvas-3d" />
    </div>
  );
}

