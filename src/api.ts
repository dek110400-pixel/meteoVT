import { useCallback, useEffect, useRef, useState } from 'react';

const AUTO_REFRESH_MS = 10 * 60_000;

/** Carica un endpoint JSON all'avvio, ogni 10 minuti e su richiesta. In caso di errore tiene i dati precedenti. */
export function useFeed<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const loadedAt = useRef(0); // ora dell'ultimo caricamento riuscito

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData(await res.json());
      setError(null);
      loadedAt.current = Date.now();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [url]);

  // Ogni 10 minuti, ma solo con la pagina in vista; quando l'app torna in primo piano (es. riaperta dalla Home
  // dell'iPhone, dove i timer restano fermi in background) ricarica subito se i dati hanno più di 10 minuti.
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && Date.now() - loadedAt.current >= AUTO_REFRESH_MS && load();
    refresh();
    const t = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  return { data, loading, error, reload: load };
}
