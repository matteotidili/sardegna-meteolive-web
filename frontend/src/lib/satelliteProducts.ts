export type AnimLayer = "none" | "radar-VMI" | "radar-SRI" | "radar-OPERA" | "arome" | "marine" | `sat-${string}`;

export const SAT_OPTIONS: { key: string; title: string; sub: string }[] = [
  { key: "vis06", title: "MTG VISIBILE - Alta risoluzione", sub: "FCI HRFI · canale visibile · passo nativo" },
  { key: "ir105", title: "MTG INFRAROSSO - Alta risoluzione", sub: "FCI HRFI · canale infrarosso · giorno e notte" },
  { key: "sandwich", title: "MTG Sandwich VISIBILE + INFRAROSSO", sub: "VIS HRFI + IR 10,5 µm · sommità nuvolose colorate secondo EUMETSAT" },
  { key: "rdt", title: "RDT · Celle temporalesche", sub: "MSG / NWC SAF · passo 15 min" },
  { key: "truecolour", title: "MTG GeoColour RGB", sub: "FCI · giorno e notte" },
  { key: "cloudtype", title: "MTG Cloud Type RGB", sub: "Tipologia delle nubi · diurno" },
];
