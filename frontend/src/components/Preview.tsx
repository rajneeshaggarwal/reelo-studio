import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { resolveFileUrl } from '../api/client';
import type { Clip, MediaAsset, Project, Timeline } from '../types';
import {
  activeVideoAt,
  activeTextsAt,
  activeShapesAt,
  activeAudioAt,
  activePipAt,
  formatTime,
} from '../timeline/player';

interface PreviewProps {
  project: Project;
  timeline: Timeline;
  assetById: Record<string, MediaAsset>;
  time: number;
  duration: number;
  isPlaying: boolean;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
}

const DRIFT_TOLERANCE = 0.25; // seconds before we re-seek the <video>

export default function Preview({
  project,
  timeline,
  assetById,
  time,
  duration,
  isPlaying,
  onSeek,
  onTogglePlay,
}: PreviewProps) {
  const aspect = project.width / project.height;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stageW, setStageW] = useState(0);

  const active = activeVideoAt(timeline, assetById, time);
  const texts = activeTextsAt(timeline, time);
  const shapes = activeShapesAt(timeline, time);
  const pips = activePipAt(timeline, assetById, time);
  const audios = activeAudioAt(timeline, assetById, time);
  const isVideo = active?.clip.type === 'VIDEO';
  const isImage = active?.clip.type === 'IMAGE';

  // Live effect preview — mirror the ffmpeg `eq`/`hue` filters applied on export.
  const cssFilter = active
    ? `brightness(${1 + (active.clip.brightness ?? 0)}) contrast(${active.clip.contrast ?? 1}) saturate(${active.clip.saturation ?? 1}) hue-rotate(${active.clip.hue ?? 0}deg)`
    : 'none';
  // Rotation + Ken Burns pan/zoom, interpolated by the playhead so the preview
  // matches the exported animation. `mediaTransform` is applied to the base layer.
  const mediaTransform = active ? buildTransform(active.clip, time) : 'none';

  // Measure the stage so overlays scale from project px → screen px.
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth));
    ro.observe(el);
    setStageW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Swap the <video> source when the active video asset changes.
  const activeVideoUrl = isVideo ? resolveFileUrl(active!.asset.url) : null;
  useEffect(() => {
    const v = videoRef.current;
    if (v && activeVideoUrl && v.getAttribute('data-src') !== activeVideoUrl) {
      v.setAttribute('data-src', activeVideoUrl);
      v.src = activeVideoUrl;
      v.load();
    }
  }, [activeVideoUrl]);

  // Keep the <video> in sync with the timeline clock (master = `time`).
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !isVideo || !active) return;
    v.volume = active.clip.volume ?? 1;
    const desired = active.sourceTime;
    if (Math.abs(v.currentTime - desired) > (isPlaying ? DRIFT_TOLERANCE : 0.05)) {
      try {
        v.currentTime = desired;
      } catch {
        /* not seekable yet */
      }
    }
    if (isPlaying) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [time, isPlaying, isVideo, active]);

  const scale = stageW > 0 ? stageW / project.width : 0;

  return (
    <div style={styles.wrap}>
      <div
        ref={stageRef}
        style={{
          ...styles.stage,
          aspectRatio: `${project.width} / ${project.height}`,
          maxWidth: aspect >= 1 ? '100%' : undefined,
          maxHeight: aspect < 1 ? '100%' : undefined,
        }}
      >
        {/* Video layer (always mounted so playback is seamless) */}
        <video
          ref={videoRef}
          playsInline
          style={{
            ...styles.media,
            display: isVideo ? 'block' : 'none',
            filter: isVideo ? cssFilter : 'none',
            transform: isVideo ? mediaTransform : undefined,
          }}
        />

        {/* Image layer */}
        {isImage && (
          <img
            src={resolveFileUrl(active!.asset.url)}
            alt=""
            style={{ ...styles.media, filter: cssFilter, transform: mediaTransform }}
          />
        )}

        {/* Empty state when nothing is under the playhead */}
        {!active && (
          <div style={styles.empty}>
            <div style={styles.emptyTitle}>
              {timeline.tracks.some((t) => t.clips.length)
                ? 'No clip at the playhead'
                : 'Nothing to preview yet'}
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              {timeline.tracks.some((t) => t.clips.length)
                ? 'Press play, or scrub to a clip.'
                : 'Add a clip from the media panel to the timeline.'}
            </div>
          </div>
        )}

        {/* Graphics overlays (shapes), scaled from project coordinates. Drawn
            below text so a lower-third bar can sit behind a caption. */}
        {scale > 0 &&
          shapes.map((c) => {
            const w = (c.shapeWidth ?? 200) * scale;
            const h = (c.shapeHeight ?? 200) * scale;
            const radius =
              c.shape === 'ellipse'
                ? '50%'
                : c.shape === 'line'
                  ? h / 2
                  : (c.cornerRadius ?? 0) * scale;
            return (
              <div
                key={c.id}
                style={{
                  position: 'absolute',
                  left: (c.x ?? 0) * scale,
                  top: (c.y ?? 0) * scale,
                  width: w,
                  height: h,
                  background: c.color ?? '#7c5cfc',
                  opacity: c.opacity ?? 1,
                  borderRadius: radius,
                  pointerEvents: 'none',
                }}
              />
            );
          })}

        {/* Picture-in-picture layers (video-over-video), scaled from project coords.
            Drawn above the base + shapes but below text, matching the export order. */}
        {scale > 0 &&
          pips.map((p) => {
            const w = (p.clip.pipWidth ?? project.width * 0.3) * scale;
            const f = `brightness(${1 + (p.clip.brightness ?? 0)}) contrast(${p.clip.contrast ?? 1}) saturate(${p.clip.saturation ?? 1})`;
            return (
              <div
                key={p.clip.id}
                style={{
                  position: 'absolute',
                  left: (p.clip.x ?? 0) * scale,
                  top: (p.clip.y ?? 0) * scale,
                  width: w,
                  borderRadius: 6,
                  overflow: 'hidden',
                  boxShadow: '0 2px 12px rgba(0,0,0,0.5)',
                  filter: f,
                  lineHeight: 0,
                }}
              >
                {p.clip.type === 'IMAGE' ? (
                  <img src={resolveFileUrl(p.asset.url)} alt="" style={{ width: '100%', display: 'block' }} />
                ) : (
                  <PipVideo
                    url={resolveFileUrl(p.asset.url)}
                    sourceTime={p.sourceTime}
                    isPlaying={isPlaying}
                    volume={p.clip.volume ?? 1}
                  />
                )}
              </div>
            );
          })}

        {/* Text overlays, scaled from project coordinates */}
        {scale > 0 &&
          texts.map((c) => (
            <div
              key={c.id}
              style={{
                position: 'absolute',
                left: (c.x ?? 0) * scale,
                top: (c.y ?? 0) * scale,
                color: c.color ?? '#fff',
                fontSize: (c.fontSize ?? 48) * scale,
                fontFamily: c.fontFamily ?? 'Inter',
                fontWeight: 700,
                lineHeight: 1.1,
                textShadow: '0 2px 8px rgba(0,0,0,0.6)',
                whiteSpace: 'pre',
                pointerEvents: 'none',
              }}
            >
              {c.text}
            </div>
          ))}

        {/* Audio layer (hidden, synced) */}
        {audios.map((a) => (
          <SyncedAudio
            key={a.clip.id}
            url={resolveFileUrl(a.asset.url)}
            sourceTime={a.sourceTime}
            isPlaying={isPlaying}
            volume={a.clip.volume ?? 1}
          />
        ))}
      </div>

      {/* Transport */}
      <div style={styles.transport}>
        <button
          type="button"
          className="btn btn-primary"
          style={styles.playBtn}
          onClick={onTogglePlay}
          disabled={duration <= 0}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        >
          {isPlaying ? '❚❚' : '►'}
        </button>
        <span style={styles.time}>
          {formatTime(time)} <span className="dim">/ {formatTime(duration)}</span>
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(duration, 0.001)}
          step={0.01}
          value={Math.min(time, duration)}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          style={styles.scrub}
        />
        <span style={styles.dims}>
          {project.width}×{project.height} · {project.fps} fps
        </span>
      </div>
    </div>
  );
}

/**
 * CSS transform mirroring the export's rotation + Ken Burns pan/zoom. Pan/zoom is
 * emulated as scale(z) about a focal point (translate brings the focal fraction to
 * centre), matching ffmpeg's time-expression crop+rescale at the same progress.
 */
function buildTransform(clip: Clip, time: number): string {
  const rot = clip.rotation ?? 0;
  let z = 1;
  let cx = 0.5;
  let cy = 0.5;
  if (clip.panZoom) {
    const dur = Math.max(0.05, clip.duration);
    const p = Math.min(1, Math.max(0, (time - clip.start) / dur));
    const A = clip.panZoomAmount && clip.panZoomAmount > 1 ? clip.panZoomAmount : 1.3;
    let px = 0.5;
    let py = 0.5;
    switch (clip.panZoom) {
      case 'zoomOut': z = A - (A - 1) * p; break;
      case 'panLeft': z = A; px = 1 - p; break;
      case 'panRight': z = A; px = p; break;
      case 'panUp': z = A; py = 1 - p; break;
      case 'panDown': z = A; py = p; break;
      default: z = 1 + (A - 1) * p; // zoomIn
    }
    cx = px * (1 - 1 / z) + 1 / (2 * z);
    cy = py * (1 - 1 / z) + 1 / (2 * z);
  }
  if (rot === 0 && z === 1) return 'none';
  const tx = (0.5 - cx) * 100;
  const ty = (0.5 - cy) * 100;
  return `rotate(${rot}deg) scale(${z.toFixed(4)}) translate(${tx.toFixed(2)}%, ${ty.toFixed(2)}%)`;
}

/** A hidden <audio> element kept in sync with the timeline clock. */
function SyncedAudio({
  url,
  sourceTime,
  isPlaying,
  volume,
}: {
  url: string;
  sourceTime: number;
  isPlaying: boolean;
  volume: number;
}) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    a.volume = volume;
    if (Math.abs(a.currentTime - sourceTime) > (isPlaying ? DRIFT_TOLERANCE : 0.05)) {
      try {
        a.currentTime = sourceTime;
      } catch {
        /* not ready */
      }
    }
    if (isPlaying) void a.play().catch(() => {});
    else a.pause();
  }, [sourceTime, isPlaying, volume]);
  return <audio ref={ref} src={url} preload="auto" />;
}

/** A picture-in-picture <video>, kept in sync with the timeline clock. */
function PipVideo({
  url,
  sourceTime,
  isPlaying,
  volume,
}: {
  url: string;
  sourceTime: number;
  isPlaying: boolean;
  volume: number;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.volume = volume;
    if (Math.abs(v.currentTime - sourceTime) > (isPlaying ? DRIFT_TOLERANCE : 0.05)) {
      try {
        v.currentTime = sourceTime;
      } catch {
        /* not ready */
      }
    }
    if (isPlaying) void v.play().catch(() => {});
    else v.pause();
  }, [sourceTime, isPlaying, volume]);
  return <video ref={ref} src={url} playsInline preload="auto" style={{ width: '100%', display: 'block' }} />;
}

const styles: Record<string, React.CSSProperties> = {
  wrap: {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    background: 'var(--rail)',
  },
  stage: {
    position: 'relative',
    background: '#000',
    borderRadius: 10,
    overflow: 'hidden',
    boxShadow: 'var(--shadow)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '100%',
    maxHeight: '100%',
  },
  media: { width: '100%', height: '100%', objectFit: 'contain', display: 'block' },
  empty: { textAlign: 'center', padding: 24 },
  emptyTitle: { fontSize: 16, fontWeight: 600, marginBottom: 6 },
  transport: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    width: '100%',
    maxWidth: 760,
  },
  playBtn: { width: 44, height: 36, padding: 0, fontSize: 13 },
  time: { fontSize: 13, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  scrub: { flex: 1 },
  dims: { fontSize: 12, color: 'var(--text-dim)', whiteSpace: 'nowrap' },
};
