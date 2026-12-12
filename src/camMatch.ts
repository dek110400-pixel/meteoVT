// Abbinamento webcam ↔ stazione: la scheda di una stazione mostra una webcam solo se è davvero "quella della stazione".
// Nessuna fonte collega le webcam alle stazioni, quindi l'abbinamento è geometrico ma severo:
//  · distanza piccola (stesso posto, non "nei dintorni")
//  · quota simile (niente webcam di fondovalle su una stazione in quota, e viceversa)
//  · ogni webcam va al massimo a UNA stazione (la più vicina), così due stazioni non mostrano la stessa immagine
// Se nessuna webcam passa i controlli, la scheda non mostra nessuna webcam: meglio niente che il posto sbagliato.
import type { Station, Webcam } from '../server/types';
import { km } from './geo';

/** Soglie (in un posto solo, per poterle ritoccare). */
export const MATCH = {
  /** Distanza massima con quota della webcam nota. */
  maxKm: 1.5,
  /** Distanza massima se la quota della webcam non è nota: in quel caso pretendo che sia praticamente sul posto. */
  maxKmNoElevation: 0.5,
  /** Distanza massima se il nome della webcam contiene il nome del luogo della stazione (es. "Passo Rolle"). */
  maxKmSameName: 3,
  /** Differenza di quota massima (m). */
  maxDeltaM: 150,
  /** Differenza di quota massima (m) con nome in comune. */
  maxDeltaMSameName: 200,
};

export interface CamMatch {
  item: Webcam;
  km: number;
  /** Differenza di quota webcam − stazione (m), null se la quota della webcam non è nota. */
  deltaM: number | null;
  sameName: boolean;
}

// Parole troppo comuni per dire che due nomi indicano lo stesso posto.
const STOP = new Set([
  'monte', 'passo', 'malga', 'rifugio', 'lago', 'valle', 'val', 'cima', 'forcella', 'colle', 'col', 'piana', 'pian', 'piano',
  'alpe', 'bosco', 'ponte', 'porto', 'santa', 'santo', 'san', 'sant', 'della', 'delle', 'dello', 'degli', 'del', 'dei', 'di',
  'webcam', 'live', 'view', 'panorama', 'vista', 'centro', 'paese', 'hotel', 'camping', 'diga', 'ski', 'area', 'resort',
  'stazione', 'meteo', 'loc', 'localita', 'frazione', 'nord', 'sud', 'est', 'ovest', 'alto', 'alta', 'basso', 'bassa',
  'veneto', 'trentino', 'dolomiti', 'dolomites', 'italy', 'italia',
]);

/** Parole significative di un nome: minuscole, senza accenti, almeno 4 lettere, non generiche. */
export function nameTokens(name: string): Set<string> {
  const plain = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return new Set(plain.split(/[^a-z]+/).filter((w) => w.length >= 4 && !STOP.has(w)));
}

const shareName = (a: Set<string>, b: Set<string>) => [...a].some((w) => b.has(w));

/** Il candidato passa i controlli? Restituisce il match o null. */
export function check(s: Station, c: Webcam, sTok: Set<string> = nameTokens(s.name)): CamMatch | null {
  const d = km(s, c);
  if (d > MATCH.maxKmSameName) return null;
  const sameName = shareName(sTok, nameTokens(c.name));
  const deltaM = c.elevation == null ? null : Math.round(c.elevation - s.elevation);
  const ok =
    deltaM == null
      ? d <= MATCH.maxKmNoElevation
      : sameName
        ? d <= MATCH.maxKmSameName && Math.abs(deltaM) <= MATCH.maxDeltaMSameName
        : d <= MATCH.maxKm && Math.abs(deltaM) <= MATCH.maxDeltaM;
  return ok ? { item: c, km: d, deltaM, sameName } : null;
}

/** Il migliore tra due match: prima il nome in comune, poi la distanza. */
const better = (a: CamMatch, b: CamMatch) => (a.sameName !== b.sameName ? a.sameName : a.km < b.km);

/** Mappa id stazione → webcam della stazione. Le stazioni senza una webcam affidabile non compaiono. */
export function matchStationCams(stations: Station[], webcams: Webcam[]): Map<string, CamMatch> {
  const tokens = new Map(stations.map((s) => [s.id, nameTokens(s.name)]));
  // 1) per ogni webcam, la sola stazione a cui può appartenere (quella con il match migliore)
  const owner = new Map<string, { s: Station; m: CamMatch }>();
  for (const c of webcams) {
    for (const s of stations) {
      if (Math.abs(s.lat - c.lat) > 0.03) continue; // scarto veloce: 0.03° ≈ 3,3 km
      const m = check(s, c, tokens.get(s.id));
      if (!m) continue;
      const cur = owner.get(c.id);
      if (!cur || better(m, cur.m)) owner.set(c.id, { s, m });
    }
  }
  // 2) per ogni stazione, la migliore tra le webcam che le appartengono
  const out = new Map<string, CamMatch>();
  for (const { s, m } of owner.values()) {
    const cur = out.get(s.id);
    if (!cur || better(m, cur)) out.set(s.id, m);
  }
  return out;
}
