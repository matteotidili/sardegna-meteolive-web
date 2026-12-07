import type { Basemap } from "@/components/MapView";

export const VECTOR_BASEMAPS: Partial<Record<Basemap, string>> = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/positron",
  streets: "https://tiles.openfreemap.org/styles/liberty",
};

export const VECTOR_BASE_ATTR = '<a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">© OpenFreeMap</a> · © OpenMapTiles · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> · <a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener noreferrer">© Mapterhorn</a>';

export const HILLSHADE_PAINT = {
  "hillshade-exaggeration": 0.3,
  "hillshade-illumination-direction": 315,
  "hillshade-shadow-color": "#18212b",
  "hillshade-highlight-color": "#eef3e8",
  "hillshade-accent-color": "#65745f",
} as const;
