// The map images drawn by scripts/map.py: boxes are west, south, east, north, and must match that script.
export const BOX = [60.6, 23.6, 77.9, 37.2] as const;
export const NORTH = [70.9, 33.3, 77.9, 37.2] as const; // sharper sheet, loaded only after zooming in
export const CW = 2000;
export const CH = CW / (((BOX[2] - BOX[0]) * Math.cos((30.4 * Math.PI) / 180)) / (BOX[3] - BOX[1]));
export const mx = (lo: number) => +(((lo - BOX[0]) / (BOX[2] - BOX[0])) * CW).toFixed(1);
export const my = (la: number) => +(((BOX[3] - la) / (BOX[3] - BOX[1])) * CH).toFixed(1);

// Cities for orientation: name, latitude, longitude, zoom from which it shows (0 = always).
export const CITIES: [string, number, number, number][] = [
  ['Islamabad', 33.69, 73.05, 0], ['Karachi', 24.86, 67.01, 0], ['Lahore', 31.55, 74.34, 0],
  ['Quetta', 30.18, 66.99, 0], ['Peshawar', 34.01, 71.56, 0],
  ['Gilgit', 35.92, 74.31, 0.6], ['Skardu', 35.3, 75.63, 0.6], ['Chitral', 35.85, 71.79, 0.6],
];
