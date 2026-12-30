// TS mirrors of backend/models/meteo.py — keep in sync by hand.
export type Freshness = "fresh" | "stale" | "historic" | "unavailable";
export type SourceStatus = "ok" | "degraded" | "unavailable";

export interface CedocMeasurement {
  value: number;
  observed_at: string;
  fetched_at: string | null;
  local_day: string;
  source_url: string | null;
  freshness: Freshness;
  retained: boolean;
  observed_at_basis?: "station_precipitation_report" | "sensor_latest_observation" | "sensor_continuous_series";
  window_kind?: "calendar_days" | "rolling_hours";
  calendar_days?: number;
  window_hours?: number;
  period_start?: string;
}

export interface Station {
  id: string;
  name: string;
  /** Original source label for legacy history lookups, never used as a title. */
  source_name?: string;
  network: string;
  lat: number;
  lon: number;
  elev: number | null;
  elev_source: string | null;
  temp: number | null;
  tmin: number | null;
  tmax: number | null;
  tmax_provisional: boolean | null;
  tmin_provisional: boolean | null;
  extrema_source: string | null;
  temperature_quality_note: string | null;
  rh: number | null;
  wind_kmh: number | null;
  wind_dir: number | null;
  gust_kmh: number | null;
  gust_day_max_kmh: number | null;
  gust_day_max_at: string | null;
  gust_day_source: string | null;
  rain_rate: number | null;
  rain_today: number | null;
  rain_48h: number | null;
  rain_3d?: number | null;
  rain_4d?: number | null;
  rain_48h_source: string | null;
  pressure_hpa: number | null;
  observation_times?: Record<string, string>;
  last: string | null;
  obs_day: string | null;
  is_today: boolean;
  age_min: number | null;
  freshness: Freshness;
  rain_only: boolean;
  cedoc?: Partial<Record<"rain_today" | "rain_48h" | "rain_3d" | "rain_4d", CedocMeasurement>>;
  observation_type: string | null;
  raw_message: string | null;
  source_url: string | null;
  /** Parameters published by ISPRA's mareographic network. */
  marine?: { sea_level_m: number | null; water_temp_c: number | null; solar_wm2: number | null; precip_mm: number | null; snapshot_at: string | null };
  tad?: { rms_30_m: number | null; alert: number | null; alert_signal_m: number | null; forecast_30_m: number | null; forecast_300_m: number | null };
  sea_state?: { period_mean_s: number | null; period_peak_s: number | null; wave_height_significant_m: number | null; wave_direction_mean_deg: number | null; wave_height_max_m: number | null; current_speed_ms: number | null; current_direction_deg: number | null };
  marine_forecast?: {
    source: string; generated_at: string | null; valid_time: string | null;
    wave_height_m: number | null; wave_direction_deg: number | null; wave_period_s: number | null; wave_peak_period_s: number | null;
    wind_wave_height_m: number | null; wind_wave_direction_deg: number | null; wind_wave_period_s: number | null; wind_wave_peak_period_s: number | null;
    swell_wave_height_m: number | null; swell_wave_direction_deg: number | null; swell_wave_period_s: number | null; swell_wave_peak_period_s: number | null;
    sea_surface_temp_c: number | null; current_speed_ms: number | null; current_direction_deg: number | null;
    sea_level_msl_m: number | null; wave_height_max_day_m: number | null; wave_height_max_day: string | null;
  };
}

export interface NetworkStatus {
  key: string;
  label: string;
  source: string;
  status: SourceStatus;
  generated_at: string | null;
  checked_at: string | null;
  latest_obs: string | null;
  station_count: number;
  fresh_count: number;
  stale_count: number;
  historic_count: number;
  using_last_valid: boolean;
  with_measure_count?: number;
  without_measure_count?: number;
  unreachable_count?: number | null;
  sensor_coverage?: { with_value: number; without_value: number; unreachable: number };
  warning: string | null;
}

export interface StationsResponse {
  server_time: string;
  local_day: string;
  stations: Station[];
  networks: NetworkStatus[];
  /** Client snapshot time when station data is shown offline; source timestamps remain untouched. */
  offline_snapshot_at?: string;
}

export interface AlertWarning {
  id: string;
  status: string;
  level: number;
  level_name: string;
  event: string;
  type_name: string | null;
  area_desc: string;
  onset: string | null;
  expires: string | null;
  severity: string | null;
  certainty: string | null;
  cap_url: string | null;
  geometry: GeoJSON.Geometry | null;
}

export interface AlertsResponse {
  source: string;
  feed_updated: string | null;
  generated_at: string | null;
  active_count: number;
  upcoming_count: number;
  max_level: number;
  warnings: AlertWarning[];
  available: boolean;
  degraded?: boolean;
}

export type RGB = [number, number, number];

export interface AromeParameter {
  key: string;
  label: string;
  unit: string;
  group: string;
  scale: string;
  mode?: "continuous" | "discrete" | "rgb-composite" | "categorical";
  palette_status?: string;
  stops: [number, RGB][];
  classes?: [number, number, RGB][];
  underflow_color?: RGB | null;
  overflow_color?: RGB | null;
  scale_metadata?: Record<string, unknown>;
  phase_colors: Record<string, RGB> | null;
}

export interface AromeFrame {
  lead_hours: number;
  valid_time: string;
  precip_url: string;
  max_mm: number | null;
}

export interface AromeResponse {
  model: string;
  producer: string;
  license: string | null;
  run_time: string;
  generated_at: string | null;
  run_age_hours: number;
  horizon_hours: number;
  bounds: [number, number][];
  domain_note: string | null;
  product_url_template: string;
  palette_version?: string;
  parameters: AromeParameter[];
  numeric_fields?: Record<string, AromeNumericField>;
  /** Colori e soglie esatti usati dal renderer PNG della precipitazione oraria. */
  hourly_precip_stops?: [number, RGB][];
  frames: AromeFrame[];
  complete: boolean;
  publication_status?: "partial" | "complete";
}

export interface AromeNumericField {
  url: string;
  index_url: string;
  encoding: string;
  dtype: string;
  scale: number;
  offset: number;
  circular_period?: number;
  missing: number;
  max_quantization_error: number;
  tile_size: number;
  grid: { west: number; east: number; north: number; south: number; step_degrees: number; width: number; height: number };
  frames: { lead_hours: number }[];
  shards?: { url: string; index_url: string; frames: { lead_hours: number }[] }[];
}

export interface RadarFrames {
  product: string;
  latest_time: string;
  step_minutes: number;
  frames: string[];
}

export interface FireDetection {
  lat: number;
  lon: number;
  frp_mw: number | null;
  confidence: string | null;
  time: string | null;
}

export interface FrpResponse {
  source: string;
  product: string;
  generated_at: string | null;
  window_minutes: number | null;
  latest_detection: string | null;
  detections: FireDetection[];
}

export interface Rain48Response {
  generated_at: string | null;
  description: string | null;
  coverage_note: string | null;
  station_count: number;
  operational: boolean;
}

// backend/models/products.py
export interface WindFrame { lead_hours: number; valid_time: string; url: string }
export interface WindGrid {
  west: number; east: number; north: number; south: number; step_degrees: number;
  width: number; height: number; encoding: string; missing: number;
}
export interface WindMeta { run_time: string; grid: WindGrid; frames: WindFrame[] }

export interface PointValue {
  key: string; label: string; unit: string; value: number | null; direction_deg: number | null; method: string;
  components?: PointValue[];
}
export interface ModelPoint {
  run_time: string; lead_hours: number; valid_time: string; offset_min: number; values: PointValue[]; note: string;
}

export interface SatelliteFrames {
  product: string; label: string; layer: string; attribution: string; format: string; step_minutes: number;
  wms_url: string; bounds: [number, number][]; frames: string[]; latest: string | null; daytime_only: boolean;
  latestAgeMinutes?: number | null; catalogRetained?: boolean;
  sandwich_visible?: { wms_url: string; layer: string; format: string };
}

export interface Stroke { lat: number; lon: number; time: number }
