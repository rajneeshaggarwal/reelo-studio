import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';

const ROLE_LABEL: Record<string, string> = {
  ADMIN: 'Administrator',
  EDITOR: 'Editor',
  VIEWER: 'Viewer',
};

/** First-run administrator bootstrap and normal sign-in screen. */
export default function AuthScreen({ apiError }: { apiError?: string | null }) {
  const { initialized, login, setup, refresh } = useAuth();
  const isSetup = !initialized;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(apiError ?? null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (isSetup && password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      if (isSetup) {
        await setup(name.trim(), email.trim(), password);
      } else {
        await login(email.trim(), password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
      setBusy(false);
    }
  }

  return (
    <div style={styles.page}>
      <div style={styles.shell}>
        <section style={styles.hero}>
          <div style={styles.brandRow}>
            <span style={styles.logo}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="#fff">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
            <span style={styles.brandName}>Reelo</span>
            <span style={styles.edition}>SELF-HOSTED</span>
          </div>
          <h1 style={styles.heroTitle}>Video editing,<br />under your control.</h1>
          <p style={styles.heroText}>
            A self-hosted workspace for teams that need accountable collaboration,
            role-based access and a complete audit trail.
          </p>
          <div style={styles.points}>
            <div style={styles.point}><span style={styles.tick}>✓</span> Role-based access for admins, editors and viewers</div>
            <div style={styles.point}><span style={styles.tick}>✓</span> Encrypted provider credentials at rest</div>
            <div style={styles.point}><span style={styles.tick}>✓</span> Audited sign-ins, edits, exports and user changes</div>
            <div style={styles.point}><span style={styles.tick}>✓</span> Hardened sessions with CSRF protection and lockout</div>
          </div>
          <div style={styles.heroFoot}>Private by architecture · No external identity provider required</div>
        </section>

        <section style={styles.panel}>
          <div style={styles.panelHead}>
            <div style={styles.eyebrow}>{isSetup ? 'FIRST-RUN SETUP' : 'SECURE SIGN IN'}</div>
            <h2 style={styles.title}>{isSetup ? 'Create the workspace' : 'Welcome back'}</h2>
            <p style={styles.subtitle}>
              {isSetup
                ? 'The first account becomes the workspace administrator. You can invite the rest of your team afterwards.'
                : 'Sign in with the account your workspace administrator created for you.'}
            </p>
          </div>

          {error && <div role="alert" style={styles.error}>{error}</div>}

          <form onSubmit={handleSubmit} style={styles.form}>
            {isSetup && (
              <div className="field">
                <label htmlFor="auth-name">Full name</label>
                <input id="auth-name" className="input" autoComplete="name" required maxLength={100}
                  placeholder="e.g. Asha Verma" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            )}
            <div className="field">
              <label htmlFor="auth-email">Work email</label>
              <input id="auth-email" className="input" type="email" autoComplete="username" required
                placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <input id="auth-password" className="input" type="password" autoComplete={isSetup ? 'new-password' : 'current-password'}
                required maxLength={128} placeholder={isSetup ? 'Minimum 12 characters' : 'Enter your password'}
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {isSetup && (
              <>
                <div style={styles.policy}>
                  12–128 characters, including uppercase, lowercase, a number and a symbol.
                </div>
                <div className="field">
                  <label htmlFor="auth-confirm">Confirm password</label>
                  <input id="auth-confirm" className="input" type="password" autoComplete="new-password" required
                    placeholder="Repeat the password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </div>
              </>
            )}
            <button type="submit" className="btn btn-primary" style={styles.submit} disabled={busy}>
              {busy ? 'Please wait…' : isSetup ? 'Create administrator account' : 'Sign in'}
            </button>
          </form>

          <div style={styles.panelFoot}>
            {isSetup
              ? 'Already initialized on another instance? Make sure you are pointing at the right backend.'
              : 'Sessions expire automatically. Repeated failed sign-ins temporarily lock the account.'}
            {apiError && (
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} onClick={() => { setError(null); void refresh(); }}>
                Retry connection
              </button>
            )}
          </div>
          {!isSetup && (
            <div style={styles.roles}>
              {Object.entries(ROLE_LABEL).map(([role, label]) => (
                <span key={role} style={styles.roleChip}>{label}</span>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    background:
      'radial-gradient(1100px 600px at 12% 8%, rgba(124,92,252,0.22), transparent 60%), ' +
      'radial-gradient(900px 520px at 92% 96%, rgba(226,85,160,0.14), transparent 60%), #120f1a',
  },
  shell: {
    width: '100%',
    maxWidth: 1040,
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.08fr) minmax(0, 0.92fr)',
    border: '1px solid var(--border)',
    borderRadius: 20,
    overflow: 'hidden',
    background: 'var(--surface)',
    boxShadow: '0 30px 80px rgba(0,0,0,0.5)',
  },
  hero: {
    padding: '48px 46px',
    background:
      'linear-gradient(155deg, rgba(124,92,252,0.22), rgba(36,31,48,0.55) 45%, rgba(226,85,160,0.12))',
    display: 'flex',
    flexDirection: 'column',
    borderRight: '1px solid var(--border)',
  },
  brandRow: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 56 },
  logo: {
    width: 30, height: 30, borderRadius: 9,
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  },
  brandName: { fontSize: 20, fontWeight: 700, letterSpacing: -0.2 },
  edition: {
    fontSize: 9.5, fontWeight: 800, letterSpacing: 1.3, color: '#d9d0ff',
    border: '1px solid rgba(124,92,252,0.55)', background: 'rgba(124,92,252,0.16)',
    borderRadius: 5, padding: '3px 7px',
  },
  heroTitle: { fontSize: 42, lineHeight: 1.08, letterSpacing: -1.4, fontWeight: 700 },
  heroText: { margin: '20px 0 30px', color: 'var(--text-muted)', fontSize: 15.5, lineHeight: 1.65, maxWidth: 430 },
  points: { display: 'flex', flexDirection: 'column', gap: 14 },
  point: { display: 'flex', gap: 11, alignItems: 'flex-start', fontSize: 14, color: '#d6d0e4', lineHeight: 1.45 },
  tick: {
    width: 20, height: 20, flexShrink: 0, borderRadius: 999,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(69,214,163,0.14)', color: 'var(--success)', fontSize: 12, fontWeight: 800,
  },
  heroFoot: { marginTop: 'auto', paddingTop: 46, fontSize: 12, color: 'var(--text-dim)', letterSpacing: 0.2 },
  panel: { padding: '48px 44px', background: '#1b1726', display: 'flex', flexDirection: 'column', justifyContent: 'center' },
  panelHead: { marginBottom: 24 },
  eyebrow: { color: '#b9a8ff', fontSize: 10.5, fontWeight: 800, letterSpacing: 1.5 },
  title: { fontSize: 27, letterSpacing: -0.5, marginTop: 9 },
  subtitle: { color: 'var(--text-muted)', fontSize: 14, lineHeight: 1.6, marginTop: 10 },
  error: {
    background: 'rgba(255,92,122,0.11)', border: '1px solid rgba(255,92,122,0.35)',
    color: '#ffc2cd', padding: '11px 13px', borderRadius: 8, fontSize: 13.5,
    marginBottom: 18, lineHeight: 1.45,
  },
  form: { display: 'flex', flexDirection: 'column', gap: 15 },
  policy: { fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.5, marginTop: -7 },
  submit: { width: '100%', padding: '12px 16px', fontSize: 14.5, marginTop: 6 },
  panelFoot: { marginTop: 24, fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.55 },
  roles: { display: 'flex', gap: 7, marginTop: 18, flexWrap: 'wrap' },
  roleChip: {
    fontSize: 11.5, color: 'var(--text-muted)', border: '1px solid var(--border)',
    borderRadius: 999, padding: '3px 10px', background: 'var(--panel)',
  },
};
