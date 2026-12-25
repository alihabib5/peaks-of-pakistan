// The 24-hour light of the 3D guides: a simple day with sunrise at 6 and sunset at 18, then a full moon.
export interface DayLight {
  dir: [number, number, number]; // towards the sun or moon: east, up, south
  power: number; // strength of that light, 0 to 1
  moon: boolean;
  high: number; // 0 with the sun on the horizon, 1 once it is well up
  night: number; // 0 by day, 1 in full night
}

const MOON = 0.32; // moonlight against sunlight; far brighter than real, so the trail stays readable
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const clock = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export const partOfDay = (h: number) =>
  h < 5 || h >= 19.5 ? 'Night' : h < 6.5 ? 'Dawn' : h < 12 ? 'Morning' : h < 17.5 ? 'Afternoon' : 'Dusk';

export function lightAt(h: number): DayLight {
  const angle = ((h - 6) / 12) * Math.PI, sun = Math.sin(angle);
  const moon = sun < -0.18, a = moon ? angle - Math.PI : angle, rise = Math.sin(a);
  const up = Math.max(0.07, rise * 0.95);
  return {
    dir: [Math.cos(a), up, Math.max(0.15, rise * 0.6)],
    // the sun fades out just after sunset, and only then does the moon fade in, so the light never jumps
    power: moon ? MOON * smooth(0.18, 0.5, rise) : 1 - smooth(0, 0.18, -sun),
    moon,
    high: moon ? 0 : Math.min(1, Math.max(0, (up - 0.07) / 0.55)),
    night: smooth(0, 0.5, -sun),
  };
}
