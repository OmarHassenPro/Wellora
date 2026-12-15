import { Suspense, useEffect, useRef, useState } from "react";
import {
  NavLink,
  Outlet,
  Link,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { useApp } from "../../context/AppContext";
import { Brand, Icon, Dialog, Photo, PremiumBadge, WorkingStatus } from "./UI";
import ThemeControl from "./ThemeControl";
const inboxDestinations = {
  planner: ["/planner", "Open meal plan"],
  profile: ["/profile", "Open profile"],
};
const nav = [
  ["/today", "Today", "home"],
  ["/planner", "Meal plan", "calendar"],
  ["/recipes", "Recipes", "book"],
  ["/shopping", "Shopping", "bag"],
  ["/food-log", "Food log", "food"],
  ["/activity", "Activity", "steps"],
  ["/progress", "Progress", "chart"],
  ["/coach", "Coach", "spark"],
];
export default function Layout() {
  const { user, logout, storageError, mutate, refresh } = useApp();
  const [mobile, setMobile] = useState(false),
    [notifications, setNotifications] = useState(false),
    [menu, setMenu] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [savingRead, setSavingRead] = useState(false);
  const [inboxError, setInboxError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const mobileTrigger = useRef(null);
  const accountTrigger = useRef(null);
  const header = useRef(null);
  useEffect(() => {
    setMobile(false);
    setMenu(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!mobile) return;
    const closeOutside = (event) => {
      if (!header.current?.contains(event.target)) setMobile(false);
    };
    const desktop = window.matchMedia("(min-width: 901px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobile(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [mobile]);
  useEffect(() => {
    if (!mobile && !menu) return;
    const escape = (event) => {
      if (event.key === "Escape") {
        setMobile(false);
        setMenu(false);
        (mobile ? mobileTrigger : accountTrigger).current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [mobile, menu]);
  if (!user) return <Navigate to="/" replace />;
  if (
    user.role === "admin" &&
    !["/admin", "/settings", "/profile", "/my-plan"].includes(location.pathname)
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
  const inbox = unreadOnly
    ? user.notifications.filter((n) => !n.read)
    : user.notifications;
  async function markRead(ids) {
    if (!ids.length || savingRead) return;
    setSavingRead(true);
    setInboxError("");
    try {
      await mutate("/records/update", { readNotifications: ids });
      return true;
    } catch (error) {
      setInboxError(error.message);
    } finally {
      setSavingRead(false);
    }
  }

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
      <header className="site-header" ref={header}>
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
            <ThemeControl />
            <button
              className="icon-btn notification-button"
              aria-label={`Notifications, ${unread} unread`}
              aria-haspopup="dialog"
              onClick={() => {
                setMenu(false);
                setMobile(false);
                setUnreadOnly(false);
                setInboxError("");
                setNotifications(true);
              }}
            >
              <Icon name="bell" />
              {unread > 0 && (
                <span className="inbox-count" key={unread} aria-hidden="true">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </button>
            <div className="profile-menu">
              <button
                ref={accountTrigger}
                className="avatar"
                aria-label="Account menu"
                aria-expanded={menu}
                aria-controls={menu ? "account-options" : undefined}
                onClick={() => {
                  setMobile(false);
                  setMenu(!menu);
                }}
              >
                <Photo
                  id={user.profile?.avatar}
                  alt=""
                  eager
                  fallback={
                    user.firstName.slice(0, 1) + user.lastName.slice(0, 1)
                  }
                />
              </button>
              {menu && (
                <>
                  <button
                    className="menu-backdrop"
                    aria-label="Close account menu"
                    tabIndex={-1}
                    onClick={() => setMenu(false)}
                  />
                  <div className="account-dropdown" id="account-options">
                    <div className="account-dropdown-name">
                      <strong>
                        {user.firstName} {user.lastName}
                      </strong>
                      {user.membership?.tier === "pro" && <PremiumBadge />}
                    </div>
                    <small>{user.email}</small>
                    {user.role !== "admin" && (
                      <Link to="/profile" onClick={() => setMenu(false)}>
                        <Icon name="users" /> Profile
                      </Link>
                    )}
                    <Link to="/settings" onClick={() => setMenu(false)}>
                      <Icon name="settings" />
                      Settings
                    </Link>
                    <Link to="/my-plan" onClick={() => setMenu(false)}>
                      <Icon name="wallet" /> My plan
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
              ref={mobileTrigger}
              className="icon-btn mobile-toggle"
              aria-label={mobile ? "Close navigation" : "Open navigation"}
              aria-expanded={mobile}
              aria-controls={mobile ? "mobile-navigation" : undefined}
              onClick={() => {
                setMenu(false);
                setMobile(!mobile);
              }}
            >
              <Icon name={mobile ? "close" : "menu"} />
            </button>
          </div>
        </div>
        {mobile && (
          <nav
            className="mobile-nav"
            id="mobile-navigation"
            aria-label="Mobile navigation"
          >
            {links.map(([to, label, icon]) => (
              <NavLink key={to} to={to} onClick={() => setMobile(false)}>
                <Icon name={icon} />
                {label}
              </NavLink>
            ))}
            {user.role !== "admin" && (
              <>
                <NavLink to="/pantry" onClick={() => setMobile(false)}>
                  <Icon name="food" /> My kitchen
                </NavLink>
                <NavLink to="/profile" onClick={() => setMobile(false)}>
                  <Icon name="users" /> Profile
                </NavLink>
              </>
            )}
          </nav>
        )}
      </header>
      {user.role !== "admin" && (
        <nav
          className="mobile-shortcuts"
          aria-label="Daily shortcuts"
          inert={mobile}
        >
          {nav.slice(0, 4).map(([to, label, icon]) => (
            <NavLink key={to} to={to}>
              <Icon name={icon} size={17} />
              {label}
            </NavLink>
          ))}
        </nav>
      )}
      {user.demo && (
        <div className="demo-strip">
          <span>
            <span className="live-dot" /> SHARED CLASSROOM ACCOUNT
          </span>
          <p>
            John Smith is fictional. Changes are visible to everyone who signs
            in to this account.
          </p>
        </div>
      )}
      {!user.onboarded && (
        <div className="demo-strip">
          <p>
            Finish your profile to unlock personalised planning and progress
            check-ins.
          </p>
          <Link to="/profile">
            Finish setup <Icon name="arrow" size={14} />
          </Link>
        </div>
      )}
      {storageError && (
        <div className="alert-banner">
          <span role="alert">{storageError}</span>{" "}
          <button className="text-button" type="button" onClick={refresh}>
            Try again
          </button>
        </div>
      )}
      <main
        id="main-content"
        tabIndex={-1}
        className="app-main"
        key={location.pathname}
      >
        <Suspense fallback={<WorkingStatus>Loading this page…</WorkingStatus>}>
          <Outlet />
        </Suspense>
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
      <Dialog
        show={notifications}
        onHide={() => setNotifications(false)}
        title="Your notifications"
        scrollable
      >
        <div className="inbox-toolbar">
          <div
            className="inbox-filters"
            role="group"
            aria-label="Filter notifications"
          >
            <button
              aria-pressed={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
            >
              All
            </button>
            <button
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(true)}
            >
              Unread ({unread})
            </button>
          </div>
          <button
            className="text-button"
            disabled={!unread || savingRead}
            onClick={() =>
              markRead(
                user.notifications.filter((n) => !n.read).map((n) => n.id),
              )
            }
          >
            Mark all as read
          </button>
        </div>
        {inboxError && <p role="alert">{inboxError}</p>}
        <ul className="notification-list">
          {inbox.map((n) => {
            const checkIn = /^check-in(?:-|$)/.test(n.id);
            const destination = checkIn
              ? ["/progress", "Open progress"]
              : inboxDestinations[n.destination];
            return (
              <li key={n.id} className={n.read ? "" : "inbox-new"}>
                <span className="notification-mark">
                  <Icon name={checkIn ? "chart" : "leaf"} size={18} />
                </span>
                <div>
                  <strong>{n.title}</strong>
                  <p>{n.text}</p>
                  <small>{n.date}</small>
                  <div className="inbox-actions">
                    {destination && (
                      <button
                        className="text-button"
                        disabled={savingRead}
                        onClick={async () => {
                          if (!n.read && !(await markRead([n.id]))) return;
                          setNotifications(false);
                          navigate(destination[0]);
                        }}
                      >
                        {destination[1]} <Icon name="arrow" size={13} />
                      </button>
                    )}
                    {!n.read && (
                      <button
                        className="text-button"
                        disabled={savingRead}
                        onClick={() => markRead([n.id])}
                        aria-label={`Mark ${n.title} as read`}
                      >
                        Mark as read
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {!inbox.length && (
          <div className="inbox-empty" role="status">
            <Icon name="check" />
            <strong>
              {unreadOnly ? "You’re all caught up." : "No notifications yet."}
            </strong>
            {unreadOnly && user.notifications.length > 0 && (
              <button
                className="text-button"
                onClick={() => setUnreadOnly(false)}
              >
                View all notifications
              </button>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
