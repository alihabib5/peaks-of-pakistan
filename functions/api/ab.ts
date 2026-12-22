// Cloudflare Pages Function: receives A/B events and stores them in Workers Analytics Engine.
// Setup: in the Pages project, add an Analytics Engine binding named AB_EVENTS, then build
// with PUBLIC_AB_ENDPOINT=/api/ab. See README, "A/B test", for the results query.
interface Env { AB_EVENTS?: { writeDataPoint(p: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void } }

const EVENTS = new Set(['ab_exposure', 'ab_click', 'ab_scroll', 'ab_engaged']);
const clip = (v: unknown, n = 80) => String(v ?? '').slice(0, n);

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  let ev: Record<string, unknown>;
  try {
    ev = await request.json();
  } catch {
    return new Response('bad json', { status: 400 });
  }
  if (!EVENTS.has(ev.event as string) || (ev.variant !== 'a' && ev.variant !== 'b')) return new Response('ignored', { status: 202 });
  env.AB_EVENTS?.writeDataPoint({
    indexes: [clip(ev.test, 32)],
    // blob1 event, blob2 variant, blob3 page, blob4 visitor id, blob5 click target
    blobs: [clip(ev.event), clip(ev.variant, 1), clip(ev.page, 120), clip(ev.vid, 40), clip(ev.target)],
    // double1 seconds engaged, double2 scroll depth
    doubles: [Number(ev.seconds) || 0, Number(ev.depth) || 0],
  });
  return new Response(null, { status: 204 });
};
