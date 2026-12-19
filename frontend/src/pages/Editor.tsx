import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useProject } from '../hooks/useProject';
import { useAuth } from '../auth/AuthContext';
import { listMedia, generateVoiceover, searchStock, importStock, generateCaptions } from '../api/client';
import Topbar from '../components/Topbar';
import MediaPanel from '../components/MediaPanel';
import ToolRail, { ToolPanel, type ToolKey } from '../components/ToolRail';
import VoiceoverPanel from '../components/VoiceoverPanel';
import Preview from '../components/Preview';
import PropertiesPanel from '../components/PropertiesPanel';
import FiltersPanel from '../components/FiltersPanel';
import GraphicsPanel from '../components/GraphicsPanel';
import TransitionsPanel from '../components/TransitionsPanel';
import RecordPanel from '../components/RecordPanel';
import ContentPanel from '../components/ContentPanel';
import TemplatesPanel from '../components/TemplatesPanel';
import CaptionsPanel from '../components/CaptionsPanel';
import { applyTemplate, TEMPLATES, type TemplateDef } from '../timeline/templates';
import type { CaptionSegment } from '../api/client';
import Timeline from '../components/Timeline';
import ExportDialog from '../components/ExportDialog';
import AIChatPanel, { type ChatRef } from '../components/AIChatPanel';
import SettingsModal from '../components/SettingsModal';
import {
  appendClipToType,
  addClip,
  addTrack,
  clipFromAsset,
  textClip,
  shapeClip,
  tintClip,
  setClipPip,
  applyToTarget,
  duplicateClip,
  uid,
  removeClip,
  removeTrack,
  splitClip,
  removeClipsForAsset,
  repairAgainstAssets,
  canDrop,
  timelineDuration,
  rippleDelete,
  compactTrackById,
  isBaseVideoTrack,
  baseVideoTrackId,
  storylineHasGap,
} from '../timeline/timelineOps';
import type {
  MediaAsset,
  Clip,
  Timeline as TimelineModel,
  TrackType,
  ShapeKind,
  AssistAction,
} from '../types';

const TRACK_FOR_ASSET: Record<MediaAsset['type'], TrackType> = {
  VIDEO: 'VIDEO',
  IMAGE: 'VIDEO',
  AUDIO: 'AUDIO',
};

function emptyTimeline(): TimelineModel {
  return { version: 1, tracks: [] };
}

function allClipIds(tl: TimelineModel): string[] {
  return tl.tracks.flatMap((t) => t.clips.map((c) => c.id));
}

export default function Editor() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const readOnly = user?.role === 'VIEWER';
  const { project, loading, error, saveState, updateTimeline, renameProject, resizeProject, flush } =
    useProject(projectId);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [time, setTime] = useState(0);
  const [activeTool, setActiveTool] = useState<ToolKey>('media');
  const [isPlaying, setIsPlaying] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [magnetic, setMagnetic] = useState(() => localStorage.getItem('reelo.magnetic') !== 'off');
  const [showAssistant, setShowAssistant] = useState(false);
  const [assistRef, setAssistRef] = useState<ChatRef | null>(null);
  const [assistDropActive, setAssistDropActive] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [assetById, setAssetById] = useState<Record<string, MediaAsset>>({});
  const [mediaReady, setMediaReady] = useState(false);
  const [past, setPast] = useState<TimelineModel[]>([]);
  const [future, setFuture] = useState<TimelineModel[]>([]);
  const repairedRef = useRef<string | null>(null);
  const lastCommitRef = useRef(0);

  const timeline = project?.timeline ?? emptyTimeline();
  const duration = useMemo(() => timelineDuration(timeline), [timeline]);

  // Load the project's media so existing timeline clips resolve to a preview.
  useEffect(() => {
    if (!projectId) return;
    const ctrl = new AbortController();
    listMedia(projectId, ctrl.signal)
      .then((assets) => {
        const map: Record<string, MediaAsset> = {};
        for (const a of assets) map[a.id] = a;
        setAssetById((cur) => ({ ...map, ...cur }));
        setMediaReady(true);
      })
      .catch(() => {
        /* media panel surfaces its own load errors */
      });
    return () => ctrl.abort();
  }, [projectId]);

  // Self-heal: once media is known, drop clips whose source asset was deleted
  // and pack the surviving clips to the front so the video is visible. Runs once.
  useEffect(() => {
    if (!project || !mediaReady) return;
    if (repairedRef.current === project.id) return;
    repairedRef.current = project.id;
    const valid = new Set(Object.keys(assetById));
    const { timeline: fixed, removed } = repairAgainstAssets(project.timeline, valid);
    if (removed > 0) {
      updateTimeline(fixed);
      setTime(0);
    }
  }, [project, mediaReady, assetById, updateTimeline]);

  // Magnetic invariant: while magnetic mode is on, the primary video storyline must
  // stay gap-free. If a gap exists (e.g. a legacy project, or magnetic was just
  // enabled), close it. Compaction is idempotent, so this settles in one pass.
  useEffect(() => {
    if (!magnetic || !storylineHasGap(timeline)) return;
    const baseId = baseVideoTrackId(timeline);
    if (baseId) updateTimeline(compactTrackById(timeline, baseId));
  }, [magnetic, timeline, updateTimeline]);

  // The single clip to edit in the Properties panel (only when exactly one is selected).
  const selectedClip: Clip | null = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    for (const t of timeline.tracks) {
      const c = t.clips.find((x) => x.id === selectedIds[0]);
      if (c) return c;
    }
    return null;
  }, [selectedIds, timeline]);

  // A transition blends a clip with the one before it, so the first clip on a
  // track can't have one. Computed for the Transitions panel.
  const selectedIsFirstClip = useMemo(() => {
    if (!selectedClip) return false;
    for (const t of timeline.tracks) {
      if (!t.clips.some((c) => c.id === selectedClip.id)) continue;
      const ordered = [...t.clips].sort((a, b) => a.start - b.start);
      return ordered[0]?.id === selectedClip.id;
    }
    return false;
  }, [selectedClip, timeline]);

  // Playback clock: while playing, advance the playhead and stop at the end.
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setTime((t) => {
        const next = t + dt;
        if (next >= duration) {
          setIsPlaying(false);
          return duration;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, duration]);

  function togglePlay() {
    if (duration <= 0) return;
    if (!isPlaying && time >= duration) setTime(0);
    setIsPlaying((p) => !p);
  }

  /** Commit a timeline edit, recording history. Rapid edits (a drag) coalesce
   *  into a single undo step. */
  function commit(next: TimelineModel) {
    const now = performance.now();
    const coalesce = now - lastCommitRef.current < 450;
    lastCommitRef.current = now;
    if (!coalesce) setPast((p) => [...p, timeline].slice(-60));
    setFuture([]);
    updateTimeline(next);
  }

  function undo() {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [timeline, ...f].slice(0, 60));
    setSelectedIds([]);
    lastCommitRef.current = 0;
    updateTimeline(prev);
  }

  function redo() {
    if (future.length === 0) return;
    const nxt = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, timeline].slice(-60));
    setSelectedIds([]);
    lastCommitRef.current = 0;
    updateTimeline(nxt);
  }

  /** Drop a media asset at a position — onto a track, or a new one. */
  function handleDropAsset(asset: MediaAsset, trackId: string | null, start: number) {
    setAssetById((m) => ({ ...m, [asset.id]: asset }));
    const clip = clipFromAsset(asset, start);
    const targetTrack = trackId ? timeline.tracks.find((t) => t.id === trackId) : null;

    if (targetTrack && canDrop(targetTrack.type, clip.type)) {
      const added = addClip(timeline, targetTrack.id, clip);
      // Magnetic: dropping onto the storyline inserts at the drop point and ripples.
      commit(magnetic && isBaseVideoTrack(timeline, targetTrack.id)
        ? compactTrackById(added, targetTrack.id)
        : added);
    } else {
      const { timeline: withTrack, trackId: newId } = addTrack(
        timeline,
        TRACK_FOR_ASSET[asset.type],
      );
      commit(addClip(withTrack, newId, clip));
    }
    setSelectedIds([clip.id]);
  }

  function handleAddText() {
    const clip = textClip(0);
    const { timeline: next } = appendClipToType(timeline, 'TEXT', clip);
    commit(next);
    setSelectedIds([clip.id]);
  }

  function handleAddTrack(type: TrackType) {
    commit(addTrack(timeline, type).timeline);
  }

  function toggleMagnetic() {
    const next = !magnetic;
    localStorage.setItem('reelo.magnetic', next ? 'on' : 'off');
    setMagnetic(next);
    // Turning it on immediately closes any existing gaps on the storyline, so the
    // effect is visible right away (not just on the next edit).
    if (next) {
      const baseId = baseVideoTrackId(timeline);
      if (baseId) commit(compactTrackById(timeline, baseId));
    }
  }

  function handleTogglePip(on: boolean) {
    if (selectedIds.length !== 1 || !project) return;
    const w = project.width;
    const h = project.height;
    const patch = on
      ? { pip: true, pipWidth: Math.round(w * 0.3), x: Math.round(w * 0.66), y: Math.round(h * 0.63) }
      : { pip: false };
    commit(setClipPip(timeline, selectedIds[0], on, patch));
  }

  function handleAddCaptions(segments: CaptionSegment[]) {
    if (!project || segments.length === 0) return;
    const w = project.width;
    const h = project.height;
    const clips: Clip[] = segments.map((s) => ({
      id: uid('clip'),
      type: 'TEXT',
      assetId: null,
      start: s.start,
      duration: Math.max(0.4, s.end - s.start),
      inPoint: 0,
      volume: 1,
      text: s.text,
      fontSize: Math.round(h * 0.045),
      color: '#FFFFFF',
      fontFamily: 'Inter',
      x: Math.round(w * 0.1),
      y: Math.round(h * 0.82),
    }));
    const track = { id: uid('track'), type: 'TEXT' as const, clips };
    commit({ ...timeline, tracks: [...timeline.tracks, track] });
    setSelectedIds([]);
  }

  function handleApplyTemplate(tpl: TemplateDef) {
    if (!project) return;
    const hasClips = timeline.tracks.some((t) => t.clips.length > 0);
    if (hasClips && !window.confirm(`Replace the current timeline with the "${tpl.name}" template?`)) {
      return;
    }
    commit(applyTemplate(tpl, { project, timeline }));
    setSelectedIds([]);
    setTime(0);
  }

  function handleAddShape(shape: ShapeKind, color: string) {
    const clip = shapeClip(0, shape, color);
    const { timeline: next } = appendClipToType(timeline, 'TEXT', clip);
    commit(next);
    setSelectedIds([clip.id]);
    setActiveTool('graphics');
  }

  function handleAddTint(color: string) {
    const w = project?.width ?? 1920;
    const h = project?.height ?? 1080;
    const clip = tintClip(0, color, w, h);
    const { timeline: next } = appendClipToType(timeline, 'TEXT', clip);
    commit(next);
    setSelectedIds([clip.id]);
  }

  /** Add a generated/imported asset (e.g. a TTS voiceover) to its matching track. */
  function addAssetToTimeline(asset: MediaAsset, atStart = false) {
    setAssetById((m) => ({ ...m, [asset.id]: asset }));
    const clip = clipFromAsset(asset, 0);
    const trackType = TRACK_FOR_ASSET[asset.type];
    let next: TimelineModel;
    if (atStart) {
      // Place at the very start of the track, shifting existing clips right.
      const track = timeline.tracks.find((t) => t.type === trackType);
      if (track) {
        const shifted = { ...track, clips: track.clips.map((c) => ({ ...c, start: c.start + clip.duration })) };
        const withShift = { ...timeline, tracks: timeline.tracks.map((t) => (t.id === track.id ? shifted : t)) };
        next = addClip(withShift, track.id, { ...clip, start: 0 });
      } else {
        next = appendClipToType(timeline, trackType, clip).timeline;
      }
    } else {
      next = appendClipToType(timeline, trackType, clip).timeline;
    }
    commit(next);
    setSelectedIds([clip.id]);
  }

  /** First audio-bearing asset id on the timeline (for auto-captions). */
  function findAudioAsset(): string | null {
    for (const t of timeline.tracks) {
      if (t.type !== 'AUDIO') continue;
      for (const c of t.clips) if (c.assetId) return c.assetId;
    }
    for (const t of timeline.tracks) {
      if (t.type !== 'VIDEO') continue;
      for (const c of t.clips) if (c.type === 'VIDEO' && c.assetId) return c.assetId;
    }
    return null;
  }

  /** Apply an AI edit plan as a single undoable step. `notify` lets async actions
   *  (stock/captions/voiceover) post follow-up messages back into the chat. */
  function applyAssistActions(actions: AssistAction[], notify?: (text: string) => void): number {
    if (!project) return 0;
    const say = notify ?? (() => {});
    let next = timeline;
    let applied = 0;
    const setVol = (tl: TimelineModel, pred: (c: Clip, t: { id: string }) => boolean, vol: number) => ({
      ...tl,
      tracks: tl.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => (pred(c, t) ? { ...c, volume: vol } : c)),
      })),
    });
    for (const a of actions) {
      const before = next;
      switch (a.type) {
        case 'deleteClip':
          if (a.clipId) next = magnetic ? rippleDelete(next, new Set([a.clipId])) : removeClip(next, a.clipId);
          break;
        case 'removeTrack':
          if (a.trackId) next = removeTrack(next, a.trackId);
          break;
        case 'splitClip':
          if (a.clipId && a.atSec != null) next = splitClip(next, a.clipId, a.atSec);
          break;
        case 'setClipVolume':
          if (a.clipId && a.volume != null) next = setVol(next, (c) => c.id === a.clipId, a.volume);
          break;
        case 'setTrackVolume':
          if (a.trackId && a.volume != null) next = setVol(next, (_c, t) => t.id === a.trackId, a.volume);
          break;
        case 'addText': {
          // A prominent, centred title (not the tiny default caption).
          const w = project.width;
          const h = project.height;
          const clip = textClip(a.start ?? 0);
          if (a.text) clip.text = a.text;
          clip.duration = a.duration ?? 4;
          clip.fontSize = Math.round(h * 0.09);
          clip.x = Math.round(w * 0.12);
          clip.y = Math.round(h * 0.42);
          clip.color = '#FFFFFF';
          next = appendClipToType(next, 'TEXT', clip).timeline;
          break;
        }
        case 'setProperty': {
          if (a.property) {
            const value = a.numberValue ?? a.stringValue ?? a.boolValue;
            const patch: Partial<Clip> = { [a.property]: value } as Partial<Clip>;
            // A transition needs a duration too; default it when enabling one.
            if (a.property === 'transitionType' && a.stringValue) patch.transitionDuration = 0.5;
            next = applyToTarget(next, a.target ?? 'allVideo', patch, selectedIds);
          }
          break;
        }
        case 'duplicateClip':
          if (a.clipId) next = duplicateClip(next, a.clipId).timeline;
          break;
        case 'addShape': {
          const shape = a.stringValue ?? 'rectangle';
          const color = a.text || '#7c5cfc';
          const clip =
            shape === 'tint'
              ? tintClip(0, color, project.width, project.height)
              : shapeClip(0, shape as 'rectangle' | 'ellipse' | 'line', color);
          next = appendClipToType(next, 'TEXT', clip).timeline;
          break;
        }
        case 'applyTemplate': {
          const tpl = TEMPLATES.find((t) => t.id === a.stringValue) ?? TEMPLATES[0];
          next = applyTemplate(tpl, { project, timeline: next });
          break;
        }
        case 'setAspectRatio': {
          const map: Record<string, [number, number]> = {
            '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080],
            '4:5': [1080, 1350], '21:9': [1920, 824],
          };
          const dims = map[a.stringValue ?? '16:9'] ?? map['16:9'];
          void resizeProject(dims[0], dims[1]);
          applied++;
          continue;
        }
        case 'addStockMedia': {
          const kind = (a.stringValue as 'video' | 'image' | 'audio') ?? 'video';
          const atStart = a.target === 'first';
          const q = a.text ?? 'nature';
          void searchStock(q, kind)
            .then((res) => {
              if (!res.available) {
                say(res.message ?? `Connect a stock provider in Settings to search ${kind}.`);
                return;
              }
              const item = res.items?.[0];
              if (!item) {
                say(`No stock ${kind} found for “${q}”. Try a different search.`);
                return;
              }
              return importStock(project.id, { id: item.id, type: item.type, downloadUrl: item.downloadUrl })
                .then((asset) => {
                  addAssetToTimeline(asset, atStart);
                  say(`Added “${asset.originalName}” to the timeline.`);
                });
            })
            .catch(() => say(`Couldn't add the stock ${kind}.`));
          applied++;
          continue;
        }
        case 'generateCaptions': {
          const audio = findAudioAsset();
          if (!audio) {
            say('Add a clip with audio first, then ask me to caption it.');
            continue;
          }
          void generateCaptions(project.id, audio)
            .then((r) => {
              if (!r.available) say(r.message ?? 'Captions need a speech-to-text engine — set it up in Settings.');
              else if (!r.segments.length) say('No speech was detected to caption.');
              else { handleAddCaptions(r.segments); say(`Added ${r.segments.length} caption${r.segments.length === 1 ? '' : 's'}.`); }
            })
            .catch(() => say('Captioning failed.'));
          applied++;
          continue;
        }
        case 'addVoiceover':
          // TTS generation is async — fire it and add the audio clip when ready.
          if (a.text) {
            void generateVoiceover(project.id, a.text)
              .then((asset) => { addAssetToTimeline(asset); say('Voiceover added to the audio track.'); })
              .catch(() => say("Couldn't generate the voiceover."));
            applied++;
          }
          continue;
        default:
          break;
      }
      if (next !== before) applied++;
    }
    if (applied > 0) commit(next);
    return applied;
  }

  /** When media is deleted, drop the clips that depended on it. */
  function handleAssetDeleted(assetId: string) {
    setAssetById((m) => {
      const next = { ...m };
      delete next[assetId];
      return next;
    });
    const next = removeClipsForAsset(timeline, assetId);
    commit(next);
    const remaining = new Set(allClipIds(next));
    setSelectedIds((ids) => ids.filter((id) => remaining.has(id)));
  }

  /** Select a clip; additive (Cmd/Ctrl-click) toggles it within the set. */
  function handleSelectClip(clipId: string, additive = false) {
    setSelectedIds((prev) => {
      if (additive) {
        return prev.includes(clipId)
          ? prev.filter((i) => i !== clipId)
          : [...prev, clipId];
      }
      return [clipId];
    });
  }

  function handleSelectAll() {
    setSelectedIds(allClipIds(timeline));
  }

  /** Point the AI chat at a specific clip (dragged from the timeline). */
  function referenceClipInChat(clipId: string) {
    let clip: Clip | undefined;
    for (const t of timeline.tracks) {
      const c = t.clips.find((x) => x.id === clipId);
      if (c) {
        clip = c;
        break;
      }
    }
    if (!clip) return;
    const asset = clip.assetId ? assetById[clip.assetId] : undefined;
    const label =
      asset?.originalName ??
      (clip.type === 'TEXT' && clip.text ? `“${clip.text.slice(0, 24)}”` : `${clip.type} clip`);
    setShowAssistant(true);
    setSelectedIds([clipId]);
    setAssistRef({
      clipId,
      label,
      type: clip.type,
      thumbnailUrl: clip.type !== 'AUDIO' ? asset?.thumbnailUrl : undefined,
    });
  }

  function handleClearSelection() {
    setSelectedIds([]);
  }

  function handleClipChange(patch: Partial<Clip>) {
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0];
    const tracks = timeline.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
    commit({ ...timeline, tracks });
  }

  /** Delete every selected clip (also the single-clip Delete in Properties). */
  function handleDeleteSelected() {
    if (selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    if (magnetic) {
      commit(rippleDelete(timeline, ids));
    } else {
      const tracks = timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.filter((c) => !ids.has(c.id)),
      }));
      commit({ ...timeline, tracks });
    }
    setSelectedIds([]);
  }

  // Keyboard: Cmd/Ctrl+A select all · Delete/Backspace remove · Space play · Esc clear.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        redo();
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        handleSelectAll();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length) {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === 'Escape') {
        handleClearSelection();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, timeline, isPlaying, time, duration, past, future]);

  if (!projectId) {
    return <CenteredMessage title="No project" body="Missing project id." />;
  }
  if (loading) {
    return <CenteredMessage title="Loading editor…" />;
  }
  if (error || !project) {
    return (
      <CenteredMessage
        title="Couldn't load project"
        body={error ?? 'Project not found.'}
      />
    );
  }

  return (
    <div style={styles.shell}>
      <Topbar
        project={project}
        saveState={saveState}
        onRename={renameProject}
        onResize={resizeProject}
        assistantActive={showAssistant}
        onToggleAssistant={() => setShowAssistant((v) => !v)}
        onOpenSettings={isAdmin ? () => setShowSettings(true) : undefined}
        onExport={() => {
          void flush();
          setShowExport(true);
        }}
      />

      {readOnly && (
        <div style={styles.readOnlyBanner} role="status">
          Read-only access — you are signed in as a Viewer. Editing, uploading and exporting are disabled by the server.
        </div>
      )}

      <div style={styles.middle}>
        <ToolRail active={activeTool} onSelect={setActiveTool} />
        {activeTool === 'media' ? (
          <MediaPanel projectId={project.id} onAssetDeleted={handleAssetDeleted} />
        ) : activeTool === 'audio' ? (
          <VoiceoverPanel projectId={project.id} onGenerated={addAssetToTimeline} />
        ) : activeTool === 'record' ? (
          <RecordPanel projectId={project.id} onRecorded={addAssetToTimeline} />
        ) : activeTool === 'content' ? (
          <ContentPanel projectId={project.id} onImported={addAssetToTimeline} />
        ) : activeTool === 'templates' ? (
          <TemplatesPanel onApply={handleApplyTemplate} />
        ) : activeTool === 'captions' ? (
          <CaptionsPanel projectId={project.id} onCaptions={handleAddCaptions} />
        ) : activeTool === 'filters' ? (
          <FiltersPanel
            clip={selectedClip}
            selectedCount={selectedIds.length}
            onChange={handleClipChange}
          />
        ) : activeTool === 'graphics' ? (
          <GraphicsPanel onAddShape={handleAddShape} onAddTint={handleAddTint} />
        ) : activeTool === 'transitions' ? (
          <TransitionsPanel
            clip={selectedClip}
            selectedCount={selectedIds.length}
            isFirstClip={selectedIsFirstClip}
            onChange={handleClipChange}
          />
        ) : (
          <ToolPanel
            tool={activeTool}
            onAddText={handleAddText}
            onAddTrack={handleAddTrack}
          />
        )}

        <div style={styles.center}>
          <Preview
            project={project}
            timeline={timeline}
            assetById={assetById}
            time={time}
            duration={duration}
            isPlaying={isPlaying}
            onSeek={setTime}
            onTogglePlay={togglePlay}
          />
        </div>

        <PropertiesPanel
          clip={selectedClip}
          selectedCount={selectedIds.length}
          onChange={handleClipChange}
          onDelete={handleDeleteSelected}
          onTogglePip={handleTogglePip}
        />

        {showAssistant && (
          <AIChatPanel
            projectId={project.id}
            time={time}
            timeline={timeline}
            selectedIds={selectedIds}
            reference={assistRef}
            onReferenceChange={setAssistRef}
            dropActive={assistDropActive}
            onSelectClip={handleSelectClip}
            onApply={applyAssistActions}
            onUndo={undo}
            onClose={() => setShowAssistant(false)}
          />
        )}
      </div>

      <Timeline
        timeline={timeline}
        fps={project.fps}
        assetById={assetById}
        selectedIds={selectedIds}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={undo}
        onRedo={redo}
        time={time}
        onSeek={setTime}
        onSelectClip={handleSelectClip}
        onSelectAll={handleSelectAll}
        onDeleteSelected={handleDeleteSelected}
        onChange={commit}
        onDropAsset={handleDropAsset}
        onAddTrack={handleAddTrack}
        onAddText={handleAddText}
        magnetic={magnetic}
        onToggleMagnetic={toggleMagnetic}
        onReferenceClip={showAssistant ? referenceClipInChat : undefined}
        onChatDropHover={setAssistDropActive}
      />

      {showExport && (
        <ExportDialog projectId={project.id} onClose={() => setShowExport(false)} />
      )}

      {showSettings && isAdmin && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}

function CenteredMessage({ title, body }: { title: string; body?: string }) {
  return (
    <div style={styles.centered}>
      <div style={{ textAlign: 'center' }}>
        <h2 style={{ fontSize: 20, marginBottom: 8 }}>{title}</h2>
        {body && (
          <p className="muted" style={{ marginBottom: 16 }}>
            {body}
          </p>
        )}
        <Link to="/" className="btn btn-ghost">
          Back to projects
        </Link>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--rail)',
    overflow: 'hidden',
  },
  middle: { flex: 1, minHeight: 0, display: 'flex' },
  readOnlyBanner: {
    padding: '7px 14px', fontSize: 12.5, textAlign: 'center',
    color: '#ffe0a8', background: 'rgba(255,184,107,0.1)',
    borderBottom: '1px solid rgba(255,184,107,0.25)',
  },
  center: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
  centered: {
    height: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--rail)',
  },
};
