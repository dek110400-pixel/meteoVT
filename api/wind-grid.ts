// Vercel Serverless Function: GET /api/wind-grid — vento previsto su griglia (u/v in m/s), prossime 24 ore
import { getWindGrid } from '../server/windgrid.js';

export async function GET(): Promise<Response> {
  try {
    return Response.json(await getWindGrid(), { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=3600' } });
  } catch (e) {
    return Response.json({ error: `vento su griglia non disponibile: ${e instanceof Error ? e.message : e}` }, { status: 502 });
  }
}
