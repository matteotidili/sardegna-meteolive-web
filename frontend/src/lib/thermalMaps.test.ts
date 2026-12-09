import { describe,expect,it } from "vitest";
import proj4 from "proj4";
import { decodeThermalBinary,sampleThermalPoint,thermalBinaryUrl,type ThermalMetadata } from "./thermalMaps";

const metadata=(():ThermalMetadata=>({
  schema:1,generated_at:"2026-12-09T18:00:00Z",reference_time:"2026-12-09T17:55:00Z",local_day_europe_rome:"2026-12-09",
  crs:"EPSG:32632",grid_spacing_m:1000,shape:[2,2],x0_center_m:500000,y0_center_m:4500000,y_step_m:-1000,
  observation_count:1,methods_selected:{temp:"idw",tmin:"idw",tmax:"idw"},validation:{},
  observations:[{id:"test:1",name:"Test",source:"local",lat:40.65,lon:9,sensor_elev:100,observed_at:"2026-12-09T17:55:00Z",age_min:5,values:{temp:12.3},extrema_source:"",extrema_kind:"",extrema_coverage:null}],
  binary_layout:{file:"latest.bin",byte_order:"little-endian",bands:["temp","tmin","tmax","s0","s1","s2","dem"],mask_value_i16:-32768},
  contours:{temp:{"1":"temp.geojson"},tmin:{"1":"tmin.geojson"},tmax:{"1":"tmax.geojson"}},uncertainty:"test",data_limitations:[],
}))();

describe("thermal grid decoding and point query",()=>{
  it("resolves the binary file beside its metadata in the data repository",()=>{
    expect(thermalBinaryUrl("latest.bin")).toBe("https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/data/thermal/latest.bin");
    expect(thermalBinaryUrl("data/thermal/latest.bin")).toBe("https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/data/thermal/latest.bin");
    expect(thermalBinaryUrl("../latest.bin")).toBe("https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/data/thermal/latest.bin");
  });
  it("decodes centi-degree bands, support and nodata from the published binary layout",()=>{
    const bytes=new ArrayBuffer(2*2*11),view=new DataView(bytes);let at=0;
    for(const n of [1234,1400,-32768,900,-250,100,0,120,255,255,255,255]){view.setInt16(at,n,true);at+=2;}
    for(const n of [80,85,0,90,120,115,0,110,100,100,0,95])new Uint8Array(bytes)[at++]=n;
    for(const n of [255,300,400,500]){view.setInt16(at,n,true);at+=2;}
    const parsed=decodeThermalBinary(metadata,bytes);
    expect(parsed.values.temp[0]).toBeCloseTo(12.34,4);expect(Number.isNaN(parsed.values.temp[2])).toBe(true);
    expect(parsed.values.tmin[1]).toBe(1);expect(parsed.support.temp[0]).toBe(80);
    expect(parsed.support.tmin[0]).toBe(120);expect(parsed.elevation[0]).toBe(255);
  });
  it("rejects malformed or partial grids",()=>{
    expect(()=>decodeThermalBinary(metadata,new ArrayBuffer(5))).toThrow("Dimensioni griglia");
  });
  it("samples numeric cell values in EPSG:32632 and identifies nearest measured site",()=>{
    const bytes=new ArrayBuffer(44),view=new DataView(bytes);let at=0;
    for(const n of [1450,1400,1300,1200,1000,900,800,600,500,450,400,300]){view.setInt16(at,n,true);at+=2;}
    for(let i=0;i<12;i++)new Uint8Array(bytes)[at++]=90;
    for(const n of [400,410,420,430]){view.setInt16(at,n,true);at+=2;}
    const m={...metadata,x0_center_m:500000,y0_center_m:4500000};
    const parsed=decodeThermalBinary(m,bytes);
    const [lon,lat]=proj4("EPSG:32632","EPSG:4326",[500000,4500000]);
    const point=sampleThermalPoint(parsed,"temp",lat,lon);
    expect(point?.value).toBe(14.5);expect(point?.elevation_m).toBe(400);expect(point?.nearest_name).toBe("Test");
  });
});
