import { createContext, useContext, useEffect, useState } from "react";
import { createSeed, blankAccount } from "../data/seed";
import { uid, today, profileSnapshot } from "../lib/core";
const AppContext = createContext(null);
const KEY = "wellora-data-v1";
function readState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return createSeed();
    const parsed = JSON.parse(raw);
    if (
      parsed.version !== 1 ||
      !Array.isArray(parsed.users) ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.recipes)
    )
      throw Error();
    parsed.users = parsed.users.map((u) => ({
      ...u,
      username:
        u.username || (u.role === "admin" ? "admin" : u.email.split("@")[0]),
    }));
    return parsed;
  } catch {
    return createSeed();
  }
}
export function AppProvider({ children }) {
  const [db, setDb] = useState(readState);
  const [session, setSession] = useState(() => {
    try {
      return localStorage.getItem("wellora-session");
    } catch {
      return null;
    }
  });
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("wellora-theme") || "system";
    } catch {
      return "light";
    }
  });
  const [toast, setToast] = useState(null),
    [storageError, setStorageError] = useState("");
  const user =
    db.users.find((u) => u.id === session && u.status === "active") || null;
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
      setStorageError("");
    } catch {
      setStorageError(
        "Your browser could not save these changes. Free some storage or export your data in Settings.",
      );
    }
  }, [db]);
  useEffect(() => {
    try {
      if (session) localStorage.setItem("wellora-session", session);
      else localStorage.removeItem("wellora-session");
    } catch {}
  }, [session]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
      try {
        localStorage.setItem("wellora-theme", theme);
      } catch {}
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (user?.onboarded && user.profile) {
      const p = user.profile;
      const day = new Date().toLocaleDateString("en-GB", {
        weekday: "long",
        timeZone: "Africa/Tunis",
      });
      const due =
        p.checkinFrequency === "weekly"
          ? day === p.checkinDay
          : Number(today().slice(-2)) === Number(p.monthlyDay);
      const id = `reminder-${today()}`;
      if (due && !user.notifications.some((n) => n.id === id))
        updateUser((u) => ({
          ...u,
          notifications: [
            {
              id,
              title: "Your check-in is ready",
              text: "Take a moment to record how you are doing.",
              date: today(),
              read: false,
            },
            ...u.notifications,
          ],
        }));
    }
  }, [session]);
  const notify = (message, undo = null) =>
    setToast({ message, undo, id: uid() });
  function updateUser(change, id = session) {
    setDb((old) => ({
      ...old,
      users: old.users.map((u) =>
        u.id === id
          ? typeof change === "function"
            ? change(u)
            : { ...u, ...change }
          : u,
      ),
    }));
  }
  function register(values) {
    const email = values.email.trim().toLowerCase();
    const username = values.username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username))
      return "Use 3–30 letters, numbers or underscores for your username.";
    if (values.password.length < 8)
      return "Use at least 8 characters for the practice password.";
    if (db.users.some((u) => u.username.toLowerCase() === username))
      return "That username is already taken.";
    if (db.users.some((u) => u.email.toLowerCase() === email))
      return "A demo profile with this email already exists.";
    const u = blankAccount(
      uid(),
      values.firstName.trim(),
      values.lastName.trim(),
      email,
    );
    u.username = username;
    setDb((old) => ({ ...old, users: [...old.users, u] }));
    setSession(u.id);
    return null;
  }
  function login(username, password) {
    const u = db.users.find(
      (u) =>
        u.username.toLowerCase() === username.trim().toLowerCase() ||
        (u.role === "admin" &&
          u.email.toLowerCase() === username.trim().toLowerCase()),
    );
    if (!u)
      return "No local demo profile found. Create one or explore the demo.";
    if (u.status !== "active") return "This demo account is suspended.";
    if (u.role === "admin" && password !== "12345678")
      return "Use the displayed demo administrator password.";
    if (password.length < 8)
      return "Use a practice password with at least 8 characters.";
    setSession(u.id);
    return null;
  }
  function completeOnboarding(profile, targets) {
    updateUser((u) => ({
      ...u,
      firstName: profile.firstName,
      lastName: profile.lastName,
      profile: { ...profile, startingWeight: Number(profile.weight) },
      targets,
      onboarded: true,
      goalHistory: [{ id: uid(), date: today(), ...profileSnapshot(profile) }],
      notifications: [
        {
          id: uid(),
          title: "Your next chapter starts here",
          text: "Your profile is ready. Start by logging a meal or an activity.",
          date: today(),
          read: false,
        },
      ],
    }));
  }
  function resetDemo() {
    const seed = createSeed();
    setDb((old) => ({
      ...old,
      users: old.users.map((u) => (u.id === "demo" ? seed.users[0] : u)),
    }));
    notify("The sample profile has been reset.");
  }
  const value = {
    db,
    setDb,
    user,
    session,
    theme,
    setTheme,
    toast,
    dismissToast: () => setToast(null),
    notify,
    storageError,
    updateUser,
    login,
    register,
    completeOnboarding,
    logout: () => setSession(null),
    explore: () => {
      const demo = db.users.find((u) => u.id === "demo");
      if (!demo) {
        const seed = createSeed();
        setDb((d) => ({ ...d, users: [...d.users, seed.users[0]] }));
      } else if (demo.status !== "active") {
        notify(
          "The sample profile is suspended. Restore it from the admin demo.",
        );
        return;
      }
      setSession("demo");
    },
    resetDemo,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export const useApp = () => useContext(AppContext);
