const EUMETSAT_THERMAL_LEGEND = "https://view.eumetsat.int/geoserver/mtg_fd/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=640&height=80&layer=ir105_hrfi&style=mtg_fd_ir105_hrfi_style_02";

/** Display the legend generated from the exact WMS enhancement used by the IR image. */
export default function SandwichLegend({ time, daylight }: { time?: string; daylight: number }) {
  const mode = daylight <= 0.02 ? "IR10.5 · versione notturna" : daylight >= 0.98 ? "VIS0.6 HRFI + IR10.5" : "Transizione VIS/IR";
  const acquisition = time
    ? `${new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time))} UTC`
    : "n.d.";
  return (
    <div data-testid="sandwich-legend" className="mt-2 flex w-fit max-w-full flex-col gap-1.5 rounded-lg border border-slate-700/80 bg-slate-950/70 p-2 text-[10px] text-slate-200">
      <div className="min-w-0 leading-snug">
        <div className="font-semibold text-slate-100">Temperatura di brillanza delle sommità nuvolose</div>
        <div className="mt-1 text-sky-200">{mode}</div>
        <div className="text-slate-400">Acquisizione: {acquisition}</div>
        <div className="text-slate-500">MTG FCI HRFI · VIS0.6 + IR10.5 µm · palette EUMETSAT 02</div>
      </div>
      <img className="h-auto w-[min(280px,70vw)] max-w-full rounded-sm" src={EUMETSAT_THERMAL_LEGEND}
        alt="Legenda ufficiale EUMETSAT della temperatura di brillanza in gradi Celsius: da -73 a -32 °C in scala cromatica, da -32 a +30 °C in scala di grigi" />
      <div className="flex justify-between text-[9px] text-slate-400" aria-hidden="true">
        <span>−73 °C · nubi più fredde</span><span>−32 °C</span><span>+30 °C</span>
      </div>
    </div>
  );
}
