import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import './Layout.css';

const NAV_ITEMS: Array<{ to: string; key: string; icon: string }> = [
  { to: '/', key: 'home', icon: '🏠' },
  { to: '/lending', key: 'lending', icon: '🔄' },
  { to: '/catalogue', key: 'catalogue', icon: '📚' },
  { to: '/members', key: 'members', icon: '🧑‍🤝‍🧑' },
  { to: '/reminders', key: 'reminders', icon: '🔔' },
  { to: '/stocktake', key: 'stocktake', icon: '📋' },
  { to: '/reports', key: 'reports', icon: '📊' },
  { to: '/import-export', key: 'importExport', icon: '📥' },
  { to: '/labels', key: 'labels', icon: '🏷️' },
  { to: '/opac', key: 'opac', icon: '🔎' },
  { to: '/backup', key: 'backup', icon: '💾' },
  { to: '/trash', key: 'trash', icon: '🗑️' },
  { to: '/settings', key: 'settings', icon: '⚙️' },
  { to: '/help', key: 'help', icon: '❓' },
];

export function Layout() {
  const { t, i18n } = useTranslation();
  const { currentStaff, logout } = useAuth();

  function toggleLanguage() {
    const next = i18n.language === 'ta' ? 'en' : 'ta';
    i18n.changeLanguage(next);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <a href="#main" className="visually-hidden">
          Skip to content
        </a>
        <div className="app-header-inner">
          <span className="app-logo">📖 {t('app.name')}</span>
          <div className="row">
            {currentStaff && (
              <span className="staff-badge" title={currentStaff.role}>
                {currentStaff.name}
              </span>
            )}
            <button type="button" className="ghost lang-toggle" onClick={toggleLanguage} aria-label="Switch language">
              {i18n.language === 'ta' ? 'EN' : 'தமிழ்'}
            </button>
            {currentStaff && (
              <button type="button" className="ghost" onClick={logout}>
                ⎋
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="app-body">
        <nav className="app-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span aria-hidden="true" className="nav-icon">
                {item.icon}
              </span>
              <span>{t(`nav.${item.key}`)}</span>
            </NavLink>
          ))}
        </nav>

        <main id="main" className="page" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
