import { useMemo, useState } from 'react';
import AppLayout from '../components/AppLayout';

interface Template {
  id: string;
  title: string;
  category: string;
  ratio: string;
  durationSec: number;
  gradient: string;
}

const CATEGORIES = [
  'All',
  'Social',
  'Marketing',
  'Intro',
  'Slideshow',
  'Gaming',
  'Education',
] as const;

const TEMPLATES: Template[] = [
  { id: 't1', title: 'Bold Promo', category: 'Marketing', ratio: '16:9', durationSec: 30, gradient: 'linear-gradient(135deg,#7c5cfc,#e255a0)' },
  { id: 't2', title: 'Reel Story', category: 'Social', ratio: '9:16', durationSec: 15, gradient: 'linear-gradient(135deg,#e255a0,#ffb86b)' },
  { id: 't3', title: 'Clean Intro', category: 'Intro', ratio: '16:9', durationSec: 8, gradient: 'linear-gradient(135deg,#45d6a3,#7c5cfc)' },
  { id: 't4', title: 'Photo Slideshow', category: 'Slideshow', ratio: '1:1', durationSec: 20, gradient: 'linear-gradient(135deg,#7c5cfc,#45d6a3)' },
  { id: 't5', title: 'Stream Starting', category: 'Gaming', ratio: '16:9', durationSec: 60, gradient: 'linear-gradient(135deg,#ff5c7a,#7c5cfc)' },
  { id: 't6', title: 'Lesson Recap', category: 'Education', ratio: '16:9', durationSec: 45, gradient: 'linear-gradient(135deg,#5c8bfc,#45d6a3)' },
  { id: 't7', title: 'Product Drop', category: 'Marketing', ratio: '1:1', durationSec: 12, gradient: 'linear-gradient(135deg,#e255a0,#7c5cfc)' },
  { id: 't8', title: 'Quick Tips', category: 'Social', ratio: '9:16', durationSec: 18, gradient: 'linear-gradient(135deg,#ffb86b,#e255a0)' },
  { id: 't9', title: 'Minimal Title', category: 'Intro', ratio: '16:9', durationSec: 6, gradient: 'linear-gradient(135deg,#a59fb8,#7c5cfc)' },
];

export default function TemplatesGallery() {
  const [active, setActive] = useState<(typeof CATEGORIES)[number]>('All');

  const visible = useMemo(
    () =>
      active === 'All'
        ? TEMPLATES
        : TEMPLATES.filter((t) => t.category === active),
    [active],
  );

  return (
    <AppLayout>
      <main style={styles.main}>
        <h1 style={styles.h1}>Templates</h1>
        <p className="muted" style={{ marginTop: 6 }}>
          Start from a ready-made design.
        </p>

        <div style={styles.chips}>
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              className={`chip${active === c ? ' active' : ''}`}
              onClick={() => setActive(c)}
            >
              {c}
            </button>
          ))}
        </div>

        <div style={styles.grid}>
          {visible.map((t) => (
            <div key={t.id} className="card" style={styles.card}>
              <div style={{ ...styles.thumb, background: t.gradient }}>
                <span style={styles.ratioTag}>{t.ratio}</span>
                <span style={styles.durTag}>{t.durationSec}s</span>
              </div>
              <div style={styles.meta}>
                <div style={styles.title}>{t.title}</div>
                <div className="dim" style={{ fontSize: 12 }}>
                  {t.category}
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>
    </AppLayout>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: { minHeight: '100%', background: 'var(--rail)' },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: 24,
    padding: '16px 32px',
    borderBottom: '1px solid var(--border)',
    background: 'var(--panel)',
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    fontWeight: 700,
    fontSize: 18,
  },
  logoDot: {
    width: 14,
    height: 14,
    borderRadius: 4,
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
  },
  nav: { display: 'flex', gap: 18, marginLeft: 12 },
  navLink: { color: 'var(--text-muted)', fontWeight: 600, fontSize: 14 },
  main: { maxWidth: 1080, margin: '0 auto', padding: '40px 32px 80px' },
  h1: { fontSize: 28 },
  chips: { display: 'flex', gap: 10, marginTop: 24, flexWrap: 'wrap' },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: 18,
    marginTop: 28,
  },
  card: { overflow: 'hidden' },
  thumb: {
    height: 130,
    position: 'relative',
    display: 'flex',
    alignItems: 'flex-end',
    padding: 10,
  },
  ratioTag: {
    position: 'absolute',
    top: 8,
    left: 8,
    fontSize: 11,
    fontWeight: 700,
    background: 'rgba(0,0,0,0.35)',
    padding: '3px 8px',
    borderRadius: 999,
  },
  durTag: {
    fontSize: 11,
    fontWeight: 700,
    background: 'rgba(0,0,0,0.35)',
    padding: '3px 8px',
    borderRadius: 999,
  },
  meta: { padding: '12px 14px' },
  title: { fontWeight: 600, fontSize: 15, marginBottom: 2 },
};
