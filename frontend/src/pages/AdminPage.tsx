import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import AppLayout from '../components/AppLayout';
import { useAuth } from '../auth/AuthContext';
import {
  createUser,
  listAuditEvents,
  listUsers,
  resetUserPassword,
  updateUser,
  type AdminUser,
  type AuditEventItem,
  type UserRole,
} from '../api/client';

type Tab = 'users' | 'audit';

const ROLE_OPTIONS: { value: UserRole; label: string; hint: string }[] = [
  { value: 'ADMIN', label: 'Administrator', hint: 'Full access, users, settings and audit log' },
  { value: 'EDITOR', label: 'Editor', hint: 'Create and edit projects, media and exports' },
  { value: 'VIEWER', label: 'Viewer', hint: 'Read-only access to projects and files' },
];

const ROLE_LABEL: Record<UserRole, string> = {
  ADMIN: 'Administrator',
  EDITOR: 'Editor',
  VIEWER: 'Viewer',
};

const AUDIT_ACTIONS = [
  'auth.setup', 'auth.login', 'auth.logout', 'auth.password.changed',
  'user.created', 'user.updated', 'user.password_reset',
  'project.created', 'project.updated', 'project.deleted',
  'media.uploaded', 'media.deleted', 'export.started',
  'settings.provider.connected', 'settings.provider.disconnected',
];

function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function fmtDate(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/** ADMIN-only console: workspace membership, roles, lockout state and audit trail. */
export default function AdminPage() {
  const { user: me } = useAuth();
  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [audit, setAudit] = useState<AuditEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('EDITOR');
  const [creating, setCreating] = useState(false);

  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  const [auditAction, setAuditAction] = useState('');
  const [auditOutcome, setAuditOutcome] = useState('');

  async function loadUsers() {
    setUsers(await listUsers());
  }

  async function loadCurrent() {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'users') {
        await loadUsers();
      } else {
        setAudit(await listAuditEvents({
          limit: 250,
          action: auditAction || undefined,
          outcome: auditOutcome || undefined,
        }));
      }
    } catch (e) {
      setError(errText(e, 'Failed to load administration data'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCurrent();
    // Reload when switching tabs or changing audit filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, auditAction, auditOutcome]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createUser({ name: newName.trim(), email: newEmail.trim(), password: newUserPassword, role: newRole });
      setNotice(`Created ${created.email} as ${ROLE_LABEL[created.role]}. Share the initial password through a secure channel.`);
      setShowAdd(false);
      setNewName('');
      setNewEmail('');
      setNewUserPassword('');
      setNewRole('EDITOR');
      await loadUsers();
    } catch (err) {
      setError(errText(err, 'Failed to create user'));
    } finally {
      setCreating(false);
    }
  }

  async function handleRoleChange(u: AdminUser, role: UserRole) {
    if (role === u.role) return;
    const previous = users;
    setError(null);
    setNotice(null);
    setBusyId(u.id);
    try {
      const updated = await updateUser(u.id, { role });
      setUsers((cur) => cur.map((x) => (x.id === updated.id ? updated : x)));
      setNotice(`${updated.email} is now ${ROLE_LABEL[updated.role]}. Their existing sessions were revoked.`);
    } catch (err) {
      setUsers(previous);
      setError(errText(err, 'Failed to update role'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActive(u: AdminUser) {
    const next = !u.active;
    if (!confirm(`${next ? 'Reactivate' : 'Deactivate'} ${u.email}?${next ? '' : ' They will be signed out immediately.'}`)) return;
    setError(null);
    setNotice(null);
    setBusyId(u.id);
    try {
      const updated = await updateUser(u.id, { active: next });
      setUsers((cur) => cur.map((x) => (x.id === updated.id ? updated : x)));
      setNotice(next ? `${updated.email} reactivated.` : `${updated.email} deactivated and signed out.`);
    } catch (err) {
      setError(errText(err, 'Failed to update account status'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget || resetting) return;
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      await resetUserPassword(resetTarget.id, resetPassword);
      setNotice(`Password reset for ${resetTarget.email}. Existing sessions were revoked and lockout cleared.`);
      setResetTarget(null);
      setResetPassword('');
      await loadUsers();
    } catch (err) {
      setError(errText(err, 'Failed to reset password'));
    } finally {
      setResetting(false);
    }
  }

  return (
    <AppLayout>
      <main style={styles.main}>
        <div style={styles.headRow}>
          <div>
            <div style={styles.eyebrow}>WORKSPACE ADMINISTRATION</div>
            <h1 style={styles.h1}>Governance &amp; audit</h1>
            <p style={styles.sub}>
              Manage who can access Reelo and review every security-relevant action. Signed in as {me?.name} ({me ? ROLE_LABEL[me.role] : ''}).
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadCurrent()}>Refresh</button>
        </div>

        <div style={styles.tabs} role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'users'} style={{ ...styles.tab, ...(tab === 'users' ? styles.tabActive : {}) }} onClick={() => { setNotice(null); setError(null); setTab('users'); }}>
            Users <span style={styles.count}>{tab === 'users' ? users.length : ''}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'audit'} style={{ ...styles.tab, ...(tab === 'audit' ? styles.tabActive : {}) }} onClick={() => { setNotice(null); setError(null); setTab('audit'); }}>
            Audit log
          </button>
        </div>

        {notice && <div style={styles.notice} role="status">{notice}</div>}
        {error && <div style={styles.error} role="alert">{error}</div>}

        {tab === 'users' && (
          <>
            <div style={styles.summaryRow}>
              <div style={styles.summaryCard}><div style={styles.summaryNum}>{users.length}</div><div style={styles.summaryLabel}>Workspace users</div></div>
              <div style={styles.summaryCard}><div style={styles.summaryNum}>{users.filter((u) => u.active).length}</div><div style={styles.summaryLabel}>Active accounts</div></div>
              <div style={styles.summaryCard}><div style={styles.summaryNum}>{users.filter((u) => u.role === 'ADMIN' && u.active).length}</div><div style={styles.summaryLabel}>Active administrators</div></div>
              <div style={styles.summaryCard}><div style={styles.summaryNum}>{users.filter((u) => u.locked).length}</div><div style={styles.summaryLabel}>Locked accounts</div></div>
            </div>

            <div style={styles.sectionHead}>
              <div>
                <h2 style={styles.h2}>Team directory</h2>
                <p style={styles.small}>Roles are enforced by the API on every request. The last active administrator cannot be removed.</p>
              </div>
              {!showAdd && <button type="button" className="btn btn-primary btn-sm" onClick={() => { setShowAdd(true); setError(null); }}>+ Add user</button>}
            </div>

            {showAdd && (
              <form onSubmit={handleCreate} className="card" style={styles.addForm}>
                <h3 style={{ fontSize: 15, marginBottom: 4 }}>Add a workspace user</h3>
                <p style={{ ...styles.small, marginTop: 0, marginBottom: 16 }}>
                  Passwords must be 12–128 characters with uppercase, lowercase, a number and a symbol.
                </p>
                <div style={styles.formGrid}>
                  <div className="field"><label htmlFor="new-name">Full name</label><input id="new-name" className="input" required maxLength={100} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Priya Sharma" /></div>
                  <div className="field"><label htmlFor="new-email">Work email</label><input id="new-email" className="input" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="priya@company.com" /></div>
                  <div className="field"><label htmlFor="new-password">Initial password</label><input id="new-password" className="input" type="password" autoComplete="new-password" required value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} placeholder="Temporary strong password" /></div>
                  <div className="field"><label htmlFor="new-role">Role</label>
                    <select id="new-role" className="select" value={newRole} onChange={(e) => setNewRole(e.target.value as UserRole)}>
                      {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label} — {r.hint}</option>)}
                    </select>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={creating}>{creating ? 'Creating…' : 'Create user'}</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAdd(false)} disabled={creating}>Cancel</button>
                </div>
              </form>
            )}

            <div className="card" style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>User</th>
                    <th style={styles.th}>Role</th>
                    <th style={styles.th}>Status</th>
                    <th style={styles.th}>Last sign-in</th>
                    <th style={{ ...styles.th, textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {!loading && users.length === 0 && <tr><td colSpan={5} style={styles.empty}>No users found.</td></tr>}
                  {loading && <tr><td colSpan={5} style={styles.empty}>Loading users…</td></tr>}
                  {users.map((u) => {
                    const isSelf = u.id === me?.id;
                    const rowBusy = busyId === u.id;
                    return (
                      <tr key={u.id} style={{ opacity: u.active ? 1 : 0.58 }}>
                        <td style={styles.td}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={styles.avatar}>{initials(u.name)}</span>
                            <div>
                              <div style={{ fontWeight: 600 }}>{u.name} {isSelf && <span style={styles.you}>YOU</span>}</div>
                              <div style={styles.email}>{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td style={styles.td}>
                          <select className="select" style={styles.roleSelect} aria-label={`Role for ${u.email}`} value={u.role} disabled={isSelf || rowBusy}
                            onChange={(e) => void handleRoleChange(u, e.target.value as UserRole)}>
                            {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                          </select>
                        </td>
                        <td style={styles.td}>
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                            <span style={u.active ? styles.badgeOn : styles.badgeOff}>{u.active ? 'Active' : 'Deactivated'}</span>
                            {u.locked && <span style={styles.badgeLocked}>Locked</span>}
                          </div>
                        </td>
                        <td style={{ ...styles.td, color: 'var(--text-muted)', fontSize: 12.5 }}>{fmtDate(u.lastLoginAt)}</td>
                        <td style={{ ...styles.td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={rowBusy} onClick={() => { setResetTarget(u); setResetPassword(''); setError(null); setNotice(null); }}>Reset password</button>{' '}
                          <button type="button" className="btn btn-ghost btn-sm" disabled={isSelf || rowBusy} onClick={() => void handleToggleActive(u)}>
                            {u.active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div style={styles.roleGuide}>
              {ROLE_OPTIONS.map((r) => (
                <div key={r.value} style={styles.roleGuideItem}><strong>{r.label}</strong><span>{r.hint}</span></div>
              ))}
            </div>
          </>
        )}

        {tab === 'audit' && (
          <>
            <div style={styles.sectionHead}>
              <div>
                <h2 style={styles.h2}>Audit trail</h2>
                <p style={styles.small}>Newest first. Passwords, session tokens and provider credentials are never written to the audit log.</p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select className="select" style={styles.filter} aria-label="Filter by action" value={auditAction} onChange={(e) => setAuditAction(e.target.value)}>
                  <option value="">All actions</option>
                  {AUDIT_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <select className="select" style={styles.filter} aria-label="Filter by outcome" value={auditOutcome} onChange={(e) => setAuditOutcome(e.target.value)}>
                  <option value="">Any outcome</option>
                  <option value="SUCCESS">Success</option>
                  <option value="FAILURE">Failure</option>
                </select>
              </div>
            </div>
            <div className="card" style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Time</th>
                    <th style={styles.th}>Actor</th>
                    <th style={styles.th}>Action</th>
                    <th style={styles.th}>Resource</th>
                    <th style={styles.th}>Outcome</th>
                    <th style={styles.th}>Details</th>
                    <th style={styles.th}>Source IP</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && <tr><td colSpan={7} style={styles.empty}>Loading audit events…</td></tr>}
                  {!loading && audit.length === 0 && <tr><td colSpan={7} style={styles.empty}>No audit events match these filters.</td></tr>}
                  {!loading && audit.map((ev) => (
                    <tr key={ev.id}>
                      <td style={{ ...styles.td, whiteSpace: 'nowrap', fontSize: 12.5, color: 'var(--text-muted)' }}>{fmtDate(ev.occurredAt)}</td>
                      <td style={styles.td}>
                        <div style={{ fontSize: 13 }}>{ev.actorEmail ?? <span style={{ color: 'var(--text-dim)' }}>anonymous</span>}</div>
                        {ev.actorRole && <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2 }}>{ev.actorRole}</div>}
                      </td>
                      <td style={styles.td}><code style={styles.actionCode}>{ev.action}</code></td>
                      <td style={{ ...styles.td, fontSize: 12.5 }}>
                        {ev.resourceType && <span>{ev.resourceType}</span>}
                        {ev.resourceId && <div style={styles.resourceId}>{ev.resourceId}</div>}
                      </td>
                      <td style={styles.td}><span style={ev.outcome === 'SUCCESS' ? styles.badgeOn : styles.badgeFail}>{ev.outcome}</span></td>
                      <td style={{ ...styles.td, maxWidth: 360, fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.45 }}>{ev.details || '—'}</td>
                      <td style={{ ...styles.td, fontSize: 12, color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>{ev.ipAddress || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {resetTarget && (
          <div style={styles.modalBackdrop} role="dialog" aria-modal="true" aria-label="Reset password">
            <form onSubmit={handleReset} className="card" style={styles.modal}>
              <h3 style={{ fontSize: 17 }}>Reset password</h3>
              <p style={styles.small}>Set a new temporary password for <strong>{resetTarget.email}</strong>. This revokes all their sessions and clears any lockout.</p>
              <div className="field" style={{ marginTop: 16 }}>
                <label htmlFor="reset-password">New password</label>
                <input id="reset-password" className="input" type="password" autoComplete="new-password" required autoFocus
                  placeholder="12+ chars: upper, lower, number, symbol" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 18, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-sm" disabled={resetting} onClick={() => { setResetTarget(null); setResetPassword(''); }}>Cancel</button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={resetting}>{resetting ? 'Resetting…' : 'Reset password'}</button>
              </div>
            </form>
          </div>
        )}
      </main>
    </AppLayout>
  );
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('') || '?';
}

const styles: Record<string, React.CSSProperties> = {
  main: { padding: '34px 40px 60px', maxWidth: 1240, margin: '0 auto' },
  headRow: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 18, marginBottom: 22 },
  eyebrow: { fontSize: 10.5, fontWeight: 800, letterSpacing: 1.4, color: '#b9a8ff' },
  h1: { fontSize: 28, letterSpacing: -0.6, marginTop: 8 },
  h2: { fontSize: 16.5 },
  sub: { color: 'var(--text-muted)', marginTop: 8, fontSize: 13.5, lineHeight: 1.55 },
  small: { color: 'var(--text-muted)', fontSize: 12.5, lineHeight: 1.55, margin: '7px 0 0' },
  tabs: { display: 'flex', gap: 4, borderBottom: '1px solid var(--border)', marginBottom: 22 },
  tab: { background: 'transparent', border: 'none', borderBottom: '2px solid transparent', color: 'var(--text-muted)', padding: '10px 15px', fontSize: 14, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: -1 },
  tabActive: { color: 'var(--text)', borderBottomColor: 'var(--purple)' },
  count: { fontSize: 11, color: 'var(--text-dim)' },
  notice: { background: 'rgba(69,214,163,0.1)', border: '1px solid rgba(69,214,163,0.32)', color: '#b8f3df', borderRadius: 8, padding: '11px 14px', fontSize: 13.5, marginBottom: 16, lineHeight: 1.45 },
  error: { background: 'rgba(255,92,122,0.1)', border: '1px solid rgba(255,92,122,0.32)', color: '#ffc2cd', borderRadius: 8, padding: '11px 14px', fontSize: 13.5, marginBottom: 16, lineHeight: 1.45 },
  summaryRow: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 28 },
  summaryCard: { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, padding: '15px 18px' },
  summaryNum: { fontSize: 24, fontWeight: 700, letterSpacing: -0.5 },
  summaryLabel: { fontSize: 12, color: 'var(--text-muted)', marginTop: 3 },
  sectionHead: { display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, marginBottom: 14, flexWrap: 'wrap' },
  addForm: { padding: 20, marginBottom: 18 },
  formGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 },
  tableWrap: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', minWidth: 760 },
  th: { textAlign: 'left', fontSize: 10.5, fontWeight: 800, letterSpacing: 0.9, textTransform: 'uppercase', color: 'var(--text-dim)', padding: '13px 15px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' },
  td: { padding: '13px 15px', borderBottom: '1px solid rgba(58,51,80,0.55)', verticalAlign: 'middle', fontSize: 13.5 },
  empty: { padding: '34px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13.5 },
  avatar: { width: 34, height: 34, flexShrink: 0, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: '#e7defc', background: 'linear-gradient(135deg, rgba(124,92,252,0.55), rgba(226,85,160,0.45))' },
  email: { fontSize: 12, color: 'var(--text-muted)', marginTop: 2 },
  you: { fontSize: 9, fontWeight: 800, letterSpacing: 0.6, color: '#cbbdff', background: 'rgba(124,92,252,0.18)', borderRadius: 4, padding: '2px 5px', marginLeft: 4, verticalAlign: 'middle' },
  roleSelect: { width: 142, padding: '6px 8px', fontSize: 12.5 },
  badgeOn: { display: 'inline-block', fontSize: 10.5, fontWeight: 700, padding: '3px 8px', borderRadius: 999, color: '#9beed3', background: 'rgba(69,214,163,0.12)', border: '1px solid rgba(69,214,163,0.28)' },
  badgeOff: { display: 'inline-block', fontSize: 10.5, fontWeight: 700, padding: '3px 8px', borderRadius: 999, color: 'var(--text-muted)', background: 'rgba(165,159,184,0.1)', border: '1px solid var(--border)' },
  badgeLocked: { display: 'inline-block', fontSize: 10.5, fontWeight: 700, padding: '3px 8px', borderRadius: 999, color: '#ffd08a', background: 'rgba(255,184,107,0.12)', border: '1px solid rgba(255,184,107,0.3)' },
  badgeFail: { display: 'inline-block', fontSize: 10.5, fontWeight: 700, padding: '3px 8px', borderRadius: 999, color: '#ffb3c1', background: 'rgba(255,92,122,0.12)', border: '1px solid rgba(255,92,122,0.3)' },
  actionCode: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11.5, color: '#d7ccff', background: 'rgba(124,92,252,0.12)', padding: '3px 6px', borderRadius: 5, whiteSpace: 'nowrap' },
  resourceId: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 10.5, color: 'var(--text-dim)', marginTop: 2, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  roleGuide: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginTop: 24 },
  roleGuideItem: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', padding: '12px 14px', border: '1px solid var(--border)', borderRadius: 9, background: 'rgba(36,31,48,0.5)' },
  filter: { width: 190, padding: '7px 9px', fontSize: 12.5 },
  modalBackdrop: { position: 'fixed', inset: 0, background: 'rgba(9,7,15,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 },
  modal: { width: '100%', maxWidth: 440, padding: 24, background: 'var(--panel)', boxShadow: 'var(--shadow)' },
};
