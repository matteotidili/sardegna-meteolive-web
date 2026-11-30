import { blendSandwich } from "./satelliteBlend";

type BlendRequest = { id: number; visible: ImageBitmap; thermal: ImageBitmap; daylight: number };
type BlendResponse = { id: number; blob?: Blob; error?: string };
const worker = globalThis as unknown as {
  onmessage: ((event: MessageEvent<BlendRequest>) => void) | null;
  postMessage(message: BlendResponse): void;
};

worker.onmessage = async ({ data }) => {
  const { id, visible, thermal, daylight } = data;
  try {
    if (visible.width !== thermal.width || visible.height !== thermal.height) throw new Error("Dimensioni canali incompatibili");
    const canvas = new OffscreenCanvas(visible.width, visible.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas satellitare non disponibile");
    context.drawImage(thermal, 0, 0);
    const ir = context.getImageData(0, 0, canvas.width, canvas.height);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(visible, 0, 0);
    const vis = context.getImageData(0, 0, canvas.width, canvas.height);
    blendSandwich(vis.data, ir.data, daylight);
    context.putImageData(vis, 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    worker.postMessage({ id, blob });
  } catch (error) {
    worker.postMessage({ id, error: error instanceof Error ? error.message : "Composizione Sandwich non riuscita" });
  } finally {
    visible.close();
    thermal.close();
  }
};
