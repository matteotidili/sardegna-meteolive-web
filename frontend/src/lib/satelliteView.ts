import { MEDITERRANEAN_BOUNDS, satelliteUrl } from "./mapControls";

/** Clamp product coverage to the usable Mediterranean display domain. */
export function satelliteRegionBounds(domain: [number, number][]): [number, number][] | null {
  const [[s, w], [n, e]] = MEDITERRANEAN_BOUNDS;
  const south = Math.max(s, domain[0][0]), west = Math.max(w, domain[0][1]);
  const north = Math.min(n, domain[1][0]), east = Math.min(e, domain[1][1]);
  return south < north && west < east ? [[south, west], [north, east]] : null;
}

/** Request a high-detail regional image around the current viewport, with a
 * buffer so small pans do not force a new WMS render. bbox is [N,E,S,W]. */
export function satelliteViewportBounds(domain: [number, number][], bbox?: [number, number, number, number] | null): [number, number][] | null {
  const full = satelliteRegionBounds(domain);
  if (!full || !bbox) return full;
  const [[south, west], [north, east]] = full;
  const [viewNorth, viewEast, viewSouth, viewWest] = bbox;
  const latPad = Math.max((viewNorth - viewSouth) * 0.22, 0.15);
  const lonPad = Math.max((viewEast - viewWest) * 0.22, 0.2);
  const result: [number, number][] = [
    [Math.max(south, viewSouth - latPad), Math.max(west, viewWest - lonPad)],
    [Math.min(north, viewNorth + latPad), Math.min(east, viewEast + lonPad)],
  ];
  return result[0][0] < result[1][0] && result[0][1] < result[1][1] ? result : full;
}

/** Select a buffered, quantized high-detail request only when the viewport is
 * materially smaller than the stable panorama. The HRFI visible layer stays
 * on its already-optimized native-resolution request. */
export function satelliteDetailBounds(
  product: string,
  domain: [number, number][],
  bbox: [number, number, number, number] | null | undefined,
  zoom: number,
): [number, number][] | null {
  if (product === "vis06" || zoom < 5.5 || !bbox) return null;
  const full = satelliteRegionBounds(domain);
  const crop = satelliteViewportBounds(domain, bbox);
  if (!full || !crop || satelliteBoundsArea(crop) >= satelliteBoundsArea(full) * 0.58) return null;
  // Stable 0.25° grid prevents tiny pans from producing a new WMS/cache key.
  const [[s, w], [n, e]] = crop;
  const snapDown = (v: number) => Math.floor(v * 4) / 4;
  const snapUp = (v: number) => Math.ceil(v * 4) / 4;
  const [[fs, fw], [fn, fe]] = full;
  const result: [number, number][] = [
    [Math.max(fs, snapDown(s)), Math.max(fw, snapDown(w))],
    [Math.min(fn, snapUp(n)), Math.min(fe, snapUp(e))],
  ];
  return satelliteBoundsArea(result) < satelliteBoundsArea(full) * 0.58 ? result : null;
}

/** Projected area used to detect when a detail crop is being replaced by a wider view. */
export function satelliteBoundsArea(bounds: [number, number][]): number {
  const [[south, west], [north, east]] = bounds;
  const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  return Math.max(0, (east - west) * (mercatorY(north) - mercatorY(south)));
}

export function regionalSatelliteUrl(wms: string, layer: string, format: string, bounds: [number, number][], time: string, desktop: boolean, style = "") {
  // EUMETSAT WMS supports the same 2048 px request on desktop and mobile;
  // keep native source detail instead of lowering resolution by device class.
  void desktop;
  return satelliteUrl(wms, layer, format, bounds, time, 2048, style);
}

/** Cover the viewport with imagery: fitting the whole image would expose its edges. */
export function satelliteMinZoom(bounds: [number, number][], width: number, height: number, tileSize = 256) {
  const [[south, west], [north, east]] = bounds;
  const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
  const xSpan = (east - west) / 360, ySpan = y(north) - y(south);
  const zoom = Math.log2(Math.max((width + 2) / (tileSize * xSpan), (height + 2) / (tileSize * ySpan)));
  return Math.ceil(zoom * 4) / 4;
}
