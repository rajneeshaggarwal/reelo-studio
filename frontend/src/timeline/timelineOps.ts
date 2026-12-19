// Pure, immutable operations on the editor Timeline.
// None of these mutate their input — every function returns new objects/arrays.

import type {
  Timeline,
  Track,
  Clip,
  TrackType,
  ClipType,
  MediaAsset,
  ShapeKind,
} from '../types';

/** Which clip types each track type accepts. The TEXT (overlay) track holds
 *  both text and graphics overlays. */
export const TRACK_ACCEPTS: Record<TrackType, ClipType[]> = {
  VIDEO: ['VIDEO', 'IMAGE'],
  AUDIO: ['AUDIO'],
  TEXT: ['TEXT', 'SHAPE'],
};

export function canDrop(trackType: TrackType, clipType: ClipType): boolean {
  return TRACK_ACCEPTS[trackType].includes(clipType);
}

export function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

const MIN_CLIP = 0.2;

export function clipEnd(c: Clip): number {
  return c.start + c.duration;
}

export function findClip(
  tl: Timeline,
  clipId: string,
): { track: Track; clip: Clip } | null {
  for (const track of tl.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function timelineDuration(tl: Timeline): number {
  let max = 0;
  for (const t of tl.tracks) {
    for (const c of t.clips) max = Math.max(max, clipEnd(c));
  }
  return max;
}

export function clipFromAsset(asset: MediaAsset, start: number): Clip {
  const duration = asset.durationSec > 0 ? asset.durationSec : 5;
  // MediaType ('VIDEO'|'AUDIO'|'IMAGE') is a subset of ClipType.
  const type: ClipType = asset.type;
  const base: Clip = {
    id: uid('clip'),
    type,
    assetId: asset.id,
    start: Math.max(0, start),
    duration,
    inPoint: 0,
    volume: 1,
  };
  if (type === 'IMAGE') {
    base.x = 0;
    base.y = 0;
    base.scale = 1;
  }
  return base;
}

export function textClip(start: number): Clip {
  return {
    id: uid('clip'),
    type: 'TEXT',
    assetId: null,
    start: Math.max(0, start),
    duration: 4,
    inPoint: 0,
    volume: 1,
    x: 40,
    y: 900,
    scale: 1,
    text: 'New text',
    fontSize: 48,
    color: '#FFFFFF',
    fontFamily: 'Inter',
  };
}

/** Sensible default size/placement per shape, in project pixels. */
export function shapeClip(start: number, shape: ShapeKind, color: string): Clip {
  const base: Clip = {
    id: uid('clip'),
    type: 'SHAPE',
    assetId: null,
    start: Math.max(0, start),
    duration: 4,
    inPoint: 0,
    volume: 1,
    scale: 1,
    shape,
    color,
    opacity: shape === 'line' ? 1 : 0.85,
    x: 0,
    y: 0,
  };
  if (shape === 'rectangle') {
    return { ...base, x: 660, y: 760, shapeWidth: 600, shapeHeight: 200, cornerRadius: 16 };
  }
  if (shape === 'ellipse') {
    return { ...base, x: 760, y: 340, shapeWidth: 400, shapeHeight: 400, opacity: 0.85 };
  }
  // line — a thin horizontal bar
  return { ...base, x: 460, y: 880, shapeWidth: 1000, shapeHeight: 8 };
}

/** A full-frame color tint overlay (covers the whole project frame). */
export function tintClip(start: number, color: string, width: number, height: number): Clip {
  return {
    id: uid('clip'),
    type: 'SHAPE',
    assetId: null,
    start: Math.max(0, start),
    duration: 4,
    inPoint: 0,
    volume: 1,
    scale: 1,
    shape: 'rectangle',
    color,
    opacity: 0.3,
    cornerRadius: 0,
    x: 0,
    y: 0,
    shapeWidth: width,
    shapeHeight: height,
  };
}

/** Sort a track's clips by start and push any overlap to just after its predecessor. */
export function resolveOverlaps(track: Track): Track {
  const sorted = [...track.clips].sort((a, b) => a.start - b.start);
  const out: Clip[] = [];
  let cursor = 0;
  for (const clip of sorted) {
    const start = Math.max(clip.start, cursor);
    const placed = start === clip.start ? clip : { ...clip, start };
    out.push(placed);
    cursor = start + placed.duration;
  }
  return { ...track, clips: out };
}

function mapTrack(
  tl: Timeline,
  trackId: string,
  fn: (t: Track) => Track,
): Timeline {
  return {
    ...tl,
    tracks: tl.tracks.map((t) => (t.id === trackId ? fn(t) : t)),
  };
}

export function addTrack(
  tl: Timeline,
  type: TrackType,
): { timeline: Timeline; trackId: string } {
  const track: Track = { id: uid('track'), type, clips: [] };
  return { timeline: { ...tl, tracks: [...tl.tracks, track] }, trackId: track.id };
}

export function removeTrack(tl: Timeline, trackId: string): Timeline {
  return { ...tl, tracks: tl.tracks.filter((t) => t.id !== trackId) };
}

export function addClip(tl: Timeline, trackId: string, clip: Clip): Timeline {
  return mapTrack(tl, trackId, (t) =>
    resolveOverlaps({ ...t, clips: [...t.clips, clip] }),
  );
}

export function appendClipToType(
  tl: Timeline,
  type: TrackType,
  clip: Clip,
): { timeline: Timeline; trackId: string } {
  let track = tl.tracks.find((t) => t.type === type);
  let timeline = tl;
  if (!track) {
    const created = addTrack(tl, type);
    timeline = created.timeline;
    track = timeline.tracks.find((t) => t.id === created.trackId)!;
  }
  const end = track.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const placed: Clip = { ...clip, start: end };
  return { timeline: addClip(timeline, track.id, placed), trackId: track.id };
}

export function moveClip(
  tl: Timeline,
  clipId: string,
  toTrackId: string,
  newStart: number,
): Timeline {
  const found = findClip(tl, clipId);
  const target = tl.tracks.find((t) => t.id === toTrackId);
  if (!found || !target) return tl;
  if (!canDrop(target.type, found.clip.type)) return tl;

  const moved: Clip = { ...found.clip, start: Math.max(0, newStart) };
  // Remove from every track, then add to the target with overlap resolution.
  const stripped: Timeline = {
    ...tl,
    tracks: tl.tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== clipId),
    })),
  };
  return addClip(stripped, toTrackId, moved);
}

export function trimClip(
  tl: Timeline,
  clipId: string,
  edge: 'start' | 'end',
  deltaSec: number,
): Timeline {
  const found = findClip(tl, clipId);
  if (!found) return tl;
  const { track, clip } = found;
  const end = clipEnd(clip);

  let next: Clip;
  if (edge === 'end') {
    next = { ...clip, duration: Math.max(MIN_CLIP, clip.duration + deltaSec) };
  } else {
    const newStart = Math.min(Math.max(0, clip.start + deltaSec), end - MIN_CLIP);
    next = {
      ...clip,
      start: newStart,
      duration: end - newStart,
      inPoint: Math.max(0, clip.inPoint + (newStart - clip.start)),
    };
  }
  return mapTrack(tl, track.id, (t) =>
    resolveOverlaps({
      ...t,
      clips: t.clips.map((c) => (c.id === clipId ? next : c)),
    }),
  );
}

export function splitClip(tl: Timeline, clipId: string, atSec: number): Timeline {
  const found = findClip(tl, clipId);
  if (!found) return tl;
  const { track, clip } = found;
  if (atSec <= clip.start + MIN_CLIP || atSec >= clipEnd(clip) - MIN_CLIP) {
    return tl;
  }
  const leftDur = atSec - clip.start;
  const left: Clip = { ...clip, duration: leftDur };
  const right: Clip = {
    ...clip,
    id: uid('clip'),
    start: atSec,
    duration: clipEnd(clip) - atSec,
    inPoint: clip.inPoint + leftDur,
  };
  return mapTrack(tl, track.id, (t) => ({
    ...t,
    clips: t.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])),
  }));
}

export function duplicateClip(
  tl: Timeline,
  clipId: string,
): { timeline: Timeline; clipId: string } {
  const found = findClip(tl, clipId);
  if (!found) return { timeline: tl, clipId };
  const { track, clip } = found;
  const copy: Clip = { ...clip, id: uid('clip'), start: clipEnd(clip) };
  return { timeline: addClip(tl, track.id, copy), clipId: copy.id };
}

/**
 * Toggle picture-in-picture on a clip. PiP clips must live on a second VIDEO
 * track so they can temporally overlap the base track; turning PiP off moves the
 * clip back to the first VIDEO track. `patch` carries the pip geometry to merge.
 */
export function setClipPip(
  tl: Timeline,
  clipId: string,
  on: boolean,
  patch: Partial<Clip>,
): Timeline {
  const found = findClip(tl, clipId);
  if (!found) return tl;
  const updated: Clip = { ...found.clip, ...patch, pip: on };

  // Strip the clip from wherever it is.
  let tracks = tl.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) }));
  const videoTracks = tracks.filter((t) => t.type === 'VIDEO');

  let targetId: string;
  if (on) {
    // Use a VIDEO track other than the first (the base); create one if needed.
    const baseId = videoTracks[0]?.id;
    const pipTrack = videoTracks.find((t) => t.id !== baseId);
    if (pipTrack) {
      targetId = pipTrack.id;
    } else {
      const created = addTrack({ ...tl, tracks }, 'VIDEO');
      tracks = created.timeline.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) }));
      targetId = created.trackId;
    }
  } else if (videoTracks[0]) {
    targetId = videoTracks[0].id;
  } else {
    const created = addTrack({ ...tl, tracks }, 'VIDEO');
    tracks = created.timeline.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) }));
    targetId = created.trackId;
  }

  const next: Timeline = { ...tl, tracks };
  return addClip(next, targetId, updated);
}

/**
 * Apply a property patch to a target group of clips — the frontend side of the
 * AI `setProperty` tool. Targets: allVideo | allAudio | allMedia | all |
 * firstVideo | lastVideo | videoAfterFirst | <clipId>.
 */
export function applyToTarget(
  tl: Timeline,
  target: string,
  patch: Partial<Clip>,
  selectedIds: string[] = [],
): Timeline {
  const videoClips: Clip[] = [];
  for (const t of tl.tracks) {
    if (t.type !== 'VIDEO') continue;
    for (const c of t.clips) if ((c.type === 'VIDEO' || c.type === 'IMAGE') && !c.pip) videoClips.push(c);
  }
  videoClips.sort((a, b) => a.start - b.start);

  const ids = new Set<string>();
  const isVid = (c: Clip) => (c.type === 'VIDEO' || c.type === 'IMAGE');
  switch (target) {
    case 'allVideo':
      videoClips.forEach((c) => ids.add(c.id));
      break;
    case 'allAudio':
      tl.tracks.forEach((t) => t.clips.forEach((c) => { if (c.type === 'AUDIO') ids.add(c.id); }));
      break;
    case 'allMedia':
      tl.tracks.forEach((t) => t.clips.forEach((c) => { if (isVid(c) || c.type === 'AUDIO') ids.add(c.id); }));
      break;
    case 'all':
      tl.tracks.forEach((t) => t.clips.forEach((c) => ids.add(c.id)));
      break;
    case 'firstVideo':
      if (videoClips[0]) ids.add(videoClips[0].id);
      break;
    case 'lastVideo':
      if (videoClips.length) ids.add(videoClips[videoClips.length - 1].id);
      break;
    case 'videoAfterFirst':
      videoClips.slice(1).forEach((c) => ids.add(c.id));
      break;
    case 'selected':
      selectedIds.forEach((id) => ids.add(id));
      break;
    default:
      ids.add(target); // a specific clip id
  }
  if (ids.size === 0) return tl;
  return {
    ...tl,
    tracks: tl.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (ids.has(c.id) ? { ...c, ...patch } : c)),
    })),
  };
}

/** The primary storyline: the first VIDEO track. Magnetic behavior applies here. */
export function baseVideoTrackId(tl: Timeline): string | null {
  return tl.tracks.find((t) => t.type === 'VIDEO')?.id ?? null;
}

export function isBaseVideoTrack(tl: Timeline, trackId: string): boolean {
  return baseVideoTrackId(tl) === trackId;
}

/** Re-pack a single track by id so its clips are sequential from 0 (gap-free). */
export function compactTrackById(tl: Timeline, trackId: string): Timeline {
  return mapTrack(tl, trackId, compactTrack);
}

/** True if the primary storyline (base VIDEO track) has a leading or internal gap. */
export function storylineHasGap(tl: Timeline): boolean {
  const baseId = baseVideoTrackId(tl);
  const track = tl.tracks.find((t) => t.id === baseId);
  if (!track || track.clips.length === 0) return false;
  const sorted = [...track.clips].sort((a, b) => a.start - b.start);
  let cursor = 0;
  for (const c of sorted) {
    if (c.start > cursor + 0.01) return true;
    cursor = Math.max(cursor, clipEnd(c));
  }
  return false;
}

/**
 * Magnetic move: place a clip and keep the primary storyline (base VIDEO track)
 * gap-free. Dropping onto the storyline inserts the clip at the drop position and
 * ripples the rest; moving a clip off the storyline closes the gap it left.
 * Non-storyline tracks (PiP / audio / overlays) keep free placement.
 */
export function magneticMove(
  tl: Timeline,
  clipId: string,
  toTrackId: string,
  newStart: number,
): Timeline {
  const found = findClip(tl, clipId);
  const target = tl.tracks.find((t) => t.id === toTrackId);
  if (!found || !target || !canDrop(target.type, found.clip.type)) return tl;
  const baseId = baseVideoTrackId(tl);
  const moved: Clip = { ...found.clip, start: Math.max(0, newStart) };
  // Strip from every track, then drop into the target.
  let next: Timeline = {
    ...tl,
    tracks: tl.tracks.map((t) =>
      t.id === toTrackId
        ? { ...t, clips: [...t.clips.filter((c) => c.id !== clipId), moved] }
        : { ...t, clips: t.clips.filter((c) => c.id !== clipId) },
    ),
  };
  if (toTrackId === baseId) {
    // Insert-and-reflow: compact sorts by start, so `moved.start` picks the slot.
    next = compactTrackById(next, baseId);
  } else {
    next = mapTrack(next, toTrackId, resolveOverlaps);
    if (baseId && found.track.id === baseId) next = compactTrackById(next, baseId);
  }
  return next;
}

/**
 * Ripple delete: remove the given clips and close the gap on the primary storyline
 * (the base VIDEO track stays gap-free). Other tracks keep their positions.
 */
export function rippleDelete(tl: Timeline, clipIds: Set<string>): Timeline {
  const baseId = baseVideoTrackId(tl);
  const next: Timeline = {
    ...tl,
    tracks: tl.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !clipIds.has(c.id)) })),
  };
  return baseId ? compactTrackById(next, baseId) : next;
}

export function removeClip(tl: Timeline, clipId: string): Timeline {
  return {
    ...tl,
    tracks: tl.tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== clipId),
    })),
  };
}

/** Remove every clip that references a given media asset (e.g. after deleting it). */
export function removeClipsForAsset(tl: Timeline, assetId: string): Timeline {
  return {
    ...tl,
    tracks: tl.tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => c.assetId !== assetId),
    })),
  };
}

/** Re-pack a track's clips sequentially from 0, preserving order (closes gaps). */
function compactTrack(track: Track): Track {
  const sorted = [...track.clips].sort((a, b) => a.start - b.start);
  let cursor = 0;
  const packed = sorted.map((c) => {
    const nc = { ...c, start: cursor };
    cursor += c.duration;
    return nc;
  });
  return { ...track, clips: packed };
}

/**
 * Drop clips whose media asset no longer exists, then close the gaps on any
 * track that lost clips. Clips with no assetId (e.g. TEXT) are always kept.
 * Returns how many clips were removed so callers can persist only when needed.
 */
export function repairAgainstAssets(
  tl: Timeline,
  validAssetIds: Set<string>,
): { timeline: Timeline; removed: number } {
  let removed = 0;
  const tracks = tl.tracks.map((track) => {
    const kept = track.clips.filter(
      (c) => c.assetId == null || validAssetIds.has(c.assetId),
    );
    const lost = track.clips.length - kept.length;
    if (lost === 0) return track;
    removed += lost;
    return compactTrack({ ...track, clips: kept });
  });
  return { timeline: { ...tl, tracks }, removed };
}
