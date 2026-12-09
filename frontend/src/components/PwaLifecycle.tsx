import { useEffect, useState } from "react";
import { Download, RefreshCw, Share } from "lucide-react";
import { registerPwa } from "@/lib/pwa";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferredInstallPrompt: InstallEvent | null = null;

export function PwaLifecycle() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const cleanup = registerPwa(setRegistration);
    const updateNetwork = () => setOnline(navigator.onLine);
    const captureInstall = (event: Event) => {
      event.preventDefault();
      deferredInstallPrompt = event as InstallEvent;
      window.dispatchEvent(new Event("smm:installprompt"));
    };
    window.addEventListener("online", updateNetwork);
    window.addEventListener("offline", updateNetwork);
    window.addEventListener("beforeinstallprompt", captureInstall);
    return () => {
      cleanup();
      window.removeEventListener("online", updateNetwork);
      window.removeEventListener("offline", updateNetwork);
      window.removeEventListener("beforeinstallprompt", captureInstall);
    };
  }, []);

  return (
    <>
      {registration?.waiting && (
        <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4.25rem)] z-[70] flex items-center justify-between gap-3 rounded-xl border border-sky-700 bg-slate-950/95 px-3 py-2 text-xs text-white shadow-xl" role="status" data-testid="pwa-update-prompt">
          <span>È disponibile una nuova versione.</span>
          <button type="button" className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 font-medium" onClick={() => registration.waiting?.postMessage({ type: "SKIP_WAITING" })}>
            <RefreshCw className="size-3.5" /> Aggiorna
          </button>
        </div>
      )}
      {!online && <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+6.25rem)] z-[69] rounded-lg border border-amber-700/80 bg-slate-950/95 px-3 py-2 text-[11px] text-amber-100 shadow-xl" role="status" data-testid="network-offline-status">Offline · aggiornamenti sospesi. Le osservazioni conservano gli orari originali; quando disponibili, restano consultabili gli ultimi dati salvati.</div>}
    </>
  );
}

export function PwaInstallControls() {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(deferredInstallPrompt);
  useEffect(() => {
    const captureInstall = () => setInstallEvent(deferredInstallPrompt);
    window.addEventListener("smm:installprompt", captureInstall);
    return () => window.removeEventListener("smm:installprompt", captureInstall);
  }, []);
  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    deferredInstallPrompt = null;
    setInstallEvent(null);
  };
  return (
    <div className="mt-3 border-t border-slate-800 pt-3" data-testid="pwa-install-controls">
      {installEvent ? (
        <button type="button" onClick={() => void install()} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-sky-800 bg-sky-950/60 px-3 text-xs font-medium text-sky-100">
          <Download className="size-4" /> Installa Sardegna MeteoLive
        </button>
      ) : (
        <details className="text-[11px] text-slate-400">
          <summary className="flex min-h-9 cursor-pointer items-center gap-2 text-slate-300"><Share className="size-3.5" /> Installa o aggiungi alla schermata Home</summary>
          <p className="pb-2 pl-5 leading-relaxed">Su iPhone e iPad apri questa pagina in Safari, tocca <strong className="text-slate-200">Condividi</strong> e scegli <strong className="text-slate-200">Aggiungi alla schermata Home</strong>. Su Android usa il comando Installa del menu di Chrome.</p>
        </details>
      )}
    </div>
  );
}
