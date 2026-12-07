const EUMETSAT_THERMAL_LEGEND = "https://view.eumetsat.int/geoserver/mtg_fd/ows?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=640&height=80&layer=ir105_hrfi&style=mtg_fd_ir105_hrfi_style_02";

/** Display the legend generated from the exact WMS enhancement used by the IR image. */
export default function SandwichLegend({ time, daylight }: { time?: string; daylight: number }) {
  const mode = daylight <= 0.02 ? "IR10.5 · versione notturna" : daylight >= 0.98 ? "VIS0.6 HRFI + IR10.5" : "Transizione VIS/IR";
  const acquisition = time
    ? `${new Intl.DateTimeFormat("it-IT", { timeZone: "UTC", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(time))} UTC`
    : "n.d.";
  return (
    <div data-testid="sandwich-legend" className="fixed left-[316px] top-1/2 z-30 flex w-[250px] -translate-y-1/2 items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-950/85 p-2 text-[10px] text-slate-200 shadow-xl backdrop-blur-md max-lg:bottom-44 max-lg:left-2 max-lg:top-auto max-lg:w-[min(250px,calc(100vw-1rem))] max-lg:translate-y-0">
      <div className="flex shrink-0 items-center gap-1.5" aria-label="Scala verticale di temperatura: da -73 a +30 gradi Celsius">
        <div className="relative h-[144px] w-5 overflow-hidden rounded-sm bg-white">
          <img className="absolute left-1/2 top-1/2 h-[20px] w-[160px] max-w-none"
            style={{ clipPath: "inset(0 0 32% 23%)", transform: "translate(-50%, -50%) rotate(-90deg)" }}
            src={EUMETSAT_THERMAL_LEGEND} alt="" aria-hidden="true" />
        </div>
        <div className="relative h-[144px] w-10 text-[9px] text-slate-300">
          <span className="absolute right-0 top-0">+30 °C</span>
          <span className="absolute right-0 top-[60%] -translate-y-1/2">−32 °C</span>
          <span className="absolute bottom-0 right-0">−73 °C</span>
        </div>
      </div>
      <div className="min-w-0 leading-snug">
        <div className="font-semibold text-slate-100">Temperatura di brillanza delle sommità nuvolose</div>
        <div className="mt-1 text-sky-200">{mode}</div>
        <div className="text-slate-400">Acquisizione: {acquisition}</div>
        <div className="mt-1 text-slate-500">MTG FCI HRFI · VIS0.6 + IR10.5 µm · palette EUMETSAT 02</div>
        <div className="mt-1 text-slate-400">Colori: −73/−32 °C · grigi: −32/+30 °C</div>
      </div>
    </div>
  );
}
