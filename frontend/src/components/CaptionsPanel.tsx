import { useEffect, useState } from 'react';
import { listMedia, captionStatus, generateCaptions, type CaptionSegment } from '../api/client';
import type { MediaAsset } from '../types';

/**
 * Auto-captions — transcribe a clip's speech into timed caption lines, then drop
 * them on the timeline as editable TEXT clips (the proven overlay path, so they
 * render in both preview and export). The STT engine is pluggable on the backend;
 * if none is configured the panel shows a clear, actionable message.
 */
export default function CaptionsPanel({
  projectId,
  onCaptions,
}: {
  projectId: string;
  onCaptions: (segments: CaptionSegment[]) => void;
}) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [engine, setEngine] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    captionStatus()
      .then((s) => alive && (setAvailable(s.available), setEngine(s.engine)))
      .catch(() => alive && setAvailable(false));
    listMedia(projectId)
      .then((m) => alive && setAssets(m.filter((a) => a.type === 'VIDEO' || a.type === 'AUDIO')))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId]);

  async function generate(asset: MediaAsset) {
    if (busyId) return;
    setBusyId(asset.id);
    setMessage(null);
    try {
      const res = await generateCaptions(projectId, asset.id);
      setAvailable(res.available);
      if (!res.available) {
        setMessage(res.message ?? 'Captions engine not configured.');
      } else if (res.segments.length === 0) {
        setMessage(res.message ?? 'No speech detected.');
      } else {
        onCaptions(res.segments);
        setMessage(`Added ${res.segments.length} caption${res.segments.length > 1 ? 's' : ''}.`);
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Captioning failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Auto-captions</h3>
      </div>

      <div style={styles.scroll}>
        {available === false && (
          <div style={styles.notice}>
            {message ??
              'No speech-to-text engine is configured. Set app.captions.whisper-path (or put whisper-cli / whisper on PATH), then reload.'}
          </div>
        )}

        {available !== false && assets.length === 0 && (
          <p style={styles.dim}>Import or record a clip with audio to caption it.</p>
        )}

        {assets.map((a) => (
          <div key={a.id} style={styles.row}>
            <div style={styles.rowInfo}>
              <span style={styles.rowName}>{a.originalName}</span>
              <span style={styles.rowMeta}>
                {a.type === 'AUDIO' ? 'Audio' : 'Video'}
                {a.durationSec ? ` · ${a.durationSec.toFixed(1)}s` : ''}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!!busyId || available === false}
              onClick={() => generate(a)}
            >
              {busyId === a.id ? 'Transcribing…' : 'Generate'}
            </button>
          </div>
        ))}

        {message && available !== false && <p style={styles.dim}>{message}</p>}

        <p style={styles.footnote}>
          {engine ? `Engine: ${engine}. ` : ''}
          Captions land on their own track as editable text, timed to the speech.
        </p>
      </div>
    </div>
  );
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
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  notice: {
    fontSize: 12,
    lineHeight: 1.5,
    color: 'var(--warn, #e0a458)',
    background: 'rgba(224,164,88,0.12)',
    border: '1px solid rgba(224,164,88,0.3)',
    borderRadius: 8,
    padding: '8px 10px',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--panel-2)',
  },
  rowInfo: { display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 },
  rowName: {
    fontSize: 12.5,
    color: 'var(--text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  rowMeta: { fontSize: 11, color: 'var(--text-dim)' },
  dim: { fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.5 },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: 0 },
};
