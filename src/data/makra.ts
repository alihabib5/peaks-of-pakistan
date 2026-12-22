import { TERRAIN } from '../lib/peaks';

// The Makra Peak route guide: OpenStreetMap trail traced onto the terrain model.
// Each route point is [row, column, height m, km from Shogran].
export const ROUTE = TERRAIN.makra.route!;
export const KM = ROUTE[ROUTE.length - 1][3];
export const SUMMIT = 3885;
const TRAILHEAD_KM = 4.918; // where the road track ends

const near = (k: number) => ROUTE.reduce((a, r) => (Math.abs(r[3] - k) < Math.abs(a[3] - k) ? r : a));
const dip = ROUTE.filter((r) => r[3] > TRAILHEAD_KM).reduce((a, r) => (r[2] < a[2] ? r : a));

export interface Stop {
  k: number; // km from Shogran
  n: string; // name
  t: string; // text
  c: [number, number, number]; // camera: heading in degrees, distance, height
  e: number; // height, m
}

export const STOPS: Stop[] = ([
  { k: 0, n: 'Shogran', t: 'The route starts at the hill village of Shogran and follows a road track up the slope.', c: [-28, 3.4, 1.5] },
  { k: TRAILHEAD_KM, n: 'Start of the trail', t: 'The road track ends here and the footpath begins. Makra stands straight ahead to the south.', c: [-20, 3, 1.1] },
  { k: dip[3], n: 'The dip', t: 'The path loses a little height before the long ridge. You climb this back on the way home.', c: [28, 2.9, 1.2] },
  { k: 8.04, n: 'The long ridge', t: 'Easy angles along the crest, with the ground falling away on both sides.', c: [48, 3, 1.1] },
  { k: 8.9, n: 'Foot of the final climb', t: 'The path turns steep. Most of the height still to gain comes in the last two kilometres.', c: [24, 2.4, 0.8] },
  { k: KM, n: 'Summit', t: 'The top of Makra, on the line between the Kaghan Valley and Azad Kashmir.', c: [-150, 3.3, 1.3] },
] as Omit<Stop, 'e'>[]).map((s) => ({ ...s, e: near(s.k)[2] }));
STOPS[5].e = SUMMIT;

export const START_E = ROUTE[0][2];
export const GAIN = SUMMIT - START_E;
export const TRAILHEAD = TRAILHEAD_KM;
