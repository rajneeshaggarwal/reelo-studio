import { useEffect, useState } from 'react';
import {
  getProviders,
  connectProvider,
  disconnectProvider,
  startOAuth,
  getOAuthStatus,
  ApiError,
  type ProviderStatus,
} from '../api/client';

interface SettingsModalProps {
  onClose: () => void;
}

interface Provider {
  id: string;
  name: string;
  sub: string;
  mark: string;
  active: boolean; // false → "Coming soon"
}

type Method = 'account' | 'key';

const PROVIDERS: Provider[] = [
  { id: 'anthropic', name: 'Anthropic', sub: 'Claude', mark: '✦', active: true },
  { id: 'openai', name: 'OpenAI', sub: 'GPT', mark: '◍', active: false },
  { id: 'gemini', name: 'Google', sub: 'Gemini', mark: '✧', active: false },
  { id: 'mistral', name: 'Mistral', sub: 'AI', mark: '▲', active: false },
  { id: 'deepseek', name: 'DeepSeek', sub: 'AI', mark: '◆', active: false },
  { id: 'openrouter', name: 'OpenRouter', sub: 'Router', mark: '⇄', active: false },
];

const METHOD_HELP: Record<Method, { placeholder: string; hint: string }> = {
  account: {
    placeholder: 'sk-ant-oat01-…',
    hint: 'Use your existing Claude subscription. Get a token from your account — e.g. run `ant auth login`, then `ant auth print-credentials --access-token`, and paste it here.',
  },
  key: {
    placeholder: 'sk-ant-…',
    hint: 'Paste an API key from console.anthropic.com.',
  },
};

export default function SettingsModal({ onClose }: SettingsModalProps) {
  const [status, setStatus] = useState<Record<string, ProviderStatus>>({});
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>('account');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [oauthNote, setOauthNote] = useState<string | null>(null);

  async function refresh() {
    try {
      setStatus(await getProviders());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load providers');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  function openSetup(id: string) {
    setExpanded(id);
    setMethod('account');
    setValue('');
    setError(null);
  }

  async function handleSave(id: string) {
    const v = value.trim();
    if (!v) return;
    // Client-side nudge: Anthropic credentials are sk-ant-… — catch obvious mistakes early.
    if (id === 'anthropic' && !v.startsWith('sk-ant-')) {
      setError('That doesn’t look like an Anthropic credential. It should start with "sk-ant-api" (API key) or "sk-ant-oat" (account token).');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await connectProvider(id, method, v);
      // The backend live-verifies Anthropic on connect. If it failed, keep the
      // form open and show why, rather than reporting a false "connected".
      if (result.verified === false) {
        setError(result.verifyError ?? 'Could not verify the credential.');
        await refresh();
        return;
      }
      setValue('');
      setExpanded(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to connect');
    } finally {
      setSaving(false);
    }
  }

  async function handleSignIn(id: string) {
    setSigningIn(true);
    setOauthNote(null);
    setError(null);
    try {
      const { sessionId, authorizeUrl } = await startOAuth(id);
      const popup = window.open(authorizeUrl, 'reelo-signin', 'width=520,height=720');
      // Poll for completion while the user authorizes in the popup.
      const started = Date.now();
      const tick = async () => {
        if (Date.now() - started > 180_000) {
          setSigningIn(false);
          setOauthNote('Sign-in timed out. Please try again.');
          return;
        }
        try {
          const st = await getOAuthStatus(sessionId);
          if (st.status === 'done') {
            popup?.close();
            setSigningIn(false);
            setExpanded(null);
            await refresh();
            return;
          }
          if (st.status === 'error') {
            setSigningIn(false);
            setOauthNote(st.error || 'Sign-in failed.');
            return;
          }
        } catch {
          /* keep polling */
        }
        window.setTimeout(() => void tick(), 1500);
      };
      window.setTimeout(() => void tick(), 1500);
    } catch (e) {
      setSigningIn(false);
      if (e instanceof ApiError && e.status === 409) {
        setOauthNote(
          "Browser sign-in isn't configured for Anthropic — they don't offer a public " +
            'third-party sign-in. Paste your account token below, or set OAuth client details ' +
            'in the server config (app.oauth.anthropic.*).',
        );
      } else {
        setOauthNote(e instanceof Error ? e.message : 'Could not start sign-in.');
      }
    }
  }

  async function handleDisconnect(id: string) {
    setSaving(true);
    try {
      await disconnectProvider(id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to disconnect');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <button type="button" style={styles.close} onClick={onClose} aria-label="Close">
          ✕
        </button>

        <h2 style={styles.title}>Connect your AI provider</h2>
        <p style={styles.subtitle}>
          Reelo's AI Magic Edit turns your commands into edits. Connect with your existing
          subscription (account) or an API key. Your credentials are stored locally and only sent
          to the provider — never to us.
        </p>

        {error && <div style={styles.error}>{error}</div>}

        <div style={styles.grid}>
          {PROVIDERS.map((p) => {
            const st = status[p.id];
            const connected = !!st?.connected;
            const isOpen = expanded === p.id;
            const methodLabel = st?.method === 'account' ? 'Account' : st?.method === 'key' ? 'API key' : '';
            return (
              <div key={p.id} style={{ ...styles.card, opacity: p.active ? 1 : 0.6 }}>
                <div style={styles.cardHead}>
                  <div>
                    <div style={styles.cardName}>{p.name}</div>
                    <div style={styles.cardSub}>{p.sub}</div>
                  </div>
                  <span style={styles.mark}>{p.mark}</span>
                </div>

                <span
                  style={{
                    ...styles.pill,
                    color: !p.active
                      ? 'var(--text-dim)'
                      : connected
                        ? 'var(--green, #45d6a3)'
                        : 'var(--warn, #f6b454)',
                    background: connected ? 'rgba(69,214,163,0.12)' : 'var(--panel-2)',
                  }}
                >
                  <span style={styles.dot} />
                  {!p.active
                    ? 'Coming soon'
                    : connected
                      ? `Connected · ${methodLabel}`
                      : 'Not connected'}
                </span>

                {isOpen && p.active ? (
                  <div style={styles.form}>
                    <div style={styles.seg}>
                      {(['account', 'key'] as Method[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMethod(m)}
                          style={{
                            ...styles.segBtn,
                            background: method === m ? 'var(--panel)' : 'transparent',
                            color: method === m ? 'var(--text)' : 'var(--text-muted)',
                            boxShadow: method === m ? '0 1px 2px rgba(0,0,0,0.35)' : 'none',
                          }}
                        >
                          {m === 'account' ? 'Sign in with account' : 'API key'}
                        </button>
                      ))}
                    </div>
                    {method === 'account' &&
                      (st?.oauthAvailable ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={styles.signin}
                            disabled={signingIn}
                            onClick={() => void handleSignIn(p.id)}
                          >
                            <span style={styles.signinMark}>✦</span>
                            {signingIn ? 'Waiting for sign-in…' : 'Sign in with Claude'}
                          </button>
                          {oauthNote && <p style={styles.note}>{oauthNote}</p>}
                          <div style={styles.orRow}>
                            <span style={styles.orLine} />
                            <span style={styles.orText}>or paste a token</span>
                            <span style={styles.orLine} />
                          </div>
                        </>
                      ) : (
                        <p style={styles.softNote}>
                          Connect with your existing Claude subscription by pasting your account
                          token below. (One-click browser sign-in activates when an OAuth client is
                          configured on the server.)
                        </p>
                      ))}
                    <input
                      type="password"
                      className="input"
                      placeholder={METHOD_HELP[method].placeholder}
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSave(p.id);
                      }}
                    />
                    <p style={styles.help}>{METHOD_HELP[method].hint}</p>
                    <div style={styles.formRow}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setExpanded(null);
                          setValue('');
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={saving || !value.trim()}
                        onClick={() => void handleSave(p.id)}
                      >
                        {saving ? 'Connecting…' : method === 'account' ? 'Connect account' : 'Save key'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={styles.setup}
                    disabled={!p.active || (loading && p.active)}
                    onClick={() => (connected ? void handleDisconnect(p.id) : openSetup(p.id))}
                  >
                    {!p.active ? 'Setup' : connected ? 'Disconnect' : 'Setup'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
    padding: 24,
  },
  modal: {
    position: 'relative',
    width: 900,
    maxWidth: '100%',
    maxHeight: '88vh',
    overflowY: 'auto',
    background: 'var(--panel)',
    border: '1px solid var(--border)',
    borderRadius: 16,
    padding: 32,
    boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
  },
  close: {
    position: 'absolute',
    top: 18,
    right: 18,
    background: 'transparent',
    border: 'none',
    color: 'var(--text-muted)',
    fontSize: 18,
    cursor: 'pointer',
  },
  title: { fontSize: 28, fontWeight: 800, letterSpacing: -0.5, overflowWrap: 'break-word' },
  subtitle: {
    marginTop: 10,
    fontSize: 14,
    lineHeight: 1.5,
    color: 'var(--text-muted)',
    maxWidth: 660,
    overflowWrap: 'break-word',
  },
  error: {
    marginTop: 16,
    padding: '8px 12px',
    borderRadius: 8,
    background: 'rgba(255,92,122,0.12)',
    color: 'var(--danger)',
    fontSize: 13,
  },
  grid: {
    marginTop: 24,
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
    gap: 16,
  },
  card: {
    border: '1px solid var(--border)',
    borderRadius: 14,
    padding: 20,
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
    background: 'var(--surface)',
  },
  cardHead: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' },
  cardName: { fontSize: 18, fontWeight: 700, lineHeight: 1.15 },
  cardSub: { fontSize: 18, fontWeight: 700, lineHeight: 1.15, color: 'var(--text)' },
  mark: { fontSize: 24, color: 'var(--text)' },
  pill: {
    alignSelf: 'flex-start',
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    fontSize: 12,
    fontWeight: 600,
    padding: '5px 10px',
    borderRadius: 999,
  },
  dot: { width: 7, height: 7, borderRadius: 4, background: 'currentColor' },
  setup: { width: '100%', marginTop: 'auto' },
  form: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 'auto' },
  seg: {
    display: 'flex',
    gap: 3,
    padding: 3,
    borderRadius: 9,
    background: 'var(--rail)',
    border: '1px solid var(--border)',
  },
  segBtn: {
    flex: 1,
    border: 'none',
    borderRadius: 6,
    padding: '6px 0',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
    font: 'inherit',
  },
  help: { margin: 0, fontSize: 11, lineHeight: 1.45, color: 'var(--text-dim)' },
  formRow: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  signin: { width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 },
  signinMark: { fontSize: 14 },
  note: {
    margin: 0,
    fontSize: 11,
    lineHeight: 1.45,
    color: 'var(--warn, #f6b454)',
  },
  softNote: {
    margin: 0,
    fontSize: 11,
    lineHeight: 1.5,
    color: 'var(--text-dim)',
  },
  orRow: { display: 'flex', alignItems: 'center', gap: 8 },
  orLine: { flex: 1, height: 1, background: 'var(--border)' },
  orText: { fontSize: 10, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 0.5 },
};
