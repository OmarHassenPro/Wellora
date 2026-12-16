import { Link, NavLink, Outlet } from "react-router-dom";
import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { Icon, Photo, Pill } from "../shared/UI";

// Keep identity and navigation visible while switching between account pages.
export default function AccountLayout() {
  const { user, logout } = useApp();
  // One toggle controls both the account summary and sign-out button.
  const [detailsOpen, setDetailsOpen] = useState(false);
  return (
    <div className="settings-layout account-layout">
      <aside className="panel settings-profile" data-details-open={detailsOpen}>
        <div className="settings-avatar">
          <Photo
            id={user.profile?.avatar}
            alt="Profile photo"
            eager
            // Initials fill the avatar space when the image is unavailable.
            fallback={user.firstName.slice(0, 1) + user.lastName.slice(0, 1)}
          />
        </div>
        <h2>
          {user.firstName} {user.lastName}
        </h2>
        <button
          type="button"
          className="account-details-toggle text-button"
          // Expose the collapsed account details state to screen readers.
          aria-expanded={detailsOpen}
          aria-controls="account-summary account-sign-out"
          onClick={() => setDetailsOpen(!detailsOpen)}
        >
          {detailsOpen ? "Hide details" : "Account details"}
        </button>
        <div id="account-summary" className="account-summary">
          <p className="muted">
            @{user.username}
            <br />
            {user.email}
          </p>
          <Pill>
            {user.demo
              ? "Shared classroom account"
              : user.role === "admin"
                ? "Administrator"
                : "Wellora member"}
          </Pill>
        </div>
        <nav className="settings-links" aria-label="Account settings">
          <NavLink to="/profile" end>
            <Icon name="users" size={17} />
            Profile
          </NavLink>
          <NavLink to="/settings" end>
            <Icon name="settings" size={17} />
            Settings
          </NavLink>
          <NavLink to="/my-plan" end>
            <Icon name="wallet" size={17} />
            My plan{" "}
            <small>{user.membership?.tier === "pro" ? "Pro" : "Free"}</small>
          </NavLink>
          {user.role !== "admin" && (
            <Link to="/coach">
              <Icon name="spark" size={17} />
              Coach
            </Link>
          )}
        </nav>
        <button id="account-sign-out" className="btn-soft" onClick={logout}>
          <Icon name="logout" size={16} /> Sign out
        </button>
      </aside>
      <div className="account-page">
        <Outlet />
      </div>
    </div>
  );
}
