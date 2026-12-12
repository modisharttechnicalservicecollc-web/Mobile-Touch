
import { Suspense, lazy, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import "./App.css";
import Auth from "./Auth";
import { supabase } from "./lib/supabase";
import { apiFetch } from "./lib/api";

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

type Profile = {
  full_name: string;
  role: "owner" | "admin" | "staff";
  branch_id: string | null;
  is_active: boolean;
};

const menu = [
  { name: "Dashboard", icon: "⌂" },
  { name: "Billing", icon: "▣" },
  { name: "Products", icon: "▤" },
  { name: "Inventory & Stock", icon: "▦" },
  { name: "Purchases", icon: "↓" },
  { name: "Customers", icon: "♙" },
  { name: "Suppliers", icon: "♧" },
  { name: "Expenses", icon: "₹" },
  { name: "Cash Closing", icon: "⊠" },
  { name: "Sales Reports", icon: "▥" },
  { name: "Accounting", icon: "?" },
  { name: "Audit Logs", icon: "≡" },
  { name: "Staff & Users", icon: "♧" },
  { name: "Settings", icon: "⚙️" },
];

function App() {
  const [active, setActive] = useState("Dashboard");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [accessError, setAccessError] = useState("");

  // Role-based menu permissions
  const visibleMenu =
    profile?.role === "staff"
      ? menu.filter((item) => item.name === "Billing")
      : profile?.role === "admin"
      ? menu.filter((item) => !["Staff & Users", "Accounting", "Audit Logs"].includes(item.name))
      : menu;

  // Check login session
  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (mounted) {
        setSession(session);
        setAuthLoading(false);
        if (!session) {
          setProfile(null);
          setProfileLoading(false);
          setAccessError("");
        }
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setSession(session);
        setAuthLoading(false);
        if (!session) {
          setProfile(null);
          setProfileLoading(false);
          setAccessError("");
        }
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Verify profile and periodically check account status
  const sessionToken = session?.access_token ?? null;
  const sessionUserId = session?.user.id ?? null;

  useEffect(() => {
    let activeEffect = true;
    let isSigningOut = false;
    let isChecking = false;
    let hasVerifiedProfile = false;

    if (!sessionToken || !sessionUserId) {
      return;
    }

    const accessToken = sessionToken;

    async function verifyProfile() {
      if (isChecking || isSigningOut) return;

      isChecking = true;

      try {
        const result = await apiFetch<{ profile?: Profile }>("/api/auth/profile", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });

        if (!activeEffect || isSigningOut) return;

        if (!result.profile) {
          if (!hasVerifiedProfile) {
            setAccessError("Profile verification failed. Please check your connection and try again.");
          }
          setProfileLoading(false);
          return;
        }

        const data = result.profile;
        const isInitialVerification = !hasVerifiedProfile;

        hasVerifiedProfile = true;
        setProfile(data);
        if (isInitialVerification) {
          setActive(data.role === "staff" ? "Billing" : "Dashboard");
        }
        setAccessError("");
        setProfileLoading(false);
      } catch (err) {
        if (!activeEffect || isSigningOut) return;

        const apiErr = err as Error & { status?: number };
        if (apiErr.status === 403) {
          isSigningOut = true;
          setAccessError(apiErr.message || "Your account does not have permission. Please contact the owner.");

          setProfile(null);
          setProfileLoading(false);

          const { error: signOutError } =
            await supabase.auth.signOut();

          if (signOutError && activeEffect) {
            setAccessError(
              "Your account is inactive. Sign-out could not be completed automatically. Please sign out manually."
            );
          }

          return;
        }

        if (!hasVerifiedProfile) {
          setAccessError(
            "Profile verification failed. Please check your connection and try again."
          );
        }

        setProfileLoading(false);
      } finally {
        isChecking = false;
      }
    }

    // Verify immediately
    void verifyProfile();

    // Recheck account status every 15 seconds
    const statusInterval = window.setInterval(() => {
      void verifyProfile();
    }, 15000);

    // Recheck when user returns to the browser tab
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void verifyProfile();
      }
    }

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange
    );

    return () => {
      activeEffect = false;
      window.clearInterval(statusInterval);

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange
      );
    };
  }, [sessionToken, sessionUserId]);

  async function handleLogout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      setAccessError("Logout failed: " + error.message);
    }
  }

  if (authLoading) {
    return (
      <div className="auth-loading">
        Checking login session...
      </div>
    );
  }

  if (!session) {
    return <Auth />;
  }

  if (profileLoading) {
    return (
      <div className="auth-loading">
        Verifying user permissions...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="auth-brand">
            <div className="auth-brand-icon">M</div>
            <h1>MOBILE TOUCH</h1>
          </div>

          <h2>Access Verification</h2>

          <p className="auth-error">
            {accessError || "Your profile could not be verified."}
          </p>

          <button
            className="auth-submit"
            onClick={handleLogout}
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">M</div>

          <div>
            <h2>MOBILE TOUCH</h2>
            <span>Shop Management</span>
          </div>
        </div>

        <div className="menu-label">MAIN MENU</div>

        <nav>
          {visibleMenu.map((item) => (
            <button
              key={item.name}
              className={`menu-item ${
                active === item.name ? "active" : ""
              }`}
              onClick={() => setActive(item.name)}
            >
              <span className="menu-icon">{item.icon}</span>
              {item.name}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <span>Designed by Osama Rehman</span>
          <small>Version 1.0 • India</small>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <span className="breadcrumb">
              Shop Management /
            </span>
            <h2>{active}</h2>
          </div>

          <div className="profile">
            <span className="currency">₹ INR</span>

            <div className="avatar">
              {(profile.full_name || "U")
                .charAt(0)
                .toUpperCase()}
            </div>

            <div>
              <strong>
                {profile.full_name || session.user.email}
              </strong>
              <small>{profile.role.toUpperCase()}</small>
            </div>

            <button
              className="auth-logout"
              onClick={handleLogout}
            >
              Logout
            </button>
          </div>
        </header>

        <section className="content">
          <Suspense fallback={<div className="placeholder">Loading module...</div>}>
          {active === "Dashboard" ? (
            <Dashboard role={profile.role} branchId={profile.branch_id} onNavigate={setActive} />
          ) : active === "Products" ? (
            <Products />
          ) : active === "Inventory & Stock" ? (
            <Inventory />
          ) : active === "Billing" ? (
            <Billing />
          ) : active === "Purchases" ? (
            <Purchases />
          ) : active === "Customers" ? (
            <Customers />
          ) : active === "Suppliers" ? (
            <Suppliers />
          ) : active === "Accounting" &&
            profile.role === "owner" ? (
            <Accounting />
          ) : active === "Audit Logs" &&
            profile.role === "owner" ? (
            <AuditLogs />
          ) : active === "Sales Reports" ? (
            <SalesReports role={profile.role} />
          ) : active === "Expenses" &&
            (profile.role === "owner" || profile.role === "admin") ? (
            <Expenses role={profile.role} branchId={profile.branch_id} />
          ) : active === "Cash Closing" &&
            (profile.role === "owner" || profile.role === "admin") ? (
            <CashClosing role={profile.role} branchId={profile.branch_id} />
          ) : active === "Staff & Users" &&
            profile.role === "owner" ? (
            <StaffUsers />
          ) : active === "Settings" &&
            (profile.role === "owner" || profile.role === "admin") ? (
            <Settings />
          ) : (
            <div className="placeholder">
              <div className="placeholder-icon">▣</div>
              <h2>{active}</h2>
              <p>
                This module will be developed in the upcoming steps.
              </p>

              <button onClick={() => setActive("Dashboard")}>
                Back to Dashboard
              </button>
            </div>
          )}
          </Suspense>
        </section>
      </main>
    </div>
  );
}

export default App;
