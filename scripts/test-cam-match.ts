// Test offline dell'abbinamento webcam ↔ stazione. Uso: npm run test:cammatch
import assert from 'node:assert/strict';
import { matchStationCams, nameTokens } from '../src/camMatch';
import type { Station, Webcam } from '../server/types';

const st = (id: string, name: string, lat: number, lon: number, elevation: number) =>
  ({ id, name, lat, lon, elevation, source: 'arpav', province: 'BL' }) as Station;
const cam = (id: string, name: string, lat: number, lon: number, elevation: number | null) =>
  ({ id, name, lat, lon, elevation, source: 'windy', imageUrl: 'x', pageUrl: 'y', updatedAt: null }) as Webcam;
// ~0.009° di latitudine ≈ 1 km
const S = [
  st('a', 'Passo Rolle', 46.2970, 11.7870, 2000),
  st('b', 'Feltre', 46.0150, 11.9100, 270),
  st('c', 'Cima Pradazzo', 46.3560, 11.8270, 2200),
];
const C = [
  cam('w1', 'San Martino di Castrozza: Passo Rolle', 46.3150, 11.7870, 1980), // 2 km, stesso nome, quota simile → a
  cam('w2', 'Fondovalle', 46.2985, 11.7880, 1450),                            // 170 m ma 550 m sotto → scartata
  cam('w3', 'Feltre centro', 46.0230, 11.9100, 280),                          // 0,9 km, quota simile → b
  cam('w4', 'Belluno', 46.1400, 12.2100, 390),                                // lontana → nessuno
  cam('w5', 'Pale di San Martino', 46.3620, 11.8270, null),                   // 0,7 km senza quota → scartata (> 0,5 km)
];
const m = matchStationCams(S, C);
assert.equal(m.get('a')?.item.id, 'w1');
assert.equal(m.get('a')?.sameName, true);
assert.equal(m.get('b')?.item.id, 'w3');
assert.equal(m.has('c'), false, 'senza quota e a 700 m: nessuna webcam');
assert.deepEqual([...nameTokens('Passo Rolle')], ['rolle']);

// Una webcam tra due stazioni vicine va solo alla più vicina
const S2 = [st('x', 'Alfa', 46.0, 11.0, 500), st('y', 'Beta', 46.0108, 11.0, 520)];
const m2 = matchStationCams(S2, [cam('k', 'Gamma', 46.0072, 11.0, 510)]);
assert.equal(m2.get('y')?.item.id, 'k');
assert.equal(m2.has('x'), false, 'la stessa webcam non compare su due stazioni');
console.log('✓ abbinamento webcam–stazione ok');
