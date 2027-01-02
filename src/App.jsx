import React, { useState, useEffect, useRef } from "react";
import "./App.css";
import { supabase } from "./supabase";
import Auth, { ResetPasswordPage } from "./components/Auth.jsx";
import { isPasswordRecoveryPending, subscribePasswordRecovery, listenForPasswordRecoveryUrl } from "./lib/passwordReset.js";
import { GLOBAL_CSS, USER_DATA_KEYS, GUEST_STORAGE_KEY, GUEST_USER, DEFAULT_TAB_VISIBILITY, DEFAULT_SETTINGS } from "./lib/constants.js";
import { getMoonPhase, getSeason, isFemale, cleanupOrphanedRecords } from "./lib/helpers.js";
import {
  loadAllData,
  persistAnimals, persistTasks, persistGestations, persistContacts,
  persistExpenses, persistFeederPrograms, persistLoadSales, persistNotes,
  persistPastures, persistPastureFeedLogs, persistSettings, persistOffspring,
  loadHayInventory, loadHayProduction, loadSubscription, logAnimalHistory,
  readFarmWatermark,
} from './lib/db.js';
import { FARM_SYNC_CHANNEL } from "./lib/farmSync.js";
import { animalsNeedingHistorySnapshot } from "./lib/animalHistory.js";
import { SAVE_DEBOUNCE_MS, runSaveWithRetry, saveStatusLabel, shouldWarnBeforeUnload } from "./lib/saveQueue.js";
import Dashboard from "./components/Dashboard.jsx";
import Animals from "./components/Animals.jsx";
import Gestation from "./components/Gestation.jsx";
import Pastures from "./components/Pastures.jsx";
import Notes from "./components/Journal.jsx";
import Expenses from "./components/Expenses.jsx";
import Tasks from "./components/Tasks.jsx";
import Sales from "./components/Sales.jsx";
import FeederCattle from "./components/FeederProgram.jsx";
import HayInventory from "./components/HayInventory.jsx";
import HayProduction from "./components/HayProduction.jsx";
import Help from "./components/Help.jsx";
import Weaning from "./components/Weaning.jsx";
import Settings from "./components/Settings.jsx";
import UpgradeModal from "./components/UpgradeModal.jsx";
import Privacy from "./components/Privacy.jsx";
import Account from "./components/Account.jsx";

// ── Error boundary so a broken tab doesn't crash the whole app ─────────────────
class TabErrorBoundary extends React.Component {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err, info) {
    console.error("Tab error:", err, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="hl-page hl-fade-in" style={{ padding: "48px 24px", textAlign: "center" }}>
          <p style={{ color: "var(--ink2)", marginBottom: "16px" }}>Something went wrong on this tab.</p>
          <button type="button" onClick={() => this.props.setTab("dashboard")} style={{ padding: "10px 20px", background: "var(--green)", color: "#fff", border: "none", borderRadius: "var(--radius)", fontWeight: 600, cursor: "pointer" }}>Go to Dashboard</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Navigation ────────────────────────────────────────────────────────────────
function Nav({ tab, setTab, hideGestationTab, settings }) {
  const [showMoreDrawer, setShowMoreDrawer] = useState(false);
  const visibility = settings?.tabVisibility ?? DEFAULT_TAB_VISIBILITY;

  // Desktop top-nav: all tabs
  const allTabs = [
    { id: "dashboard", label: "Dashboard", icon: "⊞" },
    { id: "animals", label: "Animals", icon: "🐄" },
    ...(visibility.gestation !== false && !hideGestationTab ? [{ id: "gestation", label: "Gestation", icon: "📅" }] : []),
    ...(visibility.feeder !== false ? [{ id: "feeder", label: "Feeder Program", icon: "🌾" }] : []),
    ...(visibility.pastures !== false ? [{ id: "pastures", label: "Pastures", icon: "🌿" }] : []),
    ...(visibility.notes !== false ? [{ id: "notes", label: "Journal", icon: "📓" }] : []),
    ...(visibility.expenses !== false ? [{ id: "expenses", label: "Expenses", icon: "💰" }] : []),
    ...(visibility.sales !== false ? [{ id: "sales", label: "Ledger", icon: "💰" }] : []),
    ...(visibility.tasks !== false ? [{ id: "tasks", label: "Tasks", icon: "✅" }] : []),
    ...(visibility.weaning !== false ? [{ id: "weaning", label: "Weaning", icon: "🐄" }] : []),
    ...(visibility.hay !== false ? [{ id: "hay", label: "Hay & Forage", icon: "🌾" }] : []),
    ...(visibility.hayProduction !== false ? [{ id: "hayProduction", label: "Hay Production", icon: "🌾" }] : []),
    { id: "settings", label: "Settings", icon: "⚙️" },
  ];

  // Mobile "More" drawer items
  const moreItems = [
    ...(visibility.pastures !== false ? [{ id: "pastures", label: "Pastures", icon: "🌿", tile: "#3A7D44" }] : []),
    ...(visibility.notes !== false ? [{ id: "notes", label: "Journal", icon: "📓", tile: "#C17F3A" }] : []),
    ...(visibility.tasks !== false ? [{ id: "tasks", label: "Tasks", icon: "✅", tile: "#4A7B9D" }] : []),
    ...(visibility.feeder !== false ? [{ id: "feeder", label: "Feeder Program", icon: "🌾", tile: "#B8972A" }] : []),
    ...(visibility.weaning !== false ? [{ id: "weaning", label: "Weaning", icon: "🐄", tile: "#8B5E3C" }] : []),
    ...(visibility.sales !== false ? [{ id: "sales", label: "Ledger", icon: "💰", tile: "#6B8C52" }] : []),
    ...(visibility.hay !== false ? [{ id: "hay", label: "Hay & Forage", icon: "🌾", tile: "#B8972A" }] : []),
    ...(visibility.hayProduction !== false ? [{ id: "hayProduction", label: "Hay Production", icon: "🌾", tile: "#8B6914" }] : []),
    { id: "settings", label: "Settings", icon: "⚙️", tile: "#7A6A5A" },
  ];

  const moreTabs = new Set(["pastures", "notes", "tasks", "feeder", "weaning", "sales", "hay", "hayProduction", "settings", "help"]);
  const isMoreActive = moreTabs.has(tab);
  const isFinancesActive = tab === "expenses" || tab === "sales";

  function handleMoreItem(id) {
    setTab(id);
    setShowMoreDrawer(false);
  }

  return (
    <>
      {/* ── Header (logo + desktop top nav) ── */}
      <header className="no-print" style={{ background: "var(--green)", borderBottom: "3px solid var(--brass)" }}>
        <div className="hl-nav-inner">
          {/* Logo */}
          <div className="hl-nav-logo">
            <div className="hl-nav-logo-title" style={{ fontFamily: "'Playfair Display'", fontSize: "20px", fontWeight: 700, color: "#fff", letterSpacing: "0.5px", lineHeight: 1 }}>
              Herd Ledger
            </div>
            <div className="hl-nav-logo-sub" style={{ fontSize: "10px", color: "var(--brass3)", letterSpacing: "2px", textTransform: "uppercase", marginTop: "2px" }}>
              Livestock Management
            </div>
          </div>

          {/* Desktop tabs (hidden on mobile via CSS) */}
          <nav className="hl-nav-tabs" aria-label="Main navigation">
            {allTabs.map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`hl-nav-tab${tab === t.id ? " hl-nav-tab-active" : ""}`}
                aria-current={tab === t.id ? "page" : undefined}
              >
                <span className="hl-nav-tab-icon" aria-hidden="true">{t.icon}</span>
                <span className="hl-nav-tab-label">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* ── Mobile bottom tab bar (hidden on desktop via CSS) ── */}
      <nav className="hl-bottom-nav no-print" aria-label="Main navigation">
        <button className={`hl-bottom-tab${tab === "dashboard" ? " hl-bottom-tab-active" : ""}`} onClick={() => setTab("dashboard")}>
          <span className="hl-bottom-tab-icon">⊞</span>
          <span className="hl-bottom-tab-label">Dashboard</span>
        </button>
        <button className={`hl-bottom-tab${tab === "animals" ? " hl-bottom-tab-active" : ""}`} onClick={() => setTab("animals")}>
          <span className="hl-bottom-tab-icon">🐄</span>
          <span className="hl-bottom-tab-label">Animals</span>
        </button>
        <button className={`hl-bottom-tab${tab === "gestation" ? " hl-bottom-tab-active" : ""}`} onClick={() => setTab("gestation")}>
          <span className="hl-bottom-tab-icon">📅</span>
          <span className="hl-bottom-tab-label">Breeding</span>
        </button>
        <button className={`hl-bottom-tab${isFinancesActive ? " hl-bottom-tab-active" : ""}`} onClick={() => setTab("expenses")}>
          <span className="hl-bottom-tab-icon">💰</span>
          <span className="hl-bottom-tab-label">Expenses</span>
        </button>
        <button className={`hl-bottom-tab${isMoreActive ? " hl-bottom-tab-active" : ""}`} onClick={() => setShowMoreDrawer(true)}>
          <span className="hl-bottom-tab-icon">☰</span>
          <span className="hl-bottom-tab-label">More</span>
        </button>
      </nav>

      {/* ── More slide-up drawer ── */}
      {showMoreDrawer && (
        <div className="hl-more-overlay no-print" onClick={() => setShowMoreDrawer(false)}>
          <div className="hl-more-drawer" onClick={e => e.stopPropagation()} style={{ background: "var(--cream)" }}>
            {/* Drag handle */}
            <div style={{ width: "36px", height: "4px", borderRadius: "2px", background: "var(--cream3)", margin: "0 auto 16px" }} />
            {/* Header */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px", padding: "0 4px" }}>
              <span style={{ fontFamily: "'Playfair Display'", fontSize: "18px", fontWeight: 700, color: "var(--ink)" }}>More</span>
              <button onClick={() => setShowMoreDrawer(false)} style={{ background: "none", border: "none", color: "var(--muted)", fontSize: "22px", lineHeight: 1, cursor: "pointer", padding: "4px 8px" }}>✕</button>
            </div>
            {/* Items — iOS Settings-style list */}
            <div style={{ background: "#fff", borderRadius: "12px", overflow: "hidden", border: "1px solid var(--cream3)" }}>
              {moreItems.map((item, idx) => (
                <button
                  key={item.id}
                  onClick={() => handleMoreItem(item.id)}
                  style={{
                    display: "flex", alignItems: "center", gap: "14px",
                    width: "100%", minHeight: "56px", padding: "8px 14px",
                    background: tab === item.id ? "rgba(201,149,42,0.07)" : "transparent",
                    border: "none",
                    borderTop: idx > 0 ? "1px solid var(--cream2)" : "none",
                    cursor: "pointer",
                    textAlign: "left",
                    WebkitTapHighlightColor: "transparent",
                  }}
                  onMouseDown={e => { e.currentTarget.style.background = "var(--cream2)"; }}
                  onMouseUp={e => { e.currentTarget.style.background = tab === item.id ? "rgba(201,149,42,0.07)" : "transparent"; }}
                  onMouseLeave={e => { e.currentTarget.style.background = tab === item.id ? "rgba(201,149,42,0.07)" : "transparent"; }}
                  onTouchStart={e => { e.currentTarget.style.background = "var(--cream2)"; }}
                  onTouchEnd={e => { e.currentTarget.style.background = tab === item.id ? "rgba(201,149,42,0.07)" : "transparent"; }}
                >
                  {/* Colored tile */}
                  <span style={{
                    width: "40px", height: "40px", borderRadius: "10px",
                    background: item.tile, flexShrink: 0,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: "22px", lineHeight: 1,
                  }}>{item.icon}</span>
                  {/* Label */}
                  <span style={{ flex: 1, fontSize: "16px", fontWeight: 600, color: "var(--ink)", lineHeight: 1.2 }}>{item.label}</span>
                  {/* Chevron */}
                  <span style={{ fontSize: "18px", color: "var(--cream3)", fontWeight: 300, lineHeight: 1 }}>›</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}




// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [user, setUser] = useState(null);
  const [passwordRecovery, setPasswordRecovery] = useState(() => isPasswordRecoveryPending());
  const [tab, setTab] = useState("dashboard");
  const [animalsSearch, setAnimalsSearch] = useState("");
  const [animalsFilterHeatDue, setAnimalsFilterHeatDue] = useState(false);
  const [viewingAnimal, setViewingAnimal] = useState(null);
  const [animals, setAnimals] = useState([]);
  const [gestations, setGestations] = useState([]);
  const [notes, setNotes] = useState([]);
  const [offspring, setOffspring] = useState({});
  const [settings, setSettings] = useState(() => ({ ...DEFAULT_SETTINGS }));
  const [feederPrograms, setFeederPrograms] = useState([]);
  const [pastures, setPastures] = useState([]);
  const [pastureBaleCounts, setPastureBaleCounts] = useState({});
  const [pastureFeedLogs, setPastureFeedLogs] = useState({});
  const [expenses, setExpenses] = useState([]);
  const [loadSales, setLoadSales] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [feederPreselectAnimalId, setFeederPreselectAnimalId] = useState(null);
  const [feederBulkAnimalIds, setFeederBulkAnimalIds] = useState([]);
  const [deliveryGestureId, setDeliveryGestureId] = useState(null);
  const [highlightGestationId, setHighlightGestationId] = useState(null);
  const [promptAddOffspring, setPromptAddOffspring] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [hayLots, setHayLots] = useState([]);
  const [hayLogs, setHayLogs] = useState([]);
  const [hayHarvests, setHayHarvests] = useState([]);
  const [hayHarvestMoves, setHayHarvestMoves] = useState([]);
  const [haySales, setHaySales] = useState([]);
  const [subscription, setSubscription] = useState({ status: 'free', grandfathered: false, plan: null });
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const initialLoadDone = useRef(false);
  const [loadDone, setLoadDone] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveStatus, setSaveStatus] = useState(null); // null | "saving" | "saved" | "error"
  const saveStatusTimeoutRef = useRef(null);
  const saveIndicatorEnabled = useRef(false);
  const saveErrorSticky = useRef(false);
  const pendingSaves = useRef(0);
  const animalsSaveRef = useRef(Promise.resolve());
  const farmSaveRef = useRef(Promise.resolve());

  function enqueueFarmSave(task) {
    const next = farmSaveRef.current.catch(() => {}).then(task);
    farmSaveRef.current = next.then(() => {}, () => {});
    return next;
  }
  const pendingFlushes = useRef(new Map());

  const isGuest = user?.isGuest === true;
  const isProUser = subscription.status === 'active' || subscription.status === 'trialing' || subscription.grandfathered;
  const moon = getMoonPhase();
  const season = getSeason();

  useEffect(() => {
    const el = document.createElement("style");
    el.textContent = GLOBAL_CSS;
    document.head.appendChild(el);
    return () => document.head.removeChild(el);
  }, []);

  useEffect(() => {
    const el = document.createElement("style");
    el.textContent = `
      @keyframes hl-saved-fadeout { 0%, 60% { opacity: 1; } 100% { opacity: 0; } }
      @keyframes hl-spinner-pulse { 0%, 100% { opacity: 0.9; } 50% { opacity: 0.25; } }
      @media (max-width: 768px) { .hl-save-indicator { bottom: 72px !important; } }
    `;
    document.head.appendChild(el);
    return () => document.head.removeChild(el);
  }, []);

  // Enable the save indicator only after initial load settles (prevents showing on first data fetch)
  useEffect(() => {
    if (!loadDone) { saveIndicatorEnabled.current = false; return; }
    const t = setTimeout(() => { saveIndicatorEnabled.current = true; }, 3000);
    return () => clearTimeout(t);
  }, [loadDone]);

  function markSaveFailed() {
    saveErrorSticky.current = true;
    if (saveStatusTimeoutRef.current) clearTimeout(saveStatusTimeoutRef.current);
    setSaveStatus("error");
  }

  function completeSave() {
    if (pendingSaves.current > 0) return;
    // Keep a prior failure visible until a later save succeeds.
    if (!saveIndicatorEnabled.current && !saveErrorSticky.current) return;
    saveErrorSticky.current = false;
    setSaveStatus("saved");
    if (saveStatusTimeoutRef.current) clearTimeout(saveStatusTimeoutRef.current);
    saveStatusTimeoutRef.current = setTimeout(() => setSaveStatus(null), 2000);
  }

  function beginSave() {
    pendingSaves.current += 1;
    setSaveStatus("saving");
  }

  function finishSave(ok, skipped = false) {
    pendingSaves.current = Math.max(0, pendingSaves.current - 1);
    if (skipped) {
      if (pendingSaves.current === 0 && saveStatus !== "error") setSaveStatus(null);
      return;
    }
    if (!ok) markSaveFailed();
    else completeSave();
  }

  // Persist one key to Supabase (user_data table). No-op for guest or missing session.
  // On timeout (57014): retry with exponential backoff (2s, 4s, 8s), up to 3 retries before surfacing error.

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        const ts = new Date().toISOString();
        supabase.from("user_data").upsert({ user_id: session.user.id, key: "last_seen", data: ts }, { onConflict: "user_id,key" })
          .then(({ error }) => { if (error) console.error("[Supabase] last_seen write failed:", error); });
      }
    });
    const { data: { subscription: authListener } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(prev => {
        if (session?.user) {
          const ts = new Date().toISOString();
          supabase.from("user_data").upsert({ user_id: session.user.id, key: "last_seen", data: ts }, { onConflict: "user_id,key" })
            .then(({ error }) => { if (error) console.error("[Supabase] last_seen write failed:", error); });
          return session.user;
        }
        if (prev?.isGuest) return prev;
        return null;
      });
    });
    return () => authListener.unsubscribe();
  }, []);

  useEffect(() => {
    if (isPasswordRecoveryPending()) setPasswordRecovery(true);
    const unsubscribe = subscribePasswordRecovery(setPasswordRecovery);
    const stopListening = listenForPasswordRecoveryUrl();
    return () => {
      unsubscribe();
      stopListening();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setAnimals([]);
      setGestations([]);
      setNotes([]);
      setOffspring({});
      setSettings({ ...DEFAULT_SETTINGS });
      setFeederPrograms([]);
      setPastures([]);
      setPastureBaleCounts({});
      setPastureFeedLogs({});
      setExpenses([]);
      setLoadSales([]);
      setTasks([]);
      setContacts([]);
      setHayLots([]);
      setHayLogs([]);
      setHayHarvests([]);
      setHayHarvestMoves([]);
      setHaySales([]);
      initialLoadDone.current = false;
      setLoadDone(false);
      setLoadError(null);
      return;
    }
    if (user.isGuest) {
      initialLoadDone.current = false;
      setLoadDone(false);
      setLoadError(null);
      try {
        const raw = localStorage.getItem(GUEST_STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        const animalsData = Array.isArray(data.animals) ? data.animals : [];
        const gestationsData = Array.isArray(data.gestations) ? data.gestations : [];
        const offspringData = data.offspring && typeof data.offspring === "object" ? data.offspring : {};
        const settingsData = data.settings && typeof data.settings === "object" ? { ...DEFAULT_SETTINGS, ...data.settings } : { ...DEFAULT_SETTINGS };
        const { gestations: cleanedGestations, offspring: cleanedOffspring } = cleanupOrphanedRecords(animalsData, gestationsData, offspringData);
        const animalIds = new Set(animalsData.map(a => a.id));
        const feederData = Array.isArray(data.feederPrograms) ? data.feederPrograms.filter(f => animalIds.has(f.animalId)) : [];
        setAnimals(animalsData);
        setGestations(cleanedGestations);
        setNotes(Array.isArray(data.notes) ? data.notes : []);
        setOffspring(cleanedOffspring);
        setSettings(settingsData);
        setFeederPrograms(feederData);
        setPastures(Array.isArray(data.pastures) ? data.pastures : []);
        setPastureBaleCounts(data.pastureBaleCounts && typeof data.pastureBaleCounts === "object" ? data.pastureBaleCounts : {});
        setPastureFeedLogs(data.pastureFeedLogs && typeof data.pastureFeedLogs === "object" ? data.pastureFeedLogs : {});
        setExpenses(Array.isArray(data.expenses) ? data.expenses : []);
        setLoadSales(Array.isArray(data.loadSales) ? data.loadSales : []);
        setTasks(Array.isArray(data.tasks) ? data.tasks : []);
        setContacts(Array.isArray(data.contacts) ? data.contacts : []);
        setHayLots(Array.isArray(data.hayLots) ? data.hayLots : []);
        setHayLogs(Array.isArray(data.hayLogs) ? data.hayLogs : []);
        setHayHarvests(Array.isArray(data.hayHarvests) ? data.hayHarvests : []);
        setHayHarvestMoves(Array.isArray(data.hayHarvestMoves) ? data.hayHarvestMoves : []);
        setHaySales(Array.isArray(data.haySales) ? data.haySales : []);
      } catch {
        setLoadError("Guest data on this device could not be read. Saving is paused so the stored copy is not overwritten.");
        setAnimals([]);
        setGestations([]);
        setNotes([]);
        setOffspring({});
        setSettings({ ...DEFAULT_SETTINGS });
        setFeederPrograms([]);
        setPastures([]);
        setPastureBaleCounts({});
        setPastureFeedLogs({});
        setContacts([]);
        setHayLots([]);
        setHayLogs([]);
        setHayHarvests([]);
        setHayHarvestMoves([]);
        setHaySales([]);
        setLoadDone(false);
        return;
      }
      setLoadDone(true);
      return;
    }

    initialLoadDone.current = false;
    setLoadDone(false);
    setLoadError(null);
    loadAllData(user.id).then(async ({
      animals: animalsData, tasks: tasksData, gestations: gestationsData,
      contacts: contactsData, expenses: expensesData, feederPrograms: feederData,
      loadSales: salesData, notes: notesData, pastures: pasturesData,
      pastureBaleCounts: baleCountsData,
      pastureFeedLogs: feedLogsData, settings: settingsData, offspring: offspringData,
    }) => {
      const { gestations: cleanedGestations, offspring: cleanedOffspring } =
        cleanupOrphanedRecords(animalsData, gestationsData, offspringData);
      const animalIds = new Set(animalsData.map(a => a.id));
      const filteredFeeder = feederData.filter(f => animalIds.has(f.animalId));
      setAnimals(animalsData);
      lastHistoryAnimals.current = animalsData;
      setGestations(cleanedGestations);
      setNotes(notesData);
      setOffspring(cleanedOffspring);
      setSettings({ ...DEFAULT_SETTINGS, ...settingsData });
      setFeederPrograms(filteredFeeder);
      setPastures(pasturesData);
      setPastureBaleCounts(baleCountsData && typeof baleCountsData === "object" ? baleCountsData : {});
      setPastureFeedLogs(feedLogsData);
      setExpenses(expensesData);
      setLoadSales(salesData);
      setTasks(tasksData);
      setContacts(contactsData);
      lastLoadedAt.current = await readFarmWatermark(user.id);
      setLoadDone(true);
    }).catch(err => {
      console.error('[DB] loadAllData failed:', err);
      // Never mark load complete on failure — persist must stay disabled so a
      // blank fallback state cannot overwrite or delete the user's real rows.
      setLoadError(err?.message || "Could not load your farm data.");
      setLoadDone(false);
      initialLoadDone.current = false;
    });
  }, [user?.id, user?.isGuest, loadAttempt]); // eslint-disable-line react-hooks/exhaustive-deps -- user object identity changes more often than id/guest; reload is keyed off those fields

  // Tracks when data was last loaded or persisted — used to detect external DB changes
  const lastLoadedAt = useRef(0);
  const farmChannelRef = useRef(null);
  const ignoreRemotePersist = useRef(false);

  function farmSync() {
    return {
      lastLoadedAt: lastLoadedAt.current,
      onStaleData: async () => {
        const fresh = await loadAllData(user.id);
        lastLoadedAt.current = await readFarmWatermark(user.id);
        ignoreRemotePersist.current = true;
        setAnimals(fresh.animals);
        setGestations(fresh.gestations);
        setNotes(fresh.notes);
        setOffspring(fresh.offspring && typeof fresh.offspring === "object" ? fresh.offspring : {});
        setPastures(fresh.pastures);
        setPastureBaleCounts(fresh.pastureBaleCounts && typeof fresh.pastureBaleCounts === "object" ? fresh.pastureBaleCounts : {});
        setPastureFeedLogs(fresh.pastureFeedLogs);
        lastHistoryAnimals.current = fresh.animals;
      },
    };
  }

  function notifyOtherTabs() {
    try {
      farmChannelRef.current?.postMessage({ userId: user?.id, at: lastLoadedAt.current });
    } catch {
      // Other tabs still refresh on focus if BroadcastChannel is unavailable.
    }
  }

  // Refs always mirror latest state so debounced callbacks never close over stale values.
  // Updating .current during render is intentional; doing it in an effect would let a save run on stale data.
  /* eslint-disable react-hooks/refs */
  const animalsRef = useRef(animals);
  animalsRef.current = animals;
  const lastHistoryAnimals = useRef([]);
  const gestationsRef = useRef(gestations);
  gestationsRef.current = gestations;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const offspringRef = useRef(offspring);
  offspringRef.current = offspring;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const feederProgramsRef = useRef(feederPrograms);
  feederProgramsRef.current = feederPrograms;
  const pasturesRef = useRef(pastures);
  pasturesRef.current = pastures;
  const pastureBaleCountsRef = useRef(pastureBaleCounts);
  pastureBaleCountsRef.current = pastureBaleCounts;
  const pastureFeedLogsRef = useRef(pastureFeedLogs);
  pastureFeedLogsRef.current = pastureFeedLogs;
  const expensesRef = useRef(expenses);
  expensesRef.current = expenses;
  const loadSalesRef = useRef(loadSales);
  loadSalesRef.current = loadSales;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const hayLotsRef = useRef(hayLots);
  hayLotsRef.current = hayLots;
  const hayLogsRef = useRef(hayLogs);
  hayLogsRef.current = hayLogs;
  const hayHarvestsRef = useRef(hayHarvests);
  hayHarvestsRef.current = hayHarvests;
  const hayHarvestMovesRef = useRef(hayHarvestMoves);
  hayHarvestMovesRef.current = hayHarvestMoves;
  const haySalesRef = useRef(haySales);
  haySalesRef.current = haySales;
  /* eslint-enable react-hooks/refs */

  const persistGuest = () => {
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify({
        animals: animalsRef.current,
        gestations: gestationsRef.current,
        notes: notesRef.current,
        offspring: offspringRef.current,
        settings: settingsRef.current,
        feederPrograms: feederProgramsRef.current,
        pastures: pasturesRef.current,
        pastureBaleCounts: pastureBaleCountsRef.current,
        pastureFeedLogs: pastureFeedLogsRef.current,
        expenses: expensesRef.current,
        loadSales: loadSalesRef.current,
        tasks: tasksRef.current,
        contacts: contactsRef.current,
        hayLots: hayLotsRef.current,
        hayLogs: hayLogsRef.current,
        hayHarvests: hayHarvestsRef.current,
        hayHarvestMoves: hayHarvestMovesRef.current,
        haySales: haySalesRef.current,
      }));
      return true;
    } catch {
      return false;
    }
  };


  useEffect(() => {
    console.log('[PERSIST] animals fired — user:', !!user, 'loadDone:', initialLoadDone.current, 'isGuest:', user?.isGuest);
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const run = async () => {
      beginSave();
      let skipped = false;
      const save = enqueueFarmSave(() => runSaveWithRetry(async () => {
        const result = await persistAnimals(user.id, animalsRef.current, {
          lastLoadedAt: lastLoadedAt.current,
          onStaleData: async () => {
            const fresh = await loadAllData(user.id);
            lastLoadedAt.current = await readFarmWatermark(user.id);
            ignoreRemotePersist.current = true;
            setAnimals(fresh.animals);
            setGestations(fresh.gestations);
            setNotes(fresh.notes);
            setOffspring(fresh.offspring && typeof fresh.offspring === "object" ? fresh.offspring : {});
            setPastures(fresh.pastures);
            setPastureBaleCounts(fresh.pastureBaleCounts && typeof fresh.pastureBaleCounts === "object" ? fresh.pastureBaleCounts : {});
            setPastureFeedLogs(fresh.pastureFeedLogs);
            lastHistoryAnimals.current = fresh.animals;
          },
        });
        if (result?.skipped) {
          skipped = true;
          return;
        }
        if (!result?.skipped) lastLoadedAt.current = await readFarmWatermark(user.id);
        const changedAnimals = animalsNeedingHistorySnapshot(lastHistoryAnimals.current, animalsRef.current);
        if (changedAnimals.length > 0) logAnimalHistory(user.id, changedAnimals);
        lastHistoryAnimals.current = animalsRef.current;
      }));
      animalsSaveRef.current = save.catch(() => {});
      try {
        await save;
        if (!skipped) notifyOtherTabs();
        finishSave(!skipped, skipped);
      } catch { finishSave(false); }
    };
    pendingFlushes.current.set("animals", run);
    const t = setTimeout(() => {
      pendingFlushes.current.delete("animals");
      run();
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, animals]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try {
        let skipped = false;
        await enqueueFarmSave(() => runSaveWithRetry(async () => {
          const result = await persistGestations(user.id, gestationsRef.current, farmSync());
          skipped = Boolean(result?.skipped);
          if (!result?.skipped) lastLoadedAt.current = await readFarmWatermark(user.id);
        }));
        if (!skipped) notifyOtherTabs();
        finishSave(!skipped, skipped);
      } catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, gestations]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try {
        let skipped = false;
        await enqueueFarmSave(() => runSaveWithRetry(async () => {
          const result = await persistNotes(user.id, notesRef.current, farmSync());
          skipped = Boolean(result?.skipped);
          if (!result?.skipped) lastLoadedAt.current = await readFarmWatermark(user.id);
        }));
        if (!skipped) notifyOtherTabs();
        finishSave(!skipped, skipped);
      }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, notes]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try {
        let skipped = false;
        await enqueueFarmSave(() => runSaveWithRetry(async () => {
          const result = await persistOffspring(user.id, offspringRef.current, farmSync());
          skipped = Boolean(result?.skipped);
          if (!result?.skipped) lastLoadedAt.current = await readFarmWatermark(user.id);
        }));
        if (!skipped) notifyOtherTabs();
        finishSave(!skipped, skipped);
      }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, offspring]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try { await runSaveWithRetry(() => persistSettings(user.id, settingsRef.current)); finishSave(true); }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, settings]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try { await runSaveWithRetry(() => persistFeederPrograms(user.id, feederProgramsRef.current)); finishSave(true); }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, feederPrograms]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try {
        let skipped = false;
        await enqueueFarmSave(() => runSaveWithRetry(async () => {
          const result = await persistPastures(user.id, pasturesRef.current, pastureBaleCountsRef.current, farmSync());
          skipped = Boolean(result?.skipped);
          if (!result?.skipped) lastLoadedAt.current = await readFarmWatermark(user.id);
        }));
        if (!skipped) notifyOtherTabs();
        finishSave(!skipped, skipped);
      }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, pastures, pastureBaleCounts]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try {
        let skipped = false;
        await enqueueFarmSave(() => runSaveWithRetry(async () => {
          const result = await persistPastureFeedLogs(user.id, pastureFeedLogsRef.current, farmSync());
          skipped = Boolean(result?.skipped);
          if (!result?.skipped) lastLoadedAt.current = await readFarmWatermark(user.id);
        }));
        if (!skipped) notifyOtherTabs();
        finishSave(!skipped, skipped);
      }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, pastureFeedLogs]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try { await runSaveWithRetry(() => persistExpenses(user.id, expensesRef.current)); finishSave(true); }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, expenses]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try { await runSaveWithRetry(() => persistLoadSales(user.id, loadSalesRef.current)); finishSave(true); }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, loadSales]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try { await runSaveWithRetry(() => persistTasks(user.id, tasksRef.current)); finishSave(true); }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, tasks]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (ignoreRemotePersist.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); return; }
    setSaveStatus(prev => (prev === "error" ? prev : "unsaved"));
    const t = setTimeout(async () => {
      beginSave();
      try { await runSaveWithRetry(() => persistContacts(user.id, contactsRef.current)); finishSave(true); }
      catch { finishSave(false); }
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [user?.id, user?.isGuest, contacts]); // eslint-disable-line react-hooks/exhaustive-deps -- save helpers are recreated each render; the effect is keyed off the saved collection

  useEffect(() => {
    if (!user || !initialLoadDone.current) return;
    if (user.isGuest) { if (persistGuest()) completeSave(); else markSaveFailed(); }
  }, [user?.id, user?.isGuest, hayLots, hayLogs, hayHarvests, hayHarvestMoves, haySales]); // eslint-disable-line react-hooks/exhaustive-deps -- guest persist reads the latest user

  useEffect(() => {
    const warn = (event) => {
      if (!shouldWarnBeforeUnload(saveStatus) && pendingSaves.current === 0) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveStatus]);

  useEffect(() => {
    const flush = () => {
      if (!user || user.isGuest || !initialLoadDone.current) return;
      const jobs = [...pendingFlushes.current.values()];
      pendingFlushes.current.clear();
      jobs.forEach(run => { run(); });
      persistPastures(user.id, pasturesRef.current, pastureBaleCountsRef.current, farmSync()).catch(err => {
        console.error("[DB] pasture flush failed:", err);
      });
      persistAnimals(user.id, animalsRef.current, farmSync()).catch(err => {
        console.error("[DB] animal flush failed:", err);
      });
      persistNotes(user.id, notesRef.current, farmSync()).catch(err => {
        console.error("[DB] notes flush failed:", err);
      });
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [user?.id, user?.isGuest]); // eslint-disable-line react-hooks/exhaustive-deps -- flush reads the latest refs; user identity changes more often than id

  useEffect(() => {
    if (!user || user.isGuest) return undefined;
    const reloadIfNewer = async () => {
      if (!initialLoadDone.current || pendingSaves.current > 0) return;
      try {
        const newest = await readFarmWatermark(user.id);
        if (newest && newest > (Number(lastLoadedAt.current) || 0)) {
          await farmSync().onStaleData();
        }
      } catch (err) {
        console.error("[DB] farm refresh failed:", err);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") reloadIfNewer();
    };
    let channel = null;
    try {
      channel = new BroadcastChannel(FARM_SYNC_CHANNEL);
      farmChannelRef.current = channel;
      channel.onmessage = (event) => {
        if (event?.data?.userId && event.data.userId !== user.id) return;
        reloadIfNewer();
      };
    } catch {
      channel = null;
    }
    window.addEventListener("focus", reloadIfNewer);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", reloadIfNewer);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
      if (farmChannelRef.current === channel) farmChannelRef.current = null;
    };
  }, [user?.id, user?.isGuest]); // eslint-disable-line react-hooks/exhaustive-deps -- refresh uses latest refs

  // Mirror loadDone into the ref AFTER all persist effects run (effects fire in source order).
  // This ensures persist effects see initialLoadDone.current === false on the first post-load
  // render and skip it; subsequent renders from user edits see true and persist normally.
  useEffect(() => {
    initialLoadDone.current = loadDone;
    ignoreRemotePersist.current = false;
  }, [loadDone, animals, pastures, notes, gestations, offspring, pastureFeedLogs]);

  useEffect(() => {
    if (!user || user.isGuest) return;
    loadHayInventory(user.id).then(({ hayLots: lots, hayLogs: logs }) => {
      setHayLots(lots);
      setHayLogs(logs);
    }).catch(err => {
      console.error('[DB] loadHayInventory failed:', err);
      setLoadError(err?.message || "Could not load hay inventory.");
    });
    loadHayProduction(user.id).then(({ hayHarvests: harvests, hayHarvestMoves: moves, haySales: sales }) => {
      setHayHarvests(harvests);
      setHayHarvestMoves(moves);
      setHaySales(sales);
    }).catch(err => {
      console.error('[DB] loadHayProduction failed:', err);
      setLoadError(err?.message || "Could not load hay production.");
    });
  }, [user?.id, loadAttempt]); // eslint-disable-line react-hooks/exhaustive-deps -- hay load is keyed off user id and retry, not the user object

  useEffect(() => {
    if (!user || user.isGuest) {
      setSubscription({ status: 'free', grandfathered: false, plan: null });
      return;
    }
    loadSubscription(user.id).then(setSubscription).catch(() => {});
  }, [user?.id, user?.isGuest]); // eslint-disable-line react-hooks/exhaustive-deps -- subscription load is keyed off user id/guest flag

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("payment") === "success" && user && !user.isGuest) {
      loadSubscription(user.id).then(setSubscription).catch(() => {});
      params.delete("payment");
      const newSearch = params.toString();
      window.history.replaceState(null, "", newSearch ? `?${newSearch}` : window.location.pathname);
    }
  }, [user?.id, user?.isGuest]); // eslint-disable-line react-hooks/exhaustive-deps -- payment success check is keyed off user id/guest flag

  const visibility = settings?.tabVisibility ?? DEFAULT_TAB_VISIBILITY;
  const visibleTabIds = new Set([
    "dashboard",
    "animals",
    ...(visibility.gestation !== false ? ["gestation"] : []),
    ...(visibility.feeder !== false ? ["feeder"] : []),
    ...(visibility.pastures !== false ? ["pastures"] : []),
    ...(visibility.notes !== false ? ["notes"] : []),
    ...(visibility.expenses !== false ? ["expenses"] : []),
    ...(visibility.sales !== false ? ["sales"] : []),
    ...(visibility.tasks !== false ? ["tasks"] : []),
    ...(visibility.weaning !== false ? ["weaning"] : []),
    ...(visibility.hay !== false ? ["hay"] : []),
    ...(visibility.hayProduction !== false ? ["hayProduction"] : []),
    "settings",
    "help",
  ]);
  useEffect(() => {
    if (!visibleTabIds.has(tab)) setTab("dashboard");
  }, [tab, visibility.gestation, visibility.feeder, visibility.pastures, visibility.notes, visibility.expenses, visibility.sales, visibility.tasks, visibility.weaning]); // eslint-disable-line react-hooks/exhaustive-deps -- visibleTabIds is rebuilt every render; listed visibility flags are the real inputs

  if (typeof window !== "undefined" && window.location.pathname === "/privacy") {
    return <Privacy />;
  }

  if (passwordRecovery) {
    return <ResetPasswordPage />;
  }

  if (user === null) {
    return <Auth onLogin={() => {}} onContinueAsGuest={() => setUser(GUEST_USER)} />;
  }

  if (!loadDone && !user?.isGuest) {
    return (
      <div style={{ minHeight: "100vh", background: "var(--cream)", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" }}>
        <p style={{ color: "var(--ink2)", fontSize: "16px", fontWeight: 600 }}>Loading your farm data…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div style={{ minHeight: "100vh", background: "var(--cream)", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" }}>
        <div style={{ maxWidth: "420px", textAlign: "center" }}>
          <p style={{ color: "var(--ink2)", fontSize: "16px", marginBottom: "8px", fontWeight: 600 }}>Could not load your farm data.</p>
          <p style={{ color: "var(--muted)", fontSize: "14px", marginBottom: "20px" }}>{loadError}</p>
          <button type="button" onClick={() => setLoadAttempt(n => n + 1)} style={{ padding: "10px 20px", background: "var(--green)", color: "#fff", border: "none", borderRadius: "var(--radius)", fontWeight: 600, cursor: "pointer" }}>Retry</button>
        </div>
      </div>
    );
  }

  if (typeof window !== "undefined" && window.location.pathname === "/account") {
    if (user.isGuest) return <Auth onLogin={() => {}} onContinueAsGuest={() => setUser(GUEST_USER)} />;
    return <Account user={user} subscription={subscription} />;
  }

  return (
    <div style={{ minHeight: "100vh", background: "var(--cream)" }}>
      {isGuest && (
        <div style={{ background: "#1B3A2B", color: "rgba(255,255,255,0.9)", fontSize: "13px", padding: "10px 20px", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", flexWrap: "wrap" }}>
          <span>You're using guest mode — your data is saved on this device only.</span>
          <button type="button" onClick={() => setUser(null)} style={{ background: "none", border: "none", color: "var(--brass3)", textDecoration: "underline", cursor: "pointer", fontWeight: 600 }}>Sign up</button>
          <span>to sync across devices.</span>
        </div>
      )}
      <Nav tab={tab} setTab={setTab} hideGestationTab={viewingAnimal != null && !isFemale(viewingAnimal)} settings={settings} />
      {tab === "dashboard" && <TabErrorBoundary key="dashboard" setTab={setTab}><Dashboard animals={animals} gestations={gestations} offspring={offspring} moon={moon} season={season} user={user} setTab={setTab} setAnimalsSearch={setAnimalsSearch} setAnimalsFilterHeatDue={setAnimalsFilterHeatDue} expenses={expenses} tasks={tasks} settings={settings} loadDone={loadDone} setHighlightGestationId={setHighlightGestationId} setViewingAnimal={setViewingAnimal} /></TabErrorBoundary>}
      {tab === "animals"   && <TabErrorBoundary key="animals" setTab={setTab}><Animals animals={animals} setAnimals={setAnimals} offspring={offspring} setOffspring={setOffspring} gestations={gestations} setGestations={setGestations} user={user} viewingAnimal={viewingAnimal} setViewingAnimal={setViewingAnimal} search={animalsSearch} setSearch={setAnimalsSearch} filterHeatDue={animalsFilterHeatDue} setFilterHeatDue={setAnimalsFilterHeatDue} defaultSpecies={settings?.defaultSpecies ?? "Cattle"} feederPrograms={feederPrograms} setFeederPrograms={setFeederPrograms} setTab={setTab} setFeederPreselectAnimalId={setFeederPreselectAnimalId} setFeederBulkAnimalIds={setFeederBulkAnimalIds} setExpenses={setExpenses} settings={settings} setSettings={setSettings} pastures={pastures} notes={notes} setNotes={setNotes} setDeliveryGestureId={setDeliveryGestureId} promptAddOffspring={promptAddOffspring} setPromptAddOffspring={setPromptAddOffspring} contacts={contacts} setContacts={setContacts} isProUser={isProUser} setShowUpgradeModal={setShowUpgradeModal} /></TabErrorBoundary>}
      {tab === "gestation" && <TabErrorBoundary key="gestation" setTab={setTab}><Gestation animals={animals} setAnimals={setAnimals} gestations={gestations} setGestations={setGestations} user={user} offspring={offspring} setOffspring={setOffspring} setTab={setTab} setViewingAnimal={setViewingAnimal} deliveryGestureId={deliveryGestureId} setDeliveryGestureId={setDeliveryGestureId} setPromptAddOffspring={setPromptAddOffspring} highlightGestationId={highlightGestationId} setHighlightGestationId={setHighlightGestationId} isProUser={isProUser} setShowUpgradeModal={setShowUpgradeModal} /></TabErrorBoundary>}
      {tab === "feeder"    && <TabErrorBoundary key="feeder" setTab={setTab}><FeederCattle animals={animals} setAnimals={setAnimals} feederPrograms={feederPrograms} setFeederPrograms={setFeederPrograms} setTab={setTab} setViewingAnimal={setViewingAnimal} feederPreselectAnimalId={feederPreselectAnimalId} setFeederPreselectAnimalId={setFeederPreselectAnimalId} feederBulkAnimalIds={feederBulkAnimalIds} setFeederBulkAnimalIds={setFeederBulkAnimalIds} /></TabErrorBoundary>}
      {tab === "pastures"  && <TabErrorBoundary key="pastures" setTab={setTab}><Pastures animals={animals} setAnimals={setAnimals} pastures={pastures} setPastures={setPastures} pastureBaleCounts={pastureBaleCounts} setPastureBaleCounts={setPastureBaleCounts} pastureFeedLogs={pastureFeedLogs} setPastureFeedLogs={setPastureFeedLogs} setExpenses={setExpenses} setTab={setTab} setViewingAnimal={setViewingAnimal} feederPrograms={feederPrograms} gestations={gestations} setGestations={setGestations} notes={notes} setNotes={setNotes} isProUser={isProUser} setShowUpgradeModal={setShowUpgradeModal} hayLots={hayLots} setHayLots={setHayLots} hayLogs={hayLogs} setHayLogs={setHayLogs} user={user} /></TabErrorBoundary>}
      {tab === "notes"     && <TabErrorBoundary key="notes" setTab={setTab}><Notes notes={notes} setNotes={setNotes} user={user} animals={animals} /></TabErrorBoundary>}
      {tab === "expenses"  && <TabErrorBoundary key="expenses" setTab={setTab}><Expenses expenses={expenses} setExpenses={setExpenses} animals={animals} pastures={pastures} setTab={setTab} setViewingAnimal={setViewingAnimal} /></TabErrorBoundary>}
      {tab === "sales"     && <TabErrorBoundary key="sales" setTab={setTab}><Sales animals={animals} setAnimals={setAnimals} loadSales={loadSales} setLoadSales={setLoadSales} haySales={haySales} expenses={expenses} settings={settings} contacts={contacts} supabase={supabase} userId={user?.id} isProUser={isProUser} setShowUpgradeModal={setShowUpgradeModal} /></TabErrorBoundary>}
      {tab === "tasks"     && <TabErrorBoundary key="tasks" setTab={setTab}><Tasks tasks={tasks} setTasks={setTasks} animals={animals} gestations={gestations} offspring={offspring} pastures={pastures} setTab={setTab} /></TabErrorBoundary>}
      {tab === "weaning"   && <TabErrorBoundary key="weaning" setTab={setTab}><Weaning animals={animals} setAnimals={setAnimals} offspring={offspring} setOffspring={setOffspring} setViewingAnimal={setViewingAnimal} setTab={setTab} /></TabErrorBoundary>}
      {tab === "hay"       && <TabErrorBoundary key="hay" setTab={setTab}><HayInventory hayLots={hayLots} setHayLots={setHayLots} hayLogs={hayLogs} setHayLogs={setHayLogs} user={user} pastures={pastures} animals={animals} pastureFeedLogs={pastureFeedLogs} hayHarvests={hayHarvests} hayHarvestMoves={hayHarvestMoves} setHayHarvestMoves={setHayHarvestMoves} isProUser={isProUser} setShowUpgradeModal={setShowUpgradeModal} /></TabErrorBoundary>}
      {tab === "hayProduction" && <TabErrorBoundary key="hayProduction" setTab={setTab}><HayProduction hayHarvests={hayHarvests} setHayHarvests={setHayHarvests} hayHarvestMoves={hayHarvestMoves} setHayHarvestMoves={setHayHarvestMoves} haySales={haySales} setHaySales={setHaySales} hayLots={hayLots} setHayLots={setHayLots} hayLogs={hayLogs} setHayLogs={setHayLogs} pastures={pastures} animals={animals} user={user} /></TabErrorBoundary>}
      {tab === "help"      && <TabErrorBoundary key="help" setTab={setTab}><Help onBack={() => setTab("settings")} /></TabErrorBoundary>}
      {tab === "settings"  && <TabErrorBoundary key="settings" setTab={setTab}><Settings settings={settings} setSettings={setSettings} contacts={contacts} setContacts={setContacts} onLogout={isGuest ? () => setUser(null) : () => supabase.auth.signOut()} setTab={setTab} /></TabErrorBoundary>}
      {showUpgradeModal && <UpgradeModal user={user} onClose={() => setShowUpgradeModal(false)} />}
      {saveStatus && (
        <div
          className="hl-save-indicator no-print"
          style={{
            position: "fixed",
            bottom: "20px",
            right: "16px",
            zIndex: 9999,
            fontSize: "12px",
            fontWeight: 500,
            padding: "6px 12px",
            borderRadius: "20px",
            boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            display: "flex",
            alignItems: "center",
            gap: "6px",
            pointerEvents: "none",
            userSelect: "none",
            lineHeight: 1.4,
            ...(saveStatus === "saving" ? {
              background: "rgba(255,255,255,0.96)",
              color: "var(--brass)",
              border: "1px solid rgba(201,149,42,0.35)",
            } : saveStatus === "saved" ? {
              background: "rgba(255,255,255,0.96)",
              color: "var(--green)",
              border: "1px solid rgba(42,100,74,0.3)",
              animation: "hl-saved-fadeout 2s forwards",
            } : {
              background: "rgba(255,255,255,0.97)",
              color: "#c0392b",
              border: "1px solid rgba(192,57,43,0.3)",
            }),
          }}
        >
          {saveStatusLabel(saveStatus)}
        </div>
      )}
    </div>
  );
}
