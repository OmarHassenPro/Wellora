import { Routes, Route, Link, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import { useApp } from "./context/AppContext";
import Layout from "./components/shared/Layout";
import Auth from "./pages/Auth";
import { Brand, Empty, Icon, WorkingStatus } from "./components/shared/UI";
import ResetPassword from "./pages/ResetPassword";
import Terms from "./pages/Terms";

// Load page bundles on demand to keep the initial download small.
const Dashboard = lazy(() => import("./pages/Dashboard"));
// Load secondary screens only when their routes render.
const Onboarding = lazy(() => import("./pages/Onboarding"));
const Planner = lazy(() => import("./pages/Planner"));
const Recipes = lazy(() => import("./pages/Recipes"));
const Shopping = lazy(() => import("./pages/Shopping"));
const FoodLog = lazy(() => import("./pages/FoodLog"));
const Activity = lazy(() => import("./pages/Activity"));
const Progress = lazy(() => import("./pages/Progress"));
// Defer the account shell until a matching page actually needs it.
const AccountLayout = lazy(() => import("./components/account/AccountLayout"));
const Profile = lazy(() => import("./pages/Profile"));
const MyPlan = lazy(() => import("./pages/MyPlan"));
const Settings = lazy(() => import("./pages/Settings"));
const Admin = lazy(() => import("./pages/Admin"));
const Coach = lazy(() => import("./pages/Coach"));

// Keep browser navigation effects separate from the page components.
function RouteEffects() {
  const { pathname } = useLocation();
  // Query-only filter changes leave the scroll position intact.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${
      pathname === "/"
        ? "Welcome"
        : pathname
            .slice(1)
            .replace("-", " ")
            .replace(/^./, (c) => c.toUpperCase())
    } · Wellora`;
  }, [pathname]);
  // Navigation effects contribute no visible element to the page.
  return null;
}
export default function App() {
  const { ready, toast, dismissToast } = useApp();
  // Wait for session recovery before deciding which routes are accessible.
  if (!ready)
    return (
      <main className="session-loading">
        <div className="session-loading-content">
          <div aria-hidden="true">
            <Brand large />
          </div>
          <p role="status">Opening Wellora…</p>
          <div className="session-loading-track" aria-hidden="true" />
        </div>
      </main>
    );
  return (
    <>
      <RouteEffects />
      <Routes>
        <Route path="/" element={<Auth />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/terms" element={<Terms />} />
        <Route
          path="/onboarding"
          element={
            // Show a local fallback while the setup bundle loads.
            <Suspense
              fallback={<WorkingStatus>Opening profile setup…</WorkingStatus>}
            >
              <Onboarding />
            </Suspense>
          }
        />
        {/* Member routes share the same layout and access checks. */}
        <Route element={<Layout />}>
          <Route path="/today" element={<Dashboard />} />
          <Route path="/planner" element={<Planner />} />
          {/* The optional ID supports both browsing and direct recipe links. */}
          <Route path="/recipes/:recipeId?" element={<Recipes />} />
          <Route path="/shopping" element={<Shopping />} />
          {/* One shopping screen handles several starting tabs. */}
          <Route path="/pantry" element={<Shopping initialTab="pantry" />} />
          <Route
            path="/groceries"
            element={<Shopping initialTab="catalogue" />}
          />
          <Route path="/food-log" element={<FoodLog />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/progress" element={<Progress />} />
          <Route element={<AccountLayout />}>
            <Route path="/settings" element={<Settings />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/my-plan" element={<MyPlan />} />
          </Route>
          <Route path="/coach" element={<Coach />} />
          <Route path="/admin" element={<Admin />} />
          {/* Keep unmatched member URLs inside the shared layout. */}
          <Route
            path="*"
            element={
              <Empty
                title="This path is still growing"
                text="Let’s bring you back to somewhere familiar."
                action={
                  <Link to="/today" className="btn-primary">
                    Back to Today
                  </Link>
                }
              />
            }
          />
        </Route>
      </Routes>
      {/* Render notifications outside the changing route tree. */}
      {toast && (
        <div className="toast-message" role="status">
          <Icon name="check" />
          {toast.message}
          {toast.undo && (
            <button
              className="text-button"
              onClick={() => {
                // Run the saved action before dismissing its notification.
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
    </>
  );
}
