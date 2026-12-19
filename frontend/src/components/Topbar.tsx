import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Project } from '../types';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

interface TopbarProps {
  project: Project | null;
  saveState: SaveState;
  onRename: (name: string) => void;
  onResize?: (width: number, height: number) => void;
  onExport: () => void;
  assistantActive?: boolean;
  onToggleAssistant?: () => void;
  onOpenSettings?: () => void;
}

/** Common social aspect-ratio presets (long edge 1920/1080). */
const ASPECT_PRESETS: { key: string; label: string; w: number; h: number }[] = [
  { key: '16:9', label: '16:9 Landscape', w: 1920, h: 1080 },
  { key: '9:16', label: '9:16 Portrait', w: 1080, h: 1920 },
  { key: '1:1', label: '1:1 Square', w: 1080, h: 1080 },
  { key: '4:5', label: '4:5 Vertical', w: 1080, h: 1350 },
  { key: '21:9', label: '21:9 Cinematic', w: 1920, h: 824 },
];

function ratioKey(w?: number, h?: number): string {
  if (!w || !h) return '';
  const found = ASPECT_PRESETS.find((p) => Math.abs(p.w / p.h - w / h) < 0.02);
  return found ? found.key : 'custom';
}

const SAVE_LABEL: Record<SaveState, string> = {
  idle: 'All changes saved',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Save failed',
};

export default function Topbar({
  project,
  saveState,
  onRename,
  onResize,
  onExport,
  assistantActive,
  onToggleAssistant,
  onOpenSettings,
}: TopbarProps) {
  const [name, setName] = useState(project?.name ?? '');

  useEffect(() => {
    setName(project?.name ?? '');
  }, [project?.name]);

  function commit() {
    const trimmed = name.trim();
    if (trimmed && project && trimmed !== project.name) {
      onRename(trimmed);
    } else if (!trimmed && project) {
      setName(project.name);
    }
  }

  return (
    <div style={styles.bar}>
      <div style={styles.left}>
        <Link to="/" style={styles.brand} aria-label="Back to home">
          <span style={styles.logoDot}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="#fff">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
          <span style={styles.brandName}>Reelo</span>
        </Link>
        <input
          className="input"
          style={styles.nameInput}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          placeholder="Untitled video"
          aria-label="Project name"
        />
      </div>

      <div style={styles.right}>
        {onResize && project && (
          <select
            className="select"
            style={styles.aspectSelect}
            value={ratioKey(project.width, project.height)}
            onChange={(e) => {
              const p = ASPECT_PRESETS.find((x) => x.key === e.target.value);
              if (p) onResize(p.w, p.h);
            }}
            title="Aspect ratio / canvas size"
            aria-label="Aspect ratio"
          >
            {ratioKey(project.width, project.height) === 'custom' && (
              <option value="custom">{project.width}×{project.height}</option>
            )}
            {ASPECT_PRESETS.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
        )}
        {onOpenSettings && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: 8 }}
            onClick={onOpenSettings}
            title="Settings — connect your AI provider"
            aria-label="Settings"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        )}
        {onToggleAssistant && (
          <button
            type="button"
            className="btn btn-ghost"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              color: assistantActive ? 'var(--purple)' : undefined,
              borderColor: assistantActive ? 'var(--purple)' : undefined,
            }}
            onClick={onToggleAssistant}
            title="AI Magic Edit — edit your video with commands"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2z" />
            </svg>
            AI Edit
          </button>
        )}
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            color: saveState === 'error' ? 'var(--danger)' : 'var(--text-muted)',
          }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 17.6A4.5 4.5 0 0 0 18 9h-1.3A7 7 0 1 0 5 15.7" />
            <path d="m9 13 2 2 4-4" />
          </svg>
          {SAVE_LABEL[saveState]}
        </span>
        <button
          type="button"
          className="btn btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: 7 }}
          onClick={onExport}
          disabled={!project}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
          </svg>
          Export
        </button>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    height: 56,
    display: 'flex',
    alignItems: 'center',
    padding: '0 16px',
    background: 'var(--panel)',
    borderBottom: '1px solid var(--border)',
    gap: 12,
  },
  left: { display: 'flex', alignItems: 'center', gap: 12, flex: 1 },
  brand: { display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none' },
  brandName: { fontWeight: 700, fontSize: 16, color: 'var(--text)' },
  logoDot: {
    width: 24,
    height: 24,
    borderRadius: 7,
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameInput: { width: 280, maxWidth: '40vw', fontWeight: 600 },
  right: { display: 'flex', alignItems: 'center', gap: 16 },
  aspectSelect: { height: 34, fontSize: 13, padding: '0 8px' },
};
