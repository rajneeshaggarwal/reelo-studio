import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { listProjects, createProject, deleteProject } from '../api/client';
import AppLayout from '../components/AppLayout';
import { useAuth } from '../auth/AuthContext';
import type { Project } from '../types';

interface FormatOption {
  key: string;
  label: string;
  ratio: string;
  width: number;
  height: number;
  box: { w: number; h: number };
}

const FORMATS: FormatOption[] = [
  {
    key: '16:9',
    label: 'Widescreen',
    ratio: '16:9',
    width: 1920,
    height: 1080,
    box: { w: 96, h: 54 },
  },
  {
    key: '9:16',
    label: 'Vertical',
    ratio: '9:16',
    width: 1080,
    height: 1920,
    box: { w: 40, h: 71 },
  },
  {
    key: '1:1',
    label: 'Square',
    ratio: '1:1',
    width: 1080,
    height: 1080,
    box: { w: 64, h: 64 },
  },
];

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function ProjectHome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = user?.role !== 'VIEWER';
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    listProjects(ctrl.signal)
      .then((p) => setProjects(p))
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Failed to load projects');
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, []);

  async function handleCreate(format: FormatOption) {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const project = await createProject({
        name: 'Untitled video',
        width: format.width,
        height: format.height,
        fps: 30,
      });
      navigate(`/editor/${project.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create project');
      setCreating(false);
    }
  }

  async function handleDelete(id: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm('Delete this project? This cannot be undone.')) return;
    const prev = projects;
    setProjects((cur) => cur.filter((p) => p.id !== id));
    try {
      await deleteProject(id);
    } catch (err) {
      setProjects(prev);
      setError(err instanceof Error ? err.message : 'Failed to delete project');
    }
  }

  return (
    <AppLayout>
      <main style={styles.main}>
        {!canEdit ? (
          <section>
            <h1 style={styles.h1}>Projects</h1>
            <p className="muted" style={{ marginTop: 8, lineHeight: 1.55 }}>
              You have read-only access as a Viewer. You can preview and download existing projects,
              but creating, editing and exporting are restricted to Editors and Administrators.
            </p>
          </section>
        ) : (
        <section>
          <h1 style={styles.h1}>Create a new video</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            Pick a format to start editing.
          </p>

          <div style={styles.formatRow}>
            {FORMATS.map((f) => (
              <button
                key={f.key}
                type="button"
                className="card"
                style={styles.formatCard}
                disabled={creating}
                onClick={() => handleCreate(f)}
              >
                <div style={styles.formatPreview}>
                  <div
                    style={{
                      ...styles.formatBox,
                      width: f.box.w,
                      height: f.box.h,
                    }}
                  />
                </div>
                <div style={styles.formatLabel}>{f.label}</div>
                <div className="dim" style={{ fontSize: 12 }}>
                  {f.ratio} · {f.width}×{f.height}
                </div>
              </button>
            ))}
          </div>
        </section>
        )}

        {error && <div style={styles.error}>{error}</div>}

        <section style={{ marginTop: 40 }}>
          <div className="row">
            <h2 style={styles.h2}>Recent projects</h2>
            <div className="spacer" />
          </div>

          {loading ? (
            <p className="muted">Loading…</p>
          ) : projects.length === 0 ? (
            <p className="muted">
              {canEdit ? 'No projects yet. Create one above to get started.' : 'No projects have been shared with this workspace yet.'}
            </p>
          ) : (
            <div style={styles.grid}>
              {projects.map((p) => (
                <Link
                  key={p.id}
                  to={`/editor/${p.id}`}
                  className="card"
                  style={styles.projectCard}
                >
                  <div style={styles.thumb}>
                    <span style={styles.thumbRatio}>
                      {p.width}×{p.height}
                    </span>
                  </div>
                  <div style={styles.projectMeta}>
                    <div style={styles.projectName}>{p.name}</div>
                    <div className="dim" style={{ fontSize: 12 }}>
                      Edited {formatDate(p.updatedAt)}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      style={styles.deleteBtn}
                      onClick={(e) => handleDelete(p.id, e)}
                      aria-label={`Delete ${p.name}`}
                    >
                      Delete
                    </button>
                  )}
                </Link>
              ))}
            </div>
          )}
        </section>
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
  h2: { fontSize: 20 },
  formatRow: { display: 'flex', gap: 18, marginTop: 24, flexWrap: 'wrap' },
  formatCard: {
    width: 180,
    padding: 18,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    color: 'var(--text)',
    textAlign: 'center',
  },
  formatPreview: {
    height: 88,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formatBox: {
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
    borderRadius: 6,
  },
  formatLabel: { fontWeight: 600, fontSize: 15 },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: 18,
    marginTop: 18,
  },
  projectCard: {
    position: 'relative',
    overflow: 'hidden',
    color: 'var(--text)',
    display: 'block',
  },
  thumb: {
    height: 124,
    background:
      'repeating-linear-gradient(45deg, var(--surface), var(--surface) 12px, var(--panel-2) 12px, var(--panel-2) 24px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRatio: { color: 'var(--text-dim)', fontSize: 13, fontWeight: 600 },
  projectMeta: { padding: '12px 14px' },
  projectName: { fontWeight: 600, fontSize: 15, marginBottom: 2 },
  deleteBtn: { position: 'absolute', top: 8, right: 8 },
  error: {
    marginTop: 20,
    padding: '10px 14px',
    borderRadius: 8,
    background: 'rgba(255, 92, 122, 0.12)',
    color: 'var(--danger)',
    fontSize: 14,
  },
};
