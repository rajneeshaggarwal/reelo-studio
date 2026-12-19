import { useEffect, useMemo, useRef, useState } from 'react';
import { listMedia, uploadMedia, deleteMedia, resolveFileUrl } from '../api/client';
import type { MediaAsset } from '../types';

interface MediaPanelProps {
  projectId: string;
  /** Notify the editor after an asset is deleted so it can prune clips. */
  onAssetDeleted?: (assetId: string) => void;
}

type Tab = 'ALL' | 'VIDEO' | 'IMAGE' | 'AUDIO';
const TABS: { key: Tab; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'VIDEO', label: 'Video' },
  { key: 'IMAGE', label: 'Image' },
  { key: 'AUDIO', label: 'Audio' },
];

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function MediaPanel({ projectId, onAssetDeleted }: MediaPanelProps) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [tab, setTab] = useState<Tab>('ALL');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    listMedia(projectId, ctrl.signal)
      .then((m) => setAssets(m))
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'Failed to load media');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  const visible = useMemo(
    () => (tab === 'ALL' ? assets : assets.filter((a) => a.type === tab)),
    [assets, tab],
  );

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const asset = await uploadMedia(projectId, file);
        setAssets((cur) => [asset, ...cur]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleDelete(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    const prev = assets;
    setAssets((cur) => cur.filter((a) => a.id !== id));
    try {
      await deleteMedia(id);
      onAssetDeleted?.(id);
    } catch (err) {
      setAssets(prev);
      setError(err instanceof Error ? err.message : 'Failed to delete media');
    }
  }

  return (
    <div style={styles.panel}>
      <div style={styles.head}>
        <h3 style={styles.title}>Your media</h3>
        <button type="button" style={styles.iconBtn} aria-label="More">
          <EllipsisIcon />
        </button>
      </div>

      <button
        type="button"
        className="btn btn-primary"
        style={styles.uploadBtn}
        disabled={uploading}
        onClick={() => fileInputRef.current?.click()}
      >
        <ImportIcon />
        {uploading ? 'Importing…' : 'Import media'}
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        hidden
        onChange={(e) => handleFiles(e.target.files)}
      />

      {/* Tabs — underline (matches the design) */}
      <div style={styles.tabs}>
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              style={{
                ...styles.tab,
                color: on ? 'var(--text)' : 'var(--text-muted)',
                fontWeight: on ? 600 : 500,
                borderBottomColor: on ? 'var(--purple)' : 'transparent',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {error && <div style={styles.error}>{error}</div>}

      {/* Grid */}
      <div style={styles.grid}>
        {loading ? (
          <p className="muted" style={styles.hint}>
            Loading…
          </p>
        ) : visible.length === 0 ? (
          <p className="muted" style={styles.hint}>
            {assets.length === 0
              ? 'No media yet. Import a clip, image, or audio to begin.'
              : `No ${tab.toLowerCase()} files yet.`}
          </p>
        ) : (
          visible.map((a) => (
            <div
              key={a.id}
              style={styles.card}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-reelo-asset', JSON.stringify(a));
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onMouseEnter={() => setHovered(a.id)}
              onMouseLeave={() => setHovered((h) => (h === a.id ? null : h))}
              title={`${a.originalName} — drag onto the timeline, or onto the AI chat to reference it`}
            >
              {a.type !== 'AUDIO' && a.thumbnailUrl ? (
                <img
                  src={resolveFileUrl(a.thumbnailUrl)}
                  alt={a.originalName}
                  style={styles.thumb}
                  draggable={false}
                />
              ) : (
                <div style={styles.fallback}>
                  {a.type === 'AUDIO' ? <span style={{ fontSize: 22 }}>♪</span> : 'IMG'}
                </div>
              )}
              {a.durationSec > 0 && <span style={styles.durBadge}>{formatDuration(a.durationSec)}</span>}
              {hovered === a.id && (
                <button
                  type="button"
                  style={styles.delBtn}
                  onClick={(e) => handleDelete(a.id, e)}
                  aria-label={`Delete ${a.originalName}`}
                >
                  ✕
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function ImportIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v10" />
      <path d="M8 9l4 4 4-4" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

function EllipsisIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    width: 300,
    flexShrink: 0,
    background: 'var(--panel)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    padding: 16,
    gap: 14,
    overflow: 'hidden',
  },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  iconBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    padding: 4,
    borderRadius: 6,
  },
  uploadBtn: { width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 },
  tabs: {
    display: 'flex',
    gap: 16,
    alignItems: 'center',
  },
  tab: {
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    padding: '0 0 6px',
    cursor: 'pointer',
    // `font: inherit` resets size, so fontSize must come AFTER it to take effect.
    font: 'inherit',
    fontSize: 11,
    letterSpacing: 0.2,
    transition: 'color 0.12s ease',
  },
  grid: {
    flex: 1,
    display: 'grid',
    gridTemplateColumns: '1fr 1fr 1fr',
    gap: 8,
    alignContent: 'start',
    overflowY: 'auto',
    paddingRight: 2,
  },
  hint: { gridColumn: '1 / -1', fontSize: 13, lineHeight: 1.5 },
  card: {
    position: 'relative',
    aspectRatio: '16 / 9',
    borderRadius: 8,
    overflow: 'hidden',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    cursor: 'grab',
  },
  thumb: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  fallback: {
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--purple)',
    fontWeight: 700,
    fontSize: 13,
  },
  durBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    fontSize: 10,
    fontWeight: 700,
    color: '#fff',
    background: 'rgba(0,0,0,0.6)',
    padding: '2px 6px',
    borderRadius: 5,
  },
  delBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 6,
    border: 'none',
    background: 'rgba(0,0,0,0.65)',
    color: '#fff',
    fontSize: 12,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    padding: '8px 10px',
    borderRadius: 6,
    background: 'rgba(255, 92, 122, 0.12)',
    color: 'var(--danger)',
    fontSize: 12,
  },
};
