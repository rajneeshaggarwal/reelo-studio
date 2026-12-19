import { useEffect, useRef, useState } from 'react';
import { searchStock, importStock, connectProvider, type StockItem } from '../api/client';
import type { MediaAsset } from '../types';

/**
 * Content library — searches free stock video & photos (Pexels) and imports the
 * chosen clip into the project. Follows the "produces a media asset" pattern:
 * pick a result -> server downloads & ingests it -> onImported adds it to the
 * timeline, exactly like an upload. Needs a (free) Pexels API key; if none is
 * configured the panel offers an inline connect form.
 */

type StockType = 'video' | 'image' | 'audio';

export default function ContentPanel({
  projectId,
  onImported,
}: {
  projectId: string;
  onImported: (asset: MediaAsset) => void;
}) {
  const [type, setType] = useState<StockType>('video');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [connecting, setConnecting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  function runSearch(q: string, t: StockType) {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setLoading(true);
    setMessage(null);
    searchStock(q, t, 1, ac.signal)
      .then((res) => {
        setAvailable(res.available);
        setItems(res.items ?? []);
        if (res.message) setMessage(res.message);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        setMessage(e instanceof Error ? e.message : 'Search failed.');
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
  }

  // Initial load + whenever the media type flips (keeps the current query).
  useEffect(() => {
    runSearch(query, type);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    runSearch(query, type);
  }

  const provider = type === 'audio' ? 'jamendo' : 'pexels';

  async function connect() {
    if (!keyInput.trim()) return;
    setConnecting(true);
    try {
      await connectProvider(provider, 'key', keyInput.trim());
      setKeyInput('');
      setAvailable(true);
      runSearch(query, type);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save the key.');
    } finally {
      setConnecting(false);
    }
  }

  async function pick(item: StockItem) {
    if (importingId) return;
    setImportingId(item.id);
    setMessage(null);
    try {
      const asset = await importStock(projectId, {
        id: item.id,
        type: item.type,
        downloadUrl: item.downloadUrl,
      });
      onImported(asset);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setImportingId(null);
    }
  }

  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Content library</h3>
      </div>

      <div style={styles.segment}>
        {(['video', 'image', 'audio'] as StockType[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            style={{
              ...styles.segBtn,
              background: type === t ? 'var(--purple)' : 'transparent',
              color: type === t ? '#fff' : 'var(--text-muted)',
            }}
          >
            {t === 'video' ? 'Video' : t === 'image' ? 'Photos' : 'Music'}
          </button>
        ))}
      </div>

      <form onSubmit={submit} style={styles.searchRow}>
        <input
          className="input"
          placeholder={`Search stock ${type === 'video' ? 'video' : type === 'image' ? 'photos' : 'music'}…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1 }}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
          Search
        </button>
      </form>

      <div style={styles.scroll}>
        {available === false ? (
          <div style={styles.connectBox}>
            <p style={styles.connectText}>
              {message ??
                (type === 'audio'
                  ? 'Add a free Jamendo client id to search stock music.'
                  : 'Add a free Pexels API key to search millions of stock clips.')}
            </p>
            <input
              className="input"
              placeholder={type === 'audio' ? 'Jamendo client id' : 'Pexels API key'}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={connect}
              disabled={connecting || !keyInput.trim()}
            >
              {connecting ? 'Connecting…' : type === 'audio' ? 'Connect Jamendo' : 'Connect Pexels'}
            </button>
            <a
              href={type === 'audio' ? 'https://devportal.jamendo.com/' : 'https://www.pexels.com/api/'}
              target="_blank"
              rel="noreferrer"
              style={styles.link}
            >
              Get a free key →
            </a>
          </div>
        ) : loading ? (
          <p style={styles.dim}>Searching…</p>
        ) : items.length === 0 ? (
          <p style={styles.dim}>{message ?? 'No results. Try another search.'}</p>
        ) : type === 'audio' ? (
          <>
            {message && <p style={styles.dim}>{message}</p>}
            <div style={styles.audioList}>
              {items.map((it) => {
                const busy = importingId === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => pick(it)}
                    disabled={!!importingId}
                    title={it.author ? `${it.author} · Jamendo` : 'Jamendo'}
                    style={styles.audioRow}
                  >
                    <div style={styles.audioArt}>
                      {it.thumbnailUrl ? (
                        <img src={it.thumbnailUrl} alt="" loading="lazy" style={styles.thumb} />
                      ) : (
                        <span style={{ fontSize: 16 }}>♪</span>
                      )}
                    </div>
                    <div style={styles.audioInfo}>
                      <span style={styles.audioName}>{busy ? 'Adding…' : (it.author ?? 'Track')}</span>
                      <span style={styles.audioMeta}>
                        {it.durationSec != null ? fmtDur(it.durationSec) : ''} · Jamendo
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {message && <p style={styles.dim}>{message}</p>}
            <div style={styles.grid}>
              {items.map((it) => {
                const busy = importingId === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => pick(it)}
                    disabled={!!importingId}
                    title={it.author ? `By ${it.author} · Pexels` : 'Pexels'}
                    style={styles.tile}
                  >
                    <div style={styles.thumbWrap}>
                      <img src={it.thumbnailUrl} alt="" loading="lazy" style={styles.thumb} />
                      {it.type === 'VIDEO' && it.durationSec != null && (
                        <span style={styles.durBadge}>{fmtDur(it.durationSec)}</span>
                      )}
                      {it.type === 'VIDEO' && <span style={styles.playGlyph}>▶</span>}
                      {busy && <div style={styles.busyOverlay}>Adding…</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      <p style={styles.footnote}>
        Free stock — Pexels (video &amp; photos) and Jamendo (music). Picks are
        downloaded into your media and added to the timeline.
      </p>
    </div>
  );
}

function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    width: 268,
    flexShrink: 0,
    background: 'var(--panel)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    padding: 14,
    gap: 10,
    overflow: 'hidden',
  },
  panelHead: { display: 'flex', alignItems: 'center', minHeight: 28 },
  panelTitle: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  segment: {
    display: 'flex',
    gap: 4,
    padding: 4,
    background: 'var(--panel-2)',
    borderRadius: 10,
    border: '1px solid var(--border)',
  },
  segBtn: {
    flex: 1,
    padding: '7px 4px',
    borderRadius: 7,
    border: 'none',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: 12,
    fontWeight: 600,
  },
  searchRow: { display: 'flex', gap: 6, alignItems: 'center' },
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  tile: {
    padding: 0,
    border: '1px solid var(--border)',
    borderRadius: 8,
    overflow: 'hidden',
    background: 'var(--panel-2)',
    cursor: 'pointer',
  },
  thumbWrap: { position: 'relative', width: '100%', aspectRatio: '16 / 10', background: '#000' },
  thumb: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  durBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    fontSize: 10,
    fontWeight: 700,
    color: '#fff',
    background: 'rgba(0,0,0,0.65)',
    padding: '1px 5px',
    borderRadius: 4,
    fontVariantNumeric: 'tabular-nums',
  },
  playGlyph: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%,-50%)',
    fontSize: 16,
    color: 'rgba(255,255,255,0.9)',
    textShadow: '0 1px 4px rgba(0,0,0,0.7)',
    pointerEvents: 'none',
  },
  busyOverlay: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(0,0,0,0.55)',
    color: '#fff',
    fontSize: 12,
    fontWeight: 600,
  },
  connectBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 14,
    border: '1px solid var(--border)',
    borderRadius: 10,
    background: 'var(--panel-2)',
  },
  connectText: { fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 },
  link: { fontSize: 12, color: 'var(--purple)', textDecoration: 'none' },
  dim: { fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.5 },
  audioList: { display: 'flex', flexDirection: 'column', gap: 6 },
  audioRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--panel-2)',
    cursor: 'pointer',
    font: 'inherit',
    textAlign: 'left',
  },
  audioArt: {
    width: 40,
    height: 40,
    flexShrink: 0,
    borderRadius: 6,
    overflow: 'hidden',
    background: 'var(--panel)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-muted)',
  },
  audioInfo: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 },
  audioName: {
    fontSize: 12.5,
    color: 'var(--text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  audioMeta: { fontSize: 11, color: 'var(--text-dim)' },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: 0 },
};
