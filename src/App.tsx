import { useCallback, useEffect, useMemo, useState } from 'react';
import { AttributionControl, MapContainer, Marker, Pane, TileLayer, useMap, useMapEvent } from 'react-leaflet';
import { ZoomButtons } from './ZoomButtons';
import L from 'leaflet';
import { RefreshCw, Search, Star } from 'lucide-react';
import type { Station } from '../server/types';
import type { StationsPayload } from '../server/stations';
import type { WebcamsPayload } from '../server/webcams';
import type { Place } from '../server/geocode';
import { useFeed } from './api';
import { clock } from './format';
import { nearest } from './geo';
import { matchStationCams } from './camMatch';
import { clusterLabel, placeIcon, stationIcon, webcamIcon } from './icons';
import { MarkerLayer } from './MarkerLayer';
import { LayerPanel, tempRange, useLayer, ZERO_HOURS } from './LayerPanel';
import { FreezingLayer } from './FreezingLayer';
import { WindFlowLayer } from './WindFlowLayer';
import type { WindGrid } from '../server/windgrid';
import type { FreezingGrid } from '../server/freezing';
import { SearchBar } from './SearchBar';
import { PlaceCard } from './PlaceCard';
import { isStale } from './format';
import { FavoritesPanel } from './FavoritesPanel';
import { type FavKind, useFavorites } from './favorites';
import { StationSheet } from './StationSheet';
import { WebcamSheet } from './WebcamSheet';

const BOUNDS = L.latLngBounds([44.7, 10.3], [47.2, 13.2]); // Veneto + Trentino con margine
/** Raggio "della zona": quali webcam disegnare sulla mappa e la webcam più vicina a una località cercata. */
const CAM_RADIUS_KM = 10;

// Attribuzioni richieste dalle licenze (CC-BY-SA mappa, CC BY 4.0 dati, link a Windy), in forma breve per il telefono.
const ATTRIBUTION =
  'Mappa © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' +
  ' · Dati <a href="https://www.arpa.veneto.it" title="Dati non validati, pubblicati in automatico">ARPAV</a>, <a href="https://www.meteotrentino.it">Meteotrentino</a> (CC BY 4.0)' +
  ' · Webcam <a href="https://www.windy.com/webcams">Windy.com</a> e proprietari indicati' +
  ' · Previsioni <a href="https://open-meteo.com">Open-Meteo</a> (CC BY 4.0)' +
  ' · Quote <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a> (Mapzen, SRTM, EU-DEM)';

const SOURCE_NAME: Record<string, string> = { arpav: 'ARPAV', meteotrentino: 'Meteotrentino', windy: 'Windy' };

// fly: arrivo dai preferiti → la mappa vola e avvicina; altrimenti sposta solo quanto basta
type Selection = { kind: FavKind; id: string; fly?: number } | null;
const FLY_ZOOM = 12;

/** Chiude la scheda toccando la mappa e porta il punto scelto nella parte visibile (sopra il pannello su telefono). */
function MapController({ point, fly, onClear }: { point: { lat: number; lon: number } | null; fly?: number; onClear: () => void }) {
  const map = useMap();
  useMapEvent('click', onClear);
  useEffect(() => {
    if (!point) return;
    const reveal = () => {
      const size = map.getSize();
      const phone = size.x < 760;
      const p = map.latLngToContainerPoint([point.lat, point.lon]);
      // area libera: su telefono la parte alta, su desktop a destra del pannello laterale
      const target = phone ? L.point(size.x / 2 + 28, size.y * 0.24) : L.point(460 + (size.x - 460) / 2, size.y / 2);
      const visible = phone ? p.y < size.y * 0.32 && p.y > 80 && p.x > 64 : p.x > 470;
      // panTo verso un centro assoluto (non panBy relativo): rieseguire l'effetto non somma gli spostamenti
      const center = map.latLngToContainerPoint(map.getCenter());
      if (!visible) map.panTo(map.containerPointToLatLng(center.add(p.subtract(target))), { animate: true, duration: 0.25 });
    };
    if (!fly) return reveal();
    map.flyTo([point.lat, point.lon], Math.max(map.getZoom(), FLY_ZOOM), { duration: 0.6 });
    map.once('moveend', reveal);
    return () => {
      map.off('moveend', reveal);
    };
  }, [point, fly, map]);
  return null;
}

export default function App() {
  const st = useFeed<StationsPayload>('/api/stations');
  const wc = useFeed<WebcamsPayload>('/api/webcams');
  const [sel, setSel] = useState<Selection>(null);
  const stations = st.data?.stations ?? [];

  // Solo le webcam "della zona": entro 10 km da una stazione di Veneto o Trentino (Windy restituisce tutto il Trentino-Alto Adige).
  const webcams = useMemo(() => {
    const all = wc.data?.webcams ?? [];
    return stations.length ? all.filter((c) => nearest(c, stations, CAM_RADIUS_KM)) : [];
  }, [wc.data, stations]);

  const [layer, setLayer] = useLayer();
  // Vento e neve mostrano solo le stazioni che misurano quel dato (meno ingombro, frecce leggibili);
  // la temperatura mostra tutte, quelle senza termometro come puntini toccabili.
  // La stazione selezionata resta sempre sulla mappa, anche se non ha il dato del layer.
  const selId = sel?.kind === 'station' ? sel.id : null;
  const shown = useMemo(() => {
    if (layer === 'temp' || layer === 'zero') return stations;
    const has = (s: Station) => (layer === 'snow' ? s.snowDepth : s.windSpeed) != null || s.id === selId;
    return stations.filter(has);
  }, [layer, stations, selId]);
  const withData = useMemo(
    () => stations.filter((s) => (layer === 'temp' || layer === 'zero' ? s.temp : layer === 'wind' ? s.windSpeed : s.snowDepth) != null).length,
    [layer, stations],
  );
  const icon = useCallback((s: Station, selected: boolean) => stationIcon(s, selected, layer), [layer]);

  // Zero termico sulla mappa: griglia di previsione caricata solo quando il layer è attivo
  const [zeroHour, setZeroHour] = useState(0);
  const [grid, setGrid] = useState<{ data: FreezingGrid | null; state: 'loading' | 'ok' | 'error' }>({ data: null, state: 'loading' });
  useEffect(() => {
    if (layer !== 'zero' || grid.data) return;
    let off = false;
    fetch('/api/freezing-grid')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: FreezingGrid) => !off && setGrid({ data: j, state: 'ok' }))
      .catch(() => !off && setGrid({ data: null, state: 'error' }));
    return () => {
      off = true;
    };
  }, [layer, grid.data]);
  // Linee del vento: griglia del modello caricata solo con il layer Vento attivo (e ricaricata se ha più di un'ora)
  const [windGrid, setWindGrid] = useState<{ data: WindGrid; at: number } | null>(null);
  const [windGridState, setWindGridState] = useState<'idle' | 'loading' | 'error'>('idle');
  useEffect(() => {
    if (layer !== 'wind' || (windGrid && Date.now() - windGrid.at < 3_600_000)) return;
    let off = false;
    setWindGridState('loading');
    fetch('/api/wind-grid')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: WindGrid) => {
        if (off) return;
        setWindGrid({ data: j, at: Date.now() });
        setWindGridState('idle');
      })
      .catch(() => !off && setWindGridState('error'));
    return () => {
      off = true;
    };
  }, [layer, windGrid]);
  // ora del modello più vicina ad adesso
  const windHour = windGrid ? Math.max(0, windGrid.data.times.findIndex((t) => t > Date.now() - 1_800_000)) : 0;
  const gridIdx = grid.data ? Math.min(ZERO_HOURS[zeroHour], grid.data.times.length - 1) : 0;
  const gridVals = grid.data?.values[gridIdx]?.filter((v): v is number => v != null) ?? [];
  const zero = {
    hour: zeroHour,
    onHour: setZeroHour,
    state: grid.state,
    at: grid.data?.times[gridIdx] ?? null,
    min: gridVals.length ? Math.round(Math.min(...gridVals) / 10) * 10 : null,
    max: gridVals.length ? Math.round(Math.max(...gridVals) / 10) * 10 : null,
  };
  // Scala temperatura della banda adattata ai valori freschi di oggi
  const range = useMemo(() => tempRange(stations.filter((s) => s.temp != null && !isStale(s)).map((s) => s.temp!)), [stations]);
  const clLabel = useCallback((items: Station[]) => clusterLabel(items, layer), [layer]);

  const station = sel?.kind === 'station' ? (stations.find((s) => s.id === sel.id) ?? null) : null;
  const cam = sel?.kind === 'webcam' ? (webcams.find((c) => c.id === sel.id) ?? null) : null;
  // Webcam della stazione: abbinamento severo (stesso posto, quota simile), mai "la più vicina nei dintorni"
  const camByStation = useMemo(() => matchStationCams(stations, webcams), [stations, webcams]);
  const stationCam = station ? (camByStation.get(station.id) ?? null) : null;
  const version = wc.data?.generatedAt ?? '';

  const reload = useCallback(() => {
    st.reload();
    wc.reload();
  }, [st.reload, wc.reload]);
  const clear = useCallback(() => setSel(null), []);
  const favs = useFavorites();
  const [favsOpen, setFavsOpen] = useState(false);
  const pickFav = useCallback((kind: FavKind, id: string) => {
    setSel({ kind, id, fly: Date.now() });
    if (matchMedia('(max-width: 759px)').matches) setFavsOpen(false); // su telefono il pannello coprirebbe la mappa (stessa soglia del CSS)
  }, []);
  // Ricerca: località scelta (segnaposto + riquadro con stazione e webcam più vicine)
  const [searchOpen, setSearchOpen] = useState(false);
  const [place, setPlace] = useState<(Place & { fly: number }) | null>(null);
  const placeNear = useMemo(
    () => (place ? { station: nearest(place, stations, 25), cam: nearest(place, webcams, CAM_RADIUS_KM) } : null),
    [place, stations, webcams],
  );
  const pickPlace = useCallback((p: Place) => {
    setSel(null);
    setPlace({ ...p, fly: Date.now() });
    setSearchOpen(false);
  }, []);
  const pickItem = useCallback((kind: FavKind, id: string) => {
    setPlace(null);
    setSearchOpen(false);
    setSel({ kind, id, fly: Date.now() });
  }, []);
  const clearAll = useCallback(() => {
    setSel(null);
    setPlace(null);
  }, []);
  // Esc chiude la scheda aperta (la ricerca gestisce già il suo Esc)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !searchOpen && clearAll();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [searchOpen, clearAll]);
  const point = station ?? cam ?? (sel ? null : place);
  const fly = sel?.fly ?? (sel ? undefined : place?.fly);

  // Avviso discreto: fonte che non risponde, o errore della chiamata al proxy. L'app continua con il resto.
  const notices: string[] = [];
  if (st.error) notices.push(st.data ? `Stazioni: mostro i dati delle ${clock(st.data.generatedAt)}` : 'Stazioni non disponibili');
  if (wc.error && !wc.data) notices.push('Webcam non disponibili');
  for (const e of [...(st.data?.errors ?? []), ...(wc.data?.errors ?? [])]) {
    if (/stazioni senza dati/.test(e.message)) continue;
    notices.push(`${SOURCE_NAME[e.source] ?? e.source}${/webcam/.test(e.message) ? ' (webcam)' : ''} non risponde`);
  }

  return (
    <div className={`app${favsOpen ? ' has-favs' : ''}`}>
      <header className="topbar">
        <h1>
          <span className="t-long">Meteo Veneto · Trentino</span>
          <span className="t-short" aria-hidden="true">Meteo V·T</span>
        </h1>
        <p className="topbar-time" aria-live="polite">
          {st.data ? (
            <>
              <span className="topbar-word">aggiornato </span><strong>{clock(st.data.generatedAt)}</strong>
              <span className="topbar-count">
                {' '}
                · {stations.length} stazioni · {webcams.length} webcam
              </span>
            </>
          ) : (
            'caricamento…'
          )}
        </p>
        <button className={`icon-btn${searchOpen ? ' is-on' : ''}`} onClick={() => setSearchOpen((o) => !o)} aria-expanded={searchOpen} aria-label="Cerca una località">
          <Search size={20} />
        </button>
        <button
          className={`icon-btn favs-btn${favsOpen ? ' is-on' : ''}`}
          onClick={() => setFavsOpen((o) => !o)}
          aria-expanded={favsOpen}
          aria-label={`Preferiti (${favs.list.length})`}
        >
          <Star size={20} fill={favs.list.length ? 'currentColor' : 'none'} />
          {favs.list.length > 0 && <span className="favs-count">{favs.list.length}</span>}
        </button>
        <button className="icon-btn" onClick={reload} disabled={st.loading || wc.loading} aria-label="Aggiorna i dati">
          <RefreshCw size={20} className={st.loading || wc.loading ? 'spin' : undefined} />
        </button>
      </header>
      {searchOpen && <SearchBar stations={stations} webcams={webcams} onPickPlace={pickPlace} onPickItem={pickItem} onClose={() => setSearchOpen(false)} />}
      {notices.length > 0 && (
        <p className="notice" role="status">
          {notices.join(' · ')}
        </p>
      )}

      <MapContainer className="map" center={[45.95, 11.85]} zoom={8} minZoom={7} maxBounds={BOUNDS.pad(0.6)} zoomControl={false} attributionControl={false}>
        <TileLayer url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png" subdomains="abc" maxZoom={17} attribution={ATTRIBUTION} />
        <AttributionControl prefix={false} />
        <ZoomButtons />
        {layer === 'zero' && grid.data && <FreezingLayer grid={grid.data} hour={gridIdx} />}
        {layer === 'wind' && windGrid && windGrid.data.times.length > 0 && <WindFlowLayer grid={windGrid.data} hour={windHour} />}
        <Pane name="cams" style={{ zIndex: 590 }} />
        <MarkerLayer
          items={webcams}
          pane="cams"
          minZoom={9}
          clusterSize={30}
          selectedId={sel?.kind === 'webcam' ? sel.id : null}
          icon={webcamIcon}
          clusterClass="cl cl--cam"
          clusterRadius={90}
          onSelect={(c) => setSel({ kind: 'webcam', id: c.id })}
        />
        <MarkerLayer<Station>
          items={shown}
          selectedId={station?.id ?? null}
          icon={icon}
          clusterClass="cl"
          clusterRadius={layer === 'snow' ? 24 : layer === 'wind' ? 40 : 64}
          clusterLabel={clLabel}
          onSelect={(s) => setSel({ kind: 'station', id: s.id })}
        />
        {place && <Marker position={[place.lat, place.lon]} icon={placeIcon} title={place.name} />}
        <MapController point={point} fly={fly} onClear={clearAll} />
      </MapContainer>

      <LayerPanel layer={layer} onChange={setLayer} count={withData} range={range} zero={zero} flow={windGridState} />
      {place && !sel && placeNear && (
        <PlaceCard place={place} station={placeNear.station} cam={placeNear.cam} version={version} onPick={pickItem} onClose={() => setPlace(null)} />
      )}

      {station && (
        <StationSheet station={station} cam={stationCam} version={version} onClose={clear} fav={favs.has('station', station.id)} onToggleFav={() => favs.toggle('station', station.id)} />
      )}
      {cam && <WebcamSheet cam={cam} version={version} onClose={clear} fav={favs.has('webcam', cam.id)} onToggleFav={() => favs.toggle('webcam', cam.id)} />}
      {favsOpen && (
        <FavoritesPanel
          favorites={favs.list}
          stations={stations}
          webcams={wc.data?.webcams ?? []}
          version={version}
          onPick={pickFav}
          onToggle={favs.toggle}
          onClose={() => setFavsOpen(false)}
        />
      )}
    </div>
  );
}
