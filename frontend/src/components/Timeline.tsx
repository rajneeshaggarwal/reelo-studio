import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Timeline as TimelineModel, Clip, TrackType, MediaAsset } from '../types';
import {
  moveClip,
  trimClip,
  splitClip,
  duplicateClip,
  removeTrack,
  timelineDuration,
  canDrop,
  magneticMove,
  compactTrackById,
  baseVideoTrackId,
} from '../timeline/timelineOps';
import { resolveFileUrl, getWaveform, getFilmstrip, getAssetLabel } from '../api/client';
import { formatTime } from '../timeline/player';
import ContextMenu, { type MenuItem } from './ContextMenu';

interface TimelineProps {
  timeline: TimelineModel;
  fps: number;
  assetById: Record<string, MediaAsset>;
  selectedIds: string[];
  time: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSeek: (sec: number) => void;
  onSelectClip: (clipId: string, additive?: boolean) => void;
  onSelectAll: () => void;
  onDeleteSelected: () => void;
  onChange: (next: TimelineModel) => void;
  onDropAsset: (asset: MediaAsset, trackId: string | null, start: number) => void;
  onAddTrack: (type: TrackType) => void;
  onAddText: () => void;
  /** Magnetic timeline: keep the primary VIDEO storyline gap-free (FCPX-style). */
  magnetic: boolean;
  onToggleMagnetic: () => void;
  /** A clip was dragged out of the timeline and released over the AI chat. */
  onReferenceClip?: (clipId: string) => void;
  /** Toggled while a clip is dragged over the AI chat drop zone. */
  onChatDropHover?: (active: boolean) => void;
}

const BASE_PX_PER_SEC = 64;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 8;
const MIN_DURATION_SEC = 20;
const TRACK_H = 56;
const RULER_H = 26;
const GUTTER = 144;
const SNAP_PX = 7;
const MIN_LABEL_PX = 74;
const MINOR_TICK_PX = 6;
// Render-only visual gap between adjacent clips (the model stays gapless/magnetic);
// each clip is drawn a few px narrower so neighbours read as separate blocks.
const CLIP_GAP = 6;

const TRACK_COLOR: Record<TrackType, string> = {
  VIDEO: 'linear-gradient(135deg,#3b6fe0,#5b9dff)',
  AUDIO: 'linear-gradient(180deg,#33c48d,#2bb182)',
  TEXT: 'linear-gradient(180deg,#f2b85e,#eaa946)',
};

const TRACK_LABEL: Record<TrackType, string> = { VIDEO: 'Video', AUDIO: 'Audio', TEXT: 'Text' };

type DragMode = 'move' | 'trim-l' | 'trim-r';

interface DragSession {
  mode: DragMode;
  clipId: string;
  base: TimelineModel;
  startClientX: number;
  origStart: number;
  overChat: boolean;
  /** True once the cursor has left the timeline area — the drag becomes a
   *  "lift to chat" gesture: the clip is pinned to its base position (no shift). */
  leftTimeline: boolean;
  /** Guards the one-time revert-to-base when the clip is lifted out. */
  reverted: boolean;
  ghostMeta?: { label: string; thumb: string | null; type: string };
}

/** Floating preview that follows the cursor while dragging a clip toward the chat. */
interface DragGhost {
  x: number;
  y: number;
  label: string;
  thumb: string | null;
  type: string;
  overChat: boolean;
}

/** True if the given viewport point is inside the AI chat drop zone. */
function pointOverChat(clientX: number, clientY: number): boolean {
  const el = document.elementFromPoint(clientX, clientY) as Element | null;
  return !!el?.closest('[data-assist-dropzone]');
}

/** True if the point is inside the given element's bounding rect. */
function pointInRect(el: HTMLElement | null, x: number, y: number): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

interface MenuState {
  x: number;
  y: number;
  clipId: string | null;
  trackId: string | null;
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

function timecode(sec: number, fps: number, showFrames: boolean): string {
  const tf = Math.max(0, Math.round(sec * fps));
  const ff = tf % fps;
  const ts = Math.floor(tf / fps);
  const s = ts % 60;
  const m = Math.floor(ts / 60) % 60;
  const h = Math.floor(ts / 3600);
  const hms = h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
  return showFrames ? `${hms}:${pad2(ff)}` : hms;
}

function niceIntervals(fps: number): number[] {
  const frameUnits = [1, 2, 5, 10].map((n) => n / fps).filter((s) => s < 1);
  const secUnits = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  return Array.from(new Set([...frameUnits, ...secUnits])).sort((a, b) => a - b);
}

export default function Timeline({
  timeline,
  fps,
  assetById,
  selectedIds,
  time,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSeek,
  onSelectClip,
  onSelectAll,
  onDeleteSelected,
  onChange,
  onDropAsset,
  onAddTrack,
  onAddText,
  magnetic,
  onToggleMagnetic,
  onReferenceClip,
  onChatDropHover,
}: TimelineProps) {
  const [zoom, setZoom] = useState(1);
  const [waveforms, setWaveforms] = useState<Record<string, number[]>>({});
  const [filmstrips, setFilmstrips] = useState<Record<string, { url: string; count: number }>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dropTrack, setDropTrack] = useState<string | null>(null);
  const [ghost, setGhost] = useState<DragGhost | null>(null);
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState({ left: 0, top: 0, width: 1200 });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const laneRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const drag = useRef<DragSession | null>(null);
  const autoFitRef = useRef(false);

  // Fetch waveform peaks once per audio-bearing asset on the timeline.
  useEffect(() => {
    const ids = new Set<string>();
    for (const t of timeline.tracks) {
      for (const c of t.clips) {
        if ((c.type === 'AUDIO' || c.type === 'VIDEO') && c.assetId) ids.add(c.assetId);
      }
    }
    for (const id of ids) {
      if (waveforms[id]) continue;
      getWaveform(id, 600)
        .then((r) => setWaveforms((w) => ({ ...w, [id]: r.peaks ?? [] })))
        .catch(() => setWaveforms((w) => ({ ...w, [id]: [] })));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);

  // Fetch a filmstrip sheet (multiple frames) once per VIDEO asset on the timeline.
  useEffect(() => {
    const ids = new Set<string>();
    for (const t of timeline.tracks) {
      for (const c of t.clips) {
        if (c.type === 'VIDEO' && c.assetId) ids.add(c.assetId);
      }
    }
    for (const id of ids) {
      if (filmstrips[id]) continue;
      getFilmstrip(id, 12)
        .then((r) => {
          if (r.url && r.count > 0) setFilmstrips((f) => ({ ...f, [id]: { url: r.url!, count: r.count } }));
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);

  // AI content label (scene name) once per VIDEO asset — shown on its clips.
  useEffect(() => {
    const ids = new Set<string>();
    for (const t of timeline.tracks) {
      for (const c of t.clips) {
        if (c.type === 'VIDEO' && c.assetId) ids.add(c.assetId);
      }
    }
    for (const id of ids) {
      if (labels[id] !== undefined) continue;
      setLabels((l) => ({ ...l, [id]: '' })); // mark in-flight so we fetch once
      getAssetLabel(id)
        .then((r) => {
          if (r.label) setLabels((l) => ({ ...l, [id]: r.label! }));
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);

  const safeFps = fps > 0 ? fps : 30;
  const pxPerSec = BASE_PX_PER_SEC * zoom;
  const pxPerFrame = pxPerSec / safeFps;
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const primaryId = selectedIds.length === 1 ? selectedIds[0] : null;
  const clipCount = useMemo(
    () => timeline.tracks.reduce((n, t) => n + t.clips.length, 0),
    [timeline],
  );

  const totalDuration = useMemo(
    () => Math.max(MIN_DURATION_SEC, Math.ceil(timelineDuration(timeline)) + 5),
    [timeline],
  );

  const width = totalDuration * pxPerSec;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView((v) => ({ ...v, width: el.clientWidth })));
    ro.observe(el);
    setView((v) => ({ ...v, width: el.clientWidth }));
    return () => ro.disconnect();
  }, []);

  function fitAll() {
    const w = scrollRef.current?.clientWidth ?? view.width;
    if (w <= 0 || totalDuration <= 0) return;
    const target = (w - 24) / totalDuration / BASE_PX_PER_SEC;
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target)));
  }

  useEffect(() => {
    if (autoFitRef.current || view.width <= 0) return;
    autoFitRef.current = true;
    if (totalDuration * pxPerSec > view.width * 1.2) fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.width, totalDuration]);

  const intervals = useMemo(() => niceIntervals(safeFps), [safeFps]);
  const majorInterval = useMemo(() => {
    for (const i of intervals) if (i * pxPerSec >= MIN_LABEL_PX) return i;
    return intervals[intervals.length - 1];
  }, [intervals, pxPerSec]);
  const showFrames = majorInterval < 1;

  const { majorTicks, minorTicks } = useMemo(() => {
    const vStart = view.left / pxPerSec;
    const vEnd = (view.left + view.width) / pxPerSec;
    const maj: number[] = [];
    const first = Math.floor(vStart / majorInterval) * majorInterval;
    for (let t = first; t <= vEnd + majorInterval && t <= totalDuration; t += majorInterval) {
      if (t >= -0.0001) maj.push(t);
    }
    const min: number[] = [];
    if (pxPerFrame >= MINOR_TICK_PX) {
      const fdur = 1 / safeFps;
      const f0 = Math.floor(vStart / fdur);
      const f1 = Math.ceil(vEnd / fdur);
      for (let f = f0; f <= f1; f++) {
        const t = f * fdur;
        if (t >= 0 && t <= totalDuration) min.push(t);
      }
    }
    return { majorTicks: maj, minorTicks: min };
  }, [view, pxPerSec, pxPerFrame, majorInterval, totalDuration, safeFps]);

  function secAtClientX(clientX: number): number {
    const rect = laneRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return Math.max(0, (clientX - rect.left) / pxPerSec);
  }

  function trackAtClientY(clientY: number, clip: Clip): string | null {
    for (const t of timeline.tracks) {
      const el = rowRefs.current.get(t.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom && canDrop(t.type, clip.type)) return t.id;
    }
    return null;
  }

  function snap(sec: number, excludeClipId: string): number {
    const thresh = SNAP_PX / pxPerSec;
    let best = sec;
    let bestDist = thresh;
    const candidates: number[] = [time];
    for (const t of timeline.tracks) {
      for (const c of t.clips) {
        if (c.id === excludeClipId) continue;
        candidates.push(c.start, c.start + c.duration);
      }
    }
    for (const cand of candidates) {
      const d = Math.abs(cand - sec);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
    if (best === sec) return Math.round(sec * safeFps) / safeFps;
    return best;
  }

  function startDrag(e: React.MouseEvent, clip: Clip, mode: DragMode) {
    e.preventDefault();
    e.stopPropagation();
    if (!selected.has(clip.id)) onSelectClip(clip.id, false);
    // Prepare a "drag ghost" (only meaningful when the chat is open). It's shown
    // once the cursor leaves the timeline — signalling a "lift to chat" gesture.
    let ghostMeta: DragSession['ghostMeta'];
    if (mode === 'move' && onReferenceClip) {
      const asset = clip.assetId ? assetById[clip.assetId] : undefined;
      const thumb =
        (clip.type === 'VIDEO' || clip.type === 'IMAGE') && asset?.thumbnailUrl
          ? resolveFileUrl(asset.thumbnailUrl)
          : null;
      const label =
        asset?.originalName ??
        (clip.type === 'TEXT' && clip.text ? clip.text.slice(0, 20) : `${clip.type} clip`);
      ghostMeta = { label, thumb, type: clip.type };
    }
    drag.current = {
      mode,
      clipId: clip.id,
      base: timeline,
      startClientX: e.clientX,
      origStart: clip.start,
      overChat: false,
      leftTimeline: false,
      reverted: false,
      ghostMeta,
    };
    setDragging(true);
    window.addEventListener('mousemove', onDragMove);
    window.addEventListener('mouseup', endDrag);
  }

  function onDragMove(e: MouseEvent) {
    const s = drag.current;
    if (!s) return;
    // A whole-clip "move" that leaves the timeline becomes a "lift to chat" gesture:
    // the clip is pinned to its original position (no timeline shift), a ghost
    // follows the cursor, and release either references it (over chat) or cancels.
    if (s.mode === 'move' && s.ghostMeta) {
      if (!pointInRect(wrapRef.current, e.clientX, e.clientY)) s.leftTimeline = true;
      if (s.leftTimeline) {
        if (!s.reverted) {
          onChange(s.base); // undo any shift that happened before lift-off
          s.reverted = true;
        }
        const over = pointOverChat(e.clientX, e.clientY);
        if (over !== s.overChat) {
          s.overChat = over;
          onChatDropHover?.(over);
        }
        setGhost({ x: e.clientX, y: e.clientY, overChat: over, ...s.ghostMeta });
        return; // never reposition while lifted out
      }
    }
    const deltaSec = (e.clientX - s.startClientX) / pxPerSec;
    const found = s.base.tracks.flatMap((t) => t.clips).find((c) => c.id === s.clipId);
    if (!found) return;
    const baseId = baseVideoTrackId(s.base);
    const srcTrackId = s.base.tracks.find((t) => t.clips.some((c) => c.id === s.clipId))?.id ?? null;
    if (s.mode === 'move') {
      const targetTrack = trackAtClientY(e.clientY, found) ?? srcTrackId!;
      const rawStart = Math.max(0, s.origStart + deltaSec);
      // Magnetic when the primary storyline is involved (source or destination).
      if (magnetic && (targetTrack === baseId || srcTrackId === baseId)) {
        onChange(magneticMove(s.base, s.clipId, targetTrack, rawStart));
      } else {
        onChange(moveClip(s.base, s.clipId, targetTrack, snap(rawStart, s.clipId)));
      }
    } else {
      let next = trimClip(s.base, s.clipId, s.mode === 'trim-r' ? 'end' : 'start', deltaSec);
      // Ripple trim: keep the storyline gap-free after resizing a storyline clip.
      if (magnetic && srcTrackId && srcTrackId === baseId) next = compactTrackById(next, baseId);
      onChange(next);
    }
  }

  function endDrag() {
    const s = drag.current;
    drag.current = null;
    window.removeEventListener('mousemove', onDragMove);
    window.removeEventListener('mouseup', endDrag);
    setGhost(null);
    setDragging(false);
    if (!s?.leftTimeline) return; // stayed in the timeline → normal reposition kept
    onChatDropHover?.(false);
    // The clip is already back at its base position (pinned while lifted). Only a
    // release over the chat does anything further — reference the clip.
    if (s.overChat) onReferenceClip?.(s.clipId);
  }

  function startSeek(e: React.MouseEvent) {
    onSeek(secAtClientX(e.clientX));
    const move = (ev: MouseEvent) => onSeek(secAtClientX(ev.clientX));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  function readAsset(e: React.DragEvent): MediaAsset | null {
    const raw = e.dataTransfer.getData('application/x-reelo-asset');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as MediaAsset;
    } catch {
      return null;
    }
  }

  function onLaneDrop(e: React.DragEvent, trackId: string | null) {
    e.preventDefault();
    setDropTrack(null);
    const asset = readAsset(e);
    if (!asset) return;
    onDropAsset(asset, trackId, secAtClientX(e.clientX));
  }

  function clipMenuItems(clipId: string): MenuItem[] {
    const found = timeline.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
    const insidePlayhead =
      !!found && time > found.start + 0.2 && time < found.start + found.duration - 0.2;
    const multi = selectedIds.length > 1;
    return [
      {
        label: 'Split at playhead',
        shortcut: 'S',
        disabled: !insidePlayhead,
        onClick: () => onChange(splitClip(timeline, clipId, time)),
      },
      {
        label: 'Duplicate',
        onClick: () => {
          const { timeline: next, clipId: newId } = duplicateClip(timeline, clipId);
          onChange(next);
          onSelectClip(newId, false);
        },
      },
      { label: 'Select all', shortcut: '⌘A', separatorBefore: true, onClick: onSelectAll },
      {
        label: multi ? `Delete ${selectedIds.length} clips` : 'Delete clip',
        shortcut: '⌫',
        danger: true,
        onClick: onDeleteSelected,
      },
    ];
  }

  function trackMenuItems(trackId: string): MenuItem[] {
    return [
      { label: 'Select all', shortcut: '⌘A', onClick: onSelectAll },
      { label: 'Add video track', separatorBefore: true, onClick: () => onAddTrack('VIDEO') },
      { label: 'Add audio track', onClick: () => onAddTrack('AUDIO') },
      { label: 'Add text', onClick: onAddText },
      {
        label: 'Delete track',
        danger: true,
        separatorBefore: true,
        onClick: () => onChange(removeTrack(timeline, trackId)),
      },
    ];
  }

  const deleteLabel = selectedIds.length > 1 ? `Delete (${selectedIds.length})` : 'Delete';

  return (
    <div ref={wrapRef} style={styles.wrap}>
      {/* Toolbar */}
      <div style={styles.toolbar}>
        <div style={styles.toolGroup}>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!canUndo}
            title="Undo (Cmd/Ctrl+Z)"
            onClick={onUndo}
          >
            ↶ Undo
          </button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!canRedo}
            title="Redo (Cmd/Ctrl+Shift+Z)"
            onClick={onRedo}
          >
            ↷ Redo
          </button>
          <span style={styles.divider} />
          <button className="btn btn-ghost btn-sm" onClick={() => onAddTrack('VIDEO')}>
            + Video track
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => onAddTrack('AUDIO')}>
            + Audio track
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onAddText}>
            + Text
          </button>
        </div>
        <div style={styles.toolGroup}>
          <button
            className="btn btn-sm"
            onClick={onToggleMagnetic}
            aria-pressed={magnetic}
            title={
              magnetic
                ? 'Magnetic timeline ON — the video storyline stays gap-free (click to disable)'
                : 'Magnetic timeline OFF — clips keep free positions (click to enable)'
            }
            style={{
              gap: 6,
              color: magnetic ? '#fff' : 'var(--text-muted)',
              background: magnetic ? 'linear-gradient(135deg, var(--purple), var(--pink))' : 'transparent',
              border: magnetic ? 'none' : '1px solid var(--border)',
            }}
          >
            <MagnetIcon /> Magnetic
          </button>
          <span style={styles.divider} />
          <button
            className="btn btn-ghost btn-sm"
            disabled={clipCount === 0}
            title="Select all clips (Cmd/Ctrl+A)"
            onClick={onSelectAll}
          >
            ▣ Select all
          </button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!primaryId}
            title="Split selected clip at playhead (S)"
            onClick={() => primaryId && onChange(splitClip(timeline, primaryId, time))}
          >
            ✂ Split
          </button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!primaryId}
            onClick={() => {
              if (!primaryId) return;
              const { timeline: next } = duplicateClip(timeline, primaryId);
              onChange(next);
            }}
          >
            ⧉ Duplicate
          </button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={selectedIds.length === 0}
            title="Delete selected clips (Delete)"
            onClick={onDeleteSelected}
          >
            🗑 {deleteLabel}
          </button>
          <span style={styles.divider} />
          <button className="btn btn-ghost btn-sm" title="Fit timeline to view" onClick={fitAll}>
            ⤢ Fit
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z / 1.5))}>
            －
          </button>
          <span className="dim" style={{ fontSize: 12, minWidth: 46, textAlign: 'center' }}>
            {zoom >= 1 ? `${Math.round(zoom * 100)}%` : `${zoom.toFixed(2)}×`}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.5))}>
            ＋
          </button>
        </div>
      </div>

      {/* Body: fixed label gutter + scrolling lanes */}
      <div style={styles.body}>
        <div style={styles.gutter}>
          <div style={{ transform: `translateY(${-view.top}px)` }}>
            <div style={styles.gutterSpacer} />
            {timeline.tracks.map((track) => (
              <div key={track.id} style={styles.header}>
                <span style={styles.headerIcon}>
                  <TrackIcon type={track.type} />
                </span>
                <span style={styles.headerLabel}>{TRACK_LABEL[track.type]}</span>
                <span style={{ flex: 1 }} />
                <span style={styles.headerActions}>
                  <EyeIcon />
                  <LockIcon />
                </span>
              </div>
            ))}
          </div>
        </div>

        <div
          ref={scrollRef}
          style={styles.scroll}
          onScroll={(e) =>
            setView((v) => ({
              ...v,
              left: e.currentTarget.scrollLeft,
              top: e.currentTarget.scrollTop,
            }))
          }
        >
          <div ref={laneRef} style={{ width, minWidth: '100%', position: 'relative' }}>
            {/* Ruler */}
            <div style={styles.ruler} onMouseDown={startSeek}>
              {minorTicks.map((t, i) => (
                <div key={`m${i}`} style={{ ...styles.minorTick, left: t * pxPerSec }} />
              ))}
              {majorTicks.map((t, i) => (
                <div key={`M${i}`} style={{ ...styles.tick, left: t * pxPerSec }}>
                  <span style={styles.tickLabel}>{timecode(t, safeFps, showFrames)}</span>
                </div>
              ))}
            </div>

            {/* Tracks */}
            {timeline.tracks.length === 0 ? (
              <div style={styles.emptyTracks}>
                Drag a clip from the Media panel onto the timeline, or add a track with
                “+ Video track”.
              </div>
            ) : (
              timeline.tracks.map((track) => (
                <div
                  key={track.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(track.id, el);
                    else rowRefs.current.delete(track.id);
                  }}
                  style={{
                    ...styles.track,
                    background: dropTrack === track.id ? 'rgba(124,92,252,0.12)' : 'transparent',
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTrack(track.id);
                  }}
                  onDragLeave={() => setDropTrack((d) => (d === track.id ? null : d))}
                  onDrop={(e) => onLaneDrop(e, track.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ x: e.clientX, y: e.clientY, clipId: null, trackId: track.id });
                  }}
                >
                  {track.clips.map((clip) => {
                    const isSel = selected.has(clip.id);
                    const asset = clip.assetId ? assetById[clip.assetId] : undefined;
                    // Drawn width: full duration minus a small gap so adjacent clips
                    // read as separate blocks (model positions are unchanged).
                    const clipW = Math.max(clip.duration * pxPerSec - CLIP_GAP, 10);
                    const strip = clip.type === 'VIDEO' && clip.assetId ? filmstrips[clip.assetId] : undefined;
                    const thumb =
                      !strip && (clip.type === 'VIDEO' || clip.type === 'IMAGE') && asset?.thumbnailUrl
                        ? resolveFileUrl(asset.thumbnailUrl)
                        : null;
                    return (
                      <div
                        key={clip.id}
                        style={{
                          ...styles.clip,
                          left: clip.start * pxPerSec,
                          width: clipW,
                          // Glide into place when the storyline reflows (magnetic
                          // ripple), but stay instant while actively dragging.
                          transition: dragging ? 'none' : 'left 160ms ease, width 160ms ease',
                          // Use explicit longhands only — mixing the `background`
                          // shorthand with `backgroundImage` wipes the gradient
                          // (a gradient IS a background-image), which left audio/text
                          // clips transparent (dark). Media clips: dark color + thumb
                          // image; audio/text: the track-colour gradient.
                          backgroundColor: thumb || strip ? '#11161f' : '#2a2a33',
                          backgroundImage: thumb
                            ? `url("${thumb}")`
                            : thumb || strip
                              ? 'none'
                              : TRACK_COLOR[track.type],
                          backgroundRepeat: 'no-repeat',
                          backgroundSize: thumb ? 'cover' : 'auto',
                          backgroundPosition: thumb ? 'center' : 'left top',
                          // Crisp 2px frame around every clip: white when selected,
                          // black otherwise — a clean, defined outline on the timeline.
                          outline: isSel ? '2px solid #ffffff' : '2px solid #000000',
                          outlineOffset: -1,
                          boxShadow: isSel
                            ? '0 0 0 2px rgba(124,92,252,0.7), 0 2px 6px rgba(0,0,0,0.3)'
                            : '0 2px 6px rgba(0,0,0,0.3)',
                          zIndex: isSel ? 3 : 2,
                        }}
                        onMouseDown={(e) => {
                          if (e.metaKey || e.ctrlKey) {
                            e.preventDefault();
                            e.stopPropagation();
                            onSelectClip(clip.id, true);
                            return;
                          }
                          startDrag(e, clip, 'move');
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!selected.has(clip.id)) onSelectClip(clip.id, false);
                          setMenu({ x: e.clientX, y: e.clientY, clipId: clip.id, trackId: track.id });
                        }}
                        title={clipLabel(clip)}
                      >
                        {strip ? (
                          <FilmstripBg
                            url={resolveFileUrl(strip.url)}
                            count={strip.count}
                            inPoint={clip.inPoint}
                            duration={clip.duration}
                            assetDuration={asset?.durationSec ?? clip.duration}
                            widthPx={clipW}
                            fps={safeFps}
                          />
                        ) : null}
                        <span style={{ ...styles.handle, left: 0 }} onMouseDown={(e) => startDrag(e, clip, 'trim-l')} />
                        {clip.type === 'AUDIO' && clip.assetId && waveforms[clip.assetId]?.length ? (
                          <WaveBars
                            peaks={waveforms[clip.assetId]}
                            inPoint={clip.inPoint}
                            duration={clip.duration}
                            assetDuration={asset?.durationSec ?? clip.duration}
                            widthPx={clipW}
                          />
                        ) : null}
                        {clip.transitionType && (clip.transitionDuration ?? 0) > 0 && (
                          <span style={styles.transBadge} title={`${clip.transitionType} · ${(clip.transitionDuration ?? 0).toFixed(1)}s`}>
                            ⤬
                          </span>
                        )}
                        {clip.removeBackground && (
                          <span style={{ ...styles.transBadge, left: undefined, right: 4 }} title="Background removed (AI) on export">
                            ⬚
                          </span>
                        )}
                        {clip.pip && (
                          <span style={{ ...styles.transBadge, left: undefined, right: 24 }} title="Picture-in-picture overlay">
                            ◳
                          </span>
                        )}
                        {clip.denoise && (
                          <span style={{ ...styles.transBadge, left: undefined, right: 4, background: 'var(--green, #22c55e)' }} title="Audio cleanup (noise suppression) on export">
                            ♪
                          </span>
                        )}
                        {clip.chromaKey && (
                          <span style={{ ...styles.transBadge, left: undefined, right: 44, background: 'var(--green, #22c55e)' }} title="Green screen (chroma key) on export">
                            ▣
                          </span>
                        )}
                        {(clip.speed ?? 1) !== 1 && (
                          <span style={{ ...styles.transBadge, left: 4, bottom: 4, top: undefined, width: 'auto', padding: '0 4px', fontSize: 9 }} title={`Speed ${clip.speed}×`}>
                            {clip.speed}×
                          </span>
                        )}
                        {clip.type === 'TEXT' ? (
                          <span style={styles.textLabel}>
                            <TextGlyph />
                            <span style={styles.textLabelText}>{clip.text?.trim() || 'Text'}</span>
                          </span>
                        ) : clip.type === 'SHAPE' ? (
                          <span style={styles.textLabel}>
                            <span style={{ fontSize: 11 }}>◆</span>
                            <span style={styles.textLabelText}>{shapeName(clip.shape)}</span>
                          </span>
                        ) : clip.type === 'AUDIO' ? null : (
                          <span style={styles.durChip}>
                            <FilmIcon />
                            <span style={styles.durChipText}>
                              {clip.assetId && labels[clip.assetId]
                                ? labels[clip.assetId]
                                : formatTime(clip.duration)}
                            </span>
                          </span>
                        )}
                        <span style={{ ...styles.handle, right: 0 }} onMouseDown={(e) => startDrag(e, clip, 'trim-r')} />
                      </div>
                    );
                  })}
                </div>
              ))
            )}

            {/* Playhead */}
            <div style={{ ...styles.playhead, left: time * pxPerSec }}>
              <div style={styles.playheadKnob} />
            </div>
          </div>
        </div>
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.clipId ? clipMenuItems(menu.clipId) : trackMenuItems(menu.trackId!)}
          onClose={() => setMenu(null)}
        />
      )}

      {ghost && (
        <div
          className="assist-drag-ghost"
          style={{
            position: 'fixed',
            left: ghost.x,
            top: ghost.y,
            zIndex: 9999,
            pointerEvents: 'none',
            transform: ghost.overChat
              ? 'translate(16px, 8px) scale(1.06)'
              : 'translate(14px, 14px) scale(1)',
            transition: 'transform 130ms ease, box-shadow 130ms ease, border-color 130ms ease',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            maxWidth: 220,
            padding: '6px 10px 6px 6px',
            borderRadius: 10,
            background: 'var(--surface)',
            border: `1px solid ${ghost.overChat ? 'var(--purple)' : 'var(--border)'}`,
            boxShadow: ghost.overChat
              ? '0 8px 24px rgba(124,92,252,0.45), 0 0 0 3px rgba(124,92,252,0.25)'
              : '0 6px 18px rgba(0,0,0,0.35)',
          }}
        >
          {ghost.overChat ? (
            <span style={styles.ghostSpark}>✨</span>
          ) : ghost.thumb ? (
            <img src={ghost.thumb} alt="" style={styles.ghostThumb} />
          ) : (
            <span style={{ ...styles.ghostThumb, ...styles.ghostFallback }}>
              {ghost.type === 'AUDIO' ? '♪' : ghost.type === 'TEXT' ? 'T' : '▦'}
            </span>
          )}
          <span style={styles.ghostLabel}>
            {ghost.overChat ? 'Release to focus AI' : ghost.label}
          </span>
        </div>
      )}
    </div>
  );
}

/** Centered rounded waveform bars filling an audio clip. Peaks are sliced to the
 *  clip's trimmed [inPoint, inPoint+duration] window, then down-sampled to a fixed
 *  number of evenly-spaced bars based on the clip's pixel width (no stretch). */
function WaveBars({
  peaks,
  inPoint,
  duration,
  assetDuration,
  widthPx,
}: {
  peaks: number[];
  inPoint: number;
  duration: number;
  assetDuration: number;
  widthPx: number;
}) {
  const total = peaks.length;
  const dur = assetDuration > 0 ? assetDuration : duration;
  const startIdx = Math.max(0, Math.floor((inPoint / dur) * total));
  const endIdx = Math.min(total, Math.ceil(((inPoint + duration) / dur) * total));
  const slice = peaks.slice(startIdx, endIdx);
  if (slice.length === 0) return null;

  const BAR = 2.5; // bar width, px
  const GAP = 2.5; // gap between bars, px
  const STEP = BAR + GAP;
  const inner = Math.max(0, widthPx - 12); // small horizontal inset
  const bars = Math.max(1, Math.floor(inner / STEP));
  // Down-sample the slice into `bars` buckets, taking the max peak in each.
  const H = 40; // svg coordinate height
  const values: number[] = [];
  for (let b = 0; b < bars; b++) {
    const from = Math.floor((b / bars) * slice.length);
    const to = Math.max(from + 1, Math.floor(((b + 1) / bars) * slice.length));
    let m = 0;
    for (let i = from; i < to && i < slice.length; i++) m = Math.max(m, slice[i]);
    values.push(m);
  }
  const svgW = bars * STEP;
  return (
    <svg
      viewBox={`0 0 ${svgW} ${H}`}
      preserveAspectRatio="none"
      style={{ position: 'absolute', left: 6, right: 6, top: 0, bottom: 0, width: 'calc(100% - 12px)', height: '100%', pointerEvents: 'none' }}
    >
      {values.map((p, i) => {
        const h = Math.max(2.5, p * (H - 6));
        return (
          <rect
            key={i}
            x={i * STEP}
            y={(H - h) / 2}
            width={BAR}
            height={h}
            rx={BAR / 2}
            fill="rgba(255,255,255,0.9)"
          />
        );
      })}
    </svg>
  );
}

function clipLabel(clip: Clip): string {
  if (clip.type === 'TEXT') return clip.text?.trim() || 'Text';
  if (clip.type === 'SHAPE') return `${shapeName(clip.shape)} · ${clip.duration.toFixed(1)}s`;
  return `${clip.type} · ${clip.duration.toFixed(1)}s`;
}

function shapeName(shape?: string): string {
  if (shape === 'ellipse') return 'Circle';
  if (shape === 'line') return 'Line';
  return 'Shape';
}

const svgProps = {
  width: 11,
  height: 11,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor' as const,
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function FilmIcon() {
  return (
    <svg {...svgProps}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
    </svg>
  );
}

/** A solid serif "T" glyph for text clips (matches the sidebar Text track icon). */
function TextGlyph() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }}>
      <path d="M4 4h16v3.2h-6.4V20h-3.2V7.2H4z" />
    </svg>
  );
}

function TrackIcon({ type }: { type: TrackType }) {
  const p = { ...svgProps, width: 15, height: 15 };
  if (type === 'AUDIO') {
    return (
      <svg {...p}>
        <path d="M9 18V5l10-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="16" cy="16" r="3" />
      </svg>
    );
  }
  if (type === 'TEXT') {
    return (
      <svg {...p}>
        <path d="M4 7V4h16v3M9 20h6M12 4v16" />
      </svg>
    );
  }
  return (
    <svg {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg {...{ ...svgProps, width: 14, height: 14 }}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg {...{ ...svgProps, width: 14, height: 14 }}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/**
 * Draws multiple video frames across a clip from a horizontal filmstrip sheet.
 *
 * Frame selection uses the standard timeline formula **F = T × FPS**: for each tile
 * we take its time position T (in seconds, within the source: `inPoint + offset`),
 * compute the absolute source frame number F = round(T × FPS), then map it onto the
 * sheet (which holds `count` frames spanning the asset's total frames,
 * Total = assetDuration × FPS). The tile shows the nearest sheet cell and its title
 * reveals the frame number. This reflects trimming (via inPoint) and zoom (via width).
 */
function FilmstripBg({
  url,
  count,
  inPoint,
  duration,
  assetDuration,
  widthPx,
  fps,
}: {
  url: string;
  count: number;
  inPoint: number;
  duration: number;
  assetDuration: number;
  widthPx: number;
  fps: number;
}) {
  const TILE = 72; // target display width per frame, px
  const tiles = Math.max(1, Math.round(widthPx / TILE));
  const dur = assetDuration > 0 ? assetDuration : duration;
  const totalFrames = Math.max(1, Math.round(dur * fps)); // Total Frames = Duration × FPS
  const cells = [];
  for (let i = 0; i < tiles; i++) {
    // T = time of this tile within the source clip; F = T × FPS (absolute frame no.).
    const t = inPoint + ((i + 0.5) / tiles) * duration;
    const frameNo = Math.min(totalFrames - 1, Math.max(0, Math.round(t * fps)));
    // Map the frame number onto the sheet's `count` evenly-spaced cells.
    const cell = count > 1 ? Math.min(count - 1, Math.round((frameNo / (totalFrames - 1 || 1)) * (count - 1))) : 0;
    cells.push(
      <div
        key={i}
        title={`Frame ${frameNo.toLocaleString()} · ${(t).toFixed(2)}s @ ${Math.round(fps)}fps`}
        style={{
          flex: 1,
          height: '100%',
          backgroundImage: `url("${url}")`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${count * 100}% 100%`,
          backgroundPositionX: count > 1 ? `${(cell / (count - 1)) * 100}%` : '0%',
          borderRight: i < tiles - 1 ? '1px solid rgba(0,0,0,0.28)' : 'none',
        }}
      />,
    );
  }
  return <div style={{ position: 'absolute', inset: 0, display: 'flex', overflow: 'hidden', pointerEvents: 'none' }}>{cells}</div>;
}

/** A small horseshoe-magnet glyph for the magnetic-timeline toggle. */
function MagnetIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3v7a6 6 0 0 0 12 0V3" />
      <line x1="6" y1="3" x2="10" y2="3" />
      <line x1="14" y1="3" x2="18" y2="3" />
      <line x1="6" y1="10" x2="10" y2="10" />
      <line x1="14" y1="10" x2="18" y2="10" />
    </svg>
  );
}

const styles: Record<string, React.CSSProperties> = {
  ghostThumb: {
    width: 40,
    height: 26,
    borderRadius: 6,
    objectFit: 'cover',
    flexShrink: 0,
    display: 'block',
  },
  ghostFallback: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--panel-2)',
    color: 'var(--purple)',
    fontSize: 14,
    fontWeight: 700,
  },
  ghostSpark: {
    width: 26,
    height: 26,
    borderRadius: 7,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
    fontSize: 13,
  },
  ghostLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  wrap: {
    height: 248,
    background: 'var(--panel)',
    borderTop: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
  },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '6px 12px',
    borderBottom: '1px solid var(--border)',
    gap: 12,
    flexWrap: 'wrap',
  },
  toolGroup: { display: 'flex', alignItems: 'center', gap: 6 },
  divider: { width: 1, height: 20, background: 'var(--border)', margin: '0 4px' },
  body: { flex: 1, minHeight: 0, display: 'flex' },
  gutter: {
    width: GUTTER,
    flexShrink: 0,
    overflow: 'hidden',
    borderRight: '1px solid var(--border)',
    background: 'var(--panel)',
    zIndex: 2,
  },
  gutterSpacer: { height: RULER_H, borderBottom: '1px solid var(--border)' },
  header: {
    height: TRACK_H,
    borderBottom: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    padding: '0 12px',
  },
  headerIcon: { display: 'flex', color: 'var(--text-muted)' },
  headerLabel: { fontSize: 13, fontWeight: 500, color: 'var(--text)', letterSpacing: 0.1 },
  headerActions: { display: 'flex', gap: 7, color: 'var(--text-dim)' },
  scroll: { flex: 1, overflow: 'auto', position: 'relative' },
  ruler: {
    position: 'relative',
    height: RULER_H,
    borderBottom: '1px solid var(--border)',
    background: 'var(--surface)',
    cursor: 'text',
    userSelect: 'none',
  },
  tick: { position: 'absolute', top: 0, bottom: 0, borderLeft: '1px solid var(--border)' },
  minorTick: {
    position: 'absolute',
    bottom: 0,
    height: 6,
    borderLeft: '1px solid var(--border)',
    opacity: 0.5,
  },
  tickLabel: { position: 'absolute', top: 5, left: 4, fontSize: 10, color: 'var(--text-dim)' },
  track: { position: 'relative', height: TRACK_H, borderBottom: '1px solid var(--border)' },
  clip: {
    position: 'absolute',
    top: 8,
    height: TRACK_H - 16,
    borderRadius: 6,
    color: '#fff',
    padding: '0 10px',
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    cursor: 'grab',
  },
  handle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 8,
    cursor: 'ew-resize',
    background: 'rgba(0,0,0,0.18)',
  },
  durChip: {
    position: 'absolute',
    left: 6,
    top: 6,
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    padding: '2px 6px',
    borderRadius: 5,
    background: 'rgba(0,0,0,0.6)',
    color: '#fff',
    fontSize: 10.5,
    fontWeight: 600,
    lineHeight: 1.3,
    letterSpacing: 0.2,
    maxWidth: 'calc(100% - 12px)',
    pointerEvents: 'none',
  },
  durChipText: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  transBadge: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 16,
    height: 16,
    borderRadius: 4,
    background: 'var(--purple)',
    color: '#fff',
    fontSize: 11,
    fontWeight: 700,
    lineHeight: 1,
    pointerEvents: 'none',
  },
  textLabel: {
    position: 'absolute',
    left: 11,
    right: 10,
    top: 0,
    bottom: 0,
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    fontSize: 12.5,
    fontWeight: 800,
    color: '#100b00',
    overflow: 'hidden',
    pointerEvents: 'none',
  },
  textLabelText: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    letterSpacing: -0.1,
  },
  emptyTracks: { padding: 24, color: 'var(--text-muted)', fontSize: 13 },
  playhead: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    background: 'var(--purple, #7c5cfc)',
    pointerEvents: 'none',
    zIndex: 5,
  },
  playheadKnob: {
    position: 'absolute',
    top: 0,
    left: -5,
    width: 12,
    height: 12,
    borderRadius: 3,
    background: 'var(--purple, #7c5cfc)',
  },
};
