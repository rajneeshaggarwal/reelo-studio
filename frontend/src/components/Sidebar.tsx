import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

type IconName = 'home' | 'folder' | 'grid' | 'palette' | 'image' | 'trash' | 'shield';

interface NavItem {
  label: string;
  icon: IconName;
  to?: string; // present = real route; absent = placeholder ("Soon")
}

const NAV: NavItem[] = [
  { label: 'Home', icon: 'home', to: '/' },
  { label: 'Projects', icon: 'folder', to: '/' },
  { label: 'Templates', icon: 'grid', to: '/templates' },
  { label: 'Brand kit', icon: 'palette' },
  { label: 'Stock library', icon: 'image' },
  { label: 'Trash', icon: 'trash' },
];

export default function Sidebar() {
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const items: NavItem[] = user?.role === 'ADMIN'
    ? [...NAV, { label: 'Administration', icon: 'shield', to: '/admin' }]
    : NAV;

  function isActive(item: NavItem): boolean {
    if (!item.to) return false;
    if (item.label === 'Templates') return pathname.startsWith('/templates');
    if (item.label === 'Administration') return pathname.startsWith('/admin');
    if (item.label === 'Home') return pathname === '/';
    return false;
  }

  return (
    <aside style={styles.sidebar}>
      <div style={styles.brand}>
        <span style={styles.logoDot}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="#fff">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
        <span style={styles.brandText}>Reelo</span>
      </div>

      <nav style={styles.nav}>
        {items.map((item) => {
          const active = isActive(item);
          const content = (
            <>
              <span style={{ display: 'flex', color: active ? 'var(--purple)' : 'var(--text-muted)' }}>
                <NavIcon name={item.icon} />
              </span>
              <span style={{ flex: 1 }}>{item.label}</span>
              {!item.to && <span style={styles.soon}>Soon</span>}
            </>
          );
          const rowStyle: React.CSSProperties = {
            background: active ? 'rgba(124,92,252,0.14)' : 'transparent',
            color: active ? 'var(--text)' : item.to ? 'var(--text-muted)' : 'var(--text-dim)',
            fontWeight: active ? 700 : 500,
            cursor: item.to ? 'pointer' : 'default',
          };
          return item.to ? (
            <Link key={item.label} to={item.to} style={{ ...styles.navItem, ...rowStyle }}>
              {content}
            </Link>
          ) : (
            <div key={item.label} style={{ ...styles.navItem, ...rowStyle }} aria-disabled>
              {content}
            </div>
          );
        })}
      </nav>

      <div style={styles.spacer} />

      <div style={styles.account}>
        <div style={styles.accountTop}>
          <span style={styles.avatar}>{initials(user?.name ?? '')}</span>
          <div style={{ minWidth: 0 }}>
            <div style={styles.accountName}>{user?.name}</div>
            <div style={styles.accountEmail}>{user?.email}</div>
          </div>
        </div>
        <div style={styles.accountBottom}>
          <span style={user?.role === 'ADMIN' ? styles.roleAdmin : styles.roleBadge}>
            {user?.role === 'ADMIN' ? 'ADMINISTRATOR' : user?.role}
          </span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" style={styles.signOut} onClick={() => void logout()}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="m16 17 5-5-5-5" />
            <path d="M21 12H9" />
          </svg>
          Sign out
        </button>
      </div>
    </aside>
  );
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join('') || '?';
}

function NavIcon({ name }: { name: IconName }) {
  const p = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  switch (name) {
    case 'home':
      return (
        <svg {...p}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V21h14V9.5" />
        </svg>
      );
    case 'folder':
      return (
        <svg {...p}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case 'grid':
      return (
        <svg {...p}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case 'palette':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="8.5" cy="10.5" r="1" />
          <circle cx="12" cy="8" r="1" />
          <circle cx="15.5" cy="10.5" r="1" />
        </svg>
      );
    case 'image':
      return (
        <svg {...p}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="m21 16-5-5L5 21" />
        </svg>
      );
    case 'trash':
      return (
        <svg {...p}>
          <path d="M4 7h16" />
          <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          <path d="M6 7v13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...p}>
          <path d="M12 3 4 6v6c0 5 3.4 8.2 8 9 4.6-.8 8-4 8-9V6l-8-3Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    default:
      return null;
  }
}

const styles: Record<string, React.CSSProperties> = {
  sidebar: {
    width: 232,
    flexShrink: 0,
    height: '100%',
    background: 'var(--panel)',
    borderRight: '1px solid var(--border)',
    display: 'flex',
    flexDirection: 'column',
    padding: 14,
    gap: 6,
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '6px 8px 14px',
  },
  logoDot: {
    width: 24,
    height: 24,
    borderRadius: 7,
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { fontWeight: 700, fontSize: 17 },
  nav: { display: 'flex', flexDirection: 'column', gap: 2 },
  navItem: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '9px 10px',
    borderRadius: 9,
    fontSize: 14,
    textDecoration: 'none',
  },
  soon: {
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: 0.4,
    color: 'var(--text-dim)',
    border: '1px solid var(--border)',
    borderRadius: 5,
    padding: '1px 5px',
  },
  spacer: { flex: 1 },
  account: {
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: 12,
    background: 'var(--panel-2)',
  },
  accountTop: { display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 },
  avatar: {
    width: 32, height: 32, flexShrink: 0, borderRadius: 999,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 11.5, fontWeight: 700, color: '#fff',
    background: 'linear-gradient(135deg, var(--purple), var(--pink))',
  },
  accountName: { fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  accountEmail: { fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 1 },
  accountBottom: { marginBottom: 9 },
  roleBadge: { fontSize: 9.5, fontWeight: 800, letterSpacing: 0.8, color: 'var(--text-muted)', border: '1px solid var(--border)', borderRadius: 5, padding: '2px 6px' },
  roleAdmin: { fontSize: 9.5, fontWeight: 800, letterSpacing: 0.8, color: '#d9d0ff', background: 'rgba(124,92,252,0.16)', border: '1px solid rgba(124,92,252,0.45)', borderRadius: 5, padding: '2px 6px' },
  signOut: { width: '100%' },
};
