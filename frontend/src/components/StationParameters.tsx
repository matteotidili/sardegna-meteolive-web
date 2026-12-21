import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { PARAMS, type ParamDef } from "@/lib/meteo";

type Props = { active: ParamDef; onPick: (parameter: ParamDef) => void };

function category(p: ParamDef) {
  if (p.marine) return "Mare e correnti";
  if (p.rain) return "Precipitazioni";
  if (p.key === "wind_kmh" || p.key === "gust_kmh") return "Vento";
  return "Temperatura e atmosfera";
}

const groups = Array.from(new Set(PARAMS.map(category)), title => ({
  title, items: PARAMS.filter(p => category(p) === title),
}));

export function StationParameters({ active, onPick, prefix }: Props & { prefix: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      panel.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return <div ref={panel} className="station-choices">
    {groups.map(({ title, items }) => <fieldset key={title}>
      <legend>{title}</legend>
      <div>{items.map(p =>
        <button key={p.key} type="button" data-testid={prefix + p.key}
          aria-pressed={p.key === active.key} onClick={() => onPick(p)}>{p.label}</button>
      )}</div>
    </fieldset>)}
  </div>;
}

export function ParameterPicker({ active, onPick, showSelection }: Props & { showSelection: boolean }) {
  const [open, setOpen] = useState(false);
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger className="parameter-trigger" data-testid="station-parameter-open"
      data-active={showSelection}
      aria-label={showSelection ? `Parametri delle stazioni, selezionato ${active.label}` : "Scegli parametro delle stazioni"}
    >
      <span>{showSelection ? active.label : "Stazioni"}</span><ChevronDown className="size-4 shrink-0" />
    </SheetTrigger>
    <SheetContent side="bottom" showCloseButton={false} data-testid="station-parameter-picker"
      className="parameter-sheet gap-0 rounded-t-2xl border-slate-700 bg-slate-950 text-white">
      <SheetHeader className="shrink-0 flex-row items-center justify-between border-b border-slate-700 px-4 py-1">
        <SheetTitle>Parametri delle stazioni</SheetTitle>
        <button type="button" aria-label="Chiudi parametri" onClick={() => setOpen(false)}
          className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-slate-800"><X className="size-5" /></button>
      </SheetHeader>
      <div className="thin-scroll min-h-0 overflow-y-auto overscroll-contain p-3">
        <StationParameters prefix="station-choice-" active={active} onPick={p => { onPick(p); setOpen(false); }} />
      </div>
    </SheetContent>
  </Sheet>;
}
