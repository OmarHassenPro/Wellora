import { Routes, Route, Navigate, Link } from "react-router-dom";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useApp } from "./context/AppContext";
import Layout from "./components/Layout";
import Auth from "./pages/Auth";
import Onboarding from "./pages/Onboarding";
import Dashboard from "./pages/Dashboard";
import Planner from "./pages/Planner";
import Recipes from "./pages/Recipes";
import Shopping from "./pages/Shopping";
import FoodLog from "./pages/FoodLog";
import Activity from "./pages/Activity";
import Progress from "./pages/Progress";
import Settings from "./pages/Settings";
import Admin from "./pages/Admin";
import { Brand, Empty } from "./components/UI";
import ResetPassword from "./pages/ResetPassword";
import Coach from "./pages/Coach";
function RouteEffects() {
  const { pathname } = useLocation();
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
  return null;
}
export default function App() {
  const { ready } = useApp();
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
        <Route path="/onboarding" element={<Onboarding />} />
        <Route element={<Layout />}>
          <Route path="/today" element={<Dashboard />} />
          <Route path="/planner" element={<Planner />} />
          <Route path="/recipes" element={<Recipes />} />
          <Route path="/shopping" element={<Shopping />} />
          <Route path="/pantry" element={<Shopping initialTab="pantry" />} />
          <Route
            path="/groceries"
            element={<Shopping initialTab="catalogue" />}
          />
          <Route path="/food-log" element={<FoodLog />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/profile" element={<Settings profileFirst />} />
          <Route path="/coach" element={<Coach />} />
          <Route path="/admin" element={<Admin />} />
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
    </>
  );
}
