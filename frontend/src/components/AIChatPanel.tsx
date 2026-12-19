import { useEffect, useRef, useState } from 'react';
import { assist, resolveFileUrl } from '../api/client';
import type { AssistAction, Clip, MediaAsset, Timeline } from '../types';

interface AIChatPanelProps {
  projectId: string;
  time: number;
  timeline: Timeline;
  selectedIds: string[];
  /** The clip the AI is focused on (dragged in from Media panel or timeline). Controlled by Editor. */
  reference: ChatRef | null;
  onReferenceChange: (ref: ChatRef | null) => void;
  /** True while a timeline clip is being dragged over the chat (mouse-drag has no native dragover). */
  dropActive?: boolean;
  onSelectClip: (clipId: string, additive?: boolean) => void;
  onApply: (actions: AssistAction[], notify?: (text: string) => void) => number;
  onUndo: () => void;
  onClose: () => void;
}

/** A clip the user dragged onto the chat — the AI focuses commands on it. */
export interface ChatRef {
  clipId: string;
  label: string;
  type: string;
  thumbnailUrl?: string;
}

/** Resolve a dropped media asset to the first timeline clip that uses it. */
function findClipForAsset(timeline: Timeline, assetId: string): Clip | null {
  for (const t of timeline.tracks) {
    const c = t.clips.find((x) => x.assetId === assetId);
    if (c) return c;
  }
  return null;
}

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  applied?: number;
  engine?: string;
  notice?: string;
  actions?: AssistAction[]; // change summary
  pending?: AssistAction[]; // destructive — awaiting confirm
  canUndo?: boolean;
}

const SUGGESTIONS = [
  'What can you do?',
  'Make it black & white',
  'Add a rabbit video at the start',
  'Add captions',
  'Make it vertical for TikTok',
  'Add a crossfade between clips',
];

const GRADIENT = 'linear-gradient(135deg, var(--purple), var(--pink))';

const HELP_TEXT =
  "I edit your video from plain English — no menus needed. Things I can do:\n" +
  '• Filters & color — "black & white", "brighten", "vivid", "high contrast", "hue"\n' +
  '• Speed & motion — "slow motion", "2x", "reverse", "zoom in (Ken Burns)", "rotate 90"\n' +
  '• Audio — "mute the audio", "set volume 50%", "clean up the audio"\n' +
  '• Titles & captions — "add a title that says Summer", "add captions"\n' +
  '• Clips — "delete the last clip", "split here", "duplicate this"\n' +
  '• Stock & graphics — "add a rabbit video", "add background music", "add a red banner"\n' +
  '• Transitions & templates — "add crossfades", "apply the promo template"\n' +
  '• Green screen & background — "green screen", "remove the background"\n' +
  '• Resize — "make it vertical for TikTok", "square"\n' +
  'Tip: select a clip and say "this clip", or follow up with "a bit more".';

/** Local help intent — answered instantly, no LLM call. */
function isHelp(cmd: string): boolean {
  const c = cmd.toLowerCase().trim();
  return (
    c === 'help' ||
    c === '?' ||
    /what can (you|i) (do|ask|say)/.test(c) ||
    /your capabilities|what commands|list (the )?(commands|features)|show.*capabilities/.test(c)
  );
}

/** Destructive plans get a confirm step before applying. */
function isDestructive(actions: AssistAction[]): boolean {
  const deletes = actions.filter((a) => a.type === 'deleteClip').length;
  return deletes >= 2 || actions.some((a) => a.type === 'removeTrack' || a.type === 'applyTemplate');
}

/** A short human label for one action, for the ✓ change summary. */
function actionLabel(a: AssistAction): string {
  switch (a.type) {
    case 'setProperty': {
      const v = a.numberValue ?? a.stringValue ?? a.boolValue;
      const p = a.property ?? 'set';
      if (p === 'saturation' && v === 0) return 'B&W';
      if (p === 'speed') return `${v}× speed`;
      if (p === 'transitionType') return 'crossfade';
      if (p === 'panZoom') return String(v);
      if (p === 'removeBackground') return 'remove bg';
      if (p === 'chromaKey') return 'green screen';
      if (p === 'denoise') return 'clean audio';
      return `${p} ${v}`;
    }
    case 'deleteClip': return 'delete clip';
    case 'addText': return `title "${a.text ?? ''}"`;
    case 'addVoiceover': return 'voiceover';
    case 'addStockMedia': return `add ${a.stringValue ?? 'clip'}`;
    case 'addShape': return String(a.stringValue ?? 'shape');
    case 'applyTemplate': return 'template';
    case 'setAspectRatio': return String(a.stringValue ?? 'resize');
    case 'generateCaptions': return 'captions';
    case 'setTrackVolume': return a.volume === 0 ? 'mute' : 'volume';
    case 'setClipVolume': return 'volume';
    case 'splitClip': return 'split';
    case 'removeTrack': return 'remove track';
    case 'duplicateClip': return 'duplicate';
    default: return a.type;
  }
}

export default function AIChatPanel({
  projectId,
  time,
  timeline,
  selectedIds,
  reference,
  onReferenceChange,
  dropActive = false,
  onSelectClip,
  onApply,
  onUndo,
  onClose,
}: AIChatPanelProps) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Drop a media asset (dragged from the Media panel) or the currently selected
  // clip onto the chat to make the AI focus on that specific clip.
  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const raw = e.dataTransfer.getData('application/x-reelo-asset');
    if (!raw) return;
    let asset: MediaAsset;
    try {
      asset = JSON.parse(raw) as MediaAsset;
    } catch {
      return;
    }
    const clip = findClipForAsset(timeline, asset.id);
    if (!clip) {
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          text: `Drag “${asset.originalName}” onto the timeline first, then drop it here — I can only edit clips that are on the timeline.`,
        },
      ]);
      return;
    }
    onSelectClip(clip.id, false);
    onReferenceChange({
      clipId: clip.id,
      label: asset.originalName,
      type: asset.type,
      thumbnailUrl: asset.type !== 'AUDIO' ? asset.thumbnailUrl : undefined,
    });
  }

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
  }, [messages, busy]);

  const notify = (t: string) => setMessages((m) => [...m, { role: 'assistant', text: t }]);
  const applyNow = (actions: AssistAction[]) => onApply(actions, notify);

  async function run(command: string) {
    const text = command.trim();
    if (!text || busy) return;
    setInput('');
    // "What can you do?" is answered locally — instant, no network/LLM cost.
    if (isHelp(text)) {
      setMessages((m) => [...m, { role: 'user', text }, { role: 'assistant', text: HELP_TEXT }]);
      return;
    }
    const history = messages.slice(-8).map((mm) => ({ role: mm.role, text: mm.text }));
    // A dragged-in clip reference is treated as "this/the selected clip" by the
    // planner — merge it (if it still exists) ahead of the live selection.
    const refValid = reference && timeline.tracks.some((t) => t.clips.some((c) => c.id === reference.clipId));
    const ids = refValid
      ? Array.from(new Set([reference!.clipId, ...selectedIds]))
      : selectedIds;
    if (reference && !refValid) onReferenceChange(null);
    setMessages((m) => [...m, { role: 'user', text }]);
    setBusy(true);
    try {
      const res = await assist(projectId, text, time, timeline, { selectedIds: ids, history });
      if (res.actions.length && isDestructive(res.actions)) {
        setMessages((m) => [
          ...m,
          { role: 'assistant', text: res.reply, engine: res.engine, notice: res.notice, pending: res.actions },
        ]);
      } else {
        const applied = res.actions.length ? applyNow(res.actions) : 0;
        setMessages((m) => [
          ...m,
          { role: 'assistant', text: res.reply, applied, engine: res.engine, notice: res.notice, actions: res.actions, canUndo: applied > 0 },
        ]);
      }
    } catch (e) {
      setMessages((m) => [
        ...m,
        { role: 'assistant', text: e instanceof Error ? e.message : 'Something went wrong.' },
      ]);
    } finally {
      setBusy(false);
    }
  }

  function confirmPending(idx: number) {
    const msg = messages[idx];
    if (!msg?.pending) return;
    const applied = applyNow(msg.pending);
    setMessages((m) =>
      m.map((x, i) => (i === idx ? { ...x, pending: undefined, applied, actions: msg.pending, canUndo: applied > 0 } : x)),
    );
  }

  function cancelPending(idx: number) {
    setMessages((m) => m.map((x, i) => (i === idx ? { ...x, pending: undefined, text: x.text + ' — cancelled.' } : x)));
  }

  return (
    <div
      data-assist-dropzone
      style={{ ...styles.panel, ...(dragOver || dropActive ? styles.panelDragOver : null) }}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('application/x-reelo-asset')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!dragOver) setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={handleDrop}
    >
      {(dragOver || dropActive) && (
        <div style={styles.dropOverlay}>
          <div className="assist-drop-card" style={styles.dropCard}>
            <SparkIcon />
            <span>Drop a clip here to focus the AI on it</span>
          </div>
        </div>
      )}
      <div style={styles.head}>
        <div style={styles.brand}>
          <span style={styles.mark}>
            <SparkIcon />
          </span>
          <span style={styles.title}>AI Magic Edit</span>
          <span style={styles.beta}>BETA</span>
        </div>
        <button type="button" style={styles.iconBtn} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      <div ref={bodyRef} style={styles.body}>
        {messages.length === 0 && (
          <div style={styles.intro}>
            <div style={styles.avatar}>
              <SparkIcon />
            </div>
            <div style={styles.bubbleBot}>
              <p style={{ margin: 0, lineHeight: 1.5 }}>
                Hi! Tell me how to edit your video and I'll do it — in plain English. Drag a clip
                here to point me at it, or try one of these:
              </p>
            </div>
          </div>
        )}

        {messages.length === 0 && (
          <div style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" style={styles.chip} onClick={() => run(s)}>
                {s}
              </button>
            ))}
          </div>
        )}

        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} style={styles.userRow}>
              <div style={styles.bubbleUser}>{m.text}</div>
            </div>
          ) : (
            <div key={i} style={styles.botRow}>
              <div style={styles.avatar}>
                <SparkIcon />
              </div>
              <div style={styles.bubbleBot}>
                <TypewriterText text={m.text} />
                {m.pending?.length ? (
                  <div style={styles.confirmRow}>
                    <button type="button" style={styles.confirmApply} onClick={() => confirmPending(i)}>
                      Apply
                    </button>
                    <button type="button" style={styles.confirmCancel} onClick={() => cancelPending(i)}>
                      Cancel
                    </button>
                  </div>
                ) : null}
                {m.actions?.length ? (
                  <div style={styles.chipSummary}>
                    {m.actions.map((a, j) => (
                      <span key={j} style={styles.doneChip}>✓ {actionLabel(a)}</span>
                    ))}
                    {m.engine ? (
                      <span style={styles.engineTag}>{m.engine === 'claude' ? 'AI' : 'fast'}</span>
                    ) : null}
                  </div>
                ) : null}
                {m.canUndo ? (
                  <button type="button" style={styles.undoBtn} onClick={onUndo}>
                    ↩ Undo
                  </button>
                ) : null}
                {m.notice ? <div style={styles.notice}>⚠ {m.notice}</div> : null}
              </div>
            </div>
          ),
        )}

        {busy && (
          <div style={styles.botRow}>
            <div style={styles.avatar}>
              <SparkIcon />
            </div>
            <div style={{ ...styles.bubbleBot, color: 'var(--text-muted)' }}>Thinking…</div>
          </div>
        )}
      </div>

      {reference && (
        <div style={styles.refBar}>
          <div style={styles.refChip}>
            {reference.thumbnailUrl ? (
              <img src={resolveFileUrl(reference.thumbnailUrl)} alt="" style={styles.refThumb} />
            ) : (
              <span style={styles.refThumbFallback}>{reference.type === 'AUDIO' ? '♪' : '▦'}</span>
            )}
            <span style={styles.refName} title={reference.label}>
              {reference.label}
            </span>
            <button
              type="button"
              style={styles.refRemove}
              onClick={() => onReferenceChange(null)}
              aria-label="Remove reference"
              title="Remove reference"
            >
              ✕
            </button>
          </div>
          <span style={styles.refHint}>AI will focus on this clip</span>
        </div>
      )}

      <div style={styles.inputBar}>
        <div style={styles.field}>
          <input
            style={styles.text}
            value={input}
            placeholder="Ask AI to edit your video…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') run(input);
            }}
          />
          <button
            type="button"
            style={{ ...styles.send, opacity: input.trim() && !busy ? 1 : 0.5 }}
            disabled={!input.trim() || busy}
            onClick={() => run(input)}
            aria-label="Send"
          >
            ↑
          </button>
        </div>
        <p style={styles.hint}>Filters, speed, transitions, titles, stock clips, captions, resize &amp; more. Remembers context.</p>
      </div>
    </div>
  );
}

/** Reveals text progressively (cosmetic "streaming"). Animates once on mount. */
function TypewriterText({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const step = Math.max(1, Math.ceil(text.length / 40)); // finish in ~40 ticks
    const id = setInterval(() => {
      setN((prev) => {
        if (prev >= text.length) {
          clearInterval(id);
          return prev;
        }
        return prev + step;
      });
    }, 18);
    return () => clearInterval(id);
  }, [text]);
  return <span style={{ whiteSpace: 'pre-wrap' }}>{text.slice(0, n)}</span>;
}

function SparkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="#fff">
      <path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2z" />
    </svg>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    width: 340,
    flexShrink: 0,
    background: 'var(--panel)',
    borderLeft: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
  },
  panelDragOver: { outline: '2px dashed var(--purple)', outlineOffset: -4 },
  dropOverlay: {
    position: 'absolute',
    inset: 0,
    zIndex: 10,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(124,92,252,0.10)',
    backdropFilter: 'blur(1px)',
    pointerEvents: 'none',
  },
  dropCard: {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    background: 'var(--surface)',
    border: '1px dashed var(--purple)',
    borderRadius: 12,
    padding: '12px 16px',
    fontSize: 12.5,
    fontWeight: 600,
    color: 'var(--text)',
  },
  refBar: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    padding: '10px 14px 0',
  },
  refChip: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 10,
    padding: '6px 8px',
  },
  refThumb: { width: 34, height: 22, borderRadius: 5, objectFit: 'cover', flexShrink: 0, display: 'block' },
  refThumbFallback: {
    width: 34,
    height: 22,
    borderRadius: 5,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--panel-2)',
    color: 'var(--purple)',
    fontSize: 13,
  },
  refName: {
    flex: 1,
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  refRemove: {
    background: 'transparent',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: 12,
    flexShrink: 0,
    padding: 2,
  },
  refHint: { fontSize: 10.5, color: 'var(--text-dim)', paddingLeft: 2 },
  head: {
    height: 52,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 14px',
    borderBottom: '1px solid var(--border)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 9 },
  mark: {
    width: 26,
    height: 26,
    borderRadius: 8,
    background: GRADIENT,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  beta: {
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: 0.5,
    color: 'var(--text-muted)',
    background: 'var(--panel-2)',
    borderRadius: 5,
    padding: '2px 6px',
  },
  iconBtn: {
    background: 'transparent',
    border: 'none',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: 14,
  },
  body: { flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 },
  intro: { display: 'flex', gap: 9, alignItems: 'flex-start' },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 8,
    background: GRADIENT,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  chip: {
    background: 'var(--panel-2)',
    border: '1px solid var(--border)',
    borderRadius: 16,
    padding: '7px 12px',
    fontSize: 12,
    color: 'var(--text-muted)',
    cursor: 'pointer',
    font: 'inherit',
  },
  userRow: { display: 'flex', justifyContent: 'flex-end' },
  botRow: { display: 'flex', gap: 9, alignItems: 'flex-start' },
  bubbleUser: {
    maxWidth: 240,
    background: GRADIENT,
    color: '#fff',
    borderRadius: 12,
    padding: '9px 12px',
    fontSize: 13,
    lineHeight: 1.45,
  },
  bubbleBot: {
    flex: 1,
    background: 'var(--surface)',
    borderRadius: 12,
    padding: 12,
    fontSize: 13,
    lineHeight: 1.5,
    color: 'var(--text)',
  },
  actionCard: {
    marginTop: 10,
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    background: 'var(--panel-2)',
    border: '1px solid var(--border)',
    borderRadius: 9,
    padding: '8px 10px',
    fontSize: 12,
    fontWeight: 600,
    color: 'var(--text)',
  },
  check: { color: 'var(--green, #45d6a3)', fontWeight: 700 },
  notice: {
    marginTop: 8,
    fontSize: 11.5,
    lineHeight: 1.45,
    color: 'var(--warn, #f6b454)',
  },
  confirmRow: { marginTop: 10, display: 'flex', gap: 8 },
  confirmApply: {
    flex: 1,
    padding: '7px 0',
    borderRadius: 8,
    border: 'none',
    background: 'var(--danger, #ef4444)',
    color: '#fff',
    fontWeight: 700,
    fontSize: 12.5,
    cursor: 'pointer',
  },
  confirmCancel: {
    flex: 1,
    padding: '7px 0',
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--panel-2)',
    color: 'var(--text-muted)',
    fontWeight: 600,
    fontSize: 12.5,
    cursor: 'pointer',
  },
  chipSummary: { marginTop: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  doneChip: {
    fontSize: 11,
    fontWeight: 600,
    color: 'var(--green, #45d6a3)',
    background: 'rgba(69,214,163,0.12)',
    border: '1px solid rgba(69,214,163,0.3)',
    borderRadius: 6,
    padding: '2px 7px',
  },
  engineTag: { fontSize: 10, fontWeight: 700, letterSpacing: 0.4, color: 'var(--text-dim)' },
  undoBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    padding: '4px 10px',
    borderRadius: 7,
    border: '1px solid var(--border)',
    background: 'transparent',
    color: 'var(--text-muted)',
    fontSize: 11.5,
    fontWeight: 600,
    cursor: 'pointer',
  },
  inputBar: {
    padding: '12px 14px',
    borderTop: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  field: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: '6px 6px 6px 12px',
  },
  text: {
    flex: 1,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    color: 'var(--text)',
    fontSize: 13,
    font: 'inherit',
  },
  send: {
    width: 32,
    height: 32,
    borderRadius: 9,
    border: 'none',
    background: GRADIENT,
    color: '#fff',
    fontSize: 16,
    cursor: 'pointer',
    flexShrink: 0,
  },
  hint: { margin: 0, fontSize: 10.5, lineHeight: 1.4, textAlign: 'center', color: 'var(--text-dim)' },
};
