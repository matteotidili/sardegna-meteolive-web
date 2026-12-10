import type { Station } from "@/lib/types";
import { stationDisplayName } from "@/lib/stationNames";

export interface Municipality {
  name: string;
  province: string;
  lat: number;
  lon: number;
  code: string;
}

export interface SearchPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  kind: "comune" | "centralina";
  subtitle: string;
  stationId?: string;
}

export function normalizePlaceName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it-IT")
    .replace(/[’'`]/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + Number(i < a.length || j < b.length) <= 1;
}

function score(query: string, value: string): number {
  const q = normalizePlaceName(query), v = normalizePlaceName(value);
  if (!q || !v) return 0;
  if (v === q) return 100;
  if (v.startsWith(q)) return 80 - Math.min(20, v.length - q.length);
  if (v.split(" ").some((part) => part.startsWith(q))) return 65;
  if (v.includes(q)) return 55;
  const tokens = q.split(" ");
  if (tokens.length > 1 && tokens.every((token) => v.includes(token))) return 50;
  if (q.length >= 4 && v.split(" ").some((part) => editDistanceAtMostOne(q, part))) return 35;
  return 0;
}

export function searchPlaces(query: string, municipalities: Municipality[], stations: Station[], limit = 10): SearchPlace[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const candidates: Array<{ place: SearchPlace; rank: number }> = [];
  for (const municipality of municipalities) {
    const rank = Math.max(score(q, municipality.name), score(q, `${municipality.name} ${municipality.province}`));
    if (rank) candidates.push({ rank: rank + 2, place: {
      id: `municipality:${municipality.code}`, name: municipality.name,
      lat: municipality.lat, lon: municipality.lon, kind: "comune",
      subtitle: `Comune · ${municipality.province}`,
    } });
  }
  for (const station of stations) {
    const name = stationDisplayName(station as unknown as Record<string, unknown>, station.network);
    if (name === "Località non identificata") continue;
    const rank = Math.max(score(q, name), score(q, `${name} ${station.network}`));
    if (rank) candidates.push({ rank, place: {
      id: `station:${station.id}`, name, lat: station.lat, lon: station.lon,
      kind: "centralina", subtitle: `Centralina · ${station.network}`, stationId: station.id,
    } });
  }
  const seen = new Set<string>();
  return candidates.sort((a, b) => b.rank - a.rank || a.place.name.localeCompare(b.place.name, "it"))
    .filter(({ place }) => !seen.has(place.id) && !!seen.add(place.id))
    .slice(0, limit).map(({ place }) => place);
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
