import { useState } from "react";
import { NavLink, Outlet, Link, Navigate, useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Brand, Icon, Dialog, Photo } from "./UI";
const nav = [
  ["/today", "Today", "home"],
  ["/planner", "Meal plan", "calendar"],
  ["/recipes", "Recipes", "book"],
  ["/shopping", "Shopping", "bag"],
  ["/food-log", "Food log", "food"],
  ["/activity", "Activity", "activity"],
  ["/progress", "Progress", "chart"],
];
export default function Layout() {
  const {
    user,
    logout,
    theme,
    setTheme,
    toast,
    dismissToast,
    storageError,
    updateUser,
  } = useApp();
  const [mobile, setMobile] = useState(false),
    [notifications, setNotifications] = useState(false),
    [menu, setMenu] = useState(false);
  const location = useLocation();
  if (!user) return <Navigate to="/" replace />;
  if (!user.onboarded) return <Navigate to="/onboarding" replace />;
  if (
    user.role === "admin" &&
    !["/admin", "/settings"].includes(location.pathname)
  )
    return <Navigate to="/admin" replace />;
  const links =
    user.role === "admin"
      ? [
          ["/admin", "Admin", "shield"],
          ["/settings", "Settings", "settings"],
        ]
      : nav;
  const unread = user.notifications.filter((n) => !n.read).length;
  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="site-header">
        <div className="nav-inner">
          <Link to="/today" aria-label="Wellora home">
            <Brand />
          </Link>
          <nav className="desktop-nav" aria-label="Main navigation">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="nav-tools">
            <button
              className="icon-btn"
              title={`Theme: ${theme}. Change theme`}
              aria-label={`Change theme, currently ${theme}`}
              onClick={() =>
                setTheme(
                  document.documentElement.dataset.theme === "dark"
                    ? "light"
                    : "dark",
                )
              }
            >
              <Icon name={theme === "dark" ? "moon" : "sun"} />
            </button>
            <button
              className="icon-btn notification-button"
              aria-label={`Notifications, ${unread} unread`}
              onClick={() => setNotifications(true)}
            >
              <Icon name="bell" />
              {unread > 0 && <i />}
            </button>
            <div className="profile-menu">
              <button
                className="avatar"
                aria-label="Account menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                {user.profile?.avatar ? (
                  <Photo id={user.profile.avatar} alt="Profile" />
                ) : (
                  user.firstName[0] + user.lastName[0]
                )}
              </button>
              {menu && (
                <>
                  <button
                    className="menu-backdrop"
                    aria-label="Close account menu"
                    onClick={() => setMenu(false)}
                  />
                  <div className="account-dropdown">
                    <strong>
                      {user.firstName} {user.lastName}
                    </strong>
                    <small>{user.email}</small>
                    <Link to="/settings" onClick={() => setMenu(false)}>
                      <Icon name="settings" />
                      Settings
                    </Link>
                    {user.role === "admin" && (
                      <Link to="/admin" onClick={() => setMenu(false)}>
                        <Icon name="shield" />
                        Administration
                      </Link>
                    )}
                    <button onClick={logout}>
                      <Icon name="logout" />
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
            <button
              className="icon-btn mobile-toggle"
              aria-label={mobile ? "Close navigation" : "Open navigation"}
              aria-expanded={mobile}
              onClick={() => setMobile(!mobile)}
            >
              <Icon name={mobile ? "close" : "menu"} />
            </button>
          </div>
        </div>
        {mobile && (
          <nav className="mobile-nav" aria-label="Mobile navigation">
            {links.map(([to, label, icon]) => (
              <NavLink key={to} to={to} onClick={() => setMobile(false)}>
                <Icon name={icon} />
                {label}
              </NavLink>
            ))}
            <NavLink to="/settings" onClick={() => setMobile(false)}>
              <Icon name="settings" />
              Settings
            </NavLink>
            {user.role === "admin" && (
              <NavLink to="/admin" onClick={() => setMobile(false)}>
                <Icon name="shield" />
                Admin
              </NavLink>
            )}
          </nav>
        )}
      </header>
      <div className="demo-strip">
        <span>
          <span className="live-dot" /> FRONTEND DEMO
        </span>
        <p>
          {user.id === "demo"
            ? "You’re exploring Amine’s sample journey."
            : "Your demo profile is saved on this browser."}{" "}
          Prices & nutrition are sample data.
        </p>
        <Link to="/settings">
          Manage demo <Icon name="arrow" size={14} />
        </Link>
      </div>
      {storageError && (
        <div className="alert-banner" role="alert">
          {storageError}
        </div>
      )}
      <main
        id="main-content"
        tabIndex={-1}
        className="app-main"
        key={location.pathname}
      >
        <Outlet />
      </main>
      <footer className="site-footer">
        <span>
          <Icon name="leaf" size={16} /> Wellora{" "}
          <span className="footer-motto">A little better, every day.</span>
        </span>
        <span>
          Made for everyday life in Tunisia <span aria-label="Tunisia">🇹🇳</span>
        </span>
      </footer>
      {toast && (
        <div className="toast-message" role="status">
          <Icon name="check" />
          {toast.message}
          {toast.undo && (
            <button
              className="text-button"
              onClick={() => {
                toast.undo();
                dismissToast();
              }}
            >
              Undo
            </button>
          )}
          <button
            className="icon-btn"
            aria-label="Dismiss notification"
            onClick={dismissToast}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      <Dialog
        show={notifications}
        onHide={() => setNotifications(false)}
        title="Your notifications"
      >
        <button
          className="text-button"
          onClick={() =>
            updateUser((u) => ({
              ...u,
              notifications: u.notifications.map((n) => ({ ...n, read: true })),
            }))
          }
        >
          Mark all as read
        </button>
        <div className="notification-list">
          {user.notifications.length ? (
            user.notifications.map((n) => (
              <button
                key={n.id}
                className={n.read ? "read" : ""}
                onClick={() =>
                  updateUser((u) => ({
                    ...u,
                    notifications: u.notifications.map((x) =>
                      x.id === n.id ? { ...x, read: true } : x,
                    ),
                  }))
                }
              >
                <span className="notification-mark">
                  <Icon name="leaf" />
                </span>
                <span>
                  <strong>{n.title}</strong>
                  <p>{n.text}</p>
                  <small>{n.date}</small>
                </span>
                {!n.read && <i />}
              </button>
            ))
          ) : (
            <p>You’re all caught up.</p>
          )}
        </div>
      </Dialog>
    </>
  );
}
