// Pure resolvers that map a timeline + playhead time to what should be on screen.
// `sourceTime` is the position inside the source media (respecting trim/inPoint).

import type { Timeline, Clip, MediaAsset } from '../types';

export interface ActiveMedia {
  clip: Clip;
  asset: MediaAsset;
  /** time within the source file = inPoint + (t - clip.start) */
  sourceTime: number;
}

function covers(c: Clip, t: number): boolean {
  return t >= c.start && t < c.start + c.duration;
}

/** Topmost VIDEO/IMAGE clip under the playhead that resolves to an asset. */
export function activeVideoAt(
  tl: Timeline,
  assetById: Record<string, MediaAsset>,
  t: number,
): ActiveMedia | null {
  for (const track of tl.tracks) {
    if (track.type !== 'VIDEO') continue;
    for (const c of track.clips) {
      if ((c.type === 'VIDEO' || c.type === 'IMAGE') && !c.pip && covers(c, t)) {
        const asset = c.assetId ? assetById[c.assetId] : undefined;
        if (asset) return { clip: c, asset, sourceTime: c.inPoint + (t - c.start) * (c.speed ?? 1) };
      }
    }
  }
  return null;
}

/** All picture-in-picture VIDEO/IMAGE clips active at the playhead (composited
 *  over the base video). Drawn back-to-front in timeline order. */
export function activePipAt(
  tl: Timeline,
  assetById: Record<string, MediaAsset>,
  t: number,
): ActiveMedia[] {
  const out: ActiveMedia[] = [];
  for (const track of tl.tracks) {
    if (track.type !== 'VIDEO') continue;
    for (const c of track.clips) {
      if ((c.type === 'VIDEO' || c.type === 'IMAGE') && c.pip && covers(c, t)) {
        const asset = c.assetId ? assetById[c.assetId] : undefined;
        if (asset) out.push({ clip: c, asset, sourceTime: c.inPoint + (t - c.start) * (c.speed ?? 1) });
      }
    }
  }
  return out;
}

/** All TEXT clips visible at the playhead. */
export function activeTextsAt(tl: Timeline, t: number): Clip[] {
  const out: Clip[] = [];
  for (const track of tl.tracks) {
    if (track.type !== 'TEXT') continue;
    for (const c of track.clips) {
      if (c.type === 'TEXT' && covers(c, t)) out.push(c);
    }
  }
  return out;
}

/** All SHAPE (graphics) clips visible at the playhead. */
export function activeShapesAt(tl: Timeline, t: number): Clip[] {
  const out: Clip[] = [];
  for (const track of tl.tracks) {
    if (track.type !== 'TEXT') continue;
    for (const c of track.clips) {
      if (c.type === 'SHAPE' && covers(c, t)) out.push(c);
    }
  }
  return out;
}

/** All AUDIO clips playing at the playhead. */
export function activeAudioAt(
  tl: Timeline,
  assetById: Record<string, MediaAsset>,
  t: number,
): ActiveMedia[] {
  const out: ActiveMedia[] = [];
  for (const track of tl.tracks) {
    if (track.type !== 'AUDIO') continue;
    for (const c of track.clips) {
      if (c.type === 'AUDIO' && covers(c, t)) {
        const asset = c.assetId ? assetById[c.assetId] : undefined;
        if (asset) out.push({ clip: c, asset, sourceTime: c.inPoint + (t - c.start) * (c.speed ?? 1) });
      }
    }
  }
  return out;
}

export function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, '0')}`;
}
