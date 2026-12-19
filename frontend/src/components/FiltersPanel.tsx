import type { Clip } from '../types';

/**
 * Color-filter preset library. Each preset is a combination of the three
 * effect fields we render end-to-end (brightness / contrast / saturation via
 * ffmpeg `eq`, mirrored live in the preview with a CSS filter). Tapping a
 * preset writes those fields to the selected clip, so the look previews
 * instantly and bakes into the export identically.
 */

interface Effect {
  brightness: number; // -1..1, 0 = neutral
  contrast: number; // 0..2, 1 = neutral
  saturation: number; // 0..3, 1 = neutral
}

interface Preset extends Effect {
  key: string;
  name: string;
}

const PRESETS: Preset[] = [
  { key: 'original', name: 'Original', brightness: 0, contrast: 1, saturation: 1 },
  { key: 'vivid', name: 'Vivid', brightness: 0.05, contrast: 1.15, saturation: 1.45 },
  { key: 'punch', name: 'Punch', brightness: 0, contrast: 1.35, saturation: 1.25 },
  { key: 'bright', name: 'Bright', brightness: 0.22, contrast: 1.05, saturation: 1.05 },
  { key: 'soft', name: 'Soft', brightness: 0.1, contrast: 0.88, saturation: 0.95 },
  { key: 'faded', name: 'Faded', brightness: 0.12, contrast: 0.78, saturation: 0.8 },
  { key: 'muted', name: 'Muted', brightness: 0, contrast: 0.95, saturation: 0.65 },
  { key: 'dramatic', name: 'Dramatic', brightness: -0.06, contrast: 1.32, saturation: 1.18 },
  { key: 'moody', name: 'Moody', brightness: -0.14, contrast: 1.18, saturation: 0.85 },
  { key: 'bw', name: 'B&W', brightness: 0, contrast: 1.12, saturation: 0 },
  { key: 'noir', name: 'Noir', brightness: -0.06, contrast: 1.4, saturation: 0 },
  { key: 'silver', name: 'Silver', brightness: 0.1, contrast: 0.95, saturation: 0 },
];

const EPS = 0.001;

function matches(clip: Clip, p: Preset): boolean {
  return (
    Math.abs((clip.brightness ?? 0) - p.brightness) < EPS &&
    Math.abs((clip.contrast ?? 1) - p.contrast) < EPS &&
    Math.abs((clip.saturation ?? 1) - p.saturation) < EPS
  );
}

function cssFilter(e: Effect): string {
  return `brightness(${1 + e.brightness}) contrast(${e.contrast}) saturate(${e.saturation})`;
}

export default function FiltersPanel({
  clip,
  selectedCount,
  onChange,
}: {
  clip: Clip | null;
  selectedCount: number;
  onChange: (patch: Partial<Clip>) => void;
}) {
  const canFilter = !!clip && (clip.type === 'VIDEO' || clip.type === 'IMAGE');
  const activeKey = canFilter
    ? PRESETS.find((p) => matches(clip!, p))?.key ?? null
    : null;
  // "Original" is the implicit match when nothing else does (neutral values).
  const effectiveActive = activeKey ?? (canFilter ? 'original' : null);

  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Filters</h3>
        {canFilter && activeKey && activeKey !== 'original' && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onChange({ brightness: 0, contrast: 1, saturation: 1 })}
          >
            Clear
          </button>
        )}
      </div>

      {!canFilter ? (
        <div style={styles.hintWrap}>
          <div style={styles.hintIcon}>
            <FilterGlyph />
          </div>
          <p style={styles.hintText}>
            {selectedCount > 1
              ? 'Select a single video or image clip to apply a color filter.'
              : 'Select a video or image clip on the timeline, then pick a filter.'}
          </p>
        </div>
      ) : (
        <div style={styles.scroll}>
          <div style={styles.grid}>
            {PRESETS.map((p) => {
              const on = effectiveActive === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() =>
                    onChange({
                      brightness: p.brightness,
                      contrast: p.contrast,
                      saturation: p.saturation,
                    })
                  }
                  title={p.name}
                  style={{
                    ...styles.swatchBtn,
                    borderColor: on ? 'var(--purple)' : 'var(--border)',
                    boxShadow: on ? '0 0 0 2px rgba(124,92,252,0.45)' : 'none',
                  }}
                >
                  <div style={styles.swatchClip}>
                    <div style={{ ...styles.swatchImg, filter: cssFilter(p) }} />
                  </div>
                  <span
                    style={{
                      ...styles.swatchLabel,
                      color: on ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: on ? 700 : 500,
                    }}
                  >
                    {p.name}
                  </span>
                </button>
              );
            })}
          </div>
          <p style={styles.footnote}>
            Filters adjust brightness, contrast and saturation. Fine-tune any
            filter with the sliders in the Properties panel on the right.
          </p>
        </div>
      )}
    </div>
  );
}

function FilterGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="2.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="2.2" fill="currentColor" stroke="none" />
      <circle cx="8" cy="17" r="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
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
  panelHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 28,
  },
  panelTitle: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  hintWrap: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    gap: 14,
    padding: 20,
  },
  hintIcon: {
    width: 64,
    height: 64,
    borderRadius: 16,
    background: 'var(--panel-2)',
    color: 'var(--purple)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintText: { fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5, maxWidth: 210 },
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  swatchBtn: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    padding: 5,
    borderRadius: 10,
    border: '1px solid var(--border)',
    background: 'var(--panel-2)',
    cursor: 'pointer',
    font: 'inherit',
  },
  swatchClip: {
    width: '100%',
    height: 62,
    borderRadius: 6,
    overflow: 'hidden',
  },
  swatchImg: {
    width: '100%',
    height: '100%',
    background:
      'linear-gradient(135deg, #f59e0b 0%, #ef4444 28%, #8b5cf6 55%, #3b82f6 78%, #22c55e 100%)',
  },
  swatchLabel: { fontSize: 11.5, lineHeight: 1.2, textAlign: 'center' },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: 0 },
};
