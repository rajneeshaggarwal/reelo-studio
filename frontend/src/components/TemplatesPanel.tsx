import { TEMPLATES, type TemplateDef } from '../timeline/templates';

/**
 * Templates library — one tap lays down a ready-made, beat-synced arrangement.
 * Media templates re-time the project's existing clips onto the beat grid with
 * transitions; title templates build a colored title-card sequence. Applying
 * replaces the timeline as a single undoable step (Editor confirms first when
 * the timeline isn't empty).
 */
export default function TemplatesPanel({
  onApply,
}: {
  onApply: (tpl: TemplateDef) => void;
}) {
  return (
    <div style={styles.panel}>
      <div style={styles.panelHead}>
        <h3 style={styles.panelTitle}>Templates</h3>
      </div>

      <div style={styles.scroll}>
        {TEMPLATES.map((tpl) => (
          <button key={tpl.id} type="button" style={styles.card} onClick={() => onApply(tpl)}>
            <div style={styles.preview}>
              {tpl.palette.map((c, i) => (
                <div key={i} style={{ flex: 1, background: c }} />
              ))}
              <span style={styles.bpmBadge}>{tpl.bpm} BPM</span>
            </div>
            <div style={styles.body}>
              <div style={styles.name}>{tpl.name}</div>
              <div style={styles.desc}>{tpl.description}</div>
              <div style={styles.tags}>
                <span style={styles.tag}>{tpl.usesMedia ? 'Uses your clips' : 'Title cards'}</span>
                <span style={styles.tag}>{tpl.beatsPerCard} beats/cut</span>
              </div>
            </div>
          </button>
        ))}

        <p style={styles.footnote}>
          Cuts land on the beat grid. Add a music track at the matching BPM and the
          edits line up to the beat. Everything stays fully editable afterwards.
        </p>
      </div>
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
    gap: 10,
    overflow: 'hidden',
  },
  panelHead: { display: 'flex', alignItems: 'center', minHeight: 28 },
  panelTitle: { fontSize: 13.5, fontWeight: 600, letterSpacing: -0.2 },
  scroll: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 },
  card: {
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    padding: 0,
    border: '1px solid var(--border)',
    borderRadius: 10,
    overflow: 'hidden',
    background: 'var(--panel-2)',
    cursor: 'pointer',
    textAlign: 'left',
    font: 'inherit',
  },
  preview: {
    position: 'relative',
    display: 'flex',
    height: 64,
    width: '100%',
  },
  bpmBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    fontSize: 10,
    fontWeight: 700,
    color: '#fff',
    background: 'rgba(0,0,0,0.55)',
    padding: '2px 6px',
    borderRadius: 5,
  },
  body: { display: 'flex', flexDirection: 'column', gap: 4, padding: 10 },
  name: { fontSize: 13, fontWeight: 700, color: 'var(--text)' },
  desc: { fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.4 },
  tags: { display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' },
  tag: {
    fontSize: 10,
    fontWeight: 600,
    color: 'var(--text-muted)',
    background: 'var(--panel)',
    border: '1px solid var(--border)',
    borderRadius: 5,
    padding: '2px 6px',
  },
  footnote: { fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5, margin: 0, flexShrink: 0 },
};
