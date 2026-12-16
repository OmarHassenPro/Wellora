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
// Translate notification kinds into known application destinations.
const inboxDestinations = {
  planner: ["/planner", "Open meal plan"],
  profile: ["/profile", "Open profile"],
};
// Share route definitions across navigation layouts.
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
  // Read navigation identity and persistence status from shared state.
  const { user, logout, storageError, mutate, refresh } = useApp();
  const [mobile, setMobile] = useState(false),
    [notifications, setNotifications] = useState(false),
    [menu, setMenu] = useState(false);
  // Filtering unread items changes visibility without marking notifications as read.
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [savingRead, setSavingRead] = useState(false);
  // Keep notification failures next to the inbox.
  const [inboxError, setInboxError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  // Keep the trigger available for focus restoration when the mobile menu closes.
  const mobileTrigger = useRef(null);
  const accountTrigger = useRef(null);
  const header = useRef(null);
  // Synchronize navigation behavior with the active view.
  useEffect(() => {
    setMobile(false);
    setMenu(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!mobile) return;
    // Use the entire header as the menu boundary.
    const closeOutside = (event) => {
      if (!header.current?.contains(event.target)) setMobile(false);
    };
    // Clear the mobile menu when the viewport switches to desktop.
    const desktop = window.matchMedia("(min-width: 901px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobile(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    document.addEventListener("pointerdown", closeOutside);
    // Close the menu when keyboard focus moves outside the header.
    document.addEventListener("focusin", closeOutside);
    // Remove global listeners when this menu closes.
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [mobile]);
  useEffect(() => {
    // Listen for Escape only while a menu is visible.
    if (!mobile && !menu) return;
    const escape = (event) => {
      if (event.key === "Escape") {
        setMobile(false);
        setMenu(false);
        // Return keyboard focus to the button that opened this menu.
        (mobile ? mobileTrigger : accountTrigger).current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    // Avoid accumulating keyboard handlers as the menu opens and closes.
    return () => window.removeEventListener("keydown", escape);
  }, [mobile, menu]);
  // Replace the protected history entry to avoid a Back loop.
  if (!user) return <Navigate to="/" replace />;
  // Keep admins on management and account screens.
  if (
    user.role === "admin" &&
    !["/admin", "/settings", "/profile", "/my-plan"].includes(location.pathname)
  )
    return <Navigate to="/admin" replace />;
  // Build a separate navigation set for administrators.
  const links =
    user.role === "admin"
      ? [
          ["/admin", "Admin", "shield"],
          ["/settings", "Settings", "settings"],
        ]
      : nav;
  // Count unread items independently of the visible inbox filter.
  const unread = user.notifications.filter((n) => !n.read).length;
  const inbox = unreadOnly
    ? user.notifications.filter((n) => !n.read)
    : user.notifications;
  // Keep inbox errors separate from navigation and account actions.
  async function markRead(ids) {
    // Prevent overlapping requests from marking the same items twice.
    if (!ids.length || savingRead) return;
    setSavingRead(true);
    setInboxError("");
    try {
      // Send only affected IDs to avoid replacing unrelated notifications.
      await mutate("/records/update", { readNotifications: ids });
      return true;
    } catch (error) {
      // Leave unsuccessful updates visible for retry.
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
          // Move keyboard focus as well as scrolling to the content.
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
              // Close competing menus before opening the inbox.
              onClick={() => {
                setMenu(false);
                setMobile(false);
                setUnreadOnly(false);
                // Clear the previous notification error on reopening.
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
                // Keep account and mobile menus mutually exclusive.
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
                    // Dismiss the account menu when its backdrop is clicked.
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
              // Only reference the mobile panel while it exists.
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
          // Distinguish quick actions from the full navigation landmark.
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
              // Restore the complete list without changing read receipts.
              onClick={() => setUnreadOnly(false)}
            >
              All
            </button>
            <button
              // Expose the unread filter as a persistent toggle.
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
            // Handle check-in reminders separately from ordinary destinations.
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
                          // Wait for the read update before following the destination.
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
                        // Prevent another write while read status is syncing.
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
