import proj4 from "proj4";
import { TEMP_GRADIENT } from "@/lib/meteo";

export type ThermalVariable = "temp" | "tmin" | "tmax";
export interface ThermalObservation {
  id: string; name: string; source: string; lat: number; lon: number; sensor_elev: number | null;
  observed_at: string | null; age_min: number; values: Partial<Record<ThermalVariable, number>>;
  extrema_source: string; extrema_kind: string; extrema_coverage: string | null;
}
export interface ThermalMetadata {
  schema: number; generated_at: string; reference_time: string; local_day_europe_rome: string;
  crs: "EPSG:32632"; grid_spacing_m: number; shape: [number, number];
  x0_center_m: number; y0_center_m: number; y_step_m: number;
  observation_count: number; methods_selected: Record<ThermalVariable, string>;
  validation: Record<string, any>; observations: ThermalObservation[];
  binary_layout: { file: string; byte_order: string; bands: string[]; mask_value_i16: number };
  contours: Record<ThermalVariable, Record<string, string>>;
  uncertainty: string; data_limitations: string[];
}
export interface ThermalAnalysis { metadata: ThermalMetadata; values: Record<ThermalVariable, Float32Array>; support: Record<ThermalVariable, Uint8Array>; elevation: Int16Array; }
const RAW = "https://raw.githubusercontent.com/matteotidili/sardegna-meteolive-data/main/";
const variableOrder: ThermalVariable[] = ["temp", "tmin", "tmax"];

export function thermalBinaryUrl(file: string): string {
  const name = file.split("/").at(-1);
  if (!name || name === "." || name === "..") throw new Error("Nome file griglia non valido");
  return `${RAW}data/thermal/${name}`;
}

export function decodeThermalBinary(metadata:ThermalMetadata,buffer:ArrayBuffer):ThermalAnalysis {
  if (metadata.schema !== 1 || metadata.crs !== "EPSG:32632" || metadata.shape?.length !== 2 || metadata.binary_layout?.bands?.length !== 7) throw new Error("Metadati mappa termica non validi");
  const [height,width] = metadata.shape; const count=height*width;
  if (buffer.byteLength !== count*11) throw new Error("Dimensioni griglia termica incoerenti");
  const view=new DataView(buffer); let offset=0;
  const values={} as Record<ThermalVariable,Float32Array>;
  for (const key of variableOrder) {
    const arr=new Float32Array(count);
    for(let i=0;i<count;i++,offset+=2){const n=view.getInt16(offset,true);arr[i]=n===-32768?Number.NaN:n/100;}
    values[key]=arr;
  }
  const support={} as Record<ThermalVariable,Uint8Array>;
  const bytes=new Uint8Array(buffer);
  for(const key of variableOrder){support[key]=bytes.slice(offset,offset+count);offset+=count;}
  const elevation=new Int16Array(count);
  for(let i=0;i<count;i++,offset+=2)elevation[i]=view.getInt16(offset,true);
  return { metadata,values,support,elevation };
}

export async function fetchThermalAnalysis(): Promise<ThermalAnalysis> {
  const poll = Math.floor(Date.now() / 120_000);
  const mres = await fetch(`${RAW}data/thermal/latest.json?poll=${poll}`, { cache: "no-store" });
  if (!mres.ok) throw new Error(`Catalogo mappe termiche HTTP ${mres.status}`);
  const metadata = await mres.json() as ThermalMetadata;
  const bres = await fetch(`${thermalBinaryUrl(metadata.binary_layout?.file ?? "")}?poll=${poll}`, { cache: "no-store" });
  if (!bres.ok) throw new Error(`Griglia termica HTTP ${bres.status}`);
  return decodeThermalBinary(metadata,await bres.arrayBuffer());
}

function parseHex(color:string):[number,number,number]{return [1,3,5].map(i=>parseInt(color.slice(i,i+2),16)) as [number,number,number];}
function ramp(value:number):[number,number,number]{
  const stops=TEMP_GRADIENT;
  if(value<=stops[0].value)return parseHex(stops[0].color);
  for(let i=1;i<stops.length;i++) if(value<=stops[i].value){
    const a=stops[i-1],b=stops[i],f=(value-a.value)/(b.value-a.value),ca=parseHex(a.color),cb=parseHex(b.color);
    return ca.map((c,j)=>Math.round(c+(cb[j]-c)*f)) as [number,number,number];
  }
  return parseHex(stops.at(-1)!.color);
}

export function thermalRasterUrl(data:ThermalAnalysis,variable:ThermalVariable,confidence=false):string{
  const [height,width]=data.metadata.shape, canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas termico non disponibile");
  const image=ctx.createImageData(width,height), values=data.values[variable], support=data.support[variable];
  for(let i=0;i<values.length;i++){
    if(!Number.isFinite(values[i]))continue;
    const [r,g,b]=ramp(values[i]); const s=support[i];
    if(confidence){
      // Low support is a muted slate veil. This visualizes support, not a probability.
      const a=Math.round((100-s)*0.82); image.data[i*4]=35;image.data[i*4+1]=48;image.data[i*4+2]=68;image.data[i*4+3]=a;
    }else{image.data[i*4]=r;image.data[i*4+1]=g;image.data[i*4+2]=b;image.data[i*4+3]=255;}
  }
  ctx.putImageData(image,0,0);return canvas.toDataURL("image/png");
}

export function thermalBounds(m:ThermalMetadata):[[number,number],[number,number]]{
  const [height,width]=m.shape,step=m.grid_spacing_m;
  const westSouth=proj4("EPSG:32632","EPSG:4326",[m.x0_center_m-step/2,m.y0_center_m+m.y_step_m*(height-1)+step/2]);
  const eastNorth=proj4("EPSG:32632","EPSG:4326",[m.x0_center_m+(width-0.5)*step,m.y0_center_m-step/2]);
  return [[westSouth[1],westSouth[0]],[eastNorth[1],eastNorth[0]]];
}

export interface ThermalPointResult { value:number; elevation_m:number; support:number; nearest_km:number; nearest_name:string; nearest_value:number; nearest_kind:string; nearest_time:string|null; reference_time:string; }
export function sampleThermalPoint(data:ThermalAnalysis,variable:ThermalVariable,lat:number,lon:number):ThermalPointResult|null{
  const [x,y]=proj4("EPSG:4326","EPSG:32632",[lon,lat]);
  const m=data.metadata,[height,width]=m.shape,step=m.grid_spacing_m;
  const col=Math.round((x-m.x0_center_m)/step),row=Math.round((m.y0_center_m-y)/step);
  if(row<0||row>=height||col<0||col>=width)return null;
  const index=row*width+col,value=data.values[variable][index],elevation=data.elevation[index];
  if(!Number.isFinite(value)||elevation===-32768)return null;
  let nearest:ThermalObservation|null=null, nearestM=Infinity;
  for(const o of m.observations){
    if(o.values[variable]==null)continue;
    const [sx,sy]=proj4("EPSG:4326","EPSG:32632",[o.lon,o.lat]),d=Math.hypot(sx-x,sy-y);
    if(d<nearestM){nearestM=d;nearest=o;}
  }
  if(!nearest)return null;
  return {value,elevation_m:elevation,support:data.support[variable][index],nearest_km:nearestM/1000,nearest_name:nearest.name,
    nearest_value:nearest.values[variable]!,nearest_kind:variable==="temp"?"osservazione istantanea":nearest.extrema_kind,nearest_time:nearest.observed_at,reference_time:m.reference_time};
}

const contourCache=new Map<string,Promise<GeoJSON.FeatureCollection>>();
export async function fetchThermalContours(path:string):Promise<GeoJSON.FeatureCollection>{
  let request=contourCache.get(path);if(!request){request=(async()=>{const r=await fetch(RAW+path,{cache:"force-cache"});if(!r.ok)throw new Error(`Isolinee HTTP ${r.status}`);return await r.json() as GeoJSON.FeatureCollection;})();contourCache.set(path,request);request.catch(()=>contourCache.delete(path));}
  return request;
}
