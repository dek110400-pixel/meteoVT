// Test griglia del vento: conversioni offline + chiamata reale. Uso: npm run test:windgrid
import assert from 'node:assert/strict';
import { fetchWindGrid, parseWindGrid, toUV, WIND_GRID } from '../server/windgrid.js';
import { gridPoints } from '../server/freezing.js';

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
let [u, v] = toUV(36, 0); // vento da nord, 10 m/s → soffia verso sud
close(u, 0); close(v, -10);
[u, v] = toUV(36, 270); // da ovest → verso est
close(u, 10); close(v, 0);
const { lats, lons } = gridPoints(WIND_GRID);
assert.equal(lats.length, 304);
assert.deepEqual([lats[0], lons[0], lats.at(-1), lons.at(-1)], [44.8, 10.4, 47.05, 13.1]);
const now = Date.UTC(2026, 11, 12, 10, 20);
const pt = { hourly: { time: [Date.UTC(2026, 11, 12, 9) / 1000, Date.UTC(2026, 11, 12, 10) / 1000], wind_speed_10m: [18, 36], wind_direction_10m: [90, 180] } };
const g = parseWindGrid(Array.from({ length: 304 }, (_, i) => (i === 5 ? { hourly: { ...pt.hourly, wind_speed_10m: [null, null] } } : pt)), now);
assert.deepEqual(g.times, [Date.UTC(2026, 11, 12, 10)]); // le ore passate si scartano
close(g.v[0][0]!, 10); // da sud a 10 m/s → verso nord
assert.equal(g.u[0][5], null); // dato mancante resta null
assert.throws(() => parseWindGrid([{}]));
console.log('✓ controlli offline ok');

const t0 = Date.now();
const r = await fetchWindGrid();
const ok = r.u[0].filter((x) => x != null).length;
console.log(`${r.times.length} ore in ${((Date.now() - t0) / 1000).toFixed(1)} s · punti validi ora: ${ok}/304`);
