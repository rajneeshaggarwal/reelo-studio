import type { Clip } from '../types';

/**
 * Transitions library. A transition is applied "into" the selected clip from
 * the clip before it on the same track — exactly the model the export already
 * renders with ffmpeg `xfade`. Tapping a transition writes transitionType +
 * transitionDuration to the selected clip.
 */

interface Transition {
  key: string; // '' = none; otherwise the ffmpeg xfade name
  name: string;
}

const TRANSITIONS: Transition[] = [
  { key: '', name: 'None' },
  { key: 'fade', name: 'Crossfade' },
  { key: 'dissolve', name: 'Dissolve' },
  { key: 'wipeleft', name: 'Wipe' },
  { key: 'slideleft', name: 'Slide' },
  { key: 'circleopen', name: 'Circle' },
];

const DEFAULT_LEN = 0.5;

export default function TransitionsPanel({
  clip,
  selectedCount,
  isFirstClip,
  onChange,
}: {
  clip: Clip | null;
  selectedCount: number;
  isFirstClip: boolean;
  onChange: (patch: Partial<Clip>) => void;
}) {
  const canTransition = !!clip && (clip.type === 'VIDEO' || clip.type === 'IMAGE');
  const activeKey = canTransition ? clip!.transitionType ?? '' : '';

  function pick(t: Transition) {
    if (!t.key) {
      onChange({ transitionType: undefined, transitionDuration: 0 });
    } else {
      const len =
        clip?.transitionDuration && clip.transitionDuration > 0
          ? clip.transitionDuration
          : DEFAULT_LEN;
      onChange({ transitionType: t.key, transitionDuration: len });
    }
  }

  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Transitions</h3>
      </div>

      {!canTransition ? (
        <div style={styles.hintWrap}>
          <div style={styles.hintIcon}>
            <TransitionGlyph kind="fade" />
          </div>
          <p style={styles.hintText}>
            {selectedCount > 1
              ? 'Select a single video or image clip to add a transition.'
              : 'Select a video or image clip on the timeline, then pick a transition.'}
          </p>
        </div>
      ) : (
        <div style={styles.scroll}>
          {isFirstClip && (
            <div style={styles.notice}>
              This is the first clip on its track. A transition needs a clip before
              it — move this clip later, or add one ahead of it.
            </div>
          )}

          <div style={styles.grid}>
            {TRANSITIONS.map((t) => {
              const on = activeKey === t.key;
              return (
                <button
                  key={t.key || 'none'}
                  type="button"
                  onClick={() => pick(t)}
                  title={t.name}
                  style={{
                    ...styles.tile,
                    borderColor: on ? 'var(--purple)' : 'var(--border)',
                    boxShadow: on ? '0 0 0 2px rgba(124,92,252,0.45)' : 'none',
                  }}
                >
                  <div style={styles.preview}>
                    <TransitionGlyph kind={t.key} />
                  </div>
                  <span
                    style={{
                      ...styles.tileLabel,
                      color: on ? 'var(--text)' : 'var(--text-muted)',
                      fontWeight: on ? 700 : 500,
                    }}
                  >
                    {t.name}
                  </span>
                </button>
              );
            })}
          </div>

          {activeKey && (
            <div className="field" style={{ marginTop: 4 }}>
              <label>
                Duration ({(clip!.transitionDuration ?? DEFAULT_LEN).toFixed(1)}s)
              </label>
              <input
                type="range"
                min={0.2}
                max={2}
                step={0.1}
                value={clip!.transitionDuration ?? DEFAULT_LEN}
                onChange={(e) =>
                  onChange({ transitionDuration: parseFloat(e.target.value) })
                }
              />
            </div>
          )}

          <p style={styles.footnote}>
            The transition blends this clip with the one before it. It previews on
            the timeline and is rendered into the export.
          </p>
        </div>
      )}
    </div>
  );
}

/** A tiny two-panel glyph illustrating each transition. */
function TransitionGlyph({ kind }: { kind: string }) {
  const a = '#7c5cfc';
  const b = '#e255a0';
  const box: React.CSSProperties = {
    position: 'relative',
    width: 54,
    height: 38,
    borderRadius: 6,
    overflow: 'hidden',
    background: a,
  };
  if (kind === '' ) {
    // hard cut — split down the middle, no blend
    return (
      <div style={box}>
        <div style={{ position: 'absolute', inset: 0, left: '50%', background: b }} />
      </div>
    );
  }
  if (kind === 'fade' || kind === 'dissolve') {
    return (
      <div style={box}>
        <div style={{ position: 'absolute', inset: 0, background: b, opacity: 0.5 }} />
      </div>
    );
  }
  if (kind === 'wipeleft') {
    return (
      <div style={box}>
        <div style={{ position: 'absolute', inset: 0, left: '40%', background: b }} />
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: '40%', width: 2, background: '#fff' }} />
      </div>
    );
  }
  if (kind === 'slideleft') {
    return (
      <div style={box}>
        <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '46%', background: b }} />
        <div style={{ position: 'absolute', top: '50%', right: '46%', marginTop: -4, width: 0, height: 0, borderTop: '4px solid transparent', borderBottom: '4px solid transparent', borderRight: '6px solid #fff' }} />
      </div>
    );
  }
  // circleopen
  return (
    <div style={{ ...box, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 22, height: 22, borderRadius: '50%', background: b }} />
    </div>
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
  panelHead: { display: 'flex', alignItems: 'center', minHeight: 28 },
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
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 },
  notice: {
    fontSize: 11.5,
    lineHeight: 1.5,
    color: 'var(--warn, #e0a458)',
    background: 'rgba(224,164,88,0.12)',
    border: '1px solid rgba(224,164,88,0.3)',
    borderRadius: 8,
    padding: '8px 10px',
  },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  tile: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    padding: '12px 6px 10px',
    borderRadius: 10,
    border: '1px solid var(--border)',
    background: 'var(--panel-2)',
    cursor: 'pointer',
    font: 'inherit',
  },
  preview: { height: 42, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontSize: 11.5, lineHeight: 1.2 },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: '4px 0 0' },
};
