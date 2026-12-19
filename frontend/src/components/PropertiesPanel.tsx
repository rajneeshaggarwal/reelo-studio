import { useState } from 'react';
import type { Clip } from '../types';

interface PropertiesPanelProps {
  clip: Clip | null;
  selectedCount?: number;
  onChange: (patch: Partial<Clip>) => void;
  onDelete: () => void;
  onTogglePip?: (on: boolean) => void;
}

export default function PropertiesPanel({
  clip,
  selectedCount = 0,
  onChange,
  onDelete,
  onTogglePip,
}: PropertiesPanelProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <div style={styles.railCollapsed}>
        <button
          type="button"
          style={styles.collapseBtn}
          onClick={() => setCollapsed(false)}
          title="Show properties"
          aria-label="Show properties"
        >
          ‹
        </button>
        <span style={styles.railLabel}>Properties</span>
      </div>
    );
  }

  return (
    <div style={styles.panel}>
      <div style={styles.head}>
        <h3 style={styles.title}>Properties</h3>
        <button
          type="button"
          style={styles.collapseBtn}
          onClick={() => setCollapsed(true)}
          title="Collapse panel"
          aria-label="Collapse panel"
        >
          ›
        </button>
      </div>

      <div style={styles.scroll}>
      {!clip && selectedCount > 1 ? (
        <div style={styles.form}>
          <p className="muted" style={styles.hint}>
            {selectedCount} clips selected.
          </p>
          <button
            type="button"
            className="btn btn-danger"
            style={{ justifyContent: 'flex-start' }}
            onClick={onDelete}
          >
            Delete {selectedCount} clips
          </button>
        </div>
      ) : !clip ? (
        <p className="muted" style={styles.hint}>
          Select a clip on the timeline to edit its properties.
        </p>
      ) : (
        <div style={styles.form}>
          <div style={styles.typeRow}>
            <span style={styles.typeBadge}>{clip.type}</span>
          </div>

          <div style={styles.grid}>
            <div className="field">
              <label>Start (s)</label>
              <input
                className="input"
                type="number"
                min={0}
                step={0.1}
                value={clip.start}
                onChange={(e) => onChange({ start: numberOr(e.target.value, 0) })}
              />
            </div>
            <div className="field">
              <label>Duration (s)</label>
              <input
                className="input"
                type="number"
                min={0.1}
                step={0.1}
                value={clip.duration}
                onChange={(e) =>
                  onChange({ duration: numberOr(e.target.value, 0.1) })
                }
              />
            </div>
          </div>

          {clip.type !== 'TEXT' && (
            <div className="field">
              <label>In point (s)</label>
              <input
                className="input"
                type="number"
                min={0}
                step={0.1}
                value={clip.inPoint}
                onChange={(e) =>
                  onChange({ inPoint: numberOr(e.target.value, 0) })
                }
              />
            </div>
          )}

          {(clip.type === 'VIDEO' || clip.type === 'AUDIO') && (
            <div className="field">
              <label>Volume ({Math.round((clip.volume ?? 1) * 100)}%)</label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={clip.volume}
                onChange={(e) =>
                  onChange({ volume: numberOr(e.target.value, 1) })
                }
              />
            </div>
          )}

          {(clip.type === 'VIDEO' || clip.type === 'AUDIO') && (
            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={clip.denoise ?? false}
                  onChange={(e) => onChange({ denoise: e.target.checked })}
                />
                <span>Clean up audio (noise suppression)</span>
              </label>
              <p className="dim" style={{ fontSize: 11, margin: '4px 0 0' }}>
                Removes background hiss &amp; rumble. Applied on export.
              </p>
            </div>
          )}

          {(clip.type === 'VIDEO' || clip.type === 'AUDIO') && (
            <div className="field">
              <label>Speed</label>
              <div style={styles.speedRow}>
                {[0.25, 0.5, 1, 1.5, 2, 4].map((s) => {
                  const on = (clip.speed ?? 1) === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onChange({ speed: s })}
                      style={{
                        ...styles.speedBtn,
                        background: on ? 'var(--purple)' : 'var(--panel-2)',
                        color: on ? '#fff' : 'var(--text-muted)',
                        borderColor: on ? 'var(--purple)' : 'var(--border)',
                      }}
                    >
                      {s}×
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(clip.type === 'VIDEO' || clip.type === 'AUDIO') && (
            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={clip.reverse ?? false}
                  onChange={(e) => onChange({ reverse: e.target.checked })}
                />
                <span>Reverse (play backwards)</span>
              </label>
              <p className="dim" style={{ fontSize: 11, margin: '4px 0 0' }}>
                Applied on export.
              </p>
            </div>
          )}

          {(clip.type === 'VIDEO' || clip.type === 'IMAGE') && (
            <>
              <div style={styles.sectionHead}>
                <span style={styles.sectionTitle}>Effects</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onChange({ brightness: 0, contrast: 1, saturation: 1, gamma: 1, hue: 0, rotation: 0 })}
                >
                  Reset
                </button>
              </div>
              {(clip.type === 'IMAGE' || clip.type === 'VIDEO') && (
                <div className="field">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={clip.removeBackground ?? false}
                      onChange={(e) => onChange({ removeBackground: e.target.checked })}
                    />
                    <span>Remove background (AI)</span>
                  </label>
                  <p className="dim" style={{ fontSize: 11, margin: '4px 0 0' }}>
                    Isolates the subject with AI matting. Applied on export
                    {clip.type === 'VIDEO' ? ' (video is processed frame-by-frame — slow).' : '.'}
                  </p>
                </div>
              )}

              <div className="field">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={clip.chromaKey ?? false}
                    onChange={(e) => onChange({ chromaKey: e.target.checked })}
                  />
                  <span>Green screen (chroma key)</span>
                </label>
              </div>
              {clip.chromaKey && (
                <>
                  <div style={styles.grid}>
                    <div className="field">
                      <label>Key color</label>
                      <input
                        className="input"
                        type="color"
                        style={{ padding: 4, height: 38 }}
                        value={clip.chromaColor ?? '#00FF00'}
                        onChange={(e) => onChange({ chromaColor: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Strength ({Math.round((clip.chromaSimilarity ?? 0.3) * 100)})</label>
                      <input
                        type="range"
                        min={0.05}
                        max={0.6}
                        step={0.01}
                        value={clip.chromaSimilarity ?? 0.3}
                        onChange={(e) => onChange({ chromaSimilarity: numberOr(e.target.value, 0.3) })}
                      />
                    </div>
                  </div>
                  <p className="dim" style={{ fontSize: 11, margin: '4px 0 0' }}>
                    Removes the key color. On a picture-in-picture clip the subject
                    shows over the video below. Applied on export.
                  </p>
                </>
              )}
              <div className="field">
                <label>Brightness ({Math.round((clip.brightness ?? 0) * 100)})</label>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={clip.brightness ?? 0}
                  onChange={(e) => onChange({ brightness: numberOr(e.target.value, 0) })}
                />
              </div>
              <div className="field">
                <label>Contrast ({(clip.contrast ?? 1).toFixed(2)}×)</label>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={clip.contrast ?? 1}
                  onChange={(e) => onChange({ contrast: numberOr(e.target.value, 1) })}
                />
              </div>
              <div className="field">
                <label>Saturation ({(clip.saturation ?? 1).toFixed(2)}×)</label>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.05}
                  value={clip.saturation ?? 1}
                  onChange={(e) => onChange({ saturation: numberOr(e.target.value, 1) })}
                />
              </div>
              <div className="field">
                <label>Gamma ({(clip.gamma ?? 1).toFixed(2)})</label>
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.05}
                  value={clip.gamma ?? 1}
                  onChange={(e) => onChange({ gamma: numberOr(e.target.value, 1) })}
                />
              </div>
              <div className="field">
                <label>Hue ({Math.round(clip.hue ?? 0)}°)</label>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={clip.hue ?? 0}
                  onChange={(e) => onChange({ hue: numberOr(e.target.value, 0) })}
                />
              </div>
              <div className="field">
                <label>Rotation ({Math.round(clip.rotation ?? 0)}°)</label>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={clip.rotation ?? 0}
                  onChange={(e) => onChange({ rotation: numberOr(e.target.value, 0) })}
                />
              </div>

              {!clip.pip && (
                <>
                  <div className="field">
                    <label>Pan &amp; zoom (Ken Burns)</label>
                    <select
                      className="select"
                      value={clip.panZoom ?? ''}
                      onChange={(e) =>
                        onChange({
                          panZoom: e.target.value || undefined,
                          panZoomAmount:
                            clip.panZoomAmount && clip.panZoomAmount > 1 ? clip.panZoomAmount : 1.3,
                        })
                      }
                    >
                      <option value="">None</option>
                      <option value="zoomIn">Zoom in</option>
                      <option value="zoomOut">Zoom out</option>
                      <option value="panLeft">Pan left</option>
                      <option value="panRight">Pan right</option>
                      <option value="panUp">Pan up</option>
                      <option value="panDown">Pan down</option>
                    </select>
                  </div>
                  {clip.panZoom && (
                    <div className="field">
                      <label>Zoom amount ({(clip.panZoomAmount ?? 1.3).toFixed(2)}×)</label>
                      <input
                        type="range"
                        min={1.05}
                        max={2}
                        step={0.05}
                        value={clip.panZoomAmount ?? 1.3}
                        onChange={(e) => onChange({ panZoomAmount: numberOr(e.target.value, 1.3) })}
                      />
                    </div>
                  )}
                </>
              )}

              <div className="field">
                <label>Transition in</label>
                <select
                  className="select"
                  value={clip.transitionType ?? ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    onChange(
                      v
                        ? {
                            transitionType: v,
                            transitionDuration:
                              clip.transitionDuration && clip.transitionDuration > 0
                                ? clip.transitionDuration
                                : 0.5,
                          }
                        : { transitionType: undefined, transitionDuration: 0 },
                    );
                  }}
                >
                  <option value="">None</option>
                  <option value="fade">Crossfade</option>
                  <option value="dissolve">Dissolve</option>
                  <option value="wipeleft">Wipe</option>
                  <option value="slideleft">Slide</option>
                  <option value="circleopen">Circle</option>
                </select>
              </div>
              {clip.transitionType && (
                <div className="field">
                  <label>Transition length ({(clip.transitionDuration ?? 0.5).toFixed(1)}s)</label>
                  <input
                    type="range"
                    min={0.2}
                    max={2}
                    step={0.1}
                    value={clip.transitionDuration ?? 0.5}
                    onChange={(e) => onChange({ transitionDuration: numberOr(e.target.value, 0.5) })}
                  />
                  <p className="dim" style={{ fontSize: 11, margin: '4px 0 0' }}>
                    Crossfades from the previous clip. Rendered on export.
                  </p>
                </div>
              )}

              <div style={styles.sectionHead}>
                <span style={styles.sectionTitle}>Picture-in-picture</span>
              </div>
              <div className="field">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={clip.pip ?? false}
                    onChange={(e) => onTogglePip?.(e.target.checked)}
                  />
                  <span>Overlay as picture-in-picture</span>
                </label>
              </div>
              {clip.pip && (
                <>
                  <div className="field">
                    <label>Size (width px)</label>
                    <input
                      className="input"
                      type="number"
                      min={20}
                      value={clip.pipWidth ?? 480}
                      onChange={(e) => onChange({ pipWidth: numberOr(e.target.value, 480) })}
                    />
                  </div>
                  <div style={styles.grid}>
                    <div className="field">
                      <label>X</label>
                      <input
                        className="input"
                        type="number"
                        value={clip.x ?? 0}
                        onChange={(e) => onChange({ x: numberOr(e.target.value, 0) })}
                      />
                    </div>
                    <div className="field">
                      <label>Y</label>
                      <input
                        className="input"
                        type="number"
                        value={clip.y ?? 0}
                        onChange={(e) => onChange({ y: numberOr(e.target.value, 0) })}
                      />
                    </div>
                  </div>
                  <p className="dim" style={{ fontSize: 11, margin: '4px 0 0' }}>
                    Composited over the main video. Rendered on export.
                  </p>
                </>
              )}
            </>
          )}

          {(clip.type === 'TEXT' || clip.type === 'IMAGE') && (
            <>
              <div style={styles.grid}>
                <div className="field">
                  <label>X</label>
                  <input
                    className="input"
                    type="number"
                    value={clip.x ?? 0}
                    onChange={(e) => onChange({ x: numberOr(e.target.value, 0) })}
                  />
                </div>
                <div className="field">
                  <label>Y</label>
                  <input
                    className="input"
                    type="number"
                    value={clip.y ?? 0}
                    onChange={(e) => onChange({ y: numberOr(e.target.value, 0) })}
                  />
                </div>
              </div>
              <div className="field">
                <label>Scale ({(clip.scale ?? 1).toFixed(2)}x)</label>
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.05}
                  value={clip.scale ?? 1}
                  onChange={(e) =>
                    onChange({ scale: numberOr(e.target.value, 1) })
                  }
                />
              </div>
            </>
          )}

          {clip.type === 'TEXT' && (
            <>
              <div className="field">
                <label>Text</label>
                <textarea
                  className="input"
                  rows={2}
                  value={clip.text ?? ''}
                  onChange={(e) => onChange({ text: e.target.value })}
                />
              </div>
              <div style={styles.grid}>
                <div className="field">
                  <label>Font size</label>
                  <input
                    className="input"
                    type="number"
                    min={8}
                    value={clip.fontSize ?? 48}
                    onChange={(e) =>
                      onChange({ fontSize: numberOr(e.target.value, 48) })
                    }
                  />
                </div>
                <div className="field">
                  <label>Color</label>
                  <input
                    className="input"
                    type="color"
                    style={{ padding: 4, height: 38 }}
                    value={clip.color ?? '#FFFFFF'}
                    onChange={(e) => onChange({ color: e.target.value })}
                  />
                </div>
              </div>
              <div className="field">
                <label>Font family</label>
                <select
                  className="select"
                  value={clip.fontFamily ?? 'Inter'}
                  onChange={(e) => onChange({ fontFamily: e.target.value })}
                >
                  <option>Inter</option>
                  <option>Roboto</option>
                  <option>Montserrat</option>
                  <option>Georgia</option>
                  <option>Courier New</option>
                </select>
              </div>
            </>
          )}

          {clip.type === 'SHAPE' && (
            <>
              <div style={styles.grid}>
                <div className="field">
                  <label>X</label>
                  <input
                    className="input"
                    type="number"
                    value={clip.x ?? 0}
                    onChange={(e) => onChange({ x: numberOr(e.target.value, 0) })}
                  />
                </div>
                <div className="field">
                  <label>Y</label>
                  <input
                    className="input"
                    type="number"
                    value={clip.y ?? 0}
                    onChange={(e) => onChange({ y: numberOr(e.target.value, 0) })}
                  />
                </div>
              </div>
              <div style={styles.grid}>
                <div className="field">
                  <label>Width</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    value={clip.shapeWidth ?? 200}
                    onChange={(e) => onChange({ shapeWidth: numberOr(e.target.value, 200) })}
                  />
                </div>
                <div className="field">
                  <label>Height</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    value={clip.shapeHeight ?? 200}
                    onChange={(e) => onChange({ shapeHeight: numberOr(e.target.value, 200) })}
                  />
                </div>
              </div>
              <div style={styles.grid}>
                <div className="field">
                  <label>Color</label>
                  <input
                    className="input"
                    type="color"
                    style={{ padding: 4, height: 38 }}
                    value={clip.color ?? '#7c5cfc'}
                    onChange={(e) => onChange({ color: e.target.value })}
                  />
                </div>
                {clip.shape === 'rectangle' && (
                  <div className="field">
                    <label>Corner radius</label>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={clip.cornerRadius ?? 0}
                      onChange={(e) => onChange({ cornerRadius: numberOr(e.target.value, 0) })}
                    />
                  </div>
                )}
              </div>
              <div className="field">
                <label>Opacity ({Math.round((clip.opacity ?? 1) * 100)}%)</label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={clip.opacity ?? 1}
                  onChange={(e) => onChange({ opacity: numberOr(e.target.value, 1) })}
                />
              </div>
            </>
          )}

          <button
            type="button"
            className="btn btn-danger"
            style={{ marginTop: 6, justifyContent: 'flex-start' }}
            onClick={onDelete}
          >
            Delete clip
          </button>
        </div>
      )}
      </div>
    </div>
  );
}

function numberOr(value: string, fallback: number): number {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    width: 280,
    background: 'var(--panel)',
    borderLeft: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  head: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
    padding: '14px 14px 10px',
  },
  scroll: {
    flex: 1,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: '0 14px 14px',
  },
  title: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  railCollapsed: {
    width: 34,
    flexShrink: 0,
    background: 'var(--panel)',
    borderLeft: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    paddingTop: 12,
    gap: 10,
  },
  railLabel: {
    writingMode: 'vertical-rl',
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: 0.5,
    color: 'var(--text-muted)',
  },
  collapseBtn: {
    width: 22,
    height: 22,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    border: 'none',
    background: 'transparent',
    color: 'var(--text-muted)',
    cursor: 'pointer',
    fontSize: 16,
    lineHeight: 1,
  },
  hint: { fontSize: 13, lineHeight: 1.5 },
  form: { display: 'flex', flexDirection: 'column', gap: 14 },
  typeRow: { display: 'flex' },
  typeBadge: {
    fontSize: 11,
    fontWeight: 700,
    background: 'var(--panel-2)',
    color: 'var(--purple)',
    padding: '4px 10px',
    borderRadius: 999,
  },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  sectionHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingTop: 12,
    borderTop: '1px solid var(--border)',
  },
  sectionTitle: { fontSize: 11, fontWeight: 700, letterSpacing: 0.6, color: 'var(--text-muted)' },
  speedRow: { display: 'flex', gap: 4, flexWrap: 'wrap' },
  speedBtn: {
    flex: '1 0 28%',
    padding: '6px 0',
    borderRadius: 6,
    border: '1px solid var(--border)',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: 12,
    fontWeight: 600,
  },
};
