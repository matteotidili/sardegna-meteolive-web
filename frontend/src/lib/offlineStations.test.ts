import { describe, expect, it } from "vitest";
import { readStationSnapshot, STATION_SNAPSHOT_TTL_MS, STATION_SNAPSHOT_WRITE_INTERVAL_MS, writeStationSnapshot } from "./offlineStations";
import type { StationsResponse } from "./types";

const sample = { server_time: "2026-12-09T20:00:00Z", local_day: "2026-12-09", stations: [{ id: "network:station", last: "2026-12-09T19:58:00Z" }], networks: [] } as unknown as StationsResponse;

describe("offline station snapshot", () => {
  it("keeps original source timestamps and becomes available offline", () => {
    const serialized = writeStationSnapshot(sample, null, 1_000_000)!;
    const recovered = readStationSnapshot(serialized, 1_100_000)!;
    expect(recovered.stations[0].last).toBe("2026-12-09T19:58:00Z");
    expect(recovered.offline_snapshot_at).toBe(new Date(1_000_000).toISOString());
  });
  it("limits storage writes and expires old data", () => {
    const serialized = writeStationSnapshot(sample, null, 1_000_000)!;
    expect(writeStationSnapshot(sample, serialized, 1_000_000 + STATION_SNAPSHOT_WRITE_INTERVAL_MS - 1)).toBeNull();
    expect(readStationSnapshot(serialized, 1_000_000 + STATION_SNAPSHOT_TTL_MS + 1)).toBeNull();
  });
  it("rejects malformed or incomplete snapshots", () => {
    expect(readStationSnapshot("not-json")).toBeNull();
    expect(readStationSnapshot(JSON.stringify({ saved_at: Date.now(), data: { stations: {} } }))).toBeNull();
  });
});
