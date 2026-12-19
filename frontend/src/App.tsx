import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import AuthScreen from './components/AuthScreen';
import ProjectHome from './pages/ProjectHome';
import TemplatesGallery from './pages/TemplatesGallery';
import Editor from './pages/Editor';
import AdminPage from './pages/AdminPage';

export default function App() {
  const { loading, error, initialized, user, refresh } = useAuth();

  if (loading) {
    return (
      <div style={styles.center}>
        <div style={styles.logo}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z" /></svg>
        </div>
        <div style={{ fontWeight: 700, fontSize: 18 }}>Reelo</div>
        <div style={{ color: 'var(--text-dim)', fontSize: 13 }}>Checking your secure session…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={styles.center}>
        <div role="alert" style={styles.errorCard}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Cannot reach the Reelo API</div>
          <div style={{ color: 'var(--text-muted)', fontSize: 13.5, lineHeight: 1.55 }}>{error}</div>
          <div style={{ color: 'var(--text-dim)', fontSize: 12.5, marginTop: 10 }}>
            Make sure the backend is running on port 8080, then retry.
          </div>
          <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 18 }} onClick={() => void refresh()}>Retry connection</button>
        </div>
      </div>
    );
  }

  if (!initialized || !user) {
    return <AuthScreen />;
  }

  return (
    <Routes>
      <Route path="/" element={<ProjectHome />} />
      <Route path="/templates" element={<TemplatesGallery />} />
      <Route path="/editor/:projectId" element={<Editor />} />
      <Route path="/admin" element={user.role === 'ADMIN' ? <AdminPage /> : <Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

const styles: Record<string, React.CSSProperties> = {
  center: { minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  logo: { width: 38, height: 38, borderRadius: 11, background: 'linear-gradient(135deg, var(--purple), var(--pink))', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  errorCard: { maxWidth: 460, width: '100%', background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 14, padding: 28, boxShadow: 'var(--shadow)' },
};
