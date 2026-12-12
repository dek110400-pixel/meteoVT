// Linee del vento animate (stile Windy) per il layer Vento: particelle trasportate dal vento previsto dal modello,
// che lasciano una scia. Disegnate su un canvas nel pane "windflow", sotto i simboli delle stazioni.
// Niente librerie esterne: interpolazione bilineare della griglia u/v e un ciclo requestAnimationFrame
// (che il browser sospende da solo quando la pagina non è in vista).
import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import type { WindGrid } from '../server/windgrid';
import { freezingAt as bilinear } from '../server/freezing';
import { WIND_CLASSES } from './scales';

interface Props {
  grid: WindGrid;
  hour: number; // indice in grid.times
}

const PX_PER_MS = 0.22; // spostamento a schermo per fotogramma, per ogni m/s di vento
const FADE = 0.92; // quanto resta della scia a ogni fotogramma
const MAX_DPR = 2;
// colori delle classi del layer Vento, un po' trasparenti per non coprire la carta
const COLORS = WIND_CLASSES.map((c) => `${c.color}bf`);
const classOf = (ms: number) => {
  const kmh = ms * 3.6;
  return WIND_CLASSES.findIndex((c) => kmh < c.max);
};

interface P { x: number; y: number; age: number; max: number }

export function WindFlowLayer({ grid, hour }: Props) {
  const map = useMap();
  const data = useRef({ grid, hour });
  data.current = { grid, hour };

  useEffect(() => {
    const pane = map.getPane('windflow') ?? map.createPane('windflow');
    pane.style.zIndex = '360'; // sopra la base topografica, sotto i simboli
    pane.style.pointerEvents = 'none';
    const canvas = L.DomUtil.create('canvas', 'windflow', pane) as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1;
    let parts: P[] = [];
    let raf = 0;

    const wind = (x: number, y: number): [number, number] | null => {
      const { grid: g, hour: i } = data.current;
      const ll = map.containerPointToLatLng([x, y]);
      const u = bilinear(g, g.u[i] ?? [], ll.lat, ll.lng);
      const v = bilinear(g, g.v[i] ?? [], ll.lat, ll.lng);
      return u == null || v == null ? null : [u, v];
    };
    const spawn = (p: P) => {
      p.x = Math.random() * w;
      p.y = Math.random() * h;
      p.age = 0;
      p.max = 40 + Math.random() * 60;
    };

    // Ricomincia da capo: dopo ogni spostamento o zoom il canvas torna nell'angolo in alto a sinistra della mappa
    const reset = () => {
      const size = map.getSize();
      dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
      w = size.x;
      h = size.y;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      const n = Math.round(Math.min(2200, (w * h) / 380)); // densità costante, con un tetto per i telefoni
      parts = Array.from({ length: n }, () => {
        const p = { x: 0, y: 0, age: 0, max: 0 };
        spawn(p);
        p.age = Math.random() * p.max; // età sfalsate: niente "ondata" tutta insieme
        return p;
      });
    };

    const step = () => {
      // dissolve la scia esistente
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = `rgba(0,0,0,${FADE})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      // un tracciato per classe di intensità: pochi cambi di colore = disegno veloce
      const paths = COLORS.map(() => new Path2D());
      for (const p of parts) {
        const uv = p.age++ < p.max ? wind(p.x, p.y) : null;
        if (!uv) {
          spawn(p);
          continue;
        }
        const nx = p.x + uv[0] * PX_PER_MS;
        const ny = p.y - uv[1] * PX_PER_MS; // a schermo y cresce verso sud
        if (nx < 0 || ny < 0 || nx > w || ny > h) {
          spawn(p);
          continue;
        }
        const path = paths[classOf(Math.hypot(uv[0], uv[1]))];
        path.moveTo(p.x, p.y);
        path.lineTo(nx, ny);
        p.x = nx;
        p.y = ny;
      }
      paths.forEach((path, i) => {
        ctx.strokeStyle = COLORS[i];
        ctx.stroke(path);
      });
    };

    const loop = () => {
      step();
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      reset();
      canvas.style.visibility = 'visible';
      if (still) for (let i = 0; i < 40; i++) step(); // movimento ridotto: un'immagine ferma delle linee
      else loop();
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      canvas.style.visibility = 'hidden'; // durante lo spostamento le scie non seguirebbero la carta
    };

    map.on('movestart zoomstart', stop);
    map.on('moveend zoomend resize', start);
    start();
    return () => {
      stop();
      map.off('movestart zoomstart', stop);
      map.off('moveend zoomend resize', start);
      canvas.remove();
    };
  }, [map]);

  return null;
}
