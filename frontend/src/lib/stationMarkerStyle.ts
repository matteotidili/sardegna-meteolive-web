/** Select a readable foreground for the existing meteorological value colour. */
export function stationMarkerTextColor(background: string): "#000000" | "#FFFFFF" {
  const hex = background.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!hex) return "#FFFFFF";
  const channels = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / 0.05;
  return darkContrast >= whiteContrast ? "#000000" : "#FFFFFF";
}
