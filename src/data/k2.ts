import route from './k2-route.json';

// The K2 base camp trek: OpenStreetMap trail traced onto Copernicus terrain (scripts/copernicus.py).
// Each route point is [row, column, height m, km from Askole].
export const ROUTE = route as [number, number, number, number][];
export const KM = ROUTE[ROUTE.length - 1][3];
export const K2_E = 8611;

const near = (k: number) => ROUTE.reduce((a, r) => (Math.abs(r[3] - k) < Math.abs(a[3] - k) ? r : a));

export interface Stop {
  k: number; // km from Askole
  n: string; // name
  t: string; // text
  c: [number, number, number, number]; // camera: heading in degrees, distance, height, and how far above the marker it aims
  e: number; // height, m
}

export const STOPS: Stop[] = ([
  { k: 0, n: 'Askole', t: 'The last village. Trekkers meet their porters here and set off up the Braldu valley.', c: [-120, 1.3, 0.5, 0.1] },
  { k: 18.2, n: 'Jhola', t: 'A riverside camp where the Dumordo valley comes in from the north. Some jeeps are now reported to drive this far. Ask in Skardu before you plan on it.', c: [-140, 0.95, 0.35, 0.05] },
  { k: 38.5, n: 'Paiju', t: 'The last camp before the ice. The national park advises a rest day here, so your body can get used to the height.', c: [-105, 0.95, 0.27, 0.13] },
  { k: 50.3, n: 'Khoburtse', t: 'The trail is now beside the Baltoro Glacier, with the granite walls of the Trango group across the ice.', c: [-120, 0.95, 0.3, 0.14] },
  { k: 55.6, n: 'Urdukas', t: 'A grassy shelf above the glacier, facing the Trango Towers. After this, camps are on the ice.', c: [108, 0.9, 0.32, 0.1] },
  { k: 67, n: 'Goro II', t: 'A cold camp on the glacier itself. You walk on rubble with ice underneath, so the going is slow.', c: [-68, 0.95, 0.27, 0.13] },
  { k: 77.9, n: 'Concordia', t: 'Two great glaciers meet here. K2 rises about 15 km to the north, with Broad Peak on its right.', c: [184, 1.3, 0.42, 0.2] },
  { k: 85.2, n: 'Broad Peak base camp', t: 'Tents on the rubble of the Godwin-Austen Glacier, right below Broad Peak.', c: [179, 0.92, 0.26, 0.13] },
  { k: KM, n: 'K2 base camp', t: 'The end of the trek, at the foot of the south face. The summit is still more than 3,600 m above you.', c: [184, 0.92, 0.27, 0.15] },
] as Omit<Stop, 'e'>[]).map((s) => ({ ...s, e: near(s.k)[2] }));

export const START_E = ROUTE[0][2];
export const END_E = STOPS[STOPS.length - 1].e;

// Peaks named in the scene while the walker is between two stops (0 is the opening view).
export const PEAK_TAGS: { id: string; show: [number, number] }[] = [
  { id: 'k2', show: [0, 0.4] },
  { id: 'paiju-peak', show: [2.6, 3.4] },
  { id: 'great-trango-tower', show: [3.6, 5.4] },
  { id: 'k2', show: [6.4, 9] },
];
