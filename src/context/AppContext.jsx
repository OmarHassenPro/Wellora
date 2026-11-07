import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createSeed, blankAccount } from "../data/seed";
import {
  ageOn,
  uid,
  today,
  profileSnapshot,
  validateProfile,
  validateTargets,
} from "../lib/core";
import {
  createCredential,
  findAccount,
  loginError,
  profileData,
  registrationDetails,
  sessionMember,
  updateOwnAccount,
} from "../lib/auth";
const AppContext = createContext(null);
const KEY = "wellora-data-v1";
const SESSION_KEY = "wellora-session-v2";
const devAdminPassword = import.meta.env.DEV ? "12345678" : null;
const storageMessage =
  "Your browser could not save these changes. Free some storage or export your data in Settings.";

function readState(fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY));
    if (
      parsed?.version === 1 &&
      Array.isArray(parsed.users) &&
      Array.isArray(parsed.products) &&
      Array.isArray(parsed.recipes)
    ) {
      parsed.users = parsed.users.map((member) =>
        member.role === "user" &&
        member.onboarded &&
        !(ageOn(member.profile?.birthDate) >= 18)
          ? { ...member, onboarded: false }
          : member,
      );
      return parsed;
    }
  } catch {}
  return fallback || createSeed();
}
export function AppProvider({ children }) {
  const [db, setState] = useState(readState);
  const currentDb = useRef(db);
  const unsaved = useRef(false);
  const authAttempt = useRef(0);
  const [session, setSession] = useState(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  });
  const activeSession = useRef(session);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("wellora-theme") || "system";
    } catch {
      return "light";
    }
  });
  const [toast, setToast] = useState(null),
    [storageError, setStorageError] = useState("");
  const user = profileData(
    sessionMember(db.users, session, Boolean(devAdminPassword)),
  );
  function latestDb() {
    return unsaved.current ? currentDb.current : readState(currentDb.current);
  }
  function setDb(change, requirePersistence = false) {
    const next = change(latestDb());
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      unsaved.current = false;
      setStorageError("");
    } catch {
      setStorageError(storageMessage);
      if (requirePersistence) return false;
      unsaved.current = true;
    }
    currentDb.current = next;
    setState(next);
    return true;
  }
  useEffect(() => {
    function sync(event) {
      if ((event.key === KEY || event.key === null) && !unsaved.current) {
        const next = readState();
        currentDb.current = next;
        setState(next);
      }
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    try {
      localStorage.removeItem("wellora-session");
      if (session) sessionStorage.setItem(SESSION_KEY, session);
      else sessionStorage.removeItem(SESSION_KEY);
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
  function selectSession(id) {
    activeSession.current = id;
    setSession(id);
    setToast(null);
  }
  function updateUser(change) {
    if (activeSession.current !== session) return;
    setDb((old) => ({
      ...old,
      users: updateOwnAccount(
        old.users,
        session,
        Boolean(devAdminPassword),
        change,
      ),
    }));
  }
  async function register(values) {
    const attempt = ++authAttempt.current;
    const details = registrationDetails(values);
    if (details.error) return details.error;
    const { firstName, lastName, email } = details;
    const exists = "A local profile already uses this email.";
    if (findAccount(latestDb().users, email)) return exists;
    const account = blankAccount(uid(), firstName, lastName, email);
    delete account.username;
    try {
      account.passwordCredential = await createCredential(values.password);
    } catch {
      return "Password protection is unavailable. Open Wellora on localhost or HTTPS in a current browser.";
    }
    if (attempt !== authAttempt.current)
      return "Sign-in changed. Please try again.";
    let duplicate = false;
    const saved = setDb((old) => {
      duplicate = Boolean(findAccount(old.users, email));
      return duplicate ? old : { ...old, users: [...old.users, account] };
    }, true);
    if (duplicate) return exists;
    if (!saved)
      return "Your browser could not save the new profile. Check available storage and try again.";
    selectSession(account.id);
    return null;
  }
  async function login(identifier, password) {
    const attempt = ++authAttempt.current;
    const account = findAccount(latestDb().users, identifier);
    try {
      const error = await loginError(account, password, devAdminPassword);
      if (error) return error;
    } catch {
      return "Password verification is unavailable. Open Wellora on localhost or HTTPS in a current browser.";
    }
    if (attempt !== authAttempt.current)
      return "Sign-in changed. Please try again.";
    const latest = latestDb();
    if (!sessionMember(latest.users, account.id, Boolean(devAdminPassword)))
      return "This account is unavailable.";
    currentDb.current = latest;
    setState(latest);
    selectSession(account.id);
    notify(`Welcome back, ${account.firstName}.`);
    return null;
  }
  function completeOnboarding(profile, targets) {
    if (
      Object.keys(validateProfile(profile)).length ||
      !validateTargets(targets)
    )
      return;
    updateUser((u) => ({
      ...u,
      firstName: profile.firstName,
      lastName: profile.lastName,
      profile: {
        ...profile,
        startingWeight: u.profile?.startingWeight ?? Number(profile.weight),
      },
      targets,
      onboarded: true,
      goalHistory: [
        ...(u.goalHistory || []),
        { id: uid(), date: today(), ...profileSnapshot(profile) },
      ],
      notifications: [
        {
          id: uid(),
          title: "Your next chapter starts here",
          text: "Your profile is ready. Start by logging a meal or an activity.",
          date: today(),
          read: false,
        },
        ...u.notifications,
      ],
    }));
  }
  function resetDemo() {
    if (
      activeSession.current !== session ||
      (user?.id !== "demo" && user?.role !== "admin")
    )
      return;
    const seed = createSeed();
    setDb((old) => ({
      ...old,
      users: old.users.map((u) => (u.id === "demo" ? seed.users[0] : u)),
    }));
    notify("The sample profile has been reset.");
  }
  const value = {
    db: {
      ...db,
      users:
        user?.role === "admin" ? db.users.map(profileData) : user ? [user] : [],
      reports: user?.role === "admin" ? db.reports : [],
    },
    setDb: (change) =>
      setDb((old) => {
        const actor = sessionMember(
          old.users,
          session,
          Boolean(devAdminPassword),
        );
        return activeSession.current === session && actor?.role === "admin"
          ? change(old)
          : old;
      }),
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
    logout: () => {
      authAttempt.current++;
      selectSession(null);
    },
    deleteOwnProfile: () => {
      if (
        activeSession.current !== session ||
        !user ||
        user.role !== "user" ||
        user.id === "demo"
      )
        return;
      setDb((old) => ({
        ...old,
        users: old.users.filter((u) => u.id !== user.id),
      }));
    },
    explore: () => {
      authAttempt.current++;
      const demo = latestDb().users.find((u) => u.id === "demo");
      if (!demo) {
        const seed = createSeed();
        setDb((d) => ({ ...d, users: [...d.users, seed.users[0]] }));
      } else if (demo.status !== "active") {
        notify(
          "The sample profile is suspended. Restore it from the admin demo.",
        );
        return false;
      }
      selectSession("demo");
      return true;
    },
    resetDemo,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export const useApp = () => useContext(AppContext);
