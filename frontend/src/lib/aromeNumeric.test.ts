import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeNumericCell, nativeGridCell, readAromePoint, sampleNumericPoint } from "./aromeNumeric";
import type { AromeNumericField } from "./types";

let fixtureId = 0;
const run = "2026-12-17T03:00:00Z";
function tile(stride: 2 | 4, codes: number[], mask = 0b101111): ArrayBuffer {
  const width = 3, height = 2, raw = new ArrayBuffer(1 + 1 + height * 2 + width * height * stride);
  const bytes = new Uint8Array(raw), view = new DataView(raw);
  bytes[0] = stride; bytes[1] = mask;
  for (let y = 0; y < height; y++) {
    view.setUint16(2 + y * 2, codes[y * width], true);
    for (let x = 1; x < width; x++) {
      const delta = codes[y * width + x] - codes[y * width + x - 1];
      const at = 2 + height * 2 + (y * width + x) * stride;
      if (stride === 2) view.setInt16(at, delta, true); else view.setInt32(at, delta, true);
    }
  }
  return raw;
}
function fixture() {
  const id = ++fixtureId;
  const first = tile(2, [100, 110, 90, 200, 200, 230]);
  const second = tile(4, [120, 130, 140, 180, 190, 210]);
  const packs = [first, second].map(raw => new Uint8Array(gzipSync(new Uint8Array(raw))));
  const entries = packs.map((p, i) => ({ x: 0, y: 0, width: 3, height: 2,
    offset: i ? packs[0].length : 0, compressed_bytes: p.length }));
  const field: AromeNumericField = {
    url: "https://test.invalid/pack/" + id, index_url: "https://test.invalid/index/" + id,
    encoding: "gzip_member_range_adaptive_horizontal_delta_i16_i32_with_mask",
    dtype: "<u2", scale: 0.1, offset: -10, missing: 65535, max_quantization_error: 0.05, tile_size: 3,
    grid: { west: 8, east: 8.02, north: 40, south: 39.99, step_degrees: 0.01, width: 3, height: 2 },
    frames: [{ lead_hours: 1 }, { lead_hours: 2 }],
  };
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    init?.signal?.throwIfAborted();
    if (String(url) === field.index_url) return Response.json({
      run_time: "20261217T030000Z", tile_size: 3,
      frames: entries.map((entry, i) => ({ lead_hours: i + 1, tiles: [entry] })),
    });
    const range = new Headers(init?.headers).get("Range");
    const i = entries.findIndex(e => range === "bytes=" + e.offset + "-" + (e.offset + e.compressed_bytes - 1));
    if (i < 0) throw new Error("Intervallo inatteso");
    return new Response(new Uint8Array(packs[i]), { status: 206, headers: {
      "Content-Range": "bytes " + entries[i].offset + "-" + (entries[i].offset + entries[i].compressed_bytes - 1) + "/999",
    } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { field, fetchMock, first };
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("campionamento AROME su griglia nativa", () => {
  it("usa origine nordovest e limita il dominio", () => {
    const { field } = fixture();
    expect(nativeGridCell(field, 8.019, 39.991)).toEqual([2, 1]);
    expect(nativeGridCell(field, 8.001, 40)).toEqual([0, 0]);
    expect(nativeGridCell(field, 8.021, 40)).toBeNull();
    expect(nativeGridCell(field, NaN, 40)).toBeNull();
  });
  it("legge celle diverse della stessa porzione, anche dopo il riuso della cache", async () => {
    const { field, fetchMock } = fixture();
    expect(await sampleNumericPoint(field, 8, 40, 1, run)).toBeCloseTo(0);
    expect(await sampleNumericPoint(field, 8.01, 40, 1, run)).toBeCloseTo(1);
    expect(await sampleNumericPoint(field, 8.02, 40, 1, run)).toBeCloseTo(-1);
    expect(await sampleNumericPoint(field, 8.01, 39.99, 1, run)).toBeNull();
    expect(await sampleNumericPoint(field, 8.02, 39.99, 1, run)).toBeCloseTo(13);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await sampleNumericPoint(field, 8.01, 40, 2, run)).toBeCloseTo(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("decodifica maschera, categorie e direzione circolare", () => {
    const { field, first } = fixture();
    expect(decodeNumericCell(first, field, 3, 2, 1, 1)).toBeNull();
    const categorical = new Uint8Array([0b101111, 1, 2, 3, 4, 5, 6]).buffer;
    expect(decodeNumericCell(categorical, { ...field, dtype: "u1", scale: 1, offset: 0 }, 3, 2, 2, 1)).toBe(6);
    const circular = tile(2, [35900, 36100, 36200, 0, 0, 0]);
    expect(decodeNumericCell(circular, { ...field, scale: 0.01, offset: 0, circular_period: 360 }, 3, 2, 1, 0)).toBeCloseTo(1);
    expect(() => decodeNumericCell(new ArrayBuffer(2), field, 3, 2, 0, 0)).toThrow();
  });
  it("isola le corse e rifiuta indici di una corsa diversa", async () => {
    const { field, fetchMock } = fixture();
    await sampleNumericPoint(field, 8, 40, 1, run);
    await expect(sampleNumericPoint(field, 8, 40, 1, "2026-12-17T09:00:00Z")).rejects.toThrow("corsa");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("annulla richieste obsolete senza memorizzare un risultato mancante", async () => {
    const { field } = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(sampleNumericPoint(field, 8, 40, 1, run, controller.signal)).rejects.toThrow();
    expect(await sampleNumericPoint(field, 8.01, 40, 1, run)).toBeCloseTo(1);
  });
  it("ignora una risposta tardiva dopo il cambio del punto", async () => {
    const { field, fetchMock } = fixture();
    const index = await fetchMock(field.index_url);
    let release!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const controller = new AbortController();
    const old = sampleNumericPoint(field, 8, 40, 1, run, controller.signal);
    controller.abort();
    const current = sampleNumericPoint(field, 8.01, 40, 1, run);
    release(index);
    await expect(old).rejects.toThrow();
    expect(await current).toBeCloseTo(1);
    expect(await sampleNumericPoint(field, 8, 40, 1, run)).toBeCloseTo(0);
  });
  it("risolve la precipitazione dalla chiave numerica e non dai colori", async () => {
    const { field } = fixture();
    const value = await readAromePoint({ lat: 40, lon: 8.01, key: "precip_1h", label: "Pioggia",
      unit: "mm", runTime: run, leadHours: 2, fields: { rain_1h: field } });
    expect(value.value).toBeCloseTo(3);
    expect((await readAromePoint({ lat: 40, lon: 8, key: "assente", label: "Assente",
      unit: "", runTime: run, leadHours: 1 })).value).toBeNull();
  });
});
