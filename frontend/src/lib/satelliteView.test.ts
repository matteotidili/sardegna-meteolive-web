import { describe, expect, it } from "vitest";
import { MEDITERRANEAN_BOUNDS, mercBbox } from "./mapControls";
import { regionalSatelliteUrl, satelliteArchiveBoundsForView, satelliteArchiveUrl, satelliteDetailBounds, satelliteDetailProxyUrl,
  satelliteRegionBounds, satelliteViewportBounds, satelliteMinZoom } from "./satelliteView";

describe("Mediterranean satellite archive", () => {
  it("keeps wide and portrait viewports within coverage at the minimum zoom", () => {
    const [[south, west], [north, east]] = MEDITERRANEAN_BOUNDS;
    const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
    for (const [width, height] of [[1920, 1080], [390, 844], [2560, 720]]) {
      const z = satelliteMinZoom(MEDITERRANEAN_BOUNDS, width, height);
      const scale = 256 * 2 ** z;
      expect(scale * (east - west) / 360).toBeGreaterThan(width);
      expect(scale * (y(north) - y(south))).toBeGreaterThan(height);
      expect(satelliteMinZoom(MEDITERRANEAN_BOUNDS, width, height, 512)).toBe(z - 1);
    }
  });
  it("clips full-disk products and preserves narrower native coverage", () => {
    expect(satelliteRegionBounds([[-80, -80], [80, 80]])).toEqual(MEDITERRANEAN_BOUNDS);
    expect(satelliteRegionBounds([[35, 0], [50, 20]])).toEqual([[35, 0], [48.2, 20]]);
    expect(satelliteRegionBounds([[55, 0], [65, 20]])).toBeNull();
  });

  it("requests a buffered viewport raster while preserving the full map coverage", () => {
    const full = satelliteRegionBounds([[-80, -80], [80, 80]])!;
    const crop = satelliteViewportBounds([[-80, -80], [80, 80]], [42, 12, 38, 7]);
    expect(crop).toEqual([[37.12, 5.9], [42.88, 13.1]]);
    expect(satelliteViewportBounds([[-80, -80], [80, 80]], null)).toEqual(full);
  });

  it("requests quantized zoom detail for all raster products, including MTG VIS HRFI", () => {
    const domain: [number, number][] = [[-80, -80], [80, 80]];
    const bbox: [number, number, number, number] = [42, 12, 38, 7];
    const detail = satelliteDetailBounds(domain, bbox, 7);
    expect(detail).not.toBeNull();
    expect(detail).toEqual(satelliteDetailBounds(domain, bbox, 7));
    // Product identity no longer suppresses detail requests; this is the same
    // path used by vis06 (MTG VIS HRFI) and all other raster satellite layers.
    expect(satelliteDetailBounds(domain, bbox, 4)).toBeNull();
  });


  it("uses fixed high-resolution Sardinia bounds only when the viewport fits the archive", () => {
    const domain: [number, number][] = [[-80, -80], [80, 80]];
    expect(satelliteDetailBounds(domain, [41, 10.5, 39, 8], 8)).toEqual([[37.8, 6.8], [42.4, 11.3]]);
    expect(satelliteDetailBounds(domain, [44, 13, 36, 5], 8)).not.toEqual([[37.8, 6.8], [42.4, 11.3]]);
    expect(satelliteArchiveBoundsForView([41, 10.5, 39, 8])).toEqual([[37.8, 6.8], [42.4, 11.3]]);
    expect(satelliteArchiveBoundsForView([44, 13, 36, 5])).toEqual([[29.5, -8], [48.2, 37.5]]);
    expect(satelliteArchiveBoundsForView(null)).toEqual([[29.5, -8], [48.2, 37.5]]);
  });

  it("maps the six retained satellite products to shared archive packages without browser WMS fallbacks", () => {
    const bounds: [number, number][] = [[37.8, 6.8], [42.4, 11.3]];
    const direct = "https://view.eumetsat.int/geoserver/mtg_fd/ir105_hrfi/ows?time=2026-12-05T16%3A20%3A00Z";
    const time = "2026-12-05T16:20:00Z";
    const sandwich = new URL(satelliteArchiveUrl("mtg_fd:ir105_hrfi", "mtg_fd_ir105_hrfi_style_02", bounds, time, direct, "image/png")!);
    expect(sandwich.pathname).toBe("/satellite-frame/ir105-sandwich/sardegna/20261205T1620Z.png");
    expect(sandwich.searchParams.has("fallback")).toBe(false);
    const products: Array<[string, string, string]> = [
      ["mtg_fd:ir105_hrfi", "", "image/jpeg"], ["mtg_fd:vis06_hrfi", "", "image/jpeg"],
      ["msg_fes:rdt", "", "image/png"], ["mtg_fd:rgb_geocolour", "", "image/png"],
      ["mtg_fd:rgb_cloudtype", "", "image/png"],
    ];
    const paths = products.map(([layer, style, format]) => new URL(satelliteArchiveUrl(layer, style, bounds, time, direct, format)!).pathname);
    expect(paths).toEqual([
      "/satellite-frame/ir105/sardegna/20261205T1620Z.jpg",
      "/satellite-frame/vis06/sardegna/20261205T1620Z.jpg",
      "/satellite-frame/rdt/sardegna/20261205T1620Z.png",
      "/satellite-frame/geocolour/sardegna/20261205T1620Z.png",
      "/satellite-frame/cloudtype/sardegna/20261205T1620Z.png",
    ]);
    for (const layer of ["mtg_fd:rgb_cloudphase", "mtg_fd:rgb_snow", "mtg_fd:h40b", "mtg_fd:li_afa"]) {
      expect(satelliteArchiveUrl(layer, "", bounds, time, direct, "image/png")).toBeNull();
    }
    expect(satelliteArchiveUrl("mtg_fd:ir105_hrfi", "", [[37, 6], [43, 12]], "2026-12-05T16:20:00Z", direct)).toBeNull();
  });

  it("routes non-archived viewport crops through the bounded Worker detail proxy", () => {
    const bounds: [number, number][] = [[39, 8], [41, 10]];
    const url = new URL(satelliteDetailProxyUrl("mtg_fd:rgb_geocolour", "", bounds,
      "2026-12-10T08:00:00Z", "image/png")!);
    expect(url.hostname).toBe("sardegna-meteolive-arome.matteotidili.workers.dev");
    expect(url.pathname).toBe("/satellite-detail/geocolour/20261210T0800Z.png");
    expect(url.searchParams.get("bbox")).toBe(mercBbox(bounds));
    expect(url.searchParams.get("width")).toBe("2048");
    expect(Number(url.searchParams.get("height"))).toBeGreaterThan(0);
    expect(satelliteDetailProxyUrl("mtg_fd:rgb_cloudphase", "", bounds,
      "2026-12-10T08:00:00Z", "image/png")).toBeNull();
    expect(satelliteDetailProxyUrl("mtg_fd:rgb_geocolour", "", [[25, -10], [50, 40]],
      "2026-12-10T08:00:00Z", "image/png")).toBeNull();
  });

  it("keeps maximum WMS dimensions across desktop and mobile", () => {
    const bounds = satelliteRegionBounds([[-80, -80], [80, 80]])!;
    const request = () => regionalSatelliteUrl("https://view.eumetsat.int/geoserver/test/ows", "rgb", "image/png", bounds, "2026-11-18T12:00:00Z", true);
    const q = new URL(request()).searchParams;
    expect(q.get("bbox")).toBe(mercBbox(MEDITERRANEAN_BOUNDS));
    expect(q.get("width")).toBe("2048");
    expect(Number(q.get("height"))).toBeLessThan(1100);
    expect(q.get("format")).toBe("image/png");
    expect(q.get("time")).toBe("2026-11-18T12:00:00.000Z");
    const mobile = new URL(regionalSatelliteUrl("https://view.eumetsat.int/ows", "rgb", "image/png", bounds, "2026-11-18T12:00:00Z", false));
    expect(mobile.searchParams.get("width")).toBe("2048");
  });

  it("applies the official IR temperature enhancement only when explicitly requested", () => {
    const bounds = satelliteRegionBounds([[-80, -80], [80, 80]])!;
    const wms = "https://view.eumetsat.int/geoserver/mtg_fd/ows";
    const styled = new URL(regionalSatelliteUrl(wms, "ir105_hrfi", "image/jpeg", bounds, "2026-11-29T10:20:00Z", true, "mtg_fd_ir105_hrfi_style_02"));
    const normal = new URL(regionalSatelliteUrl(wms, "ir105_hrfi", "image/jpeg", bounds, "2026-11-29T10:20:00Z", true));
    expect(styled.searchParams.get("styles")).toBe("mtg_fd_ir105_hrfi_style_02");
    expect(normal.searchParams.get("styles")).toBe("");
  });
});
