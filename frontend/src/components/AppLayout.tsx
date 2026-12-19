import Sidebar from './Sidebar';

/** Shell with the persistent left navigation sidebar + scrollable content area. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div style={styles.shell}>
      <Sidebar />
      <div style={styles.content}>{children}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'flex',
    height: '100vh',
    background: 'var(--rail)',
    overflow: 'hidden',
  },
  content: { flex: 1, minWidth: 0, overflowY: 'auto' },
};
