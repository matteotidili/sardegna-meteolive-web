/** EUMETSAT-style thermal blend, retaining the VIS morphology in daylight. */
export function blendSandwich(visible: Uint8ClampedArray, thermal: Uint8ClampedArray, daylight = 1) {
  const length = Math.min(visible.length, thermal.length);
  const amount = Math.max(0, Math.min(1, daylight));
  for (let i = 0; i < length; i += 4) {
    const visAlpha = visible[i + 3] / 255;
    const irAlpha = thermal[i + 3] / 255;
    if (!visAlpha && irAlpha) {
      visible[i] = thermal[i];
      visible[i + 1] = thermal[i + 1];
      visible[i + 2] = thermal[i + 2];
      visible[i + 3] = thermal[i + 3];
      continue;
    }
    const visGray = 0.2126 * visible[i] + 0.7152 * visible[i + 1] + 0.0722 * visible[i + 2];
    for (let channel = 0; channel < 3; channel++) {
      const ir = thermal[i + channel];
      const multiplied = visGray * ir / 255;
      const daytime = visGray * 0.42 + multiplied * 0.58;
      const value = irAlpha ? ir * (1 - amount) + daytime * amount : visGray;
      visible[i + channel] = Math.round(Math.max(0, Math.min(255, value)));
    }
    visible[i + 3] = Math.round(255 * Math.max(visAlpha, irAlpha));
  }
}
