// A/B test: Urdu typeface.
//   A (control): Noto Nastaliq Urdu, a web font from Google Fonts.
//   B: Jameel Noori Nastaleeq Kasheeda, drawn as SVG from scripts/urdu-svg.py.
// B is used only at the places listed in URDU_FONT_FITS; everywhere else both variants show A.
export const URDU_FONT_TEST = 'urdu_font';

// Production setting:
//   'b'    every visitor sees Jameel Noori headings (chosen for launch)
//   'a'    every visitor sees Noto Nastaliq everywhere
//   'test' visitors are split 50/50 and A/B events are recorded (see README, A/B test)
export const URDU_FONT_MODE: 'a' | 'b' | 'test' = 'b';

export type UrduPlace = 'hero' | 'section' | 'peak' | 'guide';

// Jameel Noori is used for headings and peak names (peak pages and the Makra guide card).
// At peak-name size its strokes are thickened in CSS (.ur-j path) so short names stay legible.
export const URDU_FONT_FITS = new Set<UrduPlace>(['hero', 'section', 'peak', 'guide']);

// Jameel Noori draws smaller than Noto Nastaliq at the same font size; this matches their visual size.
export const URDU_SVG_SCALE: Record<UrduPlace, number> = { hero: 1.5, section: 1.5, peak: 1.5, guide: 1.5 };
