// Ready-made, beat-synced templates. A template is a pure function that builds a
// new Timeline by composing clip kinds that already render in both the preview
// and the export (VIDEO + xfade transitions, full-frame SHAPE backgrounds,
// centered TEXT titles). "Beat-synced" means every cut/card lands on a beat
// grid derived from the template's BPM, so swapping in a matching-tempo music
// track lines the edits up to the beat.

import type { Clip, Timeline, Track, Project } from '../types';
import { uid } from './timelineOps';

export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  bpm: number;
  beatsPerCard: number;
  /** Prefer re-timing the project's existing video clips onto the beat grid. */
  usesMedia: boolean;
  /** xfade transition between media segments (media templates only). */
  transition?: string;
  /** Title-card texts (title templates) or the single opening title (media). */
  titles: string[];
  /** Card background palette (title templates). */
  palette: string[];
  /** Title text color. */
  textColor: string;
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'intro-bold',
    name: 'Bold Intro',
    description: 'Punchy 3-card title intro on solid colors.',
    bpm: 120,
    beatsPerCard: 4,
    usesMedia: false,
    titles: ['YOUR BRAND', 'Make it pop', '@yourhandle'],
    palette: ['#7c5cfc', '#e255a0', '#11161f'],
    textColor: '#FFFFFF',
  },
  {
    id: 'promo-fast',
    name: 'Fast Promo',
    description: 'Rapid-fire color flashes at 140 BPM.',
    bpm: 140,
    beatsPerCard: 2,
    usesMedia: false,
    titles: ['NEW', 'DROP', 'SHOP NOW', 'link in bio'],
    palette: ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6'],
    textColor: '#FFFFFF',
  },
  {
    id: 'quote-cards',
    name: 'Quote Cards',
    description: 'Slow, elegant quote sequence.',
    bpm: 90,
    beatsPerCard: 8,
    usesMedia: false,
    titles: ['“Stay hungry.”', '“Stay foolish.”', '— Steve Jobs'],
    palette: ['#0f172a', '#1e293b', '#0f172a'],
    textColor: '#e2e8f0',
  },
  {
    id: 'montage-beat',
    name: 'Beat Montage',
    description: 'Cuts your clips every 4 beats with crossfades.',
    bpm: 128,
    beatsPerCard: 4,
    usesMedia: true,
    transition: 'fade',
    titles: ['MY MONTAGE'],
    palette: ['#7c5cfc'],
    textColor: '#FFFFFF',
  },
  {
    id: 'slideshow',
    name: 'Smooth Slideshow',
    description: 'Longer clips with gentle dissolves.',
    bpm: 100,
    beatsPerCard: 8,
    usesMedia: true,
    transition: 'dissolve',
    titles: ['Memories'],
    palette: ['#e255a0'],
    textColor: '#FFFFFF',
  },
  {
    id: 'vlog-opener',
    name: 'Vlog Opener',
    description: 'Opening title slide over your first clips.',
    bpm: 110,
    beatsPerCard: 6,
    usesMedia: true,
    transition: 'slideleft',
    titles: ['NEW VIDEO'],
    palette: ['#3b82f6'],
    textColor: '#FFFFFF',
  },
];

interface ApplyCtx {
  project: Pick<Project, 'width' | 'height'>;
  timeline: Timeline;
}

function videoClipsOf(tl: Timeline): Clip[] {
  const out: Clip[] = [];
  for (const t of tl.tracks) {
    if (t.type !== 'VIDEO') continue;
    for (const c of t.clips) if (c.type === 'VIDEO' || c.type === 'IMAGE') out.push(c);
  }
  return out.sort((a, b) => a.start - b.start);
}

function audioTracksOf(tl: Timeline): Track[] {
  // Preserve any existing audio (e.g. a music bed) untouched.
  return tl.tracks.filter((t) => t.type === 'AUDIO');
}

function titleClip(text: string, start: number, duration: number, tpl: TemplateDef, p: ApplyCtx['project']): Clip {
  return {
    id: uid('clip'),
    type: 'TEXT',
    assetId: null,
    start,
    duration,
    inPoint: 0,
    volume: 1,
    text,
    fontSize: Math.round(p.height * 0.08),
    color: tpl.textColor,
    fontFamily: 'Inter',
    x: Math.round(p.width * 0.09),
    y: Math.round(p.height * 0.44),
  };
}

function bgClip(color: string, start: number, duration: number, p: ApplyCtx['project']): Clip {
  return {
    id: uid('clip'),
    type: 'SHAPE',
    assetId: null,
    start,
    duration,
    inPoint: 0,
    volume: 1,
    shape: 'rectangle',
    color,
    opacity: 1,
    cornerRadius: 0,
    x: 0,
    y: 0,
    shapeWidth: p.width,
    shapeHeight: p.height,
  };
}

/** Build a brand-new Timeline from a template. */
export function applyTemplate(tpl: TemplateDef, ctx: ApplyCtx): Timeline {
  const { project } = ctx;
  const beat = 60 / tpl.bpm;
  const cardDur = +(beat * tpl.beatsPerCard).toFixed(3);
  const sources = videoClipsOf(ctx.timeline);
  const tracks: Track[] = [];

  if (tpl.usesMedia && sources.length > 0) {
    // Re-time existing clips onto the beat grid with transitions between them.
    const transDur = +(beat * 0.5).toFixed(3);
    const videoClips: Clip[] = sources.map((c, i) => ({
      ...c,
      id: uid('clip'),
      start: +(i * cardDur).toFixed(3),
      duration: cardDur,
      transitionType: i > 0 ? tpl.transition : undefined,
      transitionDuration: i > 0 ? transDur : 0,
    }));
    tracks.push({ id: uid('track'), type: 'VIDEO', clips: videoClips });
    // Opening title over the first segment.
    tracks.push({
      id: uid('track'),
      type: 'TEXT',
      clips: [titleClip(tpl.titles[0], 0, cardDur, tpl, project)],
    });
  } else {
    // Title-card sequence: solid-color backgrounds + centered titles, one card
    // per `cardDur`, on two overlay tracks so bg and title show simultaneously.
    const titles = tpl.usesMedia ? [tpl.titles[0], 'Add clips, then re-apply'] : tpl.titles;
    const backgrounds: Clip[] = [];
    const titleClips: Clip[] = [];
    titles.forEach((text, i) => {
      const start = +(i * cardDur).toFixed(3);
      backgrounds.push(bgClip(tpl.palette[i % tpl.palette.length], start, cardDur, project));
      titleClips.push(titleClip(text, start, cardDur, tpl, project));
    });
    tracks.push({ id: uid('track'), type: 'VIDEO', clips: [] });
    tracks.push({ id: uid('track'), type: 'TEXT', clips: backgrounds });
    tracks.push({ id: uid('track'), type: 'TEXT', clips: titleClips });
  }

  // Keep existing audio (music bed) so a matching-BPM track stays beat-aligned.
  tracks.push(...audioTracksOf(ctx.timeline));

  return { version: ctx.timeline.version ?? 1, tracks };
}
