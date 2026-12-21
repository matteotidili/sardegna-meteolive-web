import { useMemo, useState, type ReactNode } from "react";
import { ArrowUpRight, Bookmark, CloudRain, CloudSun, LocateFixed, Map as MapIcon, Search, Star, Thermometer, Wind, X } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { SearchPlace } from "@/lib/localitySearch";
import type { Basemap } from "@/components/MapView";
import { calendarRainPeriod, cedocMeasurementFor, fmtTime, fmtValue, freshnessFor, FRESHNESS_LABEL, isCalendarRain, valueOf, type ParamDef } from "@/lib/meteo";

type Panel = "map" | "localities" | "favorites" | "products" | "accessibility" | null;

interface ChromeProps {
  results: SearchPlace[];
  favorites: SearchPlace[];
  favoriteSummaries: Record<string, { current: string; min: string; max: string; time: string; source: string } | null>;
  primaryFavoriteId: string | null;
  onSetPrimary: (place: SearchPlace) => void;
  onSearch: (query: string) => void;
  onPick: (place: SearchPlace) => void;
  onNearMe: () => void;
  onToggleFavorite: (place: SearchPlace) => void;
  onAdvanced: () => void;
  basemap: Basemap;
  basemapOptions: Array<{ id: Basemap; label: string }>;
  onBasemapChange: (basemap: Basemap) => void;
  renderProductControls?: (category: Exclude<"stations" | "maps" | "radar" | "satellite" | "models", "stations">, onProductSelected: () => void) => ReactNode;
  renderStationParameters?: (onSelected: () => void) => ReactNode;
  onPreferences: (name: "text" | "contrast" | "markers" | "reduceMotion", value: string | boolean) => void;
  preferences: { text: string; contrast: boolean; markers: boolean; reduceMotion: boolean };
  onResetMap: () => void;
  children?: ReactNode;
}

export interface AccessibilityPreferences {
  text: string;
  contrast: boolean;
  markers: boolean;
  reduceMotion: boolean;
}

export function AccessibilitySettings({ preferences, onChange }: { preferences: AccessibilityPreferences; onChange: ChromeProps["onPreferences"] }) {
  return <section aria-label="Impostazioni di accessibilità" className="space-y-4">
    <label className="block"><span className="mb-2 block text-base font-semibold">Dimensione dei caratteri</span><select data-testid="simple-text-size" value={preferences.text} onChange={(event) => onChange("text", event.target.value)} className="min-h-12 w-full rounded-xl border border-slate-600 bg-slate-900 px-3 text-base"><option value="standard">Standard</option><option value="large">Grande</option><option value="xlarge">Molto grande</option></select></label>
    {([["contrast", "Contrasto elevato", preferences.contrast], ["markers", "Ingrandisci i valori sulla mappa", preferences.markers], ["reduceMotion", "Riduci le animazioni", preferences.reduceMotion]] as const).map(([key, label, value]) => <label key={key} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 px-3"><span className="text-base">{label}</span><input aria-label={label} data-testid={`simple-pref-${key}`} type="checkbox" checked={value} onChange={(event) => onChange(key, event.target.checked)} className="size-6 accent-sky-500" /></label>)}
  </section>;
}

const NAV: Array<{ key: Exclude<Panel, null>; label: string; icon: typeof MapIcon }> = [
  { key: "map", label: "Mappa", icon: MapIcon },
  { key: "localities", label: "Località", icon: Search },
  { key: "favorites", label: "Preferiti", icon: Star },
  { key: "products", label: "Prodotti", icon: CloudSun },
];

export function SimpleExperience({ results, favorites, favoriteSummaries, primaryFavoriteId, onSetPrimary, onSearch, onPick, onNearMe, onToggleFavorite, onAdvanced, basemap, basemapOptions, onBasemapChange, renderProductControls, renderStationParameters, onPreferences, preferences, onResetMap, children }: ChromeProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [query, setQuery] = useState("");
  const [productCategory, setProductCategory] = useState<"stations" | "maps" | "radar" | "satellite" | "models" | null>(null);
  const title = panel === "map" ? "Base cartografica" : panel === "localities" ? "Cerca una località" : panel === "favorites" ? "Le mie località" : panel === "products" ? productCategory ? ({stations:"Temperature e stazioni",maps:"Mappe interpolate",radar:"Pioggia e radar",satellite:"Satellite",models:"Previsioni"}[productCategory]) : "Prodotti meteo" : panel === "accessibility" ? "Accessibilità" : "";
  const togglePanel = (next: Exclude<Panel, null>) => setPanel((current) => current === next ? null : next);
  const choose = (place: SearchPlace) => { onPick(place); setPanel(null); setQuery(""); onSearch(""); };

  return <div data-testid="simple-mode" className={cn("simple-mode pointer-events-none fixed inset-0 z-10", preferences.contrast && "simple-high-contrast", preferences.reduceMotion && "simple-reduced-motion", `simple-text-${preferences.text}`, preferences.markers && "simple-large-markers")}>
    <header className="simple-header pointer-events-auto fixed inset-x-2 top-[calc(env(safe-area-inset-top)+.5rem)] z-30 mx-auto flex max-w-3xl flex-col gap-2 rounded-2xl border border-slate-700 bg-slate-950/95 p-3 text-white shadow-2xl md:inset-x-5 md:top-4">
      <div className="flex items-center gap-2">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-600 font-bold">SM</div>
        <div className="min-w-0 flex-1 leading-tight"><div className="font-semibold">Sardegna MeteoLive</div><div className="text-xs text-slate-300">Meteo vicino a te</div></div>
        <button type="button" data-testid="simple-accessibility-open" aria-label="Impostazioni di accessibilità" onClick={() => setPanel("accessibility")} className="min-h-11 shrink-0 rounded-xl border border-slate-600 bg-slate-900 px-3 text-sm font-semibold hover:bg-slate-800">Accessibilità</button>
        <button type="button" data-testid="simple-advanced-toggle" onClick={onAdvanced} className="min-h-11 shrink-0 rounded-xl bg-sky-700 px-3 text-sm font-semibold hover:bg-sky-600">Modalità avanzata</button>
      </div>
      <div className="flex gap-2">
        <button type="button" aria-label="Cerca il tuo paese o una località" onClick={() => setPanel("localities")} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-600 bg-slate-900 px-3 text-left text-sm text-slate-100"><Search className="size-5 shrink-0 text-slate-300" /><span className="truncate">Cerca il tuo paese o una località</span></button>
        <button type="button" data-testid="simple-near-me" onClick={onNearMe} className="flex min-h-12 shrink-0 items-center gap-2 rounded-xl border border-slate-600 bg-slate-900 px-3 text-sm font-medium hover:bg-slate-800"><LocateFixed className="size-5" /><span className="hidden xs:inline">Vicino a me</span></button>
      </div>
    </header>

    <div className="pointer-events-none fixed right-2 top-[calc(env(safe-area-inset-top)+9.3rem)] z-20 md:right-5 md:top-40">
      <button type="button" data-testid="simple-map-reset" aria-label="Mostra tutta la Sardegna" onClick={onResetMap} className="pointer-events-auto grid size-12 place-items-center rounded-xl border border-slate-600 bg-slate-950/95 text-white shadow-xl"><MapIcon className="size-5" /><span className="sr-only">Mostra tutta la Sardegna</span></button>
    </div>

    {children}

    <nav aria-label="Navigazione semplice" data-testid="simple-bottom-nav" className="pointer-events-auto fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-700 bg-slate-950/98 px-2 pt-1 pb-[calc(env(safe-area-inset-bottom)+.25rem)] text-white shadow-[0_-8px_24px_rgba(0,0,0,.32)]">
      {NAV.map(({ key, label, icon: Icon }) => <button key={key} type="button" data-testid={`simple-nav-${key}`} aria-pressed={panel === key} onClick={() => togglePanel(key)} className={cn("flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-slate-300 hover:bg-slate-800", panel === key && "text-sky-200")}><Icon className="size-5" /><span className="text-xs font-medium">{label}</span></button>)}
    </nav>

    <Sheet open={panel !== null} onOpenChange={(open) => { if (!open) { setPanel(null); onSearch(""); } }}>
      <SheetContent side="bottom" data-testid="simple-bottom-sheet" data-panel={panel ?? ""} showCloseButton={false} className="simple-sheet max-h-[84dvh] gap-0 overflow-hidden rounded-t-2xl border-slate-700 bg-slate-950 p-0 pb-[env(safe-area-inset-bottom)] text-white">
        <div className="mx-auto mt-2 h-1 w-12 rounded-full bg-slate-500" />
        <SheetHeader className="flex-row items-center justify-between border-b border-slate-800 px-4 py-3"><SheetTitle className="text-lg text-white">{title}</SheetTitle><button type="button" aria-label="Chiudi pannello" onClick={() => {setPanel(null);onSearch("");}} className="grid size-11 place-items-center rounded-xl border border-slate-700"><X className="size-5" /></button></SheetHeader>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {panel === "map" && <section aria-label="Basi cartografiche">
            <p className="mb-3 text-sm text-slate-300">Seleziona la mappa di fondo.</p>
            <div className="space-y-2">{basemapOptions.map(({ id, label }) => <button key={id} type="button" data-testid={`simple-basemap-${id}`} aria-pressed={basemap === id} onClick={() => { onBasemapChange(id); setPanel(null); setProductCategory(null); }} className={cn("flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 text-left text-base font-medium transition-colors", basemap === id ? "border-sky-500 bg-sky-950/60 text-white" : "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500")}><span>{label}</span>{basemap === id && <span className="shrink-0 text-xs font-semibold text-sky-200">Selezionata</span>}</button>)}</div>
          </section>}
          {panel === "localities" && <section aria-label="Ricerca comune o località">
            <label htmlFor="simple-locality-search" className="mb-2 block text-sm font-medium">Cerca il tuo paese o una località</label>
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-slate-400" /><input id="simple-locality-search" data-testid="simple-locality-search" autoFocus value={query} onChange={(event) => { setQuery(event.target.value); onSearch(event.target.value); }} placeholder="Es. Bitti, Nuoro, Chia…" className="min-h-14 w-full rounded-xl border border-slate-500 bg-slate-900 pl-11 pr-3 text-lg text-white placeholder:text-slate-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>
            {query.trim().length < 2 ? <p className="mt-3 text-sm text-slate-300">Puoi cercare un comune o una centralina. La ricerca funziona anche senza una stazione nel comune.</p> : results.length ? <ul className="mt-3 divide-y divide-slate-800">{results.map((place) => <li key={place.id}><button type="button" data-testid={`simple-search-result-${place.id}`} onClick={() => choose(place)} className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-slate-800"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-800"><MapIcon className="size-5" /></span><span className="min-w-0 flex-1"><span className="block truncate text-base font-semibold">{place.name}</span><span className="block text-sm text-slate-300">{place.subtitle}</span></span><ArrowUpRight className="size-5 shrink-0 text-slate-400" /></button></li>)}</ul> : <p role="status" className="mt-4 rounded-xl bg-slate-900 p-4 text-sm">Nessun risultato. Prova con il nome del comune o di una località.</p>}
          </section>}
          {panel === "favorites" && <section aria-label="Località preferite">{favorites.length ? <ul className="divide-y divide-slate-800">{favorites.map((place) => { const summary = favoriteSummaries[place.id]; return <li key={place.id} className="flex items-center gap-2"><button type="button" data-testid={`simple-favorite-${place.id}`} onClick={() => choose(place)} className="min-h-16 min-w-0 flex-1 rounded-lg px-2 py-2 text-left hover:bg-slate-800"><span className="block truncate text-base font-semibold">{place.name}</span><span className="block text-sm text-slate-300">{place.subtitle}</span><span className="mt-1 block font-num text-sm font-semibold text-slate-100">{summary ? `${summary.current} · min ${summary.min} · max ${summary.max}` : "Osservazione non disponibile"}</span><span className="block text-xs text-slate-300">{summary?.source ?? "Nessuna centralina vicina disponibile"}</span><span className="block text-xs text-slate-400">{summary?.time ?? "Nessun dato aggiornato"}</span></button><div className="flex shrink-0 flex-col gap-1"><button type="button" aria-label={primaryFavoriteId === place.id ? `${place.name} è la località principale` : `Imposta ${place.name} come località principale`} aria-pressed={primaryFavoriteId === place.id} onClick={() => onSetPrimary(place)} className="grid size-11 place-items-center rounded-xl text-amber-300"><Star className={cn("size-5", primaryFavoriteId === place.id && "fill-current")} /></button><button type="button" aria-label={`Rimuovi ${place.name} dai preferiti`} onClick={() => onToggleFavorite(place)} className="grid size-11 place-items-center rounded-xl text-slate-300"><X className="size-5" /></button></div></li>;})}</ul> : <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-200">Non hai ancora salvato una località. Cerca il tuo comune e premi “Salva nei preferiti”.</div>}</section>}
          {panel === "products" && !productCategory && <section aria-label="Categorie dei prodotti meteorologici" className="grid grid-cols-2 gap-3">
            {[
              ["stations", "Temperature", Thermometer, "Osservazioni delle centraline"],
              ["maps", "Mappe interpolate", MapIcon, "Stime termiche sulla Sardegna"],
              ["radar", "Pioggia e radar", CloudRain, "Pioggia osservata"],
              ["satellite", "Satellite", CloudSun, "Immagini e temporali"],
              ["models", "Previsioni", Wind, "Modello meteorologico"],
            ].map(([key, label, Icon, description]) => <button key={String(key)} type="button" data-testid={`simple-product-${key}`} onClick={() => setProductCategory(key as "stations" | "maps" | "radar" | "satellite" | "models")} className="flex min-h-24 flex-col items-start justify-center gap-1 rounded-2xl border border-slate-700 bg-slate-900 p-3 text-left hover:border-sky-500"><Icon className="size-6 text-sky-300" /><span className="text-base font-semibold">{String(label)}</span><span className="text-xs text-slate-300">{String(description)}</span></button>)}
          </section>}
          {panel === "products" && productCategory && <><button type="button" onClick={() => setProductCategory(null)} className="mb-3 min-h-11 rounded-lg px-2 text-sm font-semibold text-sky-200">← Tutti i prodotti</button>{productCategory === "stations" ? renderStationParameters?.(() => { setPanel(null); setProductCategory(null); }) : renderProductControls?.(productCategory, () => { setPanel(null); setProductCategory(null); })}</>}
          {panel === "products" && !productCategory && <p className="mt-4 text-sm text-slate-300">Scegli una categoria per vedere le opzioni e attivare il prodotto sulla mappa.</p>}
          {panel === "accessibility" && <AccessibilitySettings preferences={preferences} onChange={onPreferences} />}
        </div>
      </SheetContent>
    </Sheet>
  </div>;
}

interface WeatherCardProps {
  place: SearchPlace | null;
  station: import("@/lib/types").Station | null;
  distanceKm: number | null;
  timeLabel: string;
  param: ParamDef;
  favorite: boolean;
  onFavorite: () => void;
  onClose: () => void;
  nearby: Array<{ station: import("@/lib/types").Station; distance: number }>;
  onPickStation: (station: import("@/lib/types").Station) => void;
}

export function SimpleWeatherCard({ place, station, param, distanceKm, timeLabel, favorite, onFavorite, onClose, nearby, onPickStation }: WeatherCardProps) {
  const [expanded, setExpanded] = useState(false);
  const age = station?.age_min;
  const stale = station?.freshness !== "fresh";
  const ageText = age == null ? "" : age < 60 ? `${Math.max(1, Math.round(age))} min fa` : `${Math.max(1, Math.round(age / 60))} h fa`;
  const status = !station?.last ? "Orario dell’osservazione non disponibile"
    : stale ? `Ultima osservazione disponibile: ${timeLabel}${ageText ? ` · ${ageText}` : ""}`
      : `Osservazione delle ${timeLabel}`;
  const values = useMemo(() => station ? [
    [`Minima oggi${station.tmin_provisional ? station.extrema_source?.includes("network_sampled_10min") ? " · campionata" : " · provvisoria" : ""}`, station.is_today ? station.tmin : null, "°C"],
    [`Massima oggi${station.tmax_provisional ? station.extrema_source?.includes("network_sampled_10min") ? " · campionata" : " · provvisoria" : ""}`, station.is_today ? station.tmax : null, "°C"],
    ["Pioggia oggi", station.is_today ? station.rain_today : null, "mm"],
  ] as const : [], [station]);
  return <section data-testid="simple-weather-card" className="pointer-events-auto mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-600 bg-slate-950/97 text-white shadow-2xl">
    <div className="flex items-start gap-2 border-b border-slate-800 p-3"><div className="min-w-0 flex-1"><h2 data-testid="simple-place-name" className="truncate text-lg font-bold">{place?.name ?? "Scegli una località"}</h2><p className="text-sm text-slate-300">{station ? `Osservazione: ${station.name}` : "Dati meteorologici osservati"}{station && distanceKm != null && place?.kind === "comune" ? ` · ${distanceKm.toLocaleString("it-IT", { maximumFractionDigits: 1 })} km` : ""}</p></div>
      {place && <button type="button" data-testid="simple-save-favorite" aria-label={favorite ? "Rimuovi dai preferiti" : "Salva nei preferiti"} onClick={onFavorite} className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-600 text-amber-300"><Bookmark className={cn("size-5", favorite && "fill-current")} /></button>}
      <button type="button" aria-label="Chiudi scheda località" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-300"><X className="size-5" /></button>
    </div>
    {station ? <>
      {isCalendarRain(param) ? <div className="space-y-2 px-4 py-3" data-testid="simple-cedoc-calendar-card">
        <div className="flex items-baseline justify-between gap-3"><span className="font-semibold">{param.label} · CEDOC</span>
          <strong className="font-num text-2xl">{valueOf(station, param) == null ? "n.d." : `${fmtValue(valueOf(station, param)!, param)} mm`}</strong></div>
        <p className="text-xs text-slate-300">Giorni di calendario, incluso il giorno in corso al rilevamento.</p>
        {calendarRainPeriod(station, param) && <p className="text-xs text-slate-300">{calendarRainPeriod(station, param)}</p>}
        {cedocMeasurementFor(station, param) && <p className="text-xs text-slate-400">{FRESHNESS_LABEL[freshnessFor(station, param)]} · acquisito {fmtTime(cedocMeasurementFor(station, param)?.fetched_at)}</p>}
      </div> : <>
      <div className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3"><div><div className="text-sm font-semibold text-slate-200">Temperatura attuale</div><div className="mt-1 text-sm text-slate-300">{status}</div>{station.elev != null && <div className="mt-1 text-xs text-slate-400">Quota centralina {Math.round(station.elev)} m</div>}</div><div data-testid="simple-current-temperature" className="font-num text-5xl font-bold leading-none tracking-tight">{station.temp == null ? "—" : station.temp.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}<span className="ml-1 text-2xl">°C</span></div></div>
      <div className="grid grid-cols-3 divide-x divide-slate-700 border-t border-slate-800">{values.map(([label, value, unit]) => <div key={label} className="px-2 py-3 text-center"><div className="text-xs text-slate-300">{label}</div><div className="mt-1 font-num text-xl font-bold">{value == null ? "n.d." : `${value.toLocaleString("it-IT", { minimumFractionDigits: unit === "°C" ? 1 : 0, maximumFractionDigits: 1 })} ${unit}`}</div></div>)}</div>
      {station.extrema_source?.includes("network_sampled_10min") && <p className="border-t border-slate-800 px-3 py-2 text-xs text-slate-300">Estremi campionati dalle letture della rete (circa ogni 10 minuti); eventuali picchi tra due rilevazioni possono non essere intercettati.</p>}
      </>}
      <div className="border-t border-slate-800 px-3 py-2"><button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="min-h-11 w-full rounded-lg text-left text-sm font-semibold text-sky-200">{expanded ? "Nascondi dettagli" : "Mostra tutti i dati"}</button>{expanded && <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pb-3 text-sm">{[["Umidità", station.rh, "%"], ["Vento", station.wind_kmh, "km/h"], ["Raffica", station.gust_kmh, "km/h"], ["Pressione", station.pressure_hpa, "hPa"]].map(([label, value, unit]) => <div key={String(label)} className="flex justify-between gap-2"><dt className="text-slate-300">{label}</dt><dd className="font-num font-semibold">{value == null ? "n.d." : `${Number(value).toLocaleString("it-IT", { maximumFractionDigits: 1 })} ${String(unit)}`}</dd></div>)}<p className="col-span-2 text-xs text-slate-400">Rete: {station.network}. I valori appartengono alla centralina indicata e non sono attribuiti automaticamente all’intero comune.</p></dl>}</div>
    </> : <div className="p-4"><p className="text-base font-semibold">Non sono disponibili osservazioni dirette sufficientemente vicine.</p><p className="mt-1 text-sm text-slate-300">Puoi consultare i dati delle centraline vicine, senza attribuirli a questa località.</p>{nearby.length > 0 && <ul className="mt-3 divide-y divide-slate-800">{nearby.map(({station: candidate,distance}) => <li key={candidate.id}><button type="button" onClick={() => onPickStation(candidate)} className="flex min-h-14 w-full items-center justify-between gap-3 text-left"><span className="min-w-0"><span className="block truncate font-semibold">{candidate.name}</span><span className="block text-xs text-slate-300">{distance.toLocaleString("it-IT",{maximumFractionDigits:1})} km · quota {candidate.elev == null ? "n.d." : `${Math.round(candidate.elev)} m`} · {candidate.last ? new Date(candidate.last).toLocaleTimeString("it-IT",{hour:"2-digit",minute:"2-digit"}) : "orario n.d."}</span></span><span className="font-num text-lg font-bold">{candidate.temp == null ? "n.d." : `${candidate.temp.toLocaleString("it-IT",{minimumFractionDigits:1,maximumFractionDigits:1})}°C`}</span></button></li>)}</ul>}</div>}
  </section>;
}
