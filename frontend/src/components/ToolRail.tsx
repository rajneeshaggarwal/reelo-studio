import type { TrackType } from '../types';

export type ToolKey =
  | 'templates'
  | 'record'
  | 'media'
  | 'content'
  | 'audio'
  | 'captions'
  | 'text'
  | 'graphics'
  | 'transitions'
  | 'filters';

interface Tool {
  key: ToolKey;
  label: string;
}

const TOOLS: Tool[] = [
  { key: 'templates', label: 'Templates' },
  { key: 'record', label: 'Record' },
  { key: 'media', label: 'Media' },
  { key: 'content', label: 'Content' },
  { key: 'audio', label: 'Audio' },
  { key: 'captions', label: 'Captions' },
  { key: 'text', label: 'Text' },
  { key: 'graphics', label: 'Graphics' },
  { key: 'transitions', label: 'Transitions' },
  { key: 'filters', label: 'Filters' },
];

const TOOL_META: Record<ToolKey, { title: string; desc: string }> = {
  templates: { title: 'Templates', desc: 'Start from a ready-made, fully editable design.' },
  record: { title: 'Record & create', desc: 'Record your screen, camera, or a voiceover.' },
  media: { title: 'Your media', desc: 'Imported clips, images and audio.' },
  content: { title: 'Content library', desc: 'Royalty-free stock video, images and audio.' },
  audio: { title: 'Audio', desc: 'Background music and sound effects.' },
  captions: { title: 'Auto-captions', desc: 'Transcribe speech into timed captions.' },
  text: { title: 'Text', desc: 'Add titles, captions and animated text.' },
  graphics: { title: 'Graphics', desc: 'Stickers, shapes and overlays.' },
  transitions: { title: 'Transitions', desc: 'Smooth cuts and fades between clips.' },
  filters: { title: 'Filters', desc: 'Color filters and visual effects.' },
};

export default function ToolRail({
  active,
  onSelect,
}: {
  active: ToolKey;
  onSelect: (k: ToolKey) => void;
}) {
  return (
    <div style={styles.rail}>
      {TOOLS.map((t) => {
        const on = active === t.key;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onSelect(t.key)}
            title={TOOL_META[t.key].title}
            style={{
              ...styles.item,
              background: on ? 'rgba(124,92,252,0.16)' : 'transparent',
              color: on ? 'var(--text)' : 'var(--text-muted)',
            }}
          >
            <span style={{ display: 'flex', color: on ? 'var(--purple)' : 'inherit' }}>
              <ToolIcon name={t.key} />
            </span>
            <span style={styles.label}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The contextual panel shown for non-media tools. */
export function ToolPanel({
  tool,
  onAddText,
  onAddTrack,
}: {
  tool: ToolKey;
  onAddText: () => void;
  onAddTrack: (type: TrackType) => void;
}) {
  const meta = TOOL_META[tool];
  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>{meta.title}</h3>
      </div>
      <div style={styles.empty}>
        <div style={styles.emptyIcon}>
          <ToolIconLarge name={tool} />
        </div>
        <p style={styles.emptyDesc}>{meta.desc}</p>
        {tool === 'text' ? (
          <button type="button" className="btn btn-primary" onClick={onAddText}>
            + Add a text clip
          </button>
        ) : tool === 'audio' ? (
          <button type="button" className="btn btn-primary" onClick={() => onAddTrack('AUDIO')}>
            + Add an audio track
          </button>
        ) : (
          <span style={styles.soon}>Coming soon</span>
        )}
      </div>
    </div>
  );
}

const svg = {
  fill: 'none',
  stroke: 'currentColor' as const,
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function Paths({ name }: { name: ToolKey }) {
  switch (name) {
    case 'templates':
      return (
        <>
          <rect x="3" y="3" width="18" height="7" rx="1" />
          <rect x="3" y="14" width="9" height="7" rx="1" />
          <rect x="16" y="14" width="5" height="7" rx="1" />
        </>
      );
    case 'record':
      return (
        <>
          <path d="M15 10l5-3v10l-5-3" />
          <rect x="3" y="6" width="12" height="12" rx="2" />
        </>
      );
    case 'media':
      return <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />;
    case 'content':
      return (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </>
      );
    case 'audio':
      return (
        <>
          <path d="M9 18V5l10-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="16" cy="16" r="3" />
        </>
      );
    case 'captions':
      return (
        <>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M7 11h4M7 14h7M14 11h3" />
        </>
      );
    case 'text':
      return <path d="M4 7V4h16v3M9 20h6M12 4v16" />;
    case 'graphics':
      return (
        <>
          <circle cx="8.5" cy="8.5" r="5" />
          <rect x="12" y="12" width="9" height="9" rx="1.5" />
        </>
      );
    case 'transitions':
      return (
        <>
          <path d="M8 4L4 8l4 4" />
          <path d="M4 8h12" />
          <path d="M16 12l4 4-4 4" />
          <path d="M20 16H8" />
        </>
      );
    case 'filters':
      return (
        <>
          <path d="M4 7h16M4 12h16M4 17h16" />
          <circle cx="9" cy="7" r="2.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none" />
          <circle cx="8" cy="17" r="2.2" fill="currentColor" stroke="none" />
        </>
      );
    default:
      return null;
  }
}

function ToolIcon({ name }: { name: ToolKey }) {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" {...svg}>
      <Paths name={name} />
    </svg>
  );
}

function ToolIconLarge({ name }: { name: ToolKey }) {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" {...svg}>
      <Paths name={name} />
    </svg>
  );
}

const styles: Record<string, React.CSSProperties> = {
  rail: {
    width: 78,
    flexShrink: 0,
    background: 'var(--rail)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '10px 6px',
    gap: 2,
    overflowY: 'auto',
  },
  item: {
    width: 66,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 5,
    padding: '9px 2px',
    borderRadius: 10,
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    font: 'inherit',
  },
  label: { fontSize: 10, fontWeight: 500, lineHeight: 1.15, textAlign: 'center' },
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
  panelHead: { display: 'flex', alignItems: 'center' },
  panelTitle: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  empty: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    gap: 14,
    padding: 20,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 16,
    background: 'var(--panel-2)',
    color: 'var(--purple)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyDesc: { fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5, maxWidth: 200 },
  soon: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 0.4,
    color: 'var(--text-dim)',
    border: '1px solid var(--border)',
    borderRadius: 6,
    padding: '4px 10px',
  },
};
