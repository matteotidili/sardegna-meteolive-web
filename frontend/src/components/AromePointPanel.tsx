import { Clock3, MapPin, X } from "lucide-react";
import type { PointValue } from "@/lib/types";
import { fmtTime, PHASE_LABELS } from "@/lib/meteo";
import type { RadarPoint } from "@/lib/radarPoint";

interface Props {
  point: RadarPoint;
  time: string;
  value: PointValue | undefined;
  loading: boolean;
  error: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  testId?: string;
  parameterKey?: string;
  parameterLabel?: string;
}

const decimal = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

export default function AromePointPanel({ point, time, value, loading, error, onClose,
  title = "AROME HD · previsione puntuale", description = "Cella di griglia più vicina", testId = "arome-point-panel", parameterKey, parameterLabel }: Props) {
  return (
    <div data-testid={testId} data-lat={point.lat} data-lon={point.lon} data-time={time} data-parameter={value?.key ?? parameterKey}
      className="pointer-events-auto w-full max-w-[360px] overflow-hidden rounded-2xl border border-violet-700/65 bg-slate-950/97 text-slate-100 shadow-2xl shadow-black/70 backdrop-blur-xl">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800 bg-slate-900/85 px-3 py-2">
        <div>
          <div className="text-xs font-semibold">{title}</div>
          <div className="mt-0.5 text-[10px] text-slate-400">{description}</div>
        </div>
        <button data-testid="arome-point-close" aria-label="Chiudi interrogazione" onClick={onClose}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"><X className="size-4" /></button>
      </div>
      <div className="space-y-2 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{decimal(point.lat)}°N · {decimal(point.lon)}°E</span>
          <span className="inline-flex items-center gap-1"><Clock3 className="size-3" />{fmtTime(time)}</span>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
          <p className="text-[10px] text-slate-400">{value?.label ?? parameterLabel ?? "Parametro AROME"}</p>
          {loading ? <p className="mt-1 text-lg font-semibold">Lettura…</p>
            : error ? <p className="mt-1 text-xs text-amber-200">Dato numerico temporaneamente non disponibile.</p>
            : value?.components ? <div className="mt-2 grid grid-cols-3 gap-2">{value.components.map((item) => <div key={item.key} data-testid={`model-point-component-${item.key}`} data-value={item.value ?? undefined}><p className="text-[9px] text-slate-400">{item.label.replace("Nuvolosità ", "")}</p><p className="text-base font-semibold">{item.value == null ? "n.d." : `${item.value}`}<span className="ml-0.5 text-xs text-slate-400">%</span></p></div>)}</div>
            : value?.value === null || value?.value === undefined
              ? <p className="mt-1 text-lg font-semibold">n.d. <span className="text-sm font-medium text-slate-400">{value?.unit}</span></p>
              : <p data-testid="model-point-value" data-value={value.value} className="mt-1 text-lg font-semibold">{value.key === "precip_phase" ? PHASE_LABELS[String(value.value)] ?? `Categoria ${value.value}` : value.value.toLocaleString("it-IT", { maximumFractionDigits: 2 })} <span className="text-sm font-medium text-slate-400">{value.key === "precip_phase" ? "" : value.unit}</span></p>}
          {value?.direction_deg != null && <p className="mt-2 text-sm text-slate-200">Direzione di provenienza {value.direction_deg.toLocaleString("it-IT", { maximumFractionDigits: 0 })}°</p>}
        </div>
        <p className="text-[9px] leading-snug text-slate-500">{value?.method ?? "Valore previsto dal modello, non osservazione."}</p>
      </div>
    </div>
  );
}
