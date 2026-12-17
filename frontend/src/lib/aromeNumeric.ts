import type { AromeNumericField, PointValue } from "./types";

type Tile = { x: number; y: number; width: number; height: number; offset: number; compressed_bytes: number };
type NumericIndex = { run_time?: string; tile_size?: number; frames: { lead_hours: number; tiles: Tile[] }[] };

// Only completed, immutable resources are cached. A cancelled request must not
// poison another request for the same tile, and a tile contains many cells.
const indices = new Map<string, NumericIndex>();
const tiles = new Map<string, ArrayBuffer>();
function remember<T>(cache: Map<string, T>, key: string, value: T, limit: number): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > limit) cache.delete(cache.keys().next().value as string);
}

/** Nearest native grid node, with no extrapolation beyond the published domain. */
export function nativeGridCell(field: AromeNumericField, lon: number, lat: number): [number, number] | null {
  const g = field.grid;
  if (![lon, lat, g.west, g.east, g.north, g.south, g.step_degrees].every(Number.isFinite)
    || g.step_degrees <= 0 || !Number.isInteger(g.width) || !Number.isInteger(g.height)
    || g.width <= 0 || g.height <= 0 || lon < g.west || lon > g.east || lat < g.south || lat > g.north) return null;
  const x = Math.round((lon - g.west) / g.step_degrees);
  const y = Math.round((g.north - lat) / g.step_degrees);
  return x >= 0 && x < g.width && y >= 0 && y < g.height ? [x, y] : null;
}

/** Decode one cell of the published gzip member, including its validity mask. */
export function decodeNumericCell(raw: ArrayBuffer, field: AromeNumericField,
  width: number, height: number, x: number, y: number): number | null {
  if (![width, height, x, y].every(Number.isInteger) || width <= 0 || height <= 0
    || x < 0 || x >= width || y < 0 || y >= height
    || !Number.isFinite(field.scale) || field.scale <= 0 || !Number.isFinite(field.offset)) {
    throw new Error("Geometria o scala numerica non valida");
  }
  const count = width * height, maskBytes = Math.ceil(count / 8), cell = y * width + x;
  const bytes = new Uint8Array(raw);
  let code: number;
  if (field.dtype === "u1") {
    if (bytes.length !== maskBytes + count) throw new Error("Dimensione della porzione numerica non valida");
    if (!(bytes[cell >> 3] & (1 << (cell & 7)))) return null;
    code = bytes[maskBytes + cell];
  } else {
    const stride = bytes[0];
    if ((stride !== 2 && stride !== 4) || bytes.length !== 1 + maskBytes + height * 2 + count * stride) {
      throw new Error("Codifica della porzione numerica non valida");
    }
    if (!(bytes[1 + (cell >> 3)] & (1 << (cell & 7)))) return null;
    const view = new DataView(raw), originsAt = 1 + maskBytes, deltasAt = originsAt + height * 2;
    code = view.getUint16(originsAt + y * 2, true);
    for (let col = 1; col <= x; col++) {
      const at = deltasAt + (y * width + col) * stride;
      code += stride === 2 ? view.getInt16(at, true) : view.getInt32(at, true);
    }
    if (field.circular_period) {
      const period = Math.round(field.circular_period / field.scale);
      if (period <= 0) throw new Error("Periodo numerico non valido");
      code = ((code % period) + period) % period;
    }
  }
  return code * field.scale + field.offset;
}

export async function sampleNumericPoint(field: AromeNumericField, lon: number, lat: number,
  lead: number, runTime: string, signal?: AbortSignal): Promise<number | null> {
  signal?.throwIfAborted();
  const cell = nativeGridCell(field, lon, lat);
  if (!cell || !Number.isInteger(lead) || !field.frames.some(f => f.lead_hours === lead)) return null;
  const shard = field.shards?.find(s => s.frames.some(f => f.lead_hours === lead));
  const indexUrl = shard?.index_url ?? field.index_url, packUrl = shard?.url ?? field.url;
  if (!indexUrl || !packUrl || !Number.isInteger(field.tile_size) || field.tile_size <= 0) {
    throw new Error("Archivio numerico non valido");
  }
  const indexKey = JSON.stringify([runTime, indexUrl]);
  let index = indices.get(indexKey);
  if (!index) {
    const response = await fetch(indexUrl, { signal });
    if (!response.ok) throw new Error("Indice numerico non disponibile");
    index = await response.json() as NumericIndex;
    const compactRun = new Date(runTime).toISOString().replace(/[-:]/g, "").replace(".000Z", "Z");
    if (!Array.isArray(index.frames) || (index.run_time && index.run_time !== compactRun)
      || (index.tile_size && index.tile_size !== field.tile_size)) throw new Error("Indice numerico non coerente con la corsa");
    signal?.throwIfAborted();
    remember(indices, indexKey, index, 12);
  }
  const frame = index.frames.find(f => f.lead_hours === lead);
  if (!frame || !Array.isArray(frame.tiles)) return null;
  const [x, y] = cell, size = field.tile_size;
  const tile = frame.tiles.find(t => t.x === Math.floor(x / size) * size && t.y === Math.floor(y / size) * size);
  if (!tile) return null;
  if (![tile.offset, tile.compressed_bytes, tile.width, tile.height].every(Number.isInteger)
    || tile.offset < 0 || tile.compressed_bytes <= 0 || tile.width <= 0 || tile.height <= 0
    || x - tile.x >= tile.width || y - tile.y >= tile.height) throw new Error("Indice della porzione non valido");
  const tileKey = JSON.stringify([runTime, packUrl, tile.offset, tile.compressed_bytes]);
  let raw = tiles.get(tileKey);
  if (!raw) {
    const end = tile.offset + tile.compressed_bytes - 1;
    const response = await fetch(packUrl, { signal, headers: { Range: "bytes=" + tile.offset + "-" + end } });
    if (response.status !== 206 || !response.body) throw new Error("Intervallo numerico non disponibile");
    const range = response.headers.get("Content-Range");
    if (range && !range.startsWith("bytes " + tile.offset + "-" + end + "/")) throw new Error("Intervallo numerico incoerente");
    raw = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    signal?.throwIfAborted();
    // Validate before caching, so corrupt members can be retried.
    decodeNumericCell(raw, field, tile.width, tile.height, x - tile.x, y - tile.y);
    remember(tiles, tileKey, raw, 32);
  }
  signal?.throwIfAborted();
  return decodeNumericCell(raw, field, tile.width, tile.height, x - tile.x, y - tile.y);
}

export interface AromePointRequest {
  lat: number; lon: number; key: string; label: string; unit: string;
  runTime: string; leadHours: number; fields?: Record<string, AromeNumericField>;
}

/** Read the fields from the same manifest that supplied the displayed frame. */
export async function readAromePoint(request: AromePointRequest, signal?: AbortSignal): Promise<PointValue> {
  const { lat, lon, key, label, unit, runTime, leadHours, fields } = request;
  const read = async (field: AromeNumericField | undefined) => field
    ? sampleNumericPoint(field, lon, lat, leadHours, runTime, signal) : null;
  if (key === "cloud_layers") {
    const components = await Promise.all([
      ["cloud_low", "Nuvolosità bassa"], ["cloud_mid", "Nuvolosità media"], ["cloud_high", "Nuvolosità alta"],
    ].map(async ([name, title]) => ({
      key: name, label: title, unit: "%", value: await read(fields?.[name]), direction_deg: null,
      method: "Campo numerico su griglia nativa.",
    })));
    return { key, label, unit, value: null, direction_deg: null, components,
      method: "Campi numerici dei tre strati di nuvolosità su griglia nativa." };
  }
  const field = fields?.[key === "precip_1h" ? "rain_1h" : key];
  const value = await read(field);
  const direction = key === "wind10" ? await read(fields?.winddir10) : null;
  return { key, label, unit, value, direction_deg: direction,
    method: field ? "Cella nativa più vicina · quantizzazione ±" + field.max_quantization_error + " " + unit
      : "Campo numerico non pubblicato per questo parametro." };
}
