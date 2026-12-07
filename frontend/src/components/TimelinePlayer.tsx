import { memo, useRef } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  title: string;
  labels: string[];
  index: number;
  setIndex: (i: number, direction?: number) => void;
  playing: boolean;
  setPlaying: (b: boolean) => void;
  speed: number;
  setSpeed: (n: number) => void;
  loading?: boolean;
  stable?: boolean;
  status?: string;
  displayedLabel?: string | null;
  legend?: React.ReactNode;
  note?: string;
  children?: React.ReactNode;
}

function TimelinePlayer(p: Props) {
  const n = p.labels.length;
  const scrubbing = useRef(false);
  const queuedIndex = useRef<number | null>(null);
  const raf = useRef<number | null>(null);
  const lastIndex = useRef(p.index);
  if (!n) return null;
  const index = p.index;
  const step = (d: number) => { p.setPlaying(false); p.setIndex((p.index + d + n) % n, d); };
  const flushScrub = (value?: number) => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    const next = value ?? queuedIndex.current;
    queuedIndex.current = null;
    if (next === null || next === undefined) return;
    const direction = Math.sign(next - lastIndex.current);
    lastIndex.current = next;
    p.setIndex(next, direction);
  };
  const queueScrub = (value: number) => {
    queuedIndex.current = value;
    if (raf.current === null) raf.current = requestAnimationFrame(() => flushScrub());
  };
  return (
    <div data-testid="timeline-player" data-stable={p.stable ? "satellite" : undefined} className={cn("pointer-events-auto rounded-2xl border border-slate-800 bg-slate-900/95 p-3 text-slate-100 shadow-2xl shadow-black/60", p.stable ? "satellite-timeline relative" : "hud-in backdrop-blur-xl")}>
      <div className={cn("flex gap-2", p.stable ? "items-center" : "items-start")}>
        <span className={cn("min-w-0 flex-1 text-[10px] uppercase leading-relaxed tracking-[0.12em] text-sky-300", p.stable && "truncate whitespace-nowrap")} data-testid="timeline-title">{p.title}</span>
        <span className={cn("ml-auto shrink-0 whitespace-nowrap font-num text-xs font-medium sm:text-sm", p.stable && "satellite-timeline-time")} data-testid="timeline-current-label">{p.displayedLabel === undefined ? p.labels[p.index] : p.displayedLabel ?? "—"}</span>
      </div>
      <div className={cn("mt-0.5 overflow-hidden whitespace-nowrap text-[10px] leading-[14px]", p.stable ? "h-[14px] text-slate-400" : "min-h-[14px]")} role={p.status ? "status" : undefined} aria-live={p.status ? "polite" : undefined}>
        {p.status ?? <span aria-hidden="true">&nbsp;</span>}
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <button data-testid="timeline-prev-btn" onClick={() => step(-1)} aria-label="Precedente" className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-sky-300 active:scale-95"><SkipBack className="size-4" /></button>
        <button data-testid="radar-timeline-play-btn" onClick={() => p.setPlaying(!p.playing)} aria-label={p.playing ? "Pausa" : "Riproduci"}
          className="grid size-9 place-items-center rounded-full bg-sky-600 text-white shadow-lg shadow-sky-600/30 transition-transform hover:bg-sky-500 active:scale-95">
          {p.playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
        </button>
        <button data-testid="timeline-next-btn" onClick={() => step(1)} aria-label="Successivo" className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-sky-300 active:scale-95"><SkipForward className="size-4" /></button>
        <input data-testid="radar-timeline-slider" type="range" min={0} max={n - 1} step={1} value={index}
          onPointerDown={(e) => {
            scrubbing.current = true;
            lastIndex.current = p.index;
            queuedIndex.current = Number(e.currentTarget.value);
            e.currentTarget.setPointerCapture(e.pointerId);
            p.setPlaying(false);
          }}
          onPointerUp={(e) => { if (scrubbing.current) { scrubbing.current = false; flushScrub(Number(e.currentTarget.value)); } }}
          onPointerCancel={() => { scrubbing.current = false; flushScrub(); }}
          onLostPointerCapture={() => { if (scrubbing.current) { scrubbing.current = false; flushScrub(); } }}
          onChange={(e) => {
            const value = Number(e.target.value);
            p.setPlaying(false);
            if (scrubbing.current) queueScrub(value);
            else p.setIndex(value);
          }}
          className="meteo-range mx-1 flex-1" aria-label="Timeline" aria-valuetext={p.labels[index]} />
        <button data-testid="radar-speed-btn" aria-label={`Velocità animazione ${p.speed} per`} title="Cambia velocità: 1×, 2×, 3×, 5×" onClick={() => p.setSpeed(p.speed === 1 ? 2 : p.speed === 2 ? 3 : p.speed === 3 ? 5 : 1)}
          className={cn("rounded-md border border-slate-700 px-2 py-1 font-num text-xs transition-colors hover:bg-slate-800", p.speed > 1 && "text-sky-300")}>
          {p.speed}×
        </button>
      </div>
      {p.stable ? <div className="satellite-timeline-legend">{p.legend}</div> : p.legend}
      {p.note && <p className={cn("mt-1 text-[10px] leading-snug text-slate-500", p.stable && "satellite-timeline-note")} data-testid="timeline-note">{p.note}</p>}
      {p.children}
    </div>
  );
}

export default memo(TimelinePlayer);
