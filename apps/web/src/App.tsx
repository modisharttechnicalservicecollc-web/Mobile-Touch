import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BarChart3,
  Bell,
  Boxes,
  Calculator,
  FileBarChart2,
  LayoutDashboard,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  PackagePlus,
  Receipt,
  ScrollText,
  Settings as SettingsIcon,
  ShoppingCart,
  Smartphone,
  Sun,
  Truck,
  UserCog,
  Users,
  Vault,
  Wallet,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import "./App.css";
import Auth from "./Auth";
import { supabase } from "./lib/supabase";
import { apiFetch } from "./lib/api";
import { classifyAuthTransition } from "./lib/authSessionTransition";
import {
  clearStoredOwnerBranches,
  readStoredOwnerBranch,
  writeStoredOwnerBranch,
} from "./lib/branchSelection";
import {
  applyBrandingToDocument,
  DEFAULT_BRANDING,
  fetchBranding,
  type BrandingInfo,
} from "./lib/branding";
import { BrandLogo } from "./components/ui/BrandLogo";
import { FeedbackProvider } from "./components/ui/FeedbackProvider";
import { WakeUpScreen } from "./components/WakeUpScreen";
import { PwaUpdateBanner } from "./components/PwaUpdateBanner";
import { clearAllBillingDrafts } from "./components/billing/billingDraft";
import { reprintSavedInvoice } from "./components/billing/reprintInvoice";

const Billing = lazy(() => import("./Billing"));
const Purchases = lazy(() => import("./Purchases"));
const Suppliers = lazy(() => import("./Suppliers"));
const SalesReports = lazy(() => import("./SalesReports"));
const Products = lazy(() => import("./Products"));
const Inventory = lazy(() => import("./Inventory"));
const StaffUsers = lazy(() => import("./StaffUsers"));
const Customers = lazy(() => import("./Customers"));
const Expenses = lazy(() => import("./Expenses"));
const Settings = lazy(() => import("./Settings"));
const Dashboard = lazy(() => import("./Dashboard"));
const Accounting = lazy(() => import("./Accounting"));
const CashClosing = lazy(() => import("./CashClosing"));
const AuditLogs = lazy(() => import("./AuditLogs"));
const Reports = lazy(() => import("./Reports"));
const PublicBillView = lazy(() => import("./PublicBillView"));

type Profile = {
  full_name: string;
  role: "owner" | "admin" | "staff";
  branch_id: string | null;
  is_active: boolean;
};

type BranchOption = {
  id: string;
  branch_code: string;
  branch_name: string;
};

type GlobalSearchResults = {
  products: Array<{ id: string; product_code: string; product_name: string; selling_price: number }>;
  customers: Array<{ id: string; customer_name: string; mobile: string }>;
  invoices: Array<{
    id: string;
    invoice_number: string;
    customer_name: string | null;
    grand_total: number;
    branches?: { branch_code: string } | null;
  }>;
};

type MenuSection = {
  section: string;
  items: Array<{
    name: string;
    label: string;
    icon: ReactNode;
    roles: Array<"owner" | "admin" | "staff">;
  }>;
};

const MENU_SECTIONS: MenuSection[] = [
  {
    section: "Main",
    items: [
      { name: "Dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Billing", label: "Billing", icon: <Receipt size={18} strokeWidth={1.9} />, roles: ["owner", "admin", "staff"] },
    ],
  },
  {
    section: "Inventory",
    items: [
      { name: "Products", label: "Products", icon: <Smartphone size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Inventory & Stock", label: "Stock", icon: <Boxes size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Purchases", label: "Purchases", icon: <PackagePlus size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Suppliers", label: "Suppliers", icon: <Truck size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
    ],
  },
  {
    section: "Sales",
    items: [
      { name: "Sales Reports", label: "Sales Reports", icon: <FileBarChart2 size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Customers", label: "Customers", icon: <Users size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Cash Closing", label: "Cash Closing", icon: <Vault size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
    ],
  },
  {
    section: "Finance",
    items: [
      { name: "Expenses", label: "Expenses", icon: <Wallet size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Reports", label: "Reports", icon: <BarChart3 size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Accounting", label: "Accounting", icon: <Calculator size={18} strokeWidth={1.9} />, roles: ["owner"] },
    ],
  },
  {
    section: "Admin",
    items: [
      { name: "Staff & Users", label: "Staff", icon: <UserCog size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
      { name: "Audit Logs", label: "Audit Log", icon: <ScrollText size={18} strokeWidth={1.9} />, roles: ["owner"] },
      { name: "Settings", label: "Settings", icon: <SettingsIcon size={18} strokeWidth={1.9} />, roles: ["owner", "admin"] },
    ],
  },
];

function AppShell() {
  const [active, setActive] = useState("Dashboard");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [authNotice, setAuthNotice] = useState("");

  const [branding, setBranding] = useState<BrandingInfo>(DEFAULT_BRANDING);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("mt_theme");
    if (saved === "dark" || saved === "light") return saved;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mt_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [auditInitialAction, setAuditInitialAction] = useState("");
  const [prefillBarcode, setPrefillBarcode] = useState("");

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => readStoredOwnerBranch());
  const handleSelectBranch = useCallback((nextBranchId: string) => {
    setSelectedBranchId(nextBranchId);
    writeStoredOwnerBranch(nextBranchId);
  }, []);
  const [prefillReorder, setPrefillReorder] = useState<{
    productId: string;
    branchId: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GlobalSearchResults | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [alertsSummary, setAlertsSummary] = useState<{
    totalCount: number;
    items: Array<{
      key: string;
      label: string;
      count: number;
      targetPage: string;
      severity: string;
    }>;
    passwordResetRequests?: Array<{
      id: string;
      full_name: string;
      role: string;
      branch_name: string;
      requested_at: string;
    }>;
  }>({ totalCount: 0, items: [], passwordResetRequests: [] });
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [breadcrumbSub, setBreadcrumbSub] = useState<string>("");

  const refreshBranding = useCallback(async (branchId?: string | null) => {
    const info = await fetchBranding(branchId);
    setBranding(info);
    applyBrandingToDocument(info);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("mt_theme", theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem("mt_sidebar_collapsed", String(sidebarCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshBranding(profile?.branch_id);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [profile?.branch_id, refreshBranding]);

  const lastProfileJsonRef = useRef<string>("");
  const sessionTokenRef = useRef<string | null>(null);

  const handleConsumePrefill = useCallback(() => {
    setPrefillReorder(null);
  }, []);

  const handleAddProductByBarcode = useCallback((barcode: string) => {
    setPrefillBarcode(barcode);
    setActive("Products");
  }, []);

  const handleConsumePrefillBarcode = useCallback(() => {
    setPrefillBarcode("");
  }, []);
  const currentUserIdRef = useRef<string | null>(null);
  const verifiedUserIdRef = useRef<string | null>(null);

  // Check login session
  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
      if (mounted) {
        sessionTokenRef.current = initialSession?.access_token ?? null;
        currentUserIdRef.current = initialSession?.user.id ?? null;
        setSession(initialSession);
        setProfileLoading(Boolean(initialSession));
        setAuthLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      const nextUserId = nextSession?.user.id ?? null;
      const transition = classifyAuthTransition(event, currentUserIdRef.current, nextUserId);

      sessionTokenRef.current = nextSession?.access_token ?? null;
      currentUserIdRef.current = nextUserId;
      setSession(nextSession);

      if (transition.action === "signed_out") {
        verifiedUserIdRef.current = null;
        clearAllBillingDrafts();
        clearStoredOwnerBranches();
        setSelectedBranchId("");
        setProfile(null);
        setProfileLoading(false);
      } else if (transition.action === "new_sign_in") {
        clearStoredOwnerBranches();
        setSelectedBranchId("");
        setAuthNotice("");
        setProfileLoading(true);
      }
    });

    const handleAuthExpired = (event: Event) => {
      if (!mounted) return;
      const custom = event as CustomEvent<string>;
      verifiedUserIdRef.current = null;
      currentUserIdRef.current = null;
      sessionTokenRef.current = null;
      clearStoredOwnerBranches();
      setSelectedBranchId("");
      setAuthNotice(custom.detail || "Your session expired, please sign in again.");
      setProfile(null);
      setSession(null);
      setProfileLoading(false);
    };
    window.addEventListener("mt-auth-expired", handleAuthExpired);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener("mt-auth-expired", handleAuthExpired);
    };
  }, []);

  const sessionUserId = session?.user.id ?? null;

  useEffect(() => {
    let activeEffect = true;
    let isSigningOut = false;
    let isChecking = false;

    if (!sessionUserId) {
      verifiedUserIdRef.current = null;
      return;
    }

    const activeUserId = sessionUserId;

    async function verifyProfile() {
      const accessToken = sessionTokenRef.current;
      if (!accessToken || isChecking || isSigningOut) return;
      isChecking = true;

      try {
        const result = await apiFetch<{ profile?: Profile }>("/api/auth/profile", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });

        if (!activeEffect || isSigningOut) return;

        if (!result.profile) {
          if (verifiedUserIdRef.current !== activeUserId) {
            setAccessError("Profile verification failed. Please check your connection and try again.");
          }
          setProfileLoading(false);
          return;
        }

        const data = result.profile;
        const isInitialVerification = verifiedUserIdRef.current !== activeUserId;
        const nextJson = JSON.stringify({
          full_name: data.full_name,
          role: data.role,
          branch_id: data.branch_id,
          is_active: data.is_active,
        });

        verifiedUserIdRef.current = activeUserId;
        if (nextJson !== lastProfileJsonRef.current) {
          lastProfileJsonRef.current = nextJson;
          setProfile(data);
        }
        if (isInitialVerification) {
          setActive(data.role === "staff" ? "Billing" : "Dashboard");
        }
        setAccessError("");
        setProfileLoading(false);
      } catch (err) {
        if (!activeEffect || isSigningOut) return;
        const apiErr = err as Error & { status?: number; isAuthError?: boolean };
        if (apiErr.status === 401 || apiErr.isAuthError) {
          isSigningOut = true;
          verifiedUserIdRef.current = null;
          setAuthNotice("Your session expired, please sign in again.");
          setProfile(null);
          setSession(null);
          setProfileLoading(false);
          await supabase.auth.signOut().catch(() => {});
          return;
        }
        if (apiErr.status === 403) {
          isSigningOut = true;
          verifiedUserIdRef.current = null;
          setAccessError(
            apiErr.message || "Your account does not have permission. Please contact the owner."
          );
          setProfile(null);
          setProfileLoading(false);
          const { error: signOutError } = await supabase.auth.signOut();
          if (signOutError && activeEffect) {
            setAccessError(
              "Your account is inactive. Sign-out could not be completed automatically. Please sign out manually."
            );
          }
          return;
        }
        if (verifiedUserIdRef.current !== activeUserId) {
          setAccessError(
            "Profile verification failed. Please check your connection and try again."
          );
        }
        setProfileLoading(false);
      } finally {
        isChecking = false;
      }
    }

    void verifyProfile();
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void verifyProfile();
      }
    }, 30000);
    return () => {
      activeEffect = false;
      window.clearInterval(interval);
    };
  }, [sessionUserId]);

  // Load owner's branch list for top-bar selector
  useEffect(() => {
    if (profile?.role !== "owner") return;
    let activeEffect = true;
    apiFetch<{ branches?: BranchOption[] }>("/api/dashboard")
      .then((res) => {
        if (activeEffect && Array.isArray(res.branches)) {
          setBranches(res.branches);
        }
      })
      .catch(() => {});
    return () => {
      activeEffect = false;
    };
  }, [profile?.role]);

  // Debounced global search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!profile || trimmed.length < 2) {
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: trimmed });
        if (profile.role === "owner" && selectedBranchId) {
          params.set("branch_id", selectedBranchId);
        }
        const res = await apiFetch<GlobalSearchResults>(`/api/search?${params.toString()}`);
        setSearchResults(res);
        setSearchOpen(true);
      } catch {
        setSearchResults(null);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [profile, searchQuery, selectedBranchId]);

  useEffect(() => {
    if (!profile || profile.role === "staff") {
      return;
    }
    let activeFlag = true;
    const params = new URLSearchParams();
    if (profile.role === "owner" && selectedBranchId) {
      params.set("branch_id", selectedBranchId);
    }
    const query = params.toString() ? `?${params.toString()}` : "";
    apiFetch<{
      totalCount: number;
      items: Array<{
        key: string;
        label: string;
        count: number;
        targetPage: string;
        severity: string;
      }>;
    }>(`/api/alerts${query}`)
      .then((res) => {
        if (activeFlag && res) {
          setAlertsSummary({
            totalCount: Number(res.totalCount || 0),
            items: res.items || [],
          });
        }
      })
      .catch(() => {
        // Ignore transient alerts load error
      });
    return () => {
      activeFlag = false;
    };
  }, [profile, selectedBranchId, active]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const visibleSections = useMemo(() => {
    if (!profile) return [];
    return MENU_SECTIONS.map((group) => ({
      section: group.section,
      items: group.items.filter((item) => item.roles.includes(profile.role)),
    })).filter((group) => group.items.length > 0);
  }, [profile]);

  async function handleLogout() {
    clearAllBillingDrafts();
    clearStoredOwnerBranches();
    setSelectedBranchId("");
    await supabase.auth.signOut();
    setProfile(null);
    setUserMenuOpen(false);
    setActive("Dashboard");
  }

  const breadcrumbParts = useMemo(() => {
    for (const group of MENU_SECTIONS) {
      const match = group.items.find((item) => item.name === active);
      if (match) {
        const parts = [group.section, match.label];
        if (breadcrumbSub) parts.push(breadcrumbSub);
        return parts;
      }
    }
    return breadcrumbSub ? [active, breadcrumbSub] : [active];
  }, [active, breadcrumbSub]);

  const handleNavigate = useCallback((page: string) => {
    if (page === "Audit Logs:gst_override") {
      setAuditInitialAction("gst_override");
      setActive("Audit Logs");
    } else {
      setAuditInitialAction("");
      setActive(page);
    }
    setBreadcrumbSub("");
    setSidebarOpen(false);
    setSearchOpen(false);
    setAlertsOpen(false);
    setUserMenuOpen(false);
  }, []);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }

  function handleReorder(productId: string, targetBranchId: string) {
    setPrefillReorder({ productId, branchId: targetBranchId });
    handleNavigate("Purchases");
  }

  const publicBillMatch = window.location.pathname.match(/^\/bill\/([A-Za-z0-9_-]+)$/);
  const publicBillToken = publicBillMatch ? publicBillMatch[1] : null;

  const content = (() => {
    if (publicBillToken) {
      return (
        <Suspense fallback={<div className="auth-loading">Loading bill...</div>}>
          <PublicBillView token={publicBillToken} branding={branding} />
        </Suspense>
      );
    }

    if (authLoading) {
      return <div className="auth-loading">Checking login session...</div>;
    }

    if (!session) {
      return <Auth branding={branding} sessionNotice={authNotice} />;
    }

    if (profileLoading) {
      return <div className="auth-loading">Verifying user permissions...</div>;
    }

    if (!profile) {
      return (
        <div className="auth-page">
          <div className="auth-card">
            <div className="auth-brand">
              <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
                <BrandLogo logoUrl={branding.logo_url} shopName={branding.shop_name} size={58} />
              </div>
              <h1>{branding.shop_name}</h1>
            </div>
            <h2>Access Verification</h2>
            <p className="auth-error">
              {accessError || "Your profile could not be verified."}
            </p>
            <button className="auth-submit" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="app">
        {sidebarOpen && (
          <div
            className="sidebar-backdrop"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        <aside className={`sidebar ${sidebarOpen ? "open" : ""} ${sidebarCollapsed ? "collapsed" : ""}`}>
          <div className="brand">
            <BrandLogo logoUrl={branding.logo_url} shopName={branding.shop_name} size={40} />
            <div className="brand-text" style={{ flex: 1, minWidth: 0 }}>
              <h2>{branding.shop_name}</h2>
              <span>Shop Management</span>
            </div>
            <button
              type="button"
              className="sidebar-collapse-btn"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setSidebarCollapsed((c) => !c)}
            >
              {sidebarCollapsed ? "»" : "«"}
            </button>
            <button
              type="button"
              className="sidebar-close-btn"
              aria-label="Close navigation menu"
              onClick={() => setSidebarOpen(false)}
            >
              ✕
            </button>
          </div>

          <nav>
            {visibleSections.map((group) => (
              <div className="sidebar-section" key={group.section}>
                <div className="sidebar-section-label">{group.section}</div>
                {group.items.map((item) => (
                  <button
                    key={item.name}
                    className={`menu-item ${active === item.name ? "active" : ""}`}
                    title={item.label}
                    onClick={() => handleNavigate(item.name)}
                  >
                    <span className="menu-icon">{item.icon}</span>
                    <span className="menu-item-text">{item.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="sidebar-footer">
            <span>Designed by Osama Rehman</span>
            <small>Version 1.0 • India</small>
          </div>
        </aside>

        <main className="main">
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="mobile-menu-btn"
                aria-label="Toggle navigation menu"
                onClick={() => setSidebarOpen((open) => !open)}
              >
                ☰
              </button>
              <div>
                <h2>{active}</h2>
                <div className="breadcrumb" aria-label="Breadcrumb">
                  {breadcrumbParts.join(" › ")}
                </div>
              </div>
            </div>

            <div className="topbar-controls">
              <div className="global-search-wrap">
                <input
                  type="search"
                  className="global-search-input"
                  placeholder="Search products, customers, bills..."
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (val.trim().length < 2) {
                      setSearchResults(null);
                      setSearchOpen(false);
                    }
                  }}
                  onFocus={() => {
                    if (searchResults) setSearchOpen(true);
                  }}
                />
                {searchOpen && searchResults && (
                  <div className="global-search-dropdown">
                    {searchResults.products.length === 0 &&
                    searchResults.customers.length === 0 &&
                    searchResults.invoices.length === 0 ? (
                      <div className="empty-state" style={{ padding: "12px" }}>
                        No matches for &ldquo;{searchQuery}&rdquo;
                      </div>
                    ) : (
                      <>
                        {searchResults.products.length > 0 && (
                          <>
                            <div className="global-search-group">Products</div>
                            {searchResults.products.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                className="global-search-item"
                                onClick={() => handleNavigate(profile.role === "staff" ? "Billing" : "Products")}
                              >
                                <span>{p.product_name}</span>
                                <small>{p.product_code}</small>
                              </button>
                            ))}
                          </>
                        )}
                        {searchResults.customers.length > 0 && profile.role !== "staff" && (
                          <>
                            <div className="global-search-group">Customers</div>
                            {searchResults.customers.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                className="global-search-item"
                                onClick={() => handleNavigate("Customers")}
                              >
                                <span>{c.customer_name}</span>
                                <small>{c.mobile}</small>
                              </button>
                            ))}
                          </>
                        )}
                        {searchResults.invoices.length > 0 && (
                          <>
                            <div className="global-search-group">Invoices</div>
                            {searchResults.invoices.map((inv) => (
                              <button
                                key={inv.id}
                                type="button"
                                className="global-search-item"
                                onClick={() => {
                                  if (profile.role === "staff") {
                                    setSearchOpen(false);
                                    setSearchQuery("");
                                    void reprintSavedInvoice(inv.id);
                                  } else {
                                    handleNavigate("Sales Reports");
                                  }
                                }}
                              >
                                <span>
                                  {inv.invoice_number}
                                  {inv.branches?.branch_code ? ` (${inv.branches.branch_code})` : ""}
                                </span>
                                <small>₹{Number(inv.grand_total || 0).toLocaleString("en-IN")}</small>
                              </button>
                            ))}
                          </>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      className="global-search-item"
                      style={{ justifyContent: "center", color: "var(--text-secondary)", fontSize: "11px" }}
                      onClick={() => setSearchOpen(false)}
                    >
                      Close search
                    </button>
                  </div>
                )}
              </div>

              {profile.role === "owner" && branches.length > 0 && (
                <select
                  aria-label="Select active branch"
                  className="topbar-branch-select"
                  value={selectedBranchId}
                  onChange={(e) => handleSelectBranch(e.target.value)}
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branch_name} ({b.branch_code})
                    </option>
                  ))}
                </select>
              )}

              {profile.role !== "staff" && (
                <div className="alerts-dropdown-wrap">
                  <button
                    type="button"
                    className="theme-toggle-btn alerts-bell-btn"
                    aria-label="Alerts"
                    onClick={() => setAlertsOpen((open) => !open)}
                  >
                    <Bell size={16} strokeWidth={2} />
                    {alertsSummary.totalCount > 0 && (
                      <span className="alerts-badge">{alertsSummary.totalCount}</span>
                    )}
                  </button>
                  {alertsOpen && (
                    <div className="alerts-dropdown-menu">
                      <div className="alerts-dropdown-header">
                        <strong>Alerts</strong>
                        <span>{alertsSummary.totalCount} active</span>
                      </div>
                      {(alertsSummary.passwordResetRequests || []).map((reqItem) => (
                        <button
                          key={reqItem.id}
                          type="button"
                          className="alerts-dropdown-item"
                          onClick={() => handleNavigate("Staff & Users")}
                        >
                          <span>
                            Password reset requested: <strong>{reqItem.full_name}</strong> ({reqItem.role}, {reqItem.branch_name})
                          </span>
                          <span className="alerts-count-pill severity-warning">New</span>
                        </button>
                      ))}
                      {alertsSummary.items.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className="alerts-dropdown-item"
                          onClick={() => handleNavigate(item.targetPage)}
                        >
                          <span>{item.label}</span>
                          <span className={`alerts-count-pill severity-${item.severity}`}>
                            {item.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                className="theme-toggle-btn fullscreen-toggle-btn"
                aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                onClick={toggleFullscreen}
              >
                {isFullscreen ? <Minimize2 size={16} strokeWidth={2} /> : <Maximize2 size={16} strokeWidth={2} />}
              </button>

              <button
                type="button"
                className="theme-toggle-btn"
                onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
                title="Toggle light or dark mode"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                {theme === "light" ? (
                  <>
                    <Moon size={15} strokeWidth={2} />
                    <span>Dark</span>
                  </>
                ) : (
                  <>
                    <Sun size={15} strokeWidth={2} />
                    <span>Light</span>
                  </>
                )}
              </button>

              <div className="user-menu-wrap">
                <button
                  type="button"
                  className="user-menu-trigger"
                  onClick={() => setUserMenuOpen((open) => !open)}
                >
                  <div className="avatar">
                    {(profile.full_name || "U").charAt(0).toUpperCase()}
                  </div>
                  <div style={{ textAlign: "left" }}>
                    <strong style={{ display: "block", fontSize: "12px" }}>
                      {profile.full_name || session.user.email}
                    </strong>
                    <small style={{ fontSize: "10px", color: "var(--text-secondary)" }}>
                      {profile.role.toUpperCase()}
                    </small>
                  </div>
                </button>
                {userMenuOpen && (
                  <div className="user-menu-dropdown">
                    {profile.role !== "staff" && (
                      <button type="button" onClick={() => handleNavigate("Settings")}>
                        Settings
                      </button>
                    )}
                    <button type="button" onClick={handleLogout}>
                      Logout
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <section className="content">
            <Suspense fallback={<div className="placeholder">Loading module...</div>}>
              {active === "Dashboard" && profile.role !== "staff" ? (
                <Dashboard
                  role={profile.role}
                  branchId={profile.branch_id}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : ""}
                  selectedBranchName={
                    profile.role === "owner"
                      ? selectedBranchId
                        ? branches.find((b) => b.id === selectedBranchId)?.branch_name || branding.shop_name
                        : "All Branches"
                      : branding.shop_name
                  }
                  shopName={branding.shop_name}
                  onNavigate={handleNavigate}
                  onReorder={handleReorder}
                />
              ) : active === "Products" ? (
                <Products
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                  prefillBarcode={prefillBarcode}
                  onConsumePrefillBarcode={handleConsumePrefillBarcode}
                  shopName={branding.shop_name}
                />
              ) : active === "Inventory & Stock" ? (
                <Inventory
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                />
              ) : active === "Billing" ? (
                <Billing
                  userId={session.user.id}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                  onAddProductByBarcode={profile.role !== "staff" ? handleAddProductByBarcode : undefined}
                />
              ) : active === "Purchases" ? (
                <Purchases
                  prefillReorder={prefillReorder}
                  onConsumePrefill={handleConsumePrefill}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                />
              ) : active === "Customers" ? (
                <Customers />
              ) : active === "Suppliers" ? (
                <Suppliers />
              ) : active === "Reports" &&
                (profile.role === "owner" || profile.role === "admin") ? (
                <Reports
                  role={profile.role}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                />
              ) : active === "Accounting" && profile.role === "owner" ? (
                <Accounting />
              ) : active === "Audit Logs" && profile.role === "owner" ? (
                <AuditLogs initialAction={auditInitialAction} />
              ) : active === "Sales Reports" ? (
                <SalesReports
                  role={profile.role}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : ""}
                  onNavigate={handleNavigate}
                  onBreadcrumbSubChange={setBreadcrumbSub}
                />
              ) : active === "Expenses" &&
                (profile.role === "owner" || profile.role === "admin") ? (
                <Expenses
                  role={profile.role}
                  branchId={profile.branch_id}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                />
              ) : active === "Cash Closing" &&
                (profile.role === "owner" || profile.role === "admin") ? (
                <CashClosing
                  role={profile.role}
                  branchId={profile.branch_id}
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                />
              ) : active === "Staff & Users" &&
                (profile.role === "owner" || profile.role === "admin") ? (
                <StaffUsers accountRole={profile.role} />
              ) : active === "Settings" &&
                (profile.role === "owner" || profile.role === "admin") ? (
                <Settings
                  selectedBranchId={profile.role === "owner" ? selectedBranchId : undefined}
                  onSelectBranchId={profile.role === "owner" ? handleSelectBranch : undefined}
                  onBrandingUpdated={() => void refreshBranding(profile.branch_id)}
                  onNavigate={handleNavigate}
                />
              ) : (
                <Billing userId={session.user.id} />
              )}
            </Suspense>
          </section>
        </main>

        <nav className="mobile-bottom-nav" aria-label="Quick mobile navigation">
          <button
            type="button"
            className={`mobile-bottom-nav-item ${active === "Billing" && !sidebarOpen ? "active" : ""}`}
            onClick={() => {
              handleNavigate("Billing");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <span className="mobile-bottom-nav-icon" aria-hidden="true">▣</span>
            <span>Billing</span>
          </button>

          {profile.role === "staff" ? (
            <>
              <button
                type="button"
                className="mobile-bottom-nav-item"
                onClick={() => {
                  handleNavigate("Billing");
                  window.setTimeout(() => {
                    document.getElementById("billing-recent-bills")?.scrollIntoView({ behavior: "smooth" });
                  }, 60);
                }}
              >
                <span className="mobile-bottom-nav-icon" aria-hidden="true">
                  <ScrollText size={18} strokeWidth={1.9} />
                </span>
                <span>Recent Bills</span>
              </button>
              <button
                type="button"
                className="mobile-bottom-nav-item"
                onClick={() => {
                  handleNavigate("Billing");
                  window.setTimeout(() => {
                    document.getElementById("billing-cart-panel")?.scrollIntoView({ behavior: "smooth" });
                  }, 60);
                }}
              >
                <span className="mobile-bottom-nav-icon" aria-hidden="true">
                  <ShoppingCart size={18} strokeWidth={1.9} />
                </span>
                <span>Cart</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`mobile-bottom-nav-item ${active === "Dashboard" && !sidebarOpen ? "active" : ""}`}
                onClick={() => handleNavigate("Dashboard")}
              >
                <span className="mobile-bottom-nav-icon" aria-hidden="true">
                  <LayoutDashboard size={18} strokeWidth={1.9} />
                </span>
                <span>Dashboard</span>
              </button>
              <button
                type="button"
                className={`mobile-bottom-nav-item ${active === "Sales Reports" && !sidebarOpen ? "active" : ""}`}
                onClick={() => handleNavigate("Sales Reports")}
              >
                <span className="mobile-bottom-nav-icon" aria-hidden="true">
                  <FileBarChart2 size={18} strokeWidth={1.9} />
                </span>
                <span>Sales</span>
              </button>
            </>
          )}

          <button
            type="button"
            className={`mobile-bottom-nav-item ${sidebarOpen ? "active" : ""}`}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <span className="mobile-bottom-nav-icon" aria-hidden="true">
              <Menu size={18} strokeWidth={1.9} />
            </span>
            <span>Menu</span>
          </button>
        </nav>
      </div>
    );
  })();

  return (
    <FeedbackProvider>
      <WakeUpScreen branding={branding}>{content}</WakeUpScreen>
      <PwaUpdateBanner />
    </FeedbackProvider>
  );
}

export default AppShell;
