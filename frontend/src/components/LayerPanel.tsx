import { useEffect, useRef, useState } from "react";
import { Radar, CloudSun, ShieldAlert, Wind, Satellite, Zap, MapIcon, Landmark, Grid2x2, Navigation, Waves, Camera } from "lucide-react";
import type { AromeResponse } from "@/lib/types";
import { AROME_NOTES, AROME_PRECIP_KEY } from "@/lib/meteo";
import type { LightningStatus } from "@/lib/lightning";
import { cn } from "@/lib/utils";
import { SUBREGIONS_CREDIT, TERRITORY_GROUPS, type TerritoryGroup } from "@/lib/boundaries";
import type { ThermalVariable } from "@/lib/thermalMaps";
import { SAT_OPTIONS, type AnimLayer } from "@/lib/satelliteProducts";

export { SAT_OPTIONS, type AnimLayer };

interface Props {
  category?: "maps" | "radar" | "satellite" | "models" | "more";
  onProductSelected?: () => void;
  thermalEnabled: boolean; setThermalEnabled: (value: boolean) => void;
  thermalVariable: ThermalVariable; setThermalVariable: (value: ThermalVariable) => void;
  thermalDisplay: "stations" | "field" | "both"; setThermalDisplay: (value: "stations" | "field" | "both") => void;
  thermalOpacity: number; setThermalOpacity: (value: number) => void;
  thermalContours: boolean; setThermalContours: (value: boolean) => void;
  thermalInterval: "0.5" | "1" | "2"; setThermalInterval: (value: "0.5" | "1" | "2") => void;
  thermalConfidence: boolean; setThermalConfidence: (value: boolean) => void;
  thermalInfo: string;
  satellites: string[];
  toggleSatellite: (key: string) => void;
  selectSatellite?: (key: string) => void;
  satelliteOpacity: Record<string, number>;
  setSatelliteOpacity: (key: string, opacity: number) => void;
  anim: AnimLayer;
  setAnim: (a: AnimLayer) => void;
  accumulation: string | null;
  setAccumulation: (product: string | null) => void;
  accumulationStatus: string;
  aromeParam: string;
  setAromeParam: (k: string) => void;
  arome: AromeResponse | undefined;
  opacity: number;
  setOpacity: (n: number) => void;
  webcams: boolean;
  setWebcams: (on: boolean) => void;
  webcamCount: number;
  hydrometers: boolean;
  setHydrometers: (on: boolean) => void;
  hydroStatus: string;
  alerts: boolean;
  setAlerts: (b: boolean) => void;
  wind: boolean;
  setWind: (b: boolean) => void;
  windWarning: string | null;
  is3d: boolean;
  lightning: boolean;
  setLightning: (b: boolean) => void;
  lightningStatus: LightningStatus;
  strokeCount: number;
  liveWind: boolean;
  setLiveWind: (b: boolean) => void;
  liveWindSub: string;
  stationArrows: boolean;
  setStationArrows: (b: boolean) => void;
  arrowCount: number;
  boundaries: boolean;
  setBoundaries: (b: boolean) => void;
  subregions: boolean;
  setSubregions: (b: boolean) => void;
  municipalities: boolean;
  setMunicipalities: (b: boolean) => void;
  territories: boolean;
  setTerritories: (b: boolean) => void;
  territoryGroups: readonly TerritoryGroup[];
  toggleTerritoryGroup: (id: TerritoryGroup) => void;
  marineControls: React.ReactNode;
  showIspraBuoys: boolean;
  setShowIspraBuoys: (on: boolean) => void;
  showRonBuoys: boolean;
  setShowRonBuoys: (on: boolean) => void;
}

function Toggle({ on, onClick, icon, title, sub, testid, disabled }: { on: boolean; onClick: () => void; icon: React.ReactNode; title: string; sub: string; testid: string; disabled?: boolean }) {
  return (
    <button
      data-testid={testid}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        on ? "border-sky-600/70 bg-sky-950/50 text-slate-50" : "border-slate-800 bg-slate-950/40 text-slate-300 hover:border-slate-700 hover:bg-slate-800/60",
      )}
    >
      <span className={cn("grid size-7 place-items-center rounded-md", on ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-400")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium">{title}</span>
        <span className="block whitespace-normal break-words text-[10px] text-slate-400">{sub}</span>
      </span>
      <span className={cn("font-num text-[10px]", on ? "text-sky-300" : "text-slate-500")}>{on ? "ON" : "OFF"}</span>
    </button>
  );
}

const SECTION = "pt-1 text-[10px] uppercase tracking-[0.18em] text-slate-500";
const LSTATUS: Record<LightningStatus, string> = { off: "Blitzortung / LightningMaps · ultimi 60 min", connecting: "Connessione al feed…", live: "LIVE", error: "Feed interrotto · nuovo tentativo…" };

export default function LayerPanel(p: Props) {
  const show = (category: NonNullable<Props["category"]>) => !p.category || p.category === category;
  const shortLabels: Record<string, string> = {
    t2m: "Temperatura a 2 m", tmaxrun: "Temperatura massima", tminrun: "Temperatura minima",
    windchill: "Wind chill", humidex: "Humidex", td2m: "Punto di rugiada", rh2m: "Umidità relativa",
    wind10: "Vento a 10 m", gust10: "Raffiche a 10 m", gustmaxrun: "Raffica massima a 10 m",
    cape: "CAPE", rain_acc: "Precipitazione cumulata HD", rain_1h: "Precipitazione oraria HD",
    snow_1h: "Neve oraria HD", snow_acc: "Neve cumulata HD", frozen_acc: "Neve + graupel cumulati HD",
    precip_phase: "Tipo di precipitazione", cloud_layers: "Nuvolosità", sim_ir: "Satellite infrarosso simulato HD",
  };
  const labelOf = (k: string) => (k === AROME_PRECIP_KEY ? "Precipitazione oraria HD" : shortLabels[k] ?? p.arome?.parameters.find((x) => x.key === k)?.label ?? k);
  const aromeOptions = (p.arome?.parameters ?? []).map((x) => ({
    key: x.key === "rain_1h" ? AROME_PRECIP_KEY : x.key,
    label: labelOf(x.key), unit: x.unit,
  }));
  const aromeGroups: Array<{ key: string; label: string; matches: (key: string, label: string) => boolean }> = [
    { key: "levels", label: "Livelli isobarici", matches: (key: string, label: string) => /(?:^|[_\s-])(?:1000|925|850|700|500|400|300|250|200)(?:\s*hpa|\s*mb)?(?:$|[_\s-])/i.test(`${key} ${label}`) },
    { key: "temperature", label: "Temperatura", matches: (key: string, label: string) => /temp|t2m|tmin|tmax|windchill|humidex|dew|rugiada/i.test(`${key} ${label}`) },
    { key: "precipitation", label: "Precipitazioni", matches: (key: string, label: string) => /rain|precip|snow|frozen|neve|pioggia/i.test(`${key} ${label}`) },
    { key: "wind", label: "Vento e raffiche", matches: (key: string, label: string) => /wind|gust|vento|raffica/i.test(`${key} ${label}`) },
    { key: "humidity", label: "Umidità", matches: (key: string, label: string) => /humid|rh2m|umid/i.test(`${key} ${label}`) },
    { key: "pressure", label: "Pressione", matches: (key: string, label: string) => /pressure|press|msl|pression/i.test(`${key} ${label}`) },
    { key: "clouds", label: "Nuvolosità", matches: (key: string, label: string) => /cloud|nuvol|sim[_ -]?ir/i.test(`${key} ${label}`) },
    { key: "instability", label: "Instabilità atmosferica", matches: (key: string, label: string) => /cape|cin|instabil/i.test(`${key} ${label}`) },
  ];
  const groupedAromeOptions: Array<{ key: string; label: string; options: typeof aromeOptions }> = [];
  const classifiedAromeKeys = new Set<string>();
  for (const group of aromeGroups) {
    const options = aromeOptions.filter((option) => !classifiedAromeKeys.has(option.key) && group.matches(option.key, option.label));
    if (options.length) {
      groupedAromeOptions.push({ key: group.key, label: group.label, options });
      options.forEach((option) => classifiedAromeKeys.add(option.key));
    }
  }
  const otherAromeOptions = aromeOptions.filter((option) => !classifiedAromeKeys.has(option.key));
  if (otherAromeOptions.length) groupedAromeOptions.push({ key: "other", label: "Altri parametri", options: otherAromeOptions });
  const selectedAromeGroup = groupedAromeOptions.find((group) => group.options.some((option) => option.key === p.aromeParam))?.key;
  const options = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = options.current;
    const active = list?.querySelector('[aria-selected="true"]');
    if (!list || !active) return;
    // Scroll only the parameter list, without moving the entire layer panel.
    const delta = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (delta < 0 || delta + active.clientHeight > list.clientHeight) {
      list.scrollTop += delta - (list.clientHeight - active.clientHeight) / 2;
    }
  }, [p.anim, p.aromeParam, selectedAromeGroup, p.category]);
  const toggleAnim = (a: AnimLayer) => p.setAnim(p.anim === a ? "none" : a);

  // Opacity: local state while dragging, committed on release (no re-render storm on mobile)
  const [op, setOp] = useState(p.opacity);
  const dragging = useRef(false);
  useEffect(() => { if (!dragging.current) setOp(p.opacity); }, [p.opacity]);

  return (
    <div className="space-y-3" data-testid="layer-panel">
      {show("maps") && <>
      <div className={SECTION}>Analisi osservativa</div>
      <Toggle testid="layer-toggle-thermal-analysis" on={p.thermalEnabled} onClick={() => { p.setThermalEnabled(!p.thermalEnabled); p.onProductSelected?.(); }}
        icon={<Grid2x2 className="size-4" />} title="Mappe interpolate" sub="Temperatura osservata · griglia UTM 1 km" />
      {p.thermalEnabled && <div className="space-y-2 rounded-xl border border-sky-900/70 bg-slate-950/70 p-2.5" data-testid="thermal-controls">
        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Variabile termica">
          {([["temp","Attuale"],["tmin","Minima"],["tmax","Massima"]] as const).map(([key,label])=><button key={key} type="button" aria-pressed={p.thermalVariable===key}
            onClick={()=>{p.setThermalVariable(key);p.onProductSelected?.();}} className={cn("min-h-11 rounded-md border px-1 py-1.5 text-[10px]",p.thermalVariable===key?"border-cyan-500 bg-cyan-950 text-cyan-100":"border-slate-700 bg-slate-900 text-slate-300")}>{label}</button>)}
        </div>
        <label className="block text-[10px] text-slate-400">Visualizzazione
          <select aria-label="Visualizzazione mappa interpolata" value={p.thermalDisplay} onChange={e=>p.setThermalDisplay(e.target.value as Props["thermalDisplay"])} className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-900 px-2 text-xs text-slate-100">
            <option value="stations">Soltanto centraline</option><option value="field">Soltanto campo</option><option value="both">Campo e centraline</option>
          </select>
        </label>
        {(p.thermalDisplay!=="stations")&&<>
          <label className="block text-[10px] text-slate-400">Opacità {Math.round(p.thermalOpacity*100)}%<input aria-label="Opacità campo interpolato" type="range" min="0.25" max="0.95" step="0.05" value={p.thermalOpacity} onChange={e=>p.setThermalOpacity(Number(e.target.value))} className="meteo-range mt-1 w-full" /></label>
          <label className="flex items-center justify-between text-[10px] text-slate-300"><span>Isolinee</span><input aria-label="Attiva isolinee" type="checkbox" checked={p.thermalContours} onChange={e=>p.setThermalContours(e.target.checked)} /></label>
          {p.thermalContours&&<label className="block text-[10px] text-slate-400">Intervallo isolinee
            <select aria-label="Intervallo isolinee" value={p.thermalInterval} onChange={e=>p.setThermalInterval(e.target.value as Props["thermalInterval"])} className="mt-1 h-8 w-full rounded-md border border-slate-700 bg-slate-900 px-2 text-xs text-slate-100"><option value="0.5">0,5°C</option><option value="1">1°C</option><option value="2">2°C</option></select>
          </label>}
          <label className="flex items-center justify-between text-[10px] text-slate-300"><span>Supporto osservativo</span><input aria-label="Mostra supporto osservativo" type="checkbox" checked={p.thermalConfidence} onChange={e=>p.setThermalConfidence(e.target.checked)} /></label>
        </>}
        <p className="text-[10px] leading-snug text-slate-400" data-testid="thermal-info">{p.thermalInfo}</p>
      </div>}
      </>}
      {show("radar") && <>
      <div className={SECTION}>Osservazioni radar</div>
      <Toggle testid="layer-toggle-radar-vmi" on={p.anim === "radar-VMI"} onClick={() => { toggleAnim("radar-VMI"); p.setAccumulation(null); p.onProductSelected?.(); }}
        icon={<Radar className="size-4" />} title="Radar DPC · VMI" sub="Massima riflettività verticale (dBZ)" />
      <Toggle testid="layer-toggle-radar-opera" on={p.anim === "radar-OPERA"} onClick={() => { toggleAnim("radar-OPERA"); p.setAccumulation(null); p.onProductSelected?.(); }}
        icon={<Radar className="size-4" />} title="Radar Europa · OPERA" sub="EUMETNET NIMBUS rain rate (mm/h) · passo 15 min" />
      <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-2.5" data-testid="dpc-accumulation-control">
        <div className="mb-1.5 flex items-center justify-between gap-2"><span className="text-[13px] font-medium text-slate-200">Cumulate Radar-DPC</span><span className="text-[10px] text-slate-500">mm</span></div>
        <div className="grid grid-cols-5 gap-1">
          {[['SRT1','1 h'],['CUM3','3 h'],['CUM6','6 h'],['CUM12','12 h'],['CUM24','24 h']].map(([code, label]) => (
            <button key={code} type="button" data-testid={`dpc-accumulation-${code.toLowerCase()}`} aria-pressed={p.accumulation === code}
              onClick={() => { const next = p.accumulation === code ? null : code; p.setAccumulation(next); if (next) p.setAnim("none"); p.onProductSelected?.(); }}
              className={cn("min-h-11 rounded-md border px-1 py-1.5 text-[10px] font-semibold transition-colors", p.accumulation === code ? "border-sky-500 bg-sky-600 text-white" : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500")}>{label}</button>
          ))}
        </div>
        <p className="mt-1.5 text-[10px] leading-snug text-slate-400">{p.accumulationStatus || "Seleziona la fascia di accumulo osservata."}</p>
      </div>
      </>}

      {show("satellite") && <>
      <div className={SECTION}>Satelliti EUMETSAT</div>
      <button type="button" data-testid="satellite-layer-off" onClick={() => { p.setAnim("none"); p.onProductSelected?.(); }} className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 text-left text-xs text-slate-300">Disattiva layer satellitare</button>
      <div className="grid grid-cols-1 gap-1.5">
        {SAT_OPTIONS.map((s) => (
          <div key={s.key}>
          <Toggle testid={`layer-toggle-sat-${s.key}`} on={p.anim.startsWith("sat-") && p.satellites.includes(s.key)} onClick={() => { if (p.category === "satellite" && p.selectSatellite) p.selectSatellite(s.key); else p.toggleSatellite(s.key); p.onProductSelected?.(); }}
            icon={<Satellite className="size-4" />} title={s.title} sub={s.sub} />
          {p.anim.startsWith("sat-") && p.satellites.includes(s.key) && <label className="flex items-center gap-2 px-2 py-1 text-[10px] text-slate-300">Opacità {Math.round((p.satelliteOpacity[s.key] ?? 1)*100)}%<input aria-label={`Opacità ${s.title}`} type="range" min="0" max="1" step="0.05" value={p.satelliteOpacity[s.key] ?? 1} onChange={(e) => p.setSatelliteOpacity(s.key, Number(e.target.value))} /></label>}
          </div>
        ))}
      </div>
      </>}

      {show("models") && <>
      <div className={SECTION}>Modello numerico</div>
      <Toggle testid="layer-toggle-arome" on={p.anim === "arome"} onClick={() => { toggleAnim("arome"); p.onProductSelected?.(); }}
        icon={<CloudSun className="size-4" />} title="AROME-France HD"
        sub="Météo-France · griglia 0,01°" />
      {p.anim === "arome" && (
        <div className="space-y-2.5 rounded-xl border border-sky-900/70 bg-gradient-to-b from-slate-900/95 to-slate-950/90 p-2.5" data-testid="arome-controls">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-300"><span className="size-1.5 rounded-full bg-sky-400" />AROME HD <span className="text-slate-600">·</span> 0,01°</div>
              <div className="mt-1 whitespace-normal break-words text-[11px] text-slate-400">{p.arome ? `Inizializzazione ${p.arome.run_time.slice(11, 16)} UTC · ${new Date(p.arome.run_time).toLocaleDateString("it-IT", { timeZone: "UTC", day: "2-digit", month: "short" })}` : "Catalogo in caricamento"}</div>
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500">Parametro · {aromeOptions.length} prodotti</div>
            <div ref={options} data-testid="arome-parameter-list" aria-label="Parametri AROME HD" className="thin-scroll max-h-[42dvh] space-y-1 overflow-y-auto overscroll-contain pr-1">
              {groupedAromeOptions.map((group) => <details key={group.key} data-testid={`arome-parameter-group-${group.key}`} open={group.key === selectedAromeGroup} className="rounded-lg border border-slate-800 bg-slate-950/35">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-2.5 text-xs font-medium text-slate-200 [&::-webkit-details-marker]:hidden">
                  <span>{group.label}</span><span className="shrink-0 text-[10px] text-slate-500">{group.options.length}</span>
                </summary>
                <div role="listbox" aria-label={group.label} className="space-y-1 px-1.5 pb-1.5">
                  {group.options.map((x) => <button key={x.key} type="button" role="option" aria-selected={p.aromeParam === x.key}
                    data-testid={`arome-param-option-${x.key}`} onClick={() => { p.setAromeParam(x.key); p.onProductSelected?.(); }}
                    className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors", p.aromeParam === x.key ? "border-sky-500 bg-sky-500/15 text-sky-100" : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600 hover:bg-slate-800/70")}>
                    <span className="min-w-0 whitespace-normal break-words">{x.label}</span><span className="shrink-0 text-[10px] text-slate-400">{x.unit}</span>
                  </button>)}
                </div>
              </details>)}
            </div>
          </div>
          {(() => {
            const manifestKey = p.aromeParam === AROME_PRECIP_KEY ? "rain_1h" : p.aromeParam;
            const selected = p.arome?.parameters.find((item) => item.key === manifestKey);
            const attribution = selected?.palette_status === "lamma-verified" ? "Palette LaMMA verificata"
              : selected?.palette_status === "lamma-adapted" ? "Scala adattata da LaMMA"
                : selected?.palette_status === "derived-diagnostic" ? "Diagnostica derivata · palette SM"
                  : selected?.mode === "rgb-composite" ? "Composita RGB · non equivalente LaMMA"
                    : "Palette SM · equivalente LaMMA non verificata";
            return <div className="flex items-center justify-between gap-2 text-[9px] text-slate-500"><span>{attribution}</span><span>Dati Météo-France · unità fisiche</span></div>;
          })()}
          {AROME_NOTES[p.aromeParam] && <p className="text-[10px] leading-snug text-amber-200/80" data-testid="arome-param-note">{AROME_NOTES[p.aromeParam]}</p>}
          {p.arome && !p.arome.complete && <p className="text-[10px] text-amber-200">Nuova corsa in aggiornamento: {p.arome.frames.length}/{p.arome.horizon_hours} scadenze pubblicate.</p>}
          <Toggle testid="layer-toggle-wind-flow" on={p.wind && !p.is3d} disabled={p.is3d} onClick={() => p.setWind(!p.wind)}
            icon={<Wind className="size-4" />} title="Linee di flusso vento 10 m"
            sub={p.is3d ? "Disponibili solo in 2D" : "Colore e velocità seguono le raffiche previste"} />
          {p.wind && p.windWarning && <p className="text-[10px] text-amber-200/90" data-testid="wind-flow-warning">{p.windWarning}</p>}
        </div>
      )}

      <div className={SECTION}>Mare · boe osservate</div>
      <Toggle testid="layer-toggle-ispra-mareografico" on={p.showIspraBuoys} onClick={() => p.setShowIspraBuoys(!p.showIspraBuoys)}
        icon={<Waves className="size-4" />} title="ISPRA · Rete Mareografica" sub="Livello mare, temperatura acqua e parametri meteo" />
      <Toggle testid="layer-toggle-ispra-ron" on={p.showRonBuoys} onClick={() => p.setShowRonBuoys(!p.showRonBuoys)}
        icon={<Waves className="size-4" />} title="ISPRA · RON" sub="Boe ondametriche · onde, correnti e dati meteo" />
      {(p.showIspraBuoys || p.showRonBuoys) && <p className="px-1 text-[10px] leading-snug text-slate-400">Attiva le reti che vuoi vedere e clicca una boa per aprire rilievi e previsione marina.</p>}

      <div className={SECTION}>Previsioni marine</div>
      <Toggle testid="layer-toggle-marine" on={p.anim === "marine"} onClick={() => toggleAnim("marine")}
        icon={<Waves className="size-4" />} title="WW3 MEDITA · SHYFEM" sub="Onde e livello del mare · Mediterraneo" />
      {p.anim === "marine" && p.marineControls}

      {(p.anim !== "none" || p.accumulation) && (
        <label className="block pt-1">
          <span className="flex justify-between text-[11px] text-slate-400">{p.anim.startsWith("radar-") ? "Opacità radar · 2D e 3D" : "Opacità layer"} <span className="font-num">{Math.round(op * 100)}%</span></span>
          <input data-testid="layer-opacity-slider" aria-label={p.anim.startsWith("radar-") ? "Opacità radar 2D e 3D" : "Opacità layer"} type="range" min={0} max={1} step={0.05} value={op}
            onPointerDown={() => { dragging.current = true; }}
            onChange={(e) => { setOp(Number(e.target.value)); if (!dragging.current) p.setOpacity(Number(e.target.value)); }}
            onPointerUp={() => { dragging.current = false; p.setOpacity(op); }}
            className="meteo-range" />
        </label>
      )}

      <div className={SECTION}>Vento in tempo reale</div>
      <Toggle testid="layer-toggle-live-wind" on={p.liveWind && !p.is3d} disabled={p.is3d} onClick={() => p.setLiveWind(!p.liveWind)}
        icon={<Wind className="size-4" />} title="Flusso vento attuale 10 m"
        sub={p.is3d ? "Disponibile solo in 2D" : p.liveWindSub} />
      {p.liveWind && !p.is3d && (
        <p data-testid="live-wind-note" className="px-1 text-[10px] leading-snug text-slate-400">
          Campo previsto del vento a 10 m via Open-Meteo: Mediterraneo con griglia campionata a 1° (best match) e Sardegna con campionamento a 0,125° del modello ICON-2I (risoluzione nativa ~2 km, nuove corse ogni 12 ore). Non sono misure anemometriche. L'animazione delle linee è illustrativa.
        </p>
      )}
      {p.liveWind && !p.is3d && (
        <Toggle testid="layer-toggle-station-arrows" on={p.stationArrows} onClick={() => p.setStationArrows(!p.stationArrows)}
          icon={<Navigation className="size-4" />} title="Frecce vento stazioni"
          sub={`Misurato · ${p.arrowCount} stazioni con direzione · tocca per confronto`} />
      )}
      </>}

      {show("more") && <>
      <div className={SECTION}>Webcam</div>
      <Toggle testid="layer-toggle-webcams" on={p.webcams} onClick={() => p.setWebcams(!p.webcams)}
        icon={<Camera className="size-4" />} title="Webcam"
        sub={`${p.webcamCount} località · Panoramicams`} />
      {p.webcams && <p className="px-1 text-[11px] leading-snug text-slate-400">Foto di copertina Panoramicams, non ultimo frame. Tocca la foto per aprire il live.</p>}

      <div className={SECTION}>Idrologia e monitoraggio</div>
      <Toggle testid="layer-toggle-hydrometers" on={p.hydrometers} onClick={() => p.setHydrometers(!p.hydrometers)}
        icon={<Waves className="size-4" />} title="Idrometri ARPAS" sub={p.hydroStatus} />
      {p.hydrometers && <p data-testid="hydro-note" className="px-1 text-[10px] leading-snug text-slate-400">
        Livelli della rete fiduciaria ARPAS, riferiti allo zero idrometrico di ciascuna sezione.
        Le soglie S1–S3 non sono livelli di allerta territoriale.
      </p>}

      <div className={SECTION}>Fulmini e sovrapposizioni</div>
      <Toggle testid="layer-toggle-lightning" on={p.lightning} onClick={() => p.setLightning(!p.lightning)} icon={<Zap className="size-4" />}
        title="Fulmini in tempo reale"
        sub={p.lightning && p.lightningStatus === "live" ? `LIVE · ${p.strokeCount} scariche negli ultimi 60 min` : LSTATUS[p.lightning ? p.lightningStatus : "off"]} />
      <Toggle testid="layer-toggle-boundaries" on={p.boundaries} onClick={() => p.setBoundaries(!p.boundaries)} icon={<MapIcon className="size-4" />}
        title="Confini amministrativi" sub="Regioni italiane e Corsica" />
      <Toggle testid="layer-toggle-municipalities" on={p.municipalities} onClick={() => p.setMunicipalities(!p.municipalities)} icon={<Grid2x2 className="size-4" />}
        title="Confini comunali" sub="377 comuni sardi · visibili da zoom 9" />
      <Toggle testid="layer-toggle-territories" on={p.territories} onClick={() => p.setTerritories(!p.territories)} icon={<MapIcon className="size-4 text-amber-400" />}
        title="Territori di competenza" sub="Nuoro, Monserrato, Capoterra e Unione del Sulcis" />
      {p.territories && <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-slate-950/40 p-2.5" data-testid="territory-groups">
        {TERRITORY_GROUPS.map(group => <label key={group.id} className="flex items-center gap-2 text-xs text-slate-200">
          <input type="checkbox" className="accent-amber-400" data-testid={`territory-${group.id}`} checked={p.territoryGroups.includes(group.id)} onChange={() => p.toggleTerritoryGroup(group.id)} />
          <span>{group.label}{group.id === "sulcis" ? " · 12 comuni" : ""}</span>
        </label>)}
      </div>}
      <Toggle testid="layer-toggle-subregions" on={p.subregions} onClick={() => p.setSubregions(!p.subregions)} icon={<Landmark className="size-4" />}
        title="Subregioni storiche" sub="Limiti storico-geografici indicativi" />
      {p.subregions && (
        <p data-testid="subregions-note" className="px-1 text-[10px] leading-snug text-slate-400">
          Confini storico-geografici indicativi, distinti dai limiti amministrativi.{" "}
          <a data-testid="subregions-credit-link" href={SUBREGIONS_CREDIT.url} target="_blank" rel="noopener noreferrer" className="text-sky-400 underline">
            Realizzato da {SUBREGIONS_CREDIT.text} sulla piattaforma GeoNue
          </a>
        </p>
      )}
      <Toggle testid="layer-toggle-alerts" on={p.alerts} onClick={() => p.setAlerts(!p.alerts)} icon={<ShieldAlert className="size-4" />}
        title="Aree allerta MeteoAlarm" sub="Poligoni avvisi ufficiali Sardegna" />
      </>}
    </div>
  );
}

