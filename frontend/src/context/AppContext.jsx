import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { api, post } from "../lib/api.js";
import {
  clearOfflineShopping,
  offlineShoppingKey,
} from "../lib/offlineShopping.js";

const AppContext = createContext(null);
const ProgressCelebration = lazy(() =>
  import("../components/journal/ProgressCollection").then((module) => ({
    default: module.ProgressCelebration,
  })),
);
const emptyCatalogue = {
  recipes: [],
  foods: [],
  ingredientBases: [],
  pricedRecipeIds: [],
};

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [db, setDb] = useState(emptyCatalogue);
  const [ready, setReady] = useState(false);
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [catalogueError, setCatalogueError] = useState("");
  const [storageError, setStorageError] = useState("");
  const [toast, setToast] = useState(null);
  const [celebrations, setCelebrations] = useState([]);
  const [theme, setTheme] = useState(() => {
    try {
      const value = localStorage.getItem("wellora-theme");
      return ["system", "light", "dark"].includes(value) ? value : "system";
    } catch {
      return "system";
    }
  });
  const member = useRef(null);
  const generation = useRef(0);
  const catalogueRequests = useRef(0);
  const queue = useRef(Promise.resolve());
  const sessionNeedsRetry = useRef(false);

  function adopt(next) {
    try {
      const saved = JSON.parse(localStorage.getItem(offlineShoppingKey));
      if (saved && saved.account !== next?.id) clearOfflineShopping();
    } catch {
      clearOfflineShopping();
    }
    const last = member.current;
    if (last?.id !== next?.id) {
      setCelebrations([]);
    } else if (last?.progression && next?.progression) {
      // Compare awards only within the same account.
      const known = new Set(last.progression.awards.map(({ id }) => id));
      const unlocked = next.progression.awards
        .filter(({ id }) => !known.has(id))
        .map(({ id }) => ({ achievement: id }));
      if (next.progression.stage > last.progression.stage) {
        unlocked.push({ stage: next.progression.stage });
      }
      if (unlocked.length)
        setCelebrations((pending) => [...pending, ...unlocked]);
    }
    member.current = next;
    setUser(next);
    if (
      !next ||
      last?.id !== next.id ||
      last?.membership?.tier !== next.membership?.tier
    ) {
      ++catalogueRequests.current;
      setDb(emptyCatalogue);
      setCatalogueError("");
      setCatalogueLoading(false);
    }
  }

  async function refresh() {
    const attempt = generation.current;
    try {
      const { user: next } = await api("/auth/session");
      if (attempt !== generation.current) return;
      sessionNeedsRetry.current = false;
      if (
        member.current?.id !== next.id ||
        member.current?.revision <= next.revision
      )
        adopt(next);
      setStorageError("");
    } catch (error) {
      if (attempt !== generation.current) return;
      sessionNeedsRetry.current = error.status !== 401;
      if (error.status === 401) {
        adopt(null);
        setStorageError("");
      } else setStorageError(error.message);
    } finally {
      if (attempt === generation.current) setReady(true);
    }
  }

  useEffect(() => {
    void refresh();
    // Skip background polling while the tab is hidden.
    function sync() {
      if (
        (member.current || sessionNeedsRetry.current) &&
        document.visibilityState !== "hidden"
      )
        void refresh();
    }
    window.addEventListener("focus", sync);
    const timer = setInterval(sync, 30000);
    return () => {
      window.removeEventListener("focus", sync);
      clearInterval(timer);
    };
  }, []);

  async function refreshCatalogue(signal) {
    const session = generation.current;
    const request = ++catalogueRequests.current;
    // A store change can start a second request in the same session. Only the latest
    // request may update the recipes, report an error or clear the loading indicator.
    const current = () =>
      session === generation.current &&
      request === catalogueRequests.current &&
      !signal?.aborted;
    setCatalogueLoading(true);
    setCatalogueError("");
    try {
      const next = await api("/catalogue/recipes", { signal });
      if (current()) setDb(next);
    } catch (error) {
      if (current()) setCatalogueError(error.message);
    } finally {
      if (current()) setCatalogueLoading(false);
    }
  }
  const preferredStores = user?.profile?.stores?.join("|");
  const storePolicy = user?.profile?.storePolicy;
  // Only pricing-related pantry changes should trigger a catalogue reload.
  const pantryPricingKey = JSON.stringify(
    user?.pantry?.map(({ key, unit, quantity, expiry }) => [
      key,
      unit,
      quantity,
      expiry,
    ]) ?? [],
  );
  useEffect(() => {
    if (!user?.id) return;
    const controller = new AbortController();
    void refreshCatalogue(controller.signal);
    return () => controller.abort();
  }, [
    user?.id,
    user?.membership?.tier,
    preferredStores,
    storePolicy,
    pantryPricingKey,
  ]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
      try {
        localStorage.setItem("wellora-theme", theme);
      } catch {
        /* Appearance can still change for this visit. */
      }
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);
  const notify = (message, undo) => setToast({ message, undo });

  async function authenticate(path, input) {
    const attempt = ++generation.current;
    const { user: next } = await post(path, input);
    if (attempt !== generation.current) return;
    adopt(next);
    notify(
      path.endsWith("register")
        ? `Welcome, ${next.firstName}.`
        : `Welcome back, ${next.firstName}.`,
    );
    setStorageError("");
  }

  async function logout() {
    try {
      await post("/auth/logout", {});
      generation.current++;
      adopt(null);
      setToast(null);
    } catch (error) {
      setStorageError(error.message);
    }
  }

  function enqueue(work) {
    const attempt = generation.current;
    // Read the member inside the queue so each write uses the revision returned by the previous one.
    const task = queue.current.then(async () => {
      if (!member.current || attempt !== generation.current)
        throw new Error("Sign in to continue.");
      try {
        const result = await work(member.current);
        if (
          result?.user &&
          attempt === generation.current &&
          member.current?.revision <= result.user.revision
        ) {
          adopt(result.user);
        }
        setStorageError("");
        return result;
      } catch (error) {
        if (attempt === generation.current && [401, 409].includes(error.status))
          void refresh();
        throw error;
      }
    });
    // Let the next write run after a failure. The caller still receives the original rejection.
    queue.current = task.catch(() => {});
    return task;
  }

  function mutate(path, body, method = "POST") {
    return enqueue((current) =>
      api(path, {
        method,
        body: {
          revision: current.revision,
          ...(typeof body === "function" ? body(current) : body),
        },
      }),
    );
  }

  function updateUser(change) {
    return mutate("/records/update", (current) => {
      const next = change(current);
      const patch = {};
      for (const key of ["activities", "stepLogs", "favorites"]) {
        if (next[key] !== current[key]) patch[key] = next[key];
      }
      if (next.notifications !== current.notifications) {
        patch.readNotifications = next.notifications
          .filter((item) => item.read)
          .map((item) => item.id);
      }
      return patch;
    }).catch((error) => notify(error.message));
  }

  return (
    <AppContext.Provider
      value={{
        user,
        db,
        ready,
        catalogueLoading,
        catalogueError,
        refreshCatalogue,
        refresh,
        theme,
        setTheme,
        toast,
        storageError,
        notify,
        dismissToast: () => setToast(null),
        updateUser,
        mutate,
        logout,
        changePassword: (credentials) =>
          enqueue(() => post("/auth/change-password", credentials)),
        revokeSession: (request) =>
          enqueue(async () => {
            const result = await post("/auth/sessions/revoke", request);
            if (!result) {
              generation.current++;
              adopt(null);
              notify(
                request.sessionId
                  ? "Signed out of this session."
                  : "Signed out of all sessions.",
              );
            }
            return result;
          }),
        register: (values) => authenticate("/auth/register", values),
        login: (values) => authenticate("/auth/login", values),
        completeOnboarding: (profile, targets) =>
          mutate("/profile/setup", { profile, targets }),
        deleteOwnProfile: async () => {
          await api("/account", { method: "DELETE" });
          generation.current++;
          adopt(null);
          setToast(null);
        },
      }}
    >
      {children}
      {celebrations.length > 0 && (
        <Suspense fallback={null}>
          <ProgressCelebration
            {...celebrations[0]}
            remaining={celebrations.length}
            onNext={() => setCelebrations((pending) => pending.slice(1))}
            onClose={() => setCelebrations([])}
          />
        </Suspense>
      )}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
