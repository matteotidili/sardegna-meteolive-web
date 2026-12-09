import type { StationsResponse } from "@/lib/types";

export const STATION_SNAPSHOT_KEY = "smm:offline-stations:v1";
export const STATION_SNAPSHOT_TTL_MS = 12 * 60 * 60_000;
export const STATION_SNAPSHOT_WRITE_INTERVAL_MS = 5 * 60_000;

type SnapshotEnvelope = { saved_at: number; data: StationsResponse };

export function readStationSnapshot(serialized: string | null, now = Date.now()): StationsResponse | null {
  if (!serialized) return null;
  try {
    const snapshot = JSON.parse(serialized) as SnapshotEnvelope;
    if (!snapshot || !Number.isFinite(snapshot.saved_at) || !snapshot.data || !Array.isArray(snapshot.data.stations)) return null;
    const age = now - snapshot.saved_at;
    if (age < 0 || age > STATION_SNAPSHOT_TTL_MS) return null;
    return { ...snapshot.data, offline_snapshot_at: new Date(snapshot.saved_at).toISOString() };
  } catch {
    return null;
  }
}

/** Rate-limited persistence keeps the last complete observation set for short outages. */
export function writeStationSnapshot(data: StationsResponse, previousSerialized: string | null, now = Date.now()): string | null {
  const previous = readStationSnapshot(previousSerialized, now);
  if (previous && now - Date.parse(previous.offline_snapshot_at ?? "") < STATION_SNAPSHOT_WRITE_INTERVAL_MS) return null;
  return JSON.stringify({ saved_at: now, data: { server_time: data.server_time, local_day: data.local_day, stations: data.stations, networks: data.networks } } satisfies SnapshotEnvelope);
}
