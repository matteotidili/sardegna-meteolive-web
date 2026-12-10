import { MEDITERRANEAN_BOUNDS, mercBbox, satelliteUrl } from "./mapControls";

export const SATELLITE_ARCHIVE_WORKER = "https://sardegna-meteolive-arome.matteotidili.workers.dev";
export const SATELLITE_ARCHIVE_BOUNDS = {
  overview: [[29.5, -8], [48.2, 37.5]] as [[number, number], [number, number]],
  sardegna: [[37.8, 6.8], [42.4, 11.3]] as [[number, number], [number, number]],
};

export function satelliteArchiveRegion(bounds: [number, number][]): "overview" | "sardegna" | null {
  const close = (actual: number, expected: number) => Math.abs(actual - expected) < 0.001;
  const regions: Array<["overview" | "sardegna", [[number, number], [number, number]]]> = [
    ["overview", SATELLITE_ARCHIVE_BOUNDS.overview], ["sardegna", SATELLITE_ARCHIVE_BOUNDS.sardegna],
  ];
  for (const [region, expected] of regions) {
    if (close(bounds[0][0], expected[0][0]) && close(bounds[0][1], expected[0][1])
      && close(bounds[1][0], expected[1][0]) && close(bounds[1][1], expected[1][1])) return region;
  }
  return null;
}

/** Use the Sardinia KV mosaic only when it fully covers the current viewport;
 * otherwise retain the wider Mediterranean archive. The map may pan and zoom
 * without asking EUMETSAT to render a new panorama. */
export function satelliteArchiveBoundsForView(bbox?: [number, number, number, number] | null): [number, number][] {
  if (!bbox) return SATELLITE_ARCHIVE_BOUNDS.overview;
  const [north, east, south, west] = bbox;
  const [[regionSouth, regionWest], [regionNorth, regionEast]] = SATELLITE_ARCHIVE_BOUNDS.sardegna;
  if (south >= regionSouth && north <= regionNorth && west >= regionWest && east <= regionEast) {
    return SATELLITE_ARCHIVE_BOUNDS.sardegna;
  }
  return SATELLITE_ARCHIVE_BOUNDS.overview;
}

export function satelliteArchiveUrl(
  layer: string, style: string, bounds: [number, number][], time: string, _fallbackUrl: string, format = "image/jpeg",
): string | null {
  const region = satelliteArchiveRegion(bounds);
  const name = layer.split(":").at(-1);
  const products: Record<string, string> = {
    ir105_hrfi: style === "mtg_fd_ir105_hrfi_style_02" ? "ir105-sandwich" : "ir105",
    vis06_hrfi: "vis06", rdt: "rdt", rgb_geocolour: "geocolour", rgb_truecolour: "geocolour",
    rgb_cloudtype: "cloudtype",
  };
  const product = name ? products[name] : null;
  const date = new Date(time);
  if (!region || !product || Number.isNaN(date.getTime())) return null;
  const stamp = date.toISOString().slice(0, 16).replace(/[-:]/g, "") + "Z";
  const extension = format === "image/png" ? "png" : format === "image/jpeg" ? "jpg" : null;
  if (!extension) return null;
  const url = new URL(`/satellite-frame/${product}/${region}/${stamp}.${extension}`, SATELLITE_ARCHIVE_WORKER);
  return url.toString();
}

/** Route non-archived viewport crops through the controlled Worker proxy so
 * browser sessions never issue a direct WMS GetMap to EUMETSAT. */
export function satelliteDetailProxyUrl(
  layer: string, style: string, bounds: [number, number][], time: string, format = "image/jpeg",
): string | null {
  const name = layer.split(":").at(-1);
  const products: Record<string, string> = {
    ir105_hrfi: style === "mtg_fd_ir105_hrfi_style_02" ? "sandwich" : "ir105",
    vis06_hrfi: "vis06", rdt: "rdt", rgb_geocolour: "geocolour", rgb_truecolour: "geocolour",
    rgb_cloudtype: "cloudtype",
  };
  const product = name ? products[name] : null;
  const date = new Date(time);
  const [[south, west], [north, east]] = bounds;
  if (!product || Number.isNaN(date.getTime()) || format !== (product === "ir105" || product === "vis06" ? "image/jpeg" : "image/png")
    || ![south, west, north, east].every(Number.isFinite) || south < 29.5 || north > 48.2 || west < -8 || east > 37.5
    || south >= north || west >= east) return null;
  const ratio = (Math.log(Math.tan(Math.PI / 4 + north * Math.PI / 360))
    - Math.log(Math.tan(Math.PI / 4 + south * Math.PI / 360))) / (((east - west) * Math.PI) / 180);
  const width = 2048;
  const height = Math.round(width * ratio);
  if (height < 1 || height > 4096 || width * height > 8_388_608) return null;
  const stamp = date.toISOString().slice(0, 16).replace(/[-:]/g, "") + "Z";
  const extension = format === "image/png" ? "png" : "jpg";
  const url = new URL(`/satellite-detail/${product}/${stamp}.${extension}`, SATELLITE_ARCHIVE_WORKER);
  url.searchParams.set("bbox", mercBbox(bounds));
  url.searchParams.set("width", String(width));
  url.searchParams.set("height", String(height));
  return url.toString();
}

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
 * materially smaller than the stable panorama. Every raster satellite product
 * uses the same LOD path; each source retains its own native pixel detail. */
export function satelliteDetailBounds(
  domain: [number, number][],
  bbox: [number, number, number, number] | null | undefined,
  zoom: number,
): [number, number][] | null {
  // Keep the pre-acquired 2048 px panoramas on broad and medium views. Only
  // ask for a custom Worker crop after the user zooms well into an area that
  // the fixed Sardinia or Mediterranean archive cannot cover at native scale.
  // Ordinary island-wide and regional views should reuse the scheduled KV
  // panoramas. A 2048 px viewport crop is useful only at close zoom, where
  // the fixed regional image would otherwise become visibly soft.
  if (zoom < 8.5 || !bbox) return null;
  const [viewNorth, viewEast, viewSouth, viewWest] = bbox;
  const viewInsideSardegna = satelliteArchiveBoundsForView(bbox) === SATELLITE_ARCHIVE_BOUNDS.sardegna;
  if (viewInsideSardegna) {
    return SATELLITE_ARCHIVE_BOUNDS.sardegna;
  }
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
