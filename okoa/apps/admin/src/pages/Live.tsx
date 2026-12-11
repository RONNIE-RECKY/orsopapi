import 'leaflet/dist/leaflet.css';
import { jobTitle, PROVIDER_TYPE_CONFIG, type LiveMapDTO } from '@okoa/shared';
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { Badge, Notice, PageHeader, Spinner } from '../components/ui';
import { REQUEST_LABEL, REQUEST_TONE, timeAgo } from '../format';
import { useLiveMap } from '../queries';

const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const KAMPALA: L.LatLngTuple = [0.3476, 32.5825];

const COLOURS = {
  available: '#079455',
  onJob: '#1570ef',
  searching: '#dc6803',
  assigned: '#f25c05',
};

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function Live() {
  const live = useLiveMap();
  const data = live.data;
  const searching = data?.requests.filter((r) => r.status === 'searching') ?? [];
  const available = data?.providers.filter((p) => p.state === 'available').length ?? 0;
  const busy = data?.providers.filter((p) => p.state === 'on_job').length ?? 0;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <PageHeader
        title="Live map"
        subtitle={
          data
            ? `Partners online and open requests. Updated ${timeAgo(data.generatedAt)}, refreshes every 10 seconds.`
            : 'Partners online and open requests.'
        }
      />

      {live.error ? <Notice tone="danger" title="Could not load the live map" /> : null}

      <div className="grid-stats">
        <Stat label="Available partners" value={available} colour={COLOURS.available} />
        <Stat label="Partners on a job" value={busy} colour={COLOURS.onJob} />
        <Stat label="Waiting for a partner" value={searching.length} colour={COLOURS.searching} />
        <Stat label="Open requests" value={data?.requests.length ?? 0} colour={COLOURS.assigned} />
      </div>

      <div className="two-col">
        <div className="card" style={{ overflow: 'hidden' }}>
          <LiveLeaflet data={data} />
        </div>
        <div className="card">
          <div className="card-header">
            <h2>Open requests</h2>
          </div>
          {!data ? (
            <div className="empty">
              <Spinner />
            </div>
          ) : data.requests.length === 0 ? (
            <div className="empty">No open requests right now.</div>
          ) : (
            <ul className="live-list">
              {data.requests.map((r) => (
                <li key={r.id}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>{r.code}</strong>
                    <Badge tone={REQUEST_TONE[r.status]}>{REQUEST_LABEL[r.status]}</Badge>
                  </div>
                  <div className="small">{jobTitle(r.job)}</div>
                  <div className="muted small">
                    {r.providerName ? `${r.providerName} · ` : ''}
                    {r.pickupAddress ?? 'Pinned location'} · {timeAgo(r.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="muted small">
        Partner positions come from the partner app while they are online or on a job. Open{' '}
        <Link to="/requests" style={{ color: 'var(--info)' }}>
          Requests
        </Link>{' '}
        for the full history.
      </p>
    </div>
  );
}

function Stat({ label, value, colour }: { label: string; value: number; colour: string }) {
  return (
    <div className="card stat">
      <span className="muted row">
        <span className="legend-dot" style={{ background: colour }} />
        {label}
      </span>
      <span className="value">{value.toLocaleString()}</span>
    </div>
  );
}

function LiveLeaflet({ data }: { data: LiveMapDTO | undefined }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!container.current || map.current) return;
    map.current = L.map(container.current, { zoomControl: true }).setView(KAMPALA, 12);
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layer.current;
    if (!group || !data) return;
    group.clearLayers();
    const points: L.LatLngTuple[] = [];

    for (const p of data.providers) {
      const at: L.LatLngTuple = [p.location.lat, p.location.lng];
      points.push(at);
      const colour = p.state === 'available' ? COLOURS.available : COLOURS.onJob;
      L.circleMarker(at, { radius: 8, color: '#fff', weight: 2, fillColor: colour, fillOpacity: 1 })
        .bindPopup(
          `<strong>${escape(p.businessName)}</strong><br/>${escape(PROVIDER_TYPE_CONFIG[p.type].label)}<br/>` +
            (p.jobCode ? `On job ${escape(p.jobCode)}` : 'Available') +
            (p.lastSeenAt ? `<br/><span style="color:#667085">Seen ${escape(timeAgo(p.lastSeenAt))}</span>` : ''),
        )
        .addTo(group);
    }

    for (const r of data.requests) {
      const at: L.LatLngTuple = [r.pickup.lat, r.pickup.lng];
      points.push(at);
      const colour = r.status === 'searching' ? COLOURS.searching : COLOURS.assigned;
      if (r.dropoff) {
        L.polyline([at, [r.dropoff.lat, r.dropoff.lng]], { color: colour, weight: 2, dashArray: '6 6' }).addTo(group);
      }
      L.circleMarker(at, { radius: 10, color: colour, weight: 3, fillColor: '#fff', fillOpacity: 1 })
        .bindPopup(
          `<strong>${escape(r.code)}</strong> · ${escape(REQUEST_LABEL[r.status])}<br/>${escape(jobTitle(r.job))}` +
            (r.providerName ? `<br/>${escape(r.providerName)}` : '') +
            `<br/><span style="color:#667085">${escape(r.pickupAddress ?? 'Pinned location')}</span>`,
        )
        .addTo(group);
    }

    if (!fitted.current && points.length && map.current) {
      map.current.fitBounds(L.latLngBounds(points).pad(0.2), { maxZoom: 14 });
      fitted.current = true;
    }
  }, [data]);

  return <div ref={container} className="live-map" />;
}
