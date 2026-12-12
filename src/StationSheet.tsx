import { X } from 'lucide-react';
import { StarButton } from './StarButton';
import type { Station } from '../server/types';
import type { CamMatch } from './camMatch';
import { age, cardinalWord, fmt, isStale, SOURCE_LABEL, when } from './format';
import { WindArrow } from './WindArrow';
import { WebcamImage } from './WebcamImage';
import { HistoryCharts } from './HistoryCharts';
import { nowValue, useForecast } from './useForecast';

/** "Passo Rolle · 1.990 m · a 300 m": nome e quota, così si sa sempre quale webcam si sta guardando. */
function camCaption(c: CamMatch): string {
  const dist = c.km < 1 ? `${Math.round(c.km * 100) * 10} m` : `${c.km.toLocaleString('it-IT', { maximumFractionDigits: 1 })} km`;
  const quota = c.item.elevation != null ? ` · ${Math.round(c.item.elevation).toLocaleString('it-IT')} m` : '';
  return `${c.item.name}${quota} · a ${dist}`;
}

const nd = (v: number | null) => (v == null ? 'nd' : '');

interface Props {
  station: Station;
  /** Webcam della stazione (stesso posto e quota simile), se esiste: vedi camMatch.ts. */
  cam: CamMatch | null;
  version: string;
  onClose: () => void;
  fav: boolean;
  onToggleFav: () => void;
}

export function StationSheet({ station: s, cam, version, onClose, fav, onToggleFav }: Props) {
  const stale = isStale(s);
  const { forecast, state: fcState } = useForecast(s.lat, s.lon, s.elevation);
  const zero = nowValue(forecast?.freezing);
  return (
    <section className="sheet" aria-label={`Stazione ${s.name}`}>
      {cam && (
        // key: cambiando stazione il componente riparte da zero (niente immagine o stato della webcam precedente)
        <WebcamImage key={cam.item.id} cam={cam.item} version={version} caption={camCaption(cam)} />
      )}
      <header className="sheet-head">
        <div>
          <h2>{s.name}</h2>
          <p className="sheet-meta">
            {s.elevation} m · {s.province} · {SOURCE_LABEL[s.source]}
          </p>
        </div>
        <StarButton on={fav} name={s.name} onToggle={onToggleFav} />
        <button className="icon-btn" onClick={onClose} aria-label="Chiudi">
          <X size={22} />
        </button>
      </header>

      <p className={`sheet-time${stale ? ' is-stale' : ''}`}>
        {stale ? 'Dato vecchio · ' : 'Ultimo dato '}
        <strong>{when(s.updatedAt)}</strong>
        {s.updatedAt && <span> ({age(s.updatedAt)})</span>}
      </p>

      <dl className={`readings${stale ? ' is-stale' : ''}`}>
        <div className="r r--wide">
          <dt>Temperatura</dt>
          <dd className={`r-big ${nd(s.temp)}`}>{fmt(s.temp, '°')}</dd>
        </div>
        {/* vento e raffica nella prima riga: per l'uso in montagna e negli sport di vento contano subito dopo la temperatura */}
        <div className="r r--wind">
          <dt>Vento{s.windDir != null && ` da ${cardinalWord(s.windDir)}`}</dt>
          <dd className={nd(s.windSpeed)}>
            {s.windDir != null && <WindArrow deg={s.windDir} />}
            {fmt(s.windSpeed)}
            {s.windSpeed != null && <small> km/h</small>}
          </dd>
        </div>
        <div className="r">
          <dt>Raffica</dt>
          <dd className={nd(s.windGust)}>
            {fmt(s.windGust)}
            {s.windGust != null && <small> km/h</small>}
          </dd>
        </div>
        <div className="r">
          <dt>Umidità</dt>
          <dd className={nd(s.humidity)}>{fmt(s.humidity, '%')}</dd>
        </div>
        <div className="r">
          <dt>Pioggia 1 h</dt>
          <dd className={nd(s.rain1h)}>{fmt(s.rain1h, ' mm')}</dd>
        </div>
        <div className="r">
          <dt>Pioggia oggi</dt>
          <dd className={nd(s.rain)}>{fmt(s.rain, ' mm')}</dd>
        </div>
        {s.snowDepth != null && (
          <div className="r">
            <dt>Neve al suolo</dt>
            <dd>{fmt(s.snowDepth, ' cm')}</dd>
          </div>
        )}
        <div className="r r--zero">
          <dt>Zero termico · previsione</dt>
          <dd className={nd(zero)}>
            {zero == null ? (fcState === 'loading' ? '…' : 'n.d.') : `${fmt(Math.round(zero / 10) * 10)} m`}
            {zero != null && <small>{zero > s.elevation ? `${fmt(Math.round((zero - s.elevation) / 10) * 10)} m sopra la stazione` : `${fmt(Math.round((s.elevation - zero) / 10) * 10)} m sotto la stazione`}</small>}
          </dd>
        </div>
      </dl>

      <HistoryCharts id={s.id} forecast={forecast} forecastState={fcState} elevation={s.elevation} />
    </section>
  );
}
