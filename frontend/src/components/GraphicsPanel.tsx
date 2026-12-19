import { useState } from 'react';
import type { ShapeKind } from '../types';

/**
 * Graphics library — adds shape & overlay clips to the timeline's overlay
 * track. Each item renders live in the preview and bakes into the export as a
 * server-generated PNG overlay (so what you see is what you get).
 */

const SWATCHES = [
  '#7c5cfc',
  '#e255a0',
  '#ffffff',
  '#000000',
  '#f59e0b',
  '#22c55e',
  '#3b82f6',
  '#ef4444',
];

interface Item {
  key: string;
  label: string;
  shape: ShapeKind | 'tint';
}

const SHAPES: Item[] = [
  { key: 'rectangle', label: 'Rectangle', shape: 'rectangle' },
  { key: 'ellipse', label: 'Circle', shape: 'ellipse' },
  { key: 'line', label: 'Line / Bar', shape: 'line' },
  { key: 'tint', label: 'Color tint', shape: 'tint' },
];

export default function GraphicsPanel({
  onAddShape,
  onAddTint,
}: {
  onAddShape: (shape: ShapeKind, color: string) => void;
  onAddTint: (color: string) => void;
}) {
  const [color, setColor] = useState('#7c5cfc');

  function add(item: Item) {
    if (item.shape === 'tint') onAddTint(color);
    else onAddShape(item.shape, color);
  }

  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Graphics</h3>
      </div>

      <div style={styles.scroll}>
        <div style={styles.sectionLabel}>Color</div>
        <div style={styles.swatchRow}>
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              title={c}
              onClick={() => setColor(c)}
              style={{
                ...styles.swatch,
                background: c,
                borderColor: color.toLowerCase() === c.toLowerCase() ? 'var(--purple)' : 'var(--border)',
                boxShadow:
                  color.toLowerCase() === c.toLowerCase()
                    ? '0 0 0 2px rgba(124,92,252,0.45)'
                    : 'none',
              }}
            />
          ))}
          <label style={styles.customSwatch} title="Custom color">
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              style={styles.colorInput}
            />
            <span style={styles.plus}>+</span>
          </label>
        </div>

        <div style={styles.sectionLabel}>Shapes &amp; overlays</div>
        <div style={styles.grid}>
          {SHAPES.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => add(item)}
              style={styles.tile}
              title={`Add ${item.label.toLowerCase()}`}
            >
              <div style={styles.tilePreview}>
                <ShapeGlyph kind={item.shape} color={color} />
              </div>
              <span style={styles.tileLabel}>{item.label}</span>
            </button>
          ))}
        </div>

        <p style={styles.footnote}>
          Graphics land on the overlay track over the playhead. Drag to reposition
          on the timeline, and fine-tune size, color and opacity in the Properties
          panel on the right.
        </p>
      </div>
    </div>
  );
}

function ShapeGlyph({ kind, color }: { kind: ShapeKind | 'tint'; color: string }) {
  if (kind === 'ellipse') {
    return (
      <div
        style={{ width: 40, height: 40, borderRadius: '50%', background: color, opacity: 0.9 }}
      />
    );
  }
  if (kind === 'line') {
    return <div style={{ width: 52, height: 8, borderRadius: 4, background: color }} />;
  }
  if (kind === 'tint') {
    return (
      <div
        style={{
          width: 56,
          height: 40,
          borderRadius: 6,
          background: color,
          opacity: 0.45,
          border: '1px dashed rgba(255,255,255,0.4)',
        }}
      />
    );
  }
  // rectangle
  return <div style={{ width: 52, height: 34, borderRadius: 7, background: color, opacity: 0.9 }} />;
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
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 0.5,
    color: 'var(--text-muted)',
    marginTop: 4,
  },
  swatchRow: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 7,
    border: '2px solid var(--border)',
    cursor: 'pointer',
    padding: 0,
  },
  customSwatch: {
    position: 'relative',
    width: 26,
    height: 26,
    borderRadius: 7,
    border: '1px dashed var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    overflow: 'hidden',
  },
  colorInput: { position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', border: 'none' },
  plus: { fontSize: 16, color: 'var(--text-muted)', lineHeight: 1, pointerEvents: 'none' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  tile: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    padding: '14px 6px 10px',
    borderRadius: 10,
    border: '1px solid var(--border)',
    background: 'var(--panel-2)',
    cursor: 'pointer',
    font: 'inherit',
  },
  tilePreview: { height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.2 },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: '4px 0 0' },
};
