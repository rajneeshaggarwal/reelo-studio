import { useEffect, useRef, useState } from 'react';
import { uploadMedia } from '../api/client';
import type { MediaAsset } from '../types';

/**
 * Record & create — capture the screen, the webcam, or both (camera as a
 * picture-in-picture over the screen) with optional microphone audio, using the
 * browser-native MediaDevices + MediaRecorder APIs (a cross-platform web
 * standard: Windows/macOS/Linux/ChromeOS, Chromium/Firefox/Safari). The
 * recording is uploaded through the normal media endpoint and dropped onto the
 * timeline, exactly like an imported clip.
 *
 * Camera-only and screen-only record the native track directly (smooth, no
 * compositing). Screen+camera is composited on a <canvas> whose captureStream()
 * feeds the recorder. The draw loop is driven by a Web Worker timer rather than
 * requestAnimationFrame: while you screen-record you're usually looking at other
 * windows, so the editor tab is backgrounded and browsers throttle rAF (and
 * pause detached/hidden <video>s) — which froze the webcam PiP. Worker timers
 * keep firing in a hidden tab, and the source videos stay attached to the DOM,
 * so the person no longer stops mid-recording. Audio sources are mixed through
 * the Web Audio API so system audio and the mic land on one track.
 */

type Mode = 'screen' | 'camera' | 'both';
type Status = 'idle' | 'live' | 'recording' | 'recorded' | 'uploading';

const MODES: { key: Mode; label: string }[] = [
  { key: 'screen', label: 'Screen' },
  { key: 'camera', label: 'Camera' },
  { key: 'both', label: 'Screen + Cam' },
];

/** Pick a container/codec the running browser actually supports. Chromium &
 *  Firefox prefer WebM; Safari only does MP4 — try both so recording works
 *  everywhere, not just where WebM happens to be available. */
function pickMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=h264,aac',
    'video/mp4',
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c;
  }
  return ''; // let the browser choose its default
}

/** A draw ticker that survives tab backgrounding. Worker timers are not
 *  throttled when the page is hidden, unlike rAF / main-thread timers. */
function createTicker(onTick: () => void, fps: number): () => void {
  const ms = Math.max(1, Math.round(1000 / fps));
  try {
    const src = `let h=null;onmessage=(e)=>{if(e.data&&e.data.t==='start'){clearInterval(h);h=setInterval(()=>postMessage(0),e.data.ms);}else{clearInterval(h);h=null;}};`;
    const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = () => onTick();
    worker.postMessage({ t: 'start', ms });
    return () => {
      try {
        worker.postMessage({ t: 'stop' });
        worker.terminate();
      } catch {
        /* ignore */
      }
      URL.revokeObjectURL(url);
    };
  } catch {
    // Fallback: main-thread interval (throttled when hidden, but better than nothing).
    const id = window.setInterval(onTick, ms);
    return () => clearInterval(id);
  }
}

export default function RecordPanel({
  projectId,
  onRecorded,
}: {
  projectId: string;
  onRecorded: (asset: MediaAsset) => void;
}) {
  const [mode, setMode] = useState<Mode>('screen');
  const [withMic, setWithMic] = useState(true);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [maximized, setMaximized] = useState(false);

  const previewRef = useRef<HTMLVideoElement | null>(null);
  const maxVideoRef = useRef<HTMLVideoElement | null>(null);
  // Hidden, on-DOM host for the composite source <video>s. They must stay
  // attached and rendered (not display:none) or the browser pauses decoding,
  // which freezes the canvas — the exact PiP-stops-mid-recording bug.
  const sourcesHostRef = useRef<HTMLDivElement | null>(null);

  // Live capture machinery, kept in refs so teardown is reliable.
  const sourceStreamsRef = useRef<MediaStream[]>([]); // raw getUser/DisplayMedia streams
  const recordStreamRef = useRef<MediaStream | null>(null); // what the recorder reads
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTickerRef = useRef<(() => void) | null>(null); // composite draw-loop stopper
  const compositeElsRef = useRef<HTMLVideoElement[]>([]); // source <video>s to remove
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);

  const recordedBlobRef = useRef<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  // Clean everything up on unmount or when the panel is torn down.
  useEffect(() => () => fullTeardown(), []);

  // Keep the maximized <video> attached to the live capture stream.
  useEffect(() => {
    if (!maximized) return;
    const v = maxVideoRef.current;
    if (v && recordStreamRef.current && (status === 'live' || status === 'recording')) {
      v.srcObject = recordStreamRef.current;
      v.muted = true;
      void v.play().catch(() => {});
    }
  }, [maximized, status]);

  // Esc closes the maximized monitor.
  useEffect(() => {
    if (!maximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMaximized(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maximized]);

  function stopTimer() {
    if (timerRef.current != null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function stopTracks() {
    if (stopTickerRef.current) {
      stopTickerRef.current();
      stopTickerRef.current = null;
    }
    compositeElsRef.current.forEach((v) => {
      try {
        v.pause();
        v.srcObject = null;
        v.remove();
      } catch {
        /* ignore */
      }
    });
    compositeElsRef.current = [];
    sourceStreamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    sourceStreamsRef.current = [];
    recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    recordStreamRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (previewRef.current) previewRef.current.srcObject = null;
  }

  function fullTeardown() {
    stopTimer();
    try {
      recorderRef.current?.state !== 'inactive' && recorderRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recorderRef.current = null;
    stopTracks();
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
  }

  /** Mix one or more audio-bearing streams into a single track via Web Audio. */
  function mixAudio(streams: MediaStream[]): MediaStreamTrack[] {
    const withAudio = streams.filter((s) => s.getAudioTracks().length > 0);
    if (withAudio.length === 0) return [];
    if (withAudio.length === 1) return withAudio[0].getAudioTracks();
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    const dest = ctx.createMediaStreamDestination();
    for (const s of withAudio) {
      ctx.createMediaStreamSource(s).connect(dest);
    }
    return dest.stream.getAudioTracks();
  }

  async function goLive() {
    setError(null);
    try {
      const streams: MediaStream[] = [];
      let screen: MediaStream | null = null;
      let camera: MediaStream | null = null;

      if (mode === 'screen' || mode === 'both') {
        screen = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true, // tab/system audio when the OS+browser allow it
        });
        streams.push(screen);
        // If the user stops sharing via the browser chrome, end gracefully.
        screen.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') stopRecording();
          else resetToIdle();
        });
      }
      if (mode === 'camera' || mode === 'both') {
        camera = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: withMic && mode === 'camera',
        });
        streams.push(camera);
      }
      if (withMic && (mode === 'screen' || mode === 'both')) {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        streams.push(mic);
      }
      sourceStreamsRef.current = streams;

      let recordStream: MediaStream;
      if (mode === 'both' && screen && camera) {
        recordStream = await composite(screen, camera, mixAudio(streams));
      } else {
        const primary = screen ?? camera!;
        const audio = mixAudio(streams);
        recordStream = new MediaStream([...primary.getVideoTracks(), ...audio]);
      }
      recordStreamRef.current = recordStream;

      if (previewRef.current) {
        previewRef.current.srcObject = recordStream;
        previewRef.current.muted = true;
        await previewRef.current.play().catch(() => {});
      }
      setStatus('live');
    } catch (e) {
      stopTracks();
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        /denied|not allowed|permission/i.test(msg)
          ? 'Permission denied. Allow screen/camera access and try again.'
          : `Could not start capture: ${msg}`,
      );
      setStatus('idle');
    }
  }

  /** A source <video> for a live stream, attached to the (hidden) DOM so the
   *  browser keeps decoding it, with auto-replay if the browser pauses it. */
  function makeSourceVideo(tracks: MediaStreamTrack[]): HTMLVideoElement {
    const v = document.createElement('video');
    v.srcObject = new MediaStream(tracks);
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    v.addEventListener('pause', () => void v.play().catch(() => {}));
    sourcesHostRef.current?.appendChild(v);
    compositeElsRef.current.push(v);
    return v;
  }

  /** Draw screen full-frame with the camera as a rounded PiP in the corner. */
  async function composite(
    screen: MediaStream,
    camera: MediaStream,
    audioTracks: MediaStreamTrack[],
  ): Promise<MediaStream> {
    const screenVideo = makeSourceVideo(screen.getVideoTracks());
    const camVideo = makeSourceVideo(camera.getVideoTracks());
    await Promise.all([
      screenVideo.play().catch(() => {}),
      camVideo.play().catch(() => {}),
    ]);

    const s = screen.getVideoTracks()[0].getSettings();
    const W = Math.min(s.width ?? 1280, 1920);
    const H = Math.min(s.height ?? 720, 1080);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    const draw = () => {
      if (screenVideo.readyState >= 2) ctx.drawImage(screenVideo, 0, 0, W, H);
      if (camVideo.readyState >= 2) {
        // camera PiP: ~26% width, bottom-right with margin
        const pw = Math.round(W * 0.26);
        const cw = camVideo.videoWidth || 640;
        const ch = camVideo.videoHeight || 480;
        const ph = Math.round(pw * (ch / cw));
        const margin = Math.round(W * 0.02);
        const px = W - pw - margin;
        const py = H - ph - margin;
        ctx.save();
        const r = Math.round(pw * 0.06);
        roundRect(ctx, px, py, pw, ph, r);
        ctx.clip();
        ctx.drawImage(camVideo, px, py, pw, ph);
        ctx.restore();
        ctx.lineWidth = Math.max(2, Math.round(W * 0.003));
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        roundRect(ctx, px, py, pw, ph, r);
        ctx.stroke();
      }
    };
    draw();
    stopTickerRef.current = createTicker(draw, 30);

    const canvasStream = canvas.captureStream(30);
    return new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);
  }

  function startRecording() {
    const stream = recordStreamRef.current;
    if (!stream) return;
    chunksRef.current = [];
    const preferred = pickMimeType();
    const rec = preferred
      ? new MediaRecorder(stream, { mimeType: preferred })
      : new MediaRecorder(stream); // let the browser pick (e.g. Safari mp4)
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || preferred || 'video/webm' });
      recordedBlobRef.current = blob;
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
      const url = URL.createObjectURL(blob);
      setRecordedUrl(url);
      stopTracks();
      setStatus('recorded');
    };
    recorderRef.current = rec;
    rec.start(1000); // gather data each second
    setStatus('recording');
    setElapsed(0);
    timerRef.current = window.setInterval(() => setElapsed((e) => e + 1), 1000);
  }

  function stopRecording() {
    stopTimer();
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      /* ignore */
    }
  }

  function resetToIdle() {
    stopTimer();
    stopTracks();
    recorderRef.current = null;
    recordedBlobRef.current = null;
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedUrl(null);
    setElapsed(0);
    setMaximized(false);
    setStatus('idle');
  }

  async function addToTimeline() {
    const blob = recordedBlobRef.current;
    if (!blob) return;
    setStatus('uploading');
    setError(null);
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const type = blob.type || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const name = `${mode === 'camera' ? 'Camera' : mode === 'both' ? 'Screen+Cam' : 'Screen'} recording ${ts}.${ext}`;
      const file = new File([blob], name, { type });
      const asset = await uploadMedia(projectId, file);
      onRecorded(asset);
      resetToIdle();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
      setStatus('recorded');
    }
  }

  function renderControls() {
    return (
      <>
        {status === 'idle' && (
          <button type="button" className="btn btn-primary" onClick={goLive}>
            {mode === 'camera' ? 'Start camera' : mode === 'both' ? 'Share screen + camera' : 'Share screen'}
          </button>
        )}
        {status === 'live' && (
          <div style={styles.btnRow}>
            <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={startRecording}>
              ● Record
            </button>
            <button type="button" className="btn btn-ghost" onClick={resetToIdle}>
              Cancel
            </button>
          </div>
        )}
        {status === 'recording' && (
          <button type="button" className="btn btn-danger" onClick={stopRecording}>
            ■ Stop recording
          </button>
        )}
        {status === 'recorded' && (
          <div style={styles.btnRow}>
            <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={addToTimeline}>
              + Add to timeline
            </button>
            <button type="button" className="btn btn-ghost" onClick={resetToIdle}>
              Discard
            </button>
          </div>
        )}
        {status === 'uploading' && (
          <button type="button" className="btn btn-primary" disabled>
            Uploading…
          </button>
        )}
      </>
    );
  }

  const recording = status === 'recording';
  const canMaximize = status === 'live' || status === 'recording' || status === 'recorded';

  return (
    <div style={styles.panel}>
      {/* Pulsing-border keyframes for the recording indicator. */}
      <style>{
        '@keyframes reeloRecPulse{0%{box-shadow:inset 0 0 0 3px rgba(239,68,68,1)}50%{box-shadow:inset 0 0 0 3px rgba(239,68,68,0.35)}100%{box-shadow:inset 0 0 0 3px rgba(239,68,68,1)}}'
      }</style>
      {/* Off-screen host that keeps the composite source <video>s decoding.
          Positioned out of view (not display:none, which pauses decoding). */}
      <div ref={sourcesHostRef} aria-hidden style={styles.sourcesHost} />

      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Record &amp; create</h3>
      </div>

      <div style={styles.scroll}>
        {/* Mode segmented control */}
        <div style={styles.segment}>
          {MODES.map((m) => {
            const on = mode === m.key;
            return (
              <button
                key={m.key}
                type="button"
                disabled={status === 'recording' || status === 'live' || status === 'uploading'}
                onClick={() => setMode(m.key)}
                style={{
                  ...styles.segBtn,
                  background: on ? 'var(--purple)' : 'transparent',
                  color: on ? '#fff' : 'var(--text-muted)',
                  opacity: status === 'idle' || status === 'recorded' ? 1 : 0.6,
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <label style={styles.micRow}>
          <input
            type="checkbox"
            checked={withMic}
            disabled={status !== 'idle'}
            onChange={(e) => setWithMic(e.target.checked)}
          />
          <span>Include microphone</span>
        </label>

        {/* Stage: live preview or recorded playback */}
        <div
          style={{
            ...styles.stage,
            ...(recording ? { animation: 'reeloRecPulse 1.4s ease-in-out infinite' } : null),
          }}
        >
          {status === 'recorded' && recordedUrl ? (
            <video src={recordedUrl} controls style={styles.video} />
          ) : (
            <>
              <video ref={previewRef} playsInline muted style={styles.video} />
              {status === 'idle' && <div style={styles.stageHint}>Preview appears here</div>}
              {recording && (
                <div style={styles.recDot}>
                  <span style={styles.dot} /> REC {fmt(elapsed)}
                </div>
              )}
            </>
          )}
          {canMaximize && (
            <button
              type="button"
              title="Maximize (monitor large)"
              aria-label="Maximize"
              onClick={() => setMaximized(true)}
              style={styles.expandBtn}
            >
              <ExpandIcon />
            </button>
          )}
        </div>

        {error && <div style={styles.error}>{error}</div>}

        {/* Controls */}
        {renderControls()}

        <p style={styles.footnote}>
          Recordings are added to your media and the timeline. Screen + camera
          overlays the webcam as a picture-in-picture in the corner.
        </p>
      </div>

      {/* Maximized monitor — large preview while recording, or playback review. */}
      {maximized && (
        <div style={styles.overlay} onClick={() => setMaximized(false)}>
          <div style={styles.overlayInner} onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                ...styles.overlayStage,
                ...(recording ? { animation: 'reeloRecPulse 1.4s ease-in-out infinite' } : null),
              }}
            >
              {status === 'recorded' && recordedUrl ? (
                <video src={recordedUrl} controls autoPlay style={styles.video} />
              ) : (
                <video ref={maxVideoRef} playsInline muted style={styles.video} />
              )}
              {recording && (
                <div style={{ ...styles.recDot, fontSize: 14, padding: '5px 12px' }}>
                  <span style={styles.dot} /> REC {fmt(elapsed)}
                </div>
              )}
              <button
                type="button"
                title="Minimize (Esc)"
                aria-label="Minimize"
                onClick={() => setMaximized(false)}
                style={styles.expandBtn}
              >
                <MinimizeIcon />
              </button>
            </div>
            <div style={styles.overlayControls}>{renderControls()}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function ExpandIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

function MinimizeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
    </svg>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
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
    gap: 12,
    overflow: 'hidden',
  },
  sourcesHost: {
    position: 'fixed',
    left: -10000,
    top: 0,
    opacity: 0,
    pointerEvents: 'none',
    zIndex: -1,
  },
  panelHead: { display: 'flex', alignItems: 'center', minHeight: 28 },
  panelTitle: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 },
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
    fontSize: 11.5,
    fontWeight: 600,
  },
  micRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 13,
    color: 'var(--text-muted)',
    cursor: 'pointer',
  },
  stage: {
    position: 'relative',
    width: '100%',
    aspectRatio: '16 / 9',
    background: '#000',
    borderRadius: 10,
    overflow: 'hidden',
    border: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  video: { width: '100%', height: '100%', objectFit: 'contain', background: '#000' },
  stageHint: { position: 'absolute', fontSize: 12, color: 'var(--text-dim)' },
  expandBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    border: 'none',
    background: 'rgba(0,0,0,0.55)',
    color: '#fff',
    cursor: 'pointer',
  },
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 1000,
    background: 'rgba(0,0,0,0.82)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  overlayInner: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    width: 'min(1100px, 92vw)',
    maxHeight: '92vh',
  },
  overlayStage: {
    position: 'relative',
    flex: 1,
    minHeight: 0,
    aspectRatio: '16 / 9',
    background: '#000',
    borderRadius: 12,
    overflow: 'hidden',
    border: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayControls: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    width: 'min(420px, 100%)',
    margin: '0 auto',
  },
  recDot: {
    position: 'absolute',
    top: 8,
    left: 8,
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 11,
    fontWeight: 700,
    color: '#fff',
    background: 'rgba(0,0,0,0.55)',
    padding: '3px 8px',
    borderRadius: 6,
    fontVariantNumeric: 'tabular-nums',
  },
  dot: { width: 8, height: 8, borderRadius: '50%', background: 'var(--danger, #ef4444)' },
  btnRow: { display: 'flex', gap: 8 },
  error: {
    fontSize: 12,
    lineHeight: 1.5,
    color: 'var(--danger, #ef4444)',
    background: 'rgba(239,68,68,0.12)',
    border: '1px solid rgba(239,68,68,0.3)',
    borderRadius: 8,
    padding: '8px 10px',
  },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: '4px 0 0' },
};
