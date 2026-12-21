import type { AromeParameter, RGB } from "@/lib/types";
import { PHASE_LABELS, isMultiDayRain, rainGradientFor, TEMP_GRADIENT, type ParamDef } from "@/lib/meteo";
import { DPC_LEGEND } from "@/lib/dpcRadar";
import { LIVE_WIND_STOPS } from "@/lib/liveWind";

export function StationLegend({ param, showHistoricDay }: { param: ParamDef; showHistoricDay?: boolean }) {
  const rainStops = rainGradientFor(param);
  const rainMax = rainStops[rainStops.length - 1].value;
  const rainTicks = isMultiDayRain(param) ? [0, 5, 20, 100, rainMax] :
    param.key === "rain_rate" ? [0, 2, 10, 30, 60] : [0, 1, 5, 20, 100];
  const temperature = param.key === "temp" || param.key === "tmin" || param.key === "tmax";
  const low = TEMP_GRADIENT[0].value;
  const high = TEMP_GRADIENT[TEMP_GRADIENT.length - 1].value;
  const gradient = TEMP_GRADIENT.map(
    ({ value, color }) => `${color} ${(((value - low) / (high - low)) * 100).toFixed(2)}%`
  ).join(", ");

  return (
    <div data-testid="station-legend" className="pointer-events-auto rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-slate-200 shadow-xl backdrop-blur-xl">
      <div className="mb-1 flex items-center justify-between gap-3 text-[10px] uppercase tracking-[0.16em] text-slate-400">
        <span>{param.label}</span><span className="font-num normal-case">{param.unit}</span>
      </div>
      {temperature ? (
        <>
          <div data-testid="station-temperature-gradient" className="h-2.5 w-full rounded-md border border-white/10" style={{ background: `linear-gradient(90deg, ${gradient})` }} role="img" aria-label="Gradiente continuo delle temperature da -15 a 50 gradi Celsius; riferimenti fino a 45 gradi" />
          <div className="relative mt-1 h-3 w-full font-num text-[9px] tabular-nums text-slate-300">
            {[-15, -10, 0, 10, 20, 30, 40, 45].map((value, i) => <span key={value} className={`absolute whitespace-nowrap ${value === -10 || value === 30 ? "hidden sm:inline" : ""}`} style={{ left: `${((value - low) / (high - low)) * 100}%`, transform: i === 0 ? undefined : "translateX(-50%)" }}>{value}</span>)}
          </div>
        </>
      ) : param.rain ? (
        <>
          <div data-testid="station-rainfall-scale" role="img" aria-label={`Sfumatura continua ${param.label} in ${param.unit}`}
            className="h-2.5 w-full rounded-md border border-white/10"
            style={{ background: `linear-gradient(90deg, ${rainStops.map(({ value, color }) => `${color} ${Math.log1p(value) / Math.log1p(rainMax) * 100}%`).join(", ")})` }} />
          <div className="relative mt-1 h-3 font-num text-[9px] tabular-nums text-slate-300">
            {rainTicks.map((v, i, a) => <span key={v} className="absolute" style={{ left: `${Math.log1p(v) / Math.log1p(rainMax) * 100}%`, transform: i === 0 ? undefined : i === a.length-1 ? "translateX(-100%)" : "translateX(-50%)" }}>{v}{i === a.length-1 ? "+" : ""}</span>)}
          </div>
        </>
      ) : (
        <div className="flex gap-px overflow-hidden rounded">
          {param.ramp.map((stop) => (
            <div key={stop.label} className="min-w-9 flex-1 py-0.5 text-center font-num text-[9px] font-medium text-white" style={{ background: stop.color }}>{stop.label}</div>
          ))}
        </div>
      )}
      {isMultiDayRain(param) && <p className="mt-1 text-[10px] text-slate-300">CEDOC · ultime {param.key === "rain_3d" ? "72" : "96"} ore</p>}
      {showHistoricDay && <p className="mt-1 text-[9px] text-slate-300">* CEDOC · periodo precedente, data nella scheda</p>}
    </div>
  );
}

export function ThermalMapLegend({ title="Temperatura interpolata" }: { title?: string }) {
  const low=TEMP_GRADIENT[0].value,high=TEMP_GRADIENT[TEMP_GRADIENT.length-1].value;
  const gradient=TEMP_GRADIENT.map(({value,color})=>`${color} ${((value-low)/(high-low)*100).toFixed(2)}%`).join(", ");
  return <div data-testid="thermal-map-legend" className="pointer-events-auto rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-slate-100 shadow-xl backdrop-blur-xl">
    <div className="mb-1 flex items-center justify-between gap-3 text-[10px] uppercase tracking-[0.14em] text-slate-300"><span>{title}</span><span className="normal-case text-cyan-300">°C · stima</span></div>
    <div className="h-2.5 rounded-md border border-white/10" style={{background:`linear-gradient(90deg,${gradient})`}} role="img" aria-label="Palette termica condivisa con le centraline, da meno 15 a 50 gradi Celsius" />
    <div className="mt-1 flex justify-between font-num text-[9px] text-slate-300">{[-15,-5,0,10,20,30,40,45,50].map(v=><span key={v}>{v}</span>)}</div>
  </div>;
}

const rgb = (c: number[]) => `rgb(${c.join(",")})`;

export function AromeLegend({ meta, isPrecip, paletteVersion }: {
  meta: AromeParameter | undefined;
  isPrecip?: boolean;
  paletteVersion?: string;
}) {
  if (!meta) return null;
  const paletteOrigin = meta.palette_status === "lamma-verified"
    ? "LaMMA verificata"
    : meta.palette_status === "lamma-adapted"
      ? "Scala adattata da LaMMA"
      : meta.palette_status === "derived-diagnostic"
        ? "Diagnostica derivata · palette SM"
        : meta.mode === "rgb-composite"
          ? "Composita RGB · non equivalente LaMMA"
          : "Palette SM · non verificata LaMMA";
  const scaleNote = typeof meta.scale_metadata?.legend_note === "string" ? meta.scale_metadata.legend_note : undefined;
  if (meta.scale === "phase" && meta.phase_colors) {
    return (
      <div className="mt-2 rounded-xl border border-sky-900/70 bg-slate-950/90 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl" data-testid="arome-legend" data-parameter-key={meta.key} data-scale={meta.scale} data-palette-mode="categorical" data-palette-version={paletteVersion}>
        <div className="mb-2 flex items-center justify-between gap-3"><span className="text-[10px] font-semibold">{meta.label}</span><span className="rounded-full bg-sky-950 px-2 py-0.5 text-[9px] text-sky-200">AROME · SM</span></div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[10px] text-slate-300">
          {Object.entries(meta.phase_colors).map(([k, c]) => (
            <span key={k} className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: rgb(c) }} />{PHASE_LABELS[k] ?? k}</span>
          ))}
        </div>
        <div className="mt-2 text-[9px] text-slate-500">{paletteOrigin} · categorie di precipitazione</div>
      </div>
    );
  }
  if (meta.scale === "cloud_layers") {
    // Older complete-run manifests describe an RGB composite without
    // serializing its channel colors. The published renderer encoded low/mid/high
    // cloud cover directly as the red/green/blue channels, so this fallback
    // decodes that representation; newer manifests carry the colors explicitly.
    const channelColors = (meta.scale_metadata?.channel_colors as Record<string, RGB> | undefined) ?? {
      low: [255, 0, 0] as RGB,
      mid: [0, 255, 0] as RGB,
      high: [0, 0, 255] as RGB,
    };
    return <div className="mt-2 rounded-xl border border-sky-900/70 bg-slate-950/90 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl" data-testid="arome-legend" data-parameter-key={meta.key} data-scale="cloud_layers" data-palette-mode="rgb-composite" data-palette-version={paletteVersion}>
      <div className="mb-2 text-[10px] font-semibold">Nuvolosità multistrato · copertura percentuale</div>
      <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[10px] text-slate-300">{([["low", "Nubi basse"], ["mid", "Nubi medie"], ["high", "Nubi alte"]] as const).map(([key, label]) => <span key={label} className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: rgb(channelColors[key]) }} />{label}</span>)}</div>
      <p className="mt-2 text-[9px] text-slate-500">{paletteOrigin}. La composizione RGB non rappresenta la copertura totale.</p>
    </div>;
  }
  if (meta.mode === "discrete" && meta.classes?.length) {
    const classes = meta.classes;
    const boundaries = [classes[0][0], ...classes.map((item) => item[1])];
    const tickIndices = [0, 5, 10, 15, 20, 25, boundaries.length - 1].filter((i) => i < boundaries.length);
    const segmentCount = classes.length + 2;
    const min = boundaries[0], max = boundaries[boundaries.length - 1];
    return (
      <div className="mt-2 rounded-xl border border-sky-900/70 bg-slate-950/90 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl" data-testid="arome-legend" data-parameter-key={meta.key} data-scale={meta.scale} data-palette-mode="discrete" data-palette-version={paletteVersion}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-[10px] font-semibold">{meta.label}</span>
          <span className="shrink-0 rounded-full bg-sky-950 px-2 py-0.5 text-[9px] text-sky-200">{meta.unit} · {paletteOrigin}</span>
        </div>
        <div className="grid h-3 overflow-hidden rounded-full border border-white/10" role="img" aria-label={`Scala discreta ${meta.unit}: ${classes.length} classi da ${min} a ${max}`} style={{ gridTemplateColumns: `repeat(${segmentCount}, minmax(0, 1fr))` }}>
          <span style={{ background: rgb(meta.underflow_color ?? classes[0][2]) }} />
          {classes.map(([low, high, color]) => <span key={`${low}-${high}`} style={{ background: rgb(color) }} />)}
          <span style={{ background: rgb(meta.overflow_color ?? classes[classes.length - 1][2]) }} />
        </div>
        <div className="relative mt-1 h-3.5 w-full font-num text-[9px] tabular-nums text-slate-300">
          {tickIndices.map((i) => <span key={i} className="absolute whitespace-nowrap" style={{ left: `${((i + 1) / segmentCount) * 100}%`, transform: i === 0 ? undefined : i === boundaries.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }}>{String(boundaries[i]).replace(".", ",")}</span>)}
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2 text-[9px] text-slate-500">
          <span>{scaleNote ?? `${paletteOrigin} · ≤ ${min} / > ${max}`}</span>
          <span className="shrink-0 font-num">cella 0,01°</span>
        </div>
      </div>
    );
  }
  // The manifest for this exact run is the sole source of the legend scale.
  const stops = meta.stops ?? [];
  if (!stops.length) return null;
  const n = stops.length;
  const rainfall = isPrecip || meta.scale === "precip" || meta.scale === "precip_total";
  // Le posizioni seguono i valori fisici della funzione cromatica anche quando
  // le soglie sono irregolari (in particolare per pioggia e CAPE).
  const min = stops[0][0], max = stops[n - 1][0], span = max - min || 1;
  const position = (value: number) => ((value - min) / span) * 100;
  const grad = stops.map(([value, c]) => `${rgb(c)} ${position(value).toFixed(3)}%`).join(", ");
  const ticks = rainfall && n > 9
    ? [0, 2, 4, 6, 8, 10, n - 1]
    : rainfall && n >= 7
      ? [0, 2, 4, 6, n - 1]
      : n > 7 ? [0, 2, 4, 6, n - 1] : stops.map((_, i) => i);
  const tickIndices = [...new Set(ticks.filter((i) => i < n))];
  const unit = meta.unit ?? "";
  return (
    <div className="mt-2 rounded-xl border border-sky-900/70 bg-slate-950/90 p-2.5 text-slate-200 shadow-xl backdrop-blur-xl" data-testid="arome-legend" data-parameter-key={meta.key} data-scale={meta.scale} data-palette-mode="continuous" data-palette-version={paletteVersion}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-[10px] font-semibold">{meta?.label ?? "AROME HD"}</span>
        <span className="shrink-0 rounded-full bg-sky-950 px-2 py-0.5 text-[9px] text-sky-200">{unit} · {meta?.palette_status === "lamma-verified" ? "LaMMA" : meta?.palette_status === "lamma-adapted" ? "adattamento LaMMA" : "SM"}</span>
      </div>
      <div role="img" aria-label={`Scala cromatica ${unit}: ${stops.map(([v]) => v).join(", ")}`}
        className="h-3 rounded-full border border-white/10"
        style={{ background: `linear-gradient(90deg, ${grad})` }} />
      <div className="relative mt-1 h-3.5 w-full font-num text-[9px] tabular-nums text-slate-300">
        {tickIndices.map((i) => (
          <span key={i} className="absolute whitespace-nowrap"
            style={{
              left: `${position(stops[i][0])}%`,
              transform: i === 0 ? undefined : i === n - 1 ? "translateX(-100%)" : "translateX(-50%)",
            }}>
            {String(stops[i][0]).replace(".", ",")}
          </span>
        ))}
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2 text-[9px] text-slate-500">
        <span>{scaleNote ?? `${paletteOrigin} · ≤ ${min} / > ${max}`}</span>
        <span className="shrink-0 font-num">cella 0,01°</span>
      </div>
    </div>
  );
}

export function LightningLegend({ live, count }: { live: boolean; count: number }) {
  const items: [string, string][] = [["#fff34d", "<5′"], ["#ff9f1a", "5–15′"], ["#ef5b35", "15–30′"], ["#b53b4b", "30–45′"], ["#6f3a44", "45–60′"]];
  return (
    <div data-testid="lightning-legend" className="pointer-events-auto mt-1.5 rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-slate-200 shadow-xl backdrop-blur-xl">
      <div className="mb-1 flex justify-between text-[10px] uppercase tracking-[0.16em] text-slate-400">
        <span>Fulmini · età scarica</span><span className="font-num normal-case">{live ? `LIVE · ${count}` : "in connessione"}</span>
      </div>
      <div className="flex gap-2 text-[9px] text-slate-300">
        {items.map(([c, l]) => <span key={l} className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full border border-black" style={{ background: c }} />{l}</span>)}
      </div>
      <p className="mt-1 text-[9px] text-slate-500">© Blitzortung.org / LightningMaps.org · rilevazioni di rete in tempo reale</p>
    </div>
  );
}

export function LiveWindLegend({ time }: { time: string | null }) {
  return (
    <div data-testid="live-wind-legend" className="pointer-events-auto mt-1.5 rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-slate-200 shadow-xl backdrop-blur-xl">
      <div className="mb-1 flex justify-between gap-3 text-[10px] uppercase tracking-[0.16em] text-slate-400">
        <span>Vento attuale 10 m</span><span className="font-num normal-case">km/h</span>
      </div>
      <div className="flex gap-px overflow-hidden rounded">
        {LIVE_WIND_STOPS.map((s) => (
          <div key={s.label} className="min-w-9 flex-1 py-0.5 text-center font-num text-[9px] font-medium text-slate-950" style={{ background: s.color }}>{s.label}</div>
        ))}
      </div>
      <p data-testid="live-wind-legend-time" className="mt-1 text-[9px] text-slate-500">Analisi modello · Mediterraneo + ICON-2I Sardegna · {time ?? "in caricamento"} · non è una misura</p>
    </div>
  );
}

const OPERA_COLORS = ["120,200,255", "60,160,255", "30,110,240", "40,190,120", "30,150,80", "255,220,60", "255,170,40", "255,110,30", "235,50,35", "200,20,90", "170,40,200", "250,120,250", "255,255,255"];
export function OperaLegend() {
  return (
    <div className="mt-2" data-testid="opera-legend">
      <div className="grid h-2 grid-cols-13 overflow-hidden rounded-full" style={{ gridTemplateColumns: "repeat(13, 1fr)" }}>
        {OPERA_COLORS.map((c) => <span key={c} style={{ background: `rgb(${c})` }} />)}
      </div>
      <div className="mt-0.5 flex justify-between font-num text-[9px] text-slate-400">
        {["0,1", "0,3", "1,3", "5,6", "24", "100", ">200"].map((l) => <span key={l}>{l}</span>)}<span className="text-slate-500">mm/h</span>
      </div>
    </div>
  );
}

export function RadarLegend({ product }: { product: string }) {
  return (
    <div className="mt-2" data-testid="radar-legend">
      <div className="h-2 rounded-full" style={{ background: DPC_LEGEND(product) }} />
      <div className="mt-0.5 flex justify-between text-[9px] text-slate-400">
        <span>debole</span><span>scala qualitativa {product === "VMI" ? "riflettività" : "intensità"} · non LUT ufficiale</span><span>forte</span>
      </div>
    </div>
  );
}

export function DpcAccumulationLegend({ product, time }: { product: string; time: string }) {
  const band = product === "SRT1" ? "1 h" : product === "CUM3" ? "3 h" : product === "CUM6" ? "6 h" : product === "CUM12" ? "12 h" : "24 h";
  const stamp = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time));
  return <div data-testid="dpc-accumulation-legend" className="pointer-events-auto rounded-xl border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-slate-200 shadow-xl backdrop-blur-xl">
    <div className="mb-1 flex items-center justify-between gap-3 text-[10px] uppercase tracking-[0.14em] text-slate-300"><span>Accumulo Radar-DPC · {band}</span><span>mm</span></div>
    <div className="h-2 rounded-full" style={{ background: DPC_LEGEND(product) }} />
    <div className="mt-1 flex justify-between text-[9px] text-slate-400"><span>Debole</span><span>Moderato</span><span>Intenso</span><span>Molto intenso</span></div>
    <div className="mt-1 text-[9px] text-slate-500">Ultimo prodotto disponibile · {stamp} ora italiana · scala cromatica qualitativa, non LUT ufficiale.</div>
  </div>;
}
