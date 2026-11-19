import { useCallback, useEffect, useRef, useState } from 'react';

const AUTO_REFRESH_MS = 10 * 60_000;
/** Oltre questo tempo una richiesta si considera persa (es. app ripresa dopo essere stata in background). */
const TIMEOUT_MS = 30_000;
/** Al ritorno in primo piano si ricarica se l'ultimo caricamento è più vecchio di così. */
const RESUME_STALE_MS = 2 * 60_000;

/**
 * Carica un endpoint JSON all'avvio, ogni 10 minuti, al ritorno dell'app in primo piano e su richiesta.
 * In caso di errore tiene i dati precedenti. Una richiesta bloccata viene interrotta dopo 30 s,
 * così il pulsante di aggiornamento non resta disattivato.
 */
export function useFeed<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const lastLoad = useRef(0);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    lastLoad.current = Date.now();
    setLoading(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(ctrl.signal.aborted ? 'timeout' : e instanceof Error ? e.message : String(e));
    } finally {
      clearTimeout(timer);
      inFlight.current = false;
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    load();
    const t = setInterval(load, AUTO_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > RESUME_STALE_MS) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  return { data, loading, error, reload: load };
}
