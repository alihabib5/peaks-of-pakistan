// Route guides planned for launch and after, grouped by trip type.
// Only Makra Peak has a finished guide; the rest show a "planned" note on their peak page.
export const PLANNED: [string, [string, string][]][] = [
  ['Day hikes', [
    ['tilla-jogian', 'Bheat village to the hilltop temples'],
    ['miranjani', 'Nathia Gali to the summit'],
    ['mushkpuri', 'Nathia Gali to the summit'],
    ['ganga-choti', 'Sudhan Gali to the summit'],
    ['pir-chinasi', 'A road from Muzaffarabad reaches the top'],
  ]],
  ['Longer treks', [
    ['makra', 'Shogran to the summit'],
    ['musa-ka-musalla', 'Mandagucha to the summit, over several days'],
    ['rush', 'Hoper to Rush Lake and the summit'],
  ]],
  ['Base camp treks', [
    ['rakaposhi', 'Minapin to Hapakun and base camp'],
    ['nanga', 'Raikot Bridge to Fairy Meadows and base camp'],
    ['k2', 'Askole to Concordia and base camp'],
  ]],
  ['Guided climbs', [
    ['mingli-sar', 'Shimshal to Shimshal Pass and the summit'],
    ['khosar-gang', 'Sildi to base camp and the summit'],
  ]],
];

export const PLANNED_IDS = new Set(PLANNED.flatMap(([, list]) => list.map(([id]) => id)));

// Trip type and route line for each featured card.
export const TRIP: Record<string, [string, string]> = Object.fromEntries(
  PLANNED.flatMap(([type, list]) => list.map(([id, route]) => [id, [type.replace(/s$/, ''), route]])),
);
TRIP.makra = ['Full guide', TRIP.makra[1]];
TRIP.tirich = ['Expedition peak', 'In 3D only; no guide is planned'];

// The most visited peaks, in display order.
export const FEATURED = [
  'nanga', 'k2', 'makra', 'miranjani', 'mushkpuri', 'pir-chinasi', 'tilla-jogian',
  'ganga-choti', 'musa-ka-musalla', 'rakaposhi', 'rush', 'mingli-sar', 'khosar-gang', 'tirich',
];

// Notes shown on the peak pages of planned guides.
export const NOTES: Record<string, string> = {
  nanga: 'Planned stops: Raikot Bridge, Tato village, Fairy Meadows, Beyal Camp and Nanga Parbat base camp. Fairy Meadows gets its own stop, as many visitors end their trek there.',
  'pir-chinasi': 'A paved road reaches the top, so this gets a short visitor page rather than a trek guide.',
  'mingli-sar': 'A guided climb above 6,000 m. The page will describe the route and season, not teach the climb.',
  'khosar-gang': 'A guided climb with ice axe and crampons. Its height is often given as 6,400 m; the terrain supports 6,046 m.',
  'musa-ka-musalla': 'Sources give 4,060 to 4,080 m. A neighbouring top about 2 km north shows higher in the terrain data.',
};

// Labels placed on the home page's 3D scene.
export const HOME_TAGS: [string, string][] = [
  ['nanga', 'Nanga Parbat, 8,126 m'],
  ['chongra-peak', 'Chongra Peak'],
  ['shaigiri', 'Shaigiri'],
];
