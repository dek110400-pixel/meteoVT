// Vento previsto (10 m) su una griglia regolare che copre Veneto e Trentino (Open-Meteo, modello ICON).
// Serve alle linee di flusso animate del layer Vento. Vedi DATA_SOURCES.md, sezione "Linee del vento".
import { gridPoints } from './freezing.js';
import { fetchText } from './util.js';

export interface WindGrid {
  lat0: number; // latitudine della prima riga (sud)
  lon0: number; // longitudine della prima colonna (ovest)
  step: number; // passo in gradi
  rows: number;
  cols: number;
  times: number[]; // ms UTC, una per ora
  /** Componenti verso est (u) e verso nord (v) in m/s: u[ora][riga * cols + colonna]. null = dato mancante. */
  u: (number | null)[][];
  v: (number | null)[][];
}

// 16 × 19 = 304 punti, 44.8–47.05 N, 10.4–13.1 E (passo ~15 km: abbastanza per seguire le valli principali)
export const WIND_GRID = { lat0: 44.8, lon0: 10.4, step: 0.15, rows: 16, cols: 19 };

/** Velocità (km/h) e direzione di provenienza (gradi) → componenti u, v in m/s nel verso in cui soffia. */
export function toUV(kmh: number, fromDeg: number): [number, number] {
  const s = kmh / 3.6;
  const r = (fromDeg * Math.PI) / 180;
  return [-s * Math.sin(r), -s * Math.cos(r)];
}

/** Risposta multi-punto di Open-Meteo (stesso ordine dei punti) → griglia u/v per ora, dall'ora corrente in poi. */
export function parseWindGrid(json: unknown, now = Date.now(), hours = 24, g = WIND_GRID): WindGrid {
  const arr = Array.isArray(json) ? json : [json];
  if (arr.length !== g.rows * g.cols) throw new Error(`attesi ${g.rows * g.cols} punti, ricevuti ${arr.length}`);
  const t: number[] = (arr[0] as any)?.hourly?.time?.map((s: number) => s * 1000) ?? [];
  const from = Math.floor(now / 3_600_000) * 3_600_000;
  const idx = t.map((tt, i) => [tt, i] as const).filter(([tt]) => tt >= from && tt <= from + hours * 3_600_000);
  const comp = (i: number, k: 0 | 1) =>
    arr.map((p: any) => {
      const s = p?.hourly?.wind_speed_10m?.[i];
      const d = p?.hourly?.wind_direction_10m?.[i];
      if (typeof s !== 'number' || typeof d !== 'number' || !Number.isFinite(s) || !Number.isFinite(d)) return null;
      return Math.round(toUV(s, d)[k] * 100) / 100;
    });
  return { ...g, times: idx.map(([tt]) => tt), u: idx.map(([, i]) => comp(i, 0)), v: idx.map(([, i]) => comp(i, 1)) };
}

export async function fetchWindGrid(): Promise<WindGrid> {
  const { lats, lons } = gridPoints(WIND_GRID);
  const q = new URLSearchParams({
    latitude: lats.join(','),
    longitude: lons.join(','),
    hourly: 'wind_speed_10m,wind_direction_10m',
    models: 'icon_seamless',
    forecast_days: '2',
    timezone: 'GMT',
    timeformat: 'unixtime',
  });
  const json = JSON.parse(await fetchText(`https://api.open-meteo.com/v1/forecast?${q}`, 'utf-8', 20_000));
  if ((json as any)?.error) throw new Error(`Open-Meteo: ${(json as any).reason ?? 'errore'}`);
  return parseWindGrid(json);
}

// Cache 3 ore (la griglia copre 24 ore e il client sceglie l'ora corrente): 304 punti × 8 = ~2.400 punti al giorno,
// che con lo zero termico (~2.900) resta sotto il limite gratuito di Open-Meteo di 10.000 al giorno.
let cache: { at: number; data: Promise<WindGrid> } | null = null;
export function getWindGrid(): Promise<WindGrid> {
  if (!cache || Date.now() - cache.at > 3 * 3_600_000) {
    const data = fetchWindGrid();
    cache = { at: Date.now(), data };
    data.catch(() => (cache = null));
  }
  return cache.data;
}
