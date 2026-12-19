import { useEffect, useRef, useState } from 'react';
import {
  startExport,
  getExport,
  getProject,
  listMedia,
  resolveFileUrl,
} from '../api/client';
import { formatTime } from '../timeline/player';
import { timelineDuration } from '../timeline/timelineOps';
import type {
  ExportJob,
  ExportFormat,
  ExportResolution,
  Project,
} from '../types';

interface ExportDialogProps {
  projectId: string;
  onClose: () => void;
}

const FORMATS: ExportFormat[] = ['MP4', 'GIF', 'MP3'];
const FORMAT_LABEL: Record<ExportFormat, string> = { MP4: 'MP4', GIF: 'GIF', MP3: 'MP3 (audio)' };

const QUALITY: { res: ExportResolution; cap: string; pro?: boolean }[] = [
  { res: '480p', cap: 'Smaller file' },
  { res: '720p', cap: 'Good for social' },
  { res: '1080p', cap: 'Recommended' },
  { res: '4K', cap: 'Best quality', pro: true },
];

const MBPS: Record<ExportResolution, number> = { '480p': 2.5, '720p': 5, '1080p': 8, '4K': 20 };
const POLL_MS = 1000;

const GRADIENT = 'linear-gradient(135deg, var(--purple), var(--pink))';

export default function ExportDialog({ projectId, onClose }: ExportDialogProps) {
  const [format, setFormat] = useState<ExportFormat>('MP4');
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState(30);
  const [smart, setSmart] = useState(true);

  const [project, setProject] = useState<Project | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [job, setJob] = useState<ExportJob | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startRef = useRef(0);

  useEffect(() => {
    const ctrl = new AbortController();
    getProject(projectId, ctrl.signal)
      .then((p) => {
        setProject(p);
        setFps(p.fps || 30);
      })
      .catch(() => {});
    listMedia(projectId, ctrl.signal)
      .then((m) => {
        const v = m.find((a) => a.type === 'VIDEO' && a.thumbnailUrl);
        if (v) setThumb(resolveFileUrl(v.thumbnailUrl));
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
      stopTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  function stopTimers() {
    if (pollRef.current) clearInterval(pollRef.current);
    if (clockRef.current) clearInterval(clockRef.current);
    pollRef.current = null;
    clockRef.current = null;
  }

  const duration = project ? timelineDuration(project.timeline) : 0;
  const estMB = Math.max(1, Math.round((MBPS[resolution] * duration) / 8));

  async function handleStart() {
    setSubmitting(true);
    setError(null);
    setElapsed(0);
    startRef.current = performance.now();
    try {
      const created = await startExport(projectId, {
        format,
        resolution,
        fps,
        compression: smart ? 'high' : 'low',
      });
      setJob(created);
      pollRef.current = setInterval(async () => {
        try {
          const u = await getExport(created.id);
          setJob(u);
          if (u.status === 'DONE' || u.status === 'FAILED') stopTimers();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Lost connection to the export');
          stopTimers();
        }
      }, POLL_MS);
      clockRef.current = setInterval(
        () => setElapsed((performance.now() - startRef.current) / 1000),
        250,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to start export');
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    stopTimers();
    setJob(null);
    setError(null);
    setElapsed(0);
  }

  const inProgress = job !== null && (job.status === 'QUEUED' || job.status === 'RENDERING');
  const done = job?.status === 'DONE';
  const failed = job?.status === 'FAILED';
  const pct = Math.round((job?.progress ?? 0) * 100);
  const downloadUrl = done && job?.downloadUrl ? resolveFileUrl(job.downloadUrl) : null;

  return (
    <div style={styles.overlay} onClick={inProgress ? undefined : onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={styles.head}>
          <span style={{ width: 60 }} />
          <h3 style={styles.title}>Export your video</h3>
          <button type="button" style={styles.close} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div style={styles.body}>
          {/* Left — preview + status */}
          <div style={styles.left}>
            <div style={styles.preview}>
              {thumb ? (
                <img src={thumb} alt="" style={styles.thumb} />
              ) : (
                <div style={styles.thumbFallback} />
              )}
              <span style={styles.play}>►</span>
            </div>

            <div style={styles.metaRow}>
              <span style={styles.projName}>{project?.name ?? 'Untitled video'}</span>
              <span style={styles.chip}>⏱ {formatTime(duration)}</span>
              <span style={styles.chip}>{resolution}</span>
            </div>

            {!job && <div style={styles.estimate}>Estimated file size ~ {estMB} MB</div>}

            {(inProgress || done || failed) && (
              <div style={styles.statusCard}>
                <div style={styles.statusRow}>
                  <span
                    style={{
                      ...styles.statusLabel,
                      color: done
                        ? 'var(--green, #45d6a3)'
                        : failed
                          ? 'var(--danger)'
                          : 'var(--text)',
                    }}
                  >
                    {done ? '✓ Export ready' : failed ? '⚠ Export failed' : '⏳ Rendering…'}
                  </span>
                  <span className="dim" style={{ fontSize: 12 }}>
                    {done ? `done in ${formatTime(elapsed)}` : `${pct}%`}
                  </span>
                </div>
                <div className="progress">
                  <div
                    className="progress-bar"
                    style={{
                      width: `${done ? 100 : pct}%`,
                      background: failed
                        ? 'var(--danger)'
                        : done
                          ? 'var(--green, #45d6a3)'
                          : GRADIENT,
                    }}
                  />
                </div>
                {inProgress && (
                  <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>
                    Rendering {job?.format} at {job?.resolution} — {formatTime(elapsed)} elapsed.
                  </p>
                )}
                {failed && (
                  <p style={{ ...styles.err, marginTop: 8 }}>{job?.error ?? 'The export failed.'}</p>
                )}
              </div>
            )}
            {error && <p style={styles.err}>{error}</p>}
          </div>

          {/* Right — settings */}
          <div style={styles.settings}>
            <div>
              <div style={styles.legend}>QUALITY</div>
              <div style={styles.qList}>
                {QUALITY.map((q) => {
                  const on = resolution === q.res;
                  return (
                    <button
                      key={q.res}
                      type="button"
                      disabled={inProgress}
                      onClick={() => setResolution(q.res)}
                      style={{
                        ...styles.qRow,
                        borderColor: on ? 'var(--purple)' : 'var(--border)',
                        background: on ? 'var(--panel-2)' : 'var(--panel)',
                      }}
                    >
                      <span style={styles.qLeft}>
                        <span style={styles.qName}>{q.res === '4K' ? '4K Ultra HD' : q.res}</span>
                        {q.pro && <span style={styles.pro}>PRO</span>}
                        <span style={styles.qCap}>{q.cap}</span>
                      </span>
                      <span style={{ color: on ? 'var(--purple)' : 'var(--text-dim)' }}>
                        {on ? '◉' : '○'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={styles.legend}>FORMAT</div>
              <div style={styles.seg}>
                {FORMATS.map((f) => {
                  const on = format === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      disabled={inProgress}
                      onClick={() => setFormat(f)}
                      style={{
                        ...styles.segBtn,
                        background: on ? 'var(--panel-2)' : 'transparent',
                        color: on ? 'var(--text)' : 'var(--text-muted)',
                        boxShadow: on ? 'inset 0 0 0 1.5px var(--purple)' : 'none',
                      }}
                    >
                      {FORMAT_LABEL[f]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={styles.legend}>FRAME RATE</div>
              <select
                className="select"
                value={fps}
                disabled={inProgress}
                onChange={(e) => setFps(parseInt(e.target.value, 10))}
              >
                {[24, 25, 30, 60].map((v) => (
                  <option key={v} value={v}>
                    {v} fps
                  </option>
                ))}
              </select>
            </div>

            <div style={styles.compRow}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>Smart compression</div>
                <div className="dim" style={{ fontSize: 12 }}>Optimize file size</div>
              </div>
              <button
                type="button"
                disabled={inProgress}
                onClick={() => setSmart((s) => !s)}
                aria-label="Toggle smart compression"
                style={{
                  ...styles.toggle,
                  background: smart ? 'var(--purple)' : 'var(--panel-2)',
                  justifyContent: smart ? 'flex-end' : 'flex-start',
                }}
              >
                <span style={styles.knob} />
              </button>
            </div>

            <div style={{ flex: 1 }} />

            {done ? (
              downloadUrl && (
                <a
                  className="btn btn-primary"
                  href={downloadUrl}
                  download
                  style={{ ...styles.exportBtn, textDecoration: 'none' }}
                >
                  ⬇ Download {job?.format}
                </a>
              )
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                style={{ ...styles.exportBtn, background: GRADIENT }}
                disabled={submitting || inProgress || duration <= 0}
                onClick={handleStart}
              >
                {submitting || inProgress ? 'Starting…' : '⬇ Export video'}
              </button>
            )}

            {failed && (
              <button type="button" className="btn btn-ghost" style={styles.exportBtn} onClick={reset}>
                Try again
              </button>
            )}

            {/* Share targets */}
            <div style={styles.share}>
              {[
                { id: 'device', label: 'Device' },
                { id: 'youtube', label: 'YouTube' },
                { id: 'drive', label: 'Drive' },
                { id: 'link', label: 'Link' },
              ].map((t) =>
                t.id === 'device' && downloadUrl ? (
                  <a key={t.id} href={downloadUrl} download style={styles.shareItem}>
                    <span style={styles.shareIcon}>⬇</span>
                    {t.label}
                  </a>
                ) : (
                  <span key={t.id} style={{ ...styles.shareItem, opacity: 0.55 }}>
                    <span style={styles.shareIcon}>
                      {t.id === 'youtube' ? '▷' : t.id === 'drive' ? '☁' : t.id === 'link' ? '🔗' : '⬇'}
                    </span>
                    {t.label}
                  </span>
                ),
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
    padding: 24,
  },
  modal: {
    width: 860,
    maxWidth: '100%',
    maxHeight: '90vh',
    overflowY: 'auto',
    background: 'var(--rail, var(--panel))',
    border: '1px solid var(--border)',
    borderRadius: 16,
    boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '14px 18px',
    borderBottom: '1px solid var(--border)',
  },
  title: { fontSize: 16, fontWeight: 600 },
  close: { width: 60, textAlign: 'right', background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: 16, cursor: 'pointer' },
  body: { display: 'flex', gap: 24, padding: 24, flexWrap: 'wrap' },
  left: { flex: 1, minWidth: 300, display: 'flex', flexDirection: 'column', gap: 14 },
  preview: {
    position: 'relative',
    aspectRatio: '16 / 9',
    borderRadius: 12,
    overflow: 'hidden',
    background: '#0b0a10',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
  },
  thumb: { width: '100%', height: '100%', objectFit: 'cover' },
  thumbFallback: { width: '100%', height: '100%', background: '#0b0a10' },
  play: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    background: 'rgba(255,255,255,0.9)',
    color: '#17141f',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 20,
  },
  metaRow: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  projName: { fontSize: 15, fontWeight: 600 },
  chip: {
    fontSize: 12,
    fontWeight: 500,
    padding: '4px 9px',
    borderRadius: 7,
    background: 'var(--panel)',
    border: '1px solid var(--border)',
    color: 'var(--text)',
  },
  estimate: { fontSize: 13, color: 'var(--text-dim)' },
  statusCard: {
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: 14,
    background: 'var(--panel)',
  },
  statusRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  statusLabel: { fontWeight: 700, fontSize: 14 },
  err: {
    padding: '8px 12px',
    borderRadius: 8,
    background: 'rgba(255,92,122,0.12)',
    color: 'var(--danger)',
    fontSize: 13,
    margin: 0,
    wordBreak: 'break-word',
  },
  settings: {
    width: 300,
    flexShrink: 0,
    background: 'var(--panel)',
    border: '1px solid var(--border)',
    borderRadius: 14,
    padding: 18,
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
  },
  legend: { fontSize: 11, fontWeight: 700, letterSpacing: 0.6, color: 'var(--text-muted)', marginBottom: 8 },
  qList: { display: 'flex', flexDirection: 'column', gap: 8 },
  qRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '10px 12px',
    borderRadius: 10,
    border: '1.5px solid var(--border)',
    cursor: 'pointer',
    font: 'inherit',
    color: 'var(--text)',
  },
  qLeft: { display: 'flex', alignItems: 'center', gap: 8 },
  qName: { fontSize: 13, fontWeight: 600 },
  qCap: { fontSize: 11, color: 'var(--text-dim)' },
  pro: {
    fontSize: 8,
    fontWeight: 700,
    color: '#fff',
    background: GRADIENT,
    borderRadius: 4,
    padding: '1px 5px',
  },
  seg: { display: 'flex', gap: 3, padding: 3, borderRadius: 10, background: 'var(--panel-2)' },
  segBtn: {
    flex: 1,
    border: 'none',
    borderRadius: 7,
    padding: '8px 0',
    fontSize: 12.5,
    fontWeight: 500,
    cursor: 'pointer',
    font: 'inherit',
  },
  compRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  toggle: {
    width: 44,
    height: 26,
    borderRadius: 13,
    border: 'none',
    display: 'flex',
    alignItems: 'center',
    padding: 3,
    cursor: 'pointer',
  },
  knob: { width: 20, height: 20, borderRadius: 10, background: '#fff' },
  exportBtn: { width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 },
  share: { display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  shareItem: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
    padding: '10px 0',
    borderRadius: 10,
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    fontSize: 11,
    fontWeight: 500,
    color: 'var(--text-2, var(--text-muted))',
    textDecoration: 'none',
  },
  shareIcon: { fontSize: 16, color: 'var(--text)' },
};
