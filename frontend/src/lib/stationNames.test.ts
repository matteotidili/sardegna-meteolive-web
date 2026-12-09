import { describe, expect, it } from "vitest";
import { stationDisplayName } from "./stationNames";

describe("geographic station titles", () => {
  it("resolves verified source codes without mutating raw observations", () => {
    const row = { name: "srd041", station_id: "mnw-srd041-39.2200-9.1300", temp: 12.3 };
    expect(stationDisplayName(row, "meteonetwork")).toBe("Cagliari – Genneruxi");
    expect(row).toEqual({ name: "srd041", station_id: "mnw-srd041-39.2200-9.1300", temp: 12.3 });
    expect(stationDisplayName({ name: "srd179", station_code: "srd179" }, "meteonetwork")).toBe("Nurallao");
  });
  it("does not display unknown technical codes or fabricate a locality", () => {
    for (const name of ["srd999", "MNW-srd999-40.1234-9.1234", "123456", "ICAGLI51", "ba209016a64287", "LIEE"]) {
      expect(stationDisplayName({ name }, "local")).toBe("Località non identificata");
    }
  });
  it("distinguishes known same-town installations and drops source branding", () => {
    expect(stationDisplayName({ station_id: "cagliari-genneruxi-meteocloud-627", name: "Cagliari – Genneruxi" }, "local")).toBe("Cagliari – Piazza Svizzera");
    expect(stationDisplayName({ station_id: "domusnovas-meteo", name: "Domusnovas Meteo" }, "local")).toBe("Domusnovas – Settore sud");
    expect(stationDisplayName({ station_id: "domusnovas-meteonovas-ecowitt", name: "Domusnovas – MeteoNovas" }, "local")).toBe("Domusnovas – Settore nord");
    expect(stationDisplayName({ name: "Gergei RC" }, "cedoc")).toBe("Gergei");
    expect(stationDisplayName({ name: "Iglesias – Via Marco Polo (pos. indicativa)" }, "local")).toBe("Iglesias – Via Marco Polo");
    expect(stationDisplayName({ name: "Carbonia – Via Sapri" }, "local")).toBe("Carbonia – Via Sapri");
  });
});
