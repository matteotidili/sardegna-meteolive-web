/** Geographic labels only. Provider identifiers remain unchanged in Station.id.
 * Explicit aliases are based on the source station catalogue and known site locations.
 * Unknown identifiers are not guessed or shown as a geographic name.
 */
const LABELS: Record<string, string> = {
  "meteonetwork:srd041": "Cagliari – Genneruxi",
  "meteonetwork:srd179": "Nurallao",
  "meteonetwork:srd175": "Oristano – Centro urbano",
  "meteonetwork:srd176": "Oristano – Agro",
  "meteonetwork:srd168": "Badesi",
  "meteonetwork:srd040": "Maracalagonis – Geremeas",
  "local:domusnovas-meteo": "Domusnovas – Settore sud",
  "local:domusnovas-meteonovas-ecowitt": "Domusnovas – Settore nord",
  "local:olbia-weatherlink": "Olbia – Settore ovest",
  "local:panoramicams-olbia": "Olbia – Settore est",
  "local:geremeas-weatherlink": "Maracalagonis – Geremeas",
  "local:porto-rafael-weatherlink": "Palau – Porto Rafael",
  "local:costa-corallina-weatherlink": "Olbia – Costa Corallina",
  "local:iglesias-marco-polo-ecowitt": "Iglesias – Via Marco Polo",
  "local:quartu-quartumeteo": "Quartu Sant’Elena",
  "local:chia-meteochia": "Domus de Maria – Chia",
  "local:san-sperate-meteolive": "San Sperate",
  "local:sinnai-meteosinnai": "Sinnai",
  "local:musei-meteocloud-809": "Musei",
  "local:villamassargia-meteocloud-805": "Villamassargia",
  "local:san-giovanni-suergiu-meteocloud-381": "San Giovanni Suergiu – Is Langonis",
  "local:cagliari-genneruxi-meteocloud-627": "Cagliari – Piazza Svizzera",
  "local:carbonia-meteocloud-287": "Carbonia – Medau Desogus",
  "local:boroneddu-meteocloud-817": "Boroneddu",
  "local:paulilatino-meteocloud-816": "Paulilatino",
  "local:oristano-agro-meteocloud-646": "Oristano – SP 60",
  "local:santa-giusta-meteocloud-815": "Santa Giusta",
  "local:villaurbana-meteocloud-814": "Villaurbana",
  "local:triei-meteocloud-656": "Triei",
  "local:panoramicams-sinis": "Cabras – San Giovanni di Sinis",
  "local:panoramicams-porto-pollo": "Palau – Porto Pollo",
  "local:panoramicams-costa-rei": "Costa Rei",
  "local:panoramicams-san-teodoro": "San Teodoro",
  "local:panoramicams-la-caletta": "Siniscola – La Caletta",
  "local:panoramicams-punta-saline": "Olbia – Punta Saline",
  "local:panoramicams-la-conia": "Arzachena – La Conia",
  "local:tonarameteo": "Tonara",
  "local:laconimeteo": "Laconi – Abitato",
  "local:oroseimeteo-orosei": "Orosei – Centro",
  "local:oroseimeteo-calaginepro": "Orosei – Cala Ginepro",
  "local:oroseimeteo-funtanas": "Orosei – Funtanas Cortesas",
  "dpcn-sardegna:Bau Mandara": "Villagrande Strisaili – Bau Mandara",
  "dpcn-sardegna:Serpeddi' Meteo": "Sinnai – Monte Serpeddì",
  "dpcn-sardegna:Sanluri O.N.C.": "Sanluri – O.N.C.",
  "dpcn-sardegna:Santa Lucia di Capoterra": "Capoterra – Santa Lucia",
  "dpcn-sardegna:Tempio": "Tempio Pausania",
  "dpcn-sardegna:Senorbi": "Senorbì",
  "dpcn-sardegna:Ala' dei Sardi": "Alà dei Sardi",
  "aeronautica-militare:LIEA": "Alghero – Fertilia",
  "aeronautica-militare:LIEE": "Elmas – Aeroporto",
  "aeronautica-militare:LIEO": "Olbia – Aeroporto",
  "aeronautica-militare:16564": "Villasimius – Capo Carbonara",
  "aeronautica-militare:LIEF": "Arbus – Capo Frasca",
  "aeronautica-militare:LIEL": "Villaputzu – Capo San Lorenzo",
  "aeronautica-militare:LIEW": "Monte Limbara",
};

const codeOnly = /^(?:srd[\s_-]*\d+|mnw[-_][\w.-]+|[a-z]{1,6}[-_]?\d+|[a-f0-9]{10,}|\d+|[a-z]{2}e[a-z])$/i;

export function stationDisplayName(raw: Record<string, unknown>, network: string): string {
  const name = String(raw.name ?? "").trim();
  const id = String(raw.station_id ?? raw.icao ?? name);
  const code = String(raw.station_code ?? id.match(/^mnw-(srd\d+)-/i)?.[1] ?? "").toLowerCase();
  const alias = LABELS[network + ":" + id] ?? (code ? LABELS[network + ":" + code] : undefined)
    ?? LABELS[network + ":" + name];
  if (alias) return alias;
  let geographic = name.replace(/\s*\(pos\.\s*indicativa\)\s*$/i, "").trim();
  if (network === "cedoc") geographic = geographic.replace(/\s+(?:RF|RC|FS)$/i, "").trim();
  geographic = geographic.replace(/\s*[–—-]\s*(?:Panoramicams|MeteoLive|QuartuMeteo|MeteoChia|MeteoSinnai|TonaraMeteo|LaconiMeteo)\s*$/i, "")
    .replace(/\s+(?:srd[\s_-]*\d+)$/i, "").trim();
  return geographic && !codeOnly.test(geographic) ? geographic : "Località non identificata";
}
