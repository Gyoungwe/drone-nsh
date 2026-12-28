import { palette } from "../../../theme";

const paths = [
  "M3 5Q8 3 12 7Q16 3 21 5V19Q16 17 12 21Q8 17 3 19ZM12 7V21M6 9L9 10M15 10L18 9M6 13L9 14",
  "M5 2C5 13 19 11 19 22M19 2C19 13 5 11 5 22M6 5H18M8 9H16M8 15H16M6 19H18",
  "M12 2L21 7V17L12 22L3 17V7ZM3 7L12 12L21 7M12 12V22M7 5L16 10",
  "M9 3H15V9H21V15H15V21H9V15H3V9H9ZM4 12H9L11 10L13 14L15 12H20",
  "M9 15L15 9M8 10L5 13A4 4 0 0 0 11 19L14 16M10 8L13 5A4 4 0 0 1 19 11L16 14",
  "M3 4H21V20H3ZM3 9H21M9 9V20M13 16L15 13L17 15L19 12",
  "M6 10V7A6 6 0 0 1 18 7V10M4 10H20V22H4ZM12 14V18"
];

export function packIcon(index: number) {
  const p = palette();
  const stroke = [p.primary, p.chartSeries[3], p.info, p.chartSeries[1], p.ok, p.chartSeries[0], p.inkMuted][index];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.55"><path d="${paths[index]}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
