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

// Share member state without passing it through every page.
const AppContext = createContext(null);
// Load the celebration UI separately from the initial account bootstrap.
const ProgressCelebration = lazy(() =>
  import("../components/journal/ProgressCollection").then((module) => ({
    // Adapt the named export to React.lazy's expected module shape.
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
      // Restore the visual preference independently of sign-in.
      const value = localStorage.getItem("wellora-theme");
      return ["system", "light", "dark"].includes(value) ? value : "system";
    } catch {
      return "system";
    }
  });
  // Async handlers read the current member from the ref between renders.
  const member = useRef(null);
  // A new login generation invalidates pending work from the previous account.
  const generation = useRef(0);
  const catalogueRequests = useRef(0);
  const queue = useRef(Promise.resolve());
  // Distinguish temporary session errors from a signed-out state.
  const sessionNeedsRetry = useRef(false);

  // Reconcile each server response with the active account.
  function adopt(next) {
    try {
      // Clear offline shopping data when the active account changes.
      const saved = JSON.parse(localStorage.getItem(offlineShoppingKey));
      if (saved && saved.account !== next?.id) clearOfflineShopping();
    } catch {
      clearOfflineShopping();
    }
    const last = member.current;
    // Clear celebrations when switching between accounts.
    if (last?.id !== next?.id) {
      setCelebrations([]);
    } else if (last?.progression && next?.progression) {
      // Compare awards only within the same account.
      const known = new Set(last.progression.awards.map(({ id }) => id));
      const unlocked = next.progression.awards
        .filter(({ id }) => !known.has(id))
        .map(({ id }) => ({ achievement: id }));
      // Queue tree growth separately from individual badge unlocks.
      if (next.progression.stage > last.progression.stage) {
        unlocked.push({ stage: next.progression.stage });
      }
      // Avoid a state update when no new milestones were earned.
      if (unlocked.length)
        setCelebrations((pending) => [...pending, ...unlocked]);
    }
    member.current = next;
    setUser(next);
    // Invalidate catalogue data after identity or tier changes.
    if (
      !next ||
      last?.id !== next.id ||
      last?.membership?.tier !== next.membership?.tier
    ) {
      ++catalogueRequests.current;
      // Clear cached recipes when access changes.
      setDb(emptyCatalogue);
      setCatalogueError("");
      setCatalogueLoading(false);
    }
  }

  // Restore the session independently of loading the recipe catalogue.
  async function refresh() {
    // Track the session that started this refresh.
    const attempt = generation.current;
    try {
      // Restore the member from the browser's session cookie.
      const { user: next } = await api("/auth/session");
      // A sign-out during the session lookup invalidates the returned identity.
      if (attempt !== generation.current) return;
      sessionNeedsRetry.current = false;
      if (
        member.current?.id !== next.id ||
        // Prefer the newer journal if a write finishes during refresh.
        member.current?.revision <= next.revision
      )
        adopt(next);
      // Clear temporary storage warnings after recovery.
      setStorageError("");
    } catch (error) {
      // Ignore failures arriving after a different session took over.
      if (attempt !== generation.current) return;
      sessionNeedsRetry.current = error.status !== 401;
      // Only an authentication failure clears the local member.
      if (error.status === 401) {
        adopt(null);
        setStorageError("");
      } else setStorageError(error.message);
    } finally {
      // Only the latest session attempt can release the loading screen.
      if (attempt === generation.current) setReady(true);
    }
  }

  // Refresh on entry and when the tab regains focus.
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
    // Assign each catalogue fetch its own request number.
    const request = ++catalogueRequests.current;
    // A store change can start a second request in the same session. Only the latest
    // request may update the recipes, report an error or clear the loading indicator.
    const current = () =>
      session === generation.current &&
      request === catalogueRequests.current &&
      !signal?.aborted;
    setCatalogueLoading(true);
    // Discard the old catalogue error when retrying.
    setCatalogueError("");
    try {
      const next = await api("/catalogue/recipes", { signal });
      if (current()) setDb(next);
    } catch (error) {
      // Discard failures from requests started for an earlier account.
      if (current()) setCatalogueError(error.message);
    } finally {
      // Only the newest request can finish the loading state.
      if (current()) setCatalogueLoading(false);
    }
  }
  // Compare store selections by value for catalogue refreshes.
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
  // Refresh catalogue pricing when membership, stores or stock change.
  useEffect(() => {
    if (!user?.id) return;
    const controller = new AbortController();
    void refreshCatalogue(controller.signal);
    // Cancel the old catalogue request before rebuilding its inputs.
    return () => controller.abort();
  }, [
    user?.id,
    user?.membership?.tier,
    preferredStores,
    storePolicy,
    pantryPricingKey,
  ]);

  useEffect(() => {
    // Watch OS changes when following the system theme.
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
  // Restart toast dismissal when a new message arrives.
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4200);
    // Cancel the previous timeout when a newer notification replaces it.
    return () => clearTimeout(timer);
  }, [toast]);
  // Attach an optional reversal action to the message.
  const notify = (message, undo) => setToast({ message, undo });

  async function authenticate(path, input) {
    const attempt = ++generation.current;
    // Use the same session response for registration and login.
    const { user: next } = await post(path, input);
    if (attempt !== generation.current) return;
    adopt(next);
    notify(
      path.endsWith("register")
        ? `Welcome, ${next.firstName}.`
        : `Welcome back, ${next.firstName}.`,
    );
    // Successful authentication resolves previous session warnings.
    setStorageError("");
  }

  async function logout() {
    try {
      await post("/auth/logout", {});
      // Invalidate pending work after the server confirms logout.
      generation.current++;
      adopt(null);
      setToast(null);
    } catch (error) {
      // Keep the member visible if server logout fails.
      setStorageError(error.message);
    }
  }

  // Serialize journal writes so revisions advance in order.
  function enqueue(work) {
    const attempt = generation.current;
    // Read the member inside the queue so each write uses the revision returned by the previous one.
    const task = queue.current.then(async () => {
      // Reject work queued by a previous account.
      if (!member.current || attempt !== generation.current)
        throw new Error("Sign in to continue.");
      try {
        const result = await work(member.current);
        // Only adopt a response from this session with a current revision.
        if (
          result?.user &&
          attempt === generation.current &&
          // Ignore a response older than the journal already displayed.
          member.current?.revision <= result.user.revision
        ) {
          adopt(result.user);
        }
        // Clear the warning after the queued write succeeds.
        setStorageError("");
        return result;
      } catch (error) {
        // Reconcile expired sessions or conflicting journal edits before retrying.
        if (attempt === generation.current && [401, 409].includes(error.status))
          void refresh();
        throw error;
      }
    });
    // Let the next write run after a failure. The caller still receives the original rejection.
    queue.current = task.catch(() => {});
    return task;
  }

  // Pass journal writes through the queue to serialize them.
  function mutate(path, body, method = "POST") {
    return enqueue((current) =>
      api(path, {
        method,
        body: {
          // Attach the latest revision at execution time.
          revision: current.revision,
          ...(typeof body === "function" ? body(current) : body),
        },
      }),
    );
  }

  function updateUser(change) {
    // Compute the patch when the queued action actually runs.
    return mutate("/records/update", (current) => {
      const next = change(current);
      // Send only the journal fields that this action changed.
      const patch = {};
      for (const key of ["activities", "stepLogs", "favorites"]) {
        if (next[key] !== current[key]) patch[key] = next[key];
      }
      if (next.notifications !== current.notifications) {
        patch.readNotifications = next.notifications
          .filter((item) => item.read)
          // Send notification IDs instead of trusting client-supplied content.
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
            // An empty revocation response means this browser also signed out.
            if (!result) {
              generation.current++;
              adopt(null);
              notify(
                request.sessionId
                  ? "Signed out of this session."
                  : "Signed out of all sessions.",
              );
            }
            // Pass the remaining device list back to the review dialog.
            return result;
          }),
        register: (values) => authenticate("/auth/register", values),
        login: (values) => authenticate("/auth/login", values),
        completeOnboarding: (profile, targets) =>
          mutate("/profile/setup", { profile, targets }),
        deleteOwnProfile: async () => {
          await api("/account", { method: "DELETE" });
          // Invalidate in-flight work after deletion succeeds.
          generation.current++;
          adopt(null);
          setToast(null);
        },
      }}
    >
      {children}
      {/* Render one queued celebration at a time above the current page. */}
      {celebrations.length > 0 && (
        <Suspense fallback={null}>
          <ProgressCelebration
            {...celebrations[0]}
            remaining={celebrations.length}
            // Advance without discarding any awards added during the animation.
            onNext={() => setCelebrations((pending) => pending.slice(1))}
            onClose={() => setCelebrations([])}
          />
        </Suspense>
      )}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
