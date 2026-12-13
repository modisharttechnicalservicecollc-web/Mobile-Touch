
import { useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { apiFetch } from "./lib/api";
import { DEFAULT_BRANDING, type BrandingInfo } from "./lib/branding";
import { BrandLogo } from "./components/ui/BrandLogo";
import "./Auth.css";

function friendlyAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "";
  if (/invalid login credentials/i.test(raw)) {
    return "Incorrect email/mobile or password. Please check and try again.";
  }
  if (/email not confirmed/i.test(raw)) {
    return "This account email is not confirmed yet. Contact the owner.";
  }
  if (/too many|rate limit/i.test(raw)) {
    return "Too many login attempts. Please wait a few minutes and try again.";
  }
  if (/failed to fetch|network/i.test(raw)) {
    return "Cannot reach the server right now. Please check your internet connection.";
  }
  return raw || "Unable to sign in. Please try again.";
}

export default function Auth({
  branding = DEFAULT_BRANDING,
  sessionNotice = "",
}: {
  branding?: BrandingInfo;
  sessionNotice?: string;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(() => {
    try {
      return localStorage.getItem("mt_keep_signed_in") !== "false";
    } catch {
      return true;
    }
  });
  const [showForgotPanel, setShowForgotPanel] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotMessage, setForgotMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(sessionNotice);

  async function handleForgotSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const idTrimmed = forgotIdentifier.trim();
    if (!idTrimmed || idTrimmed.length > 100) {
      setError("Enter a valid email or mobile number (max 100 characters).");
      return;
    }
    setError("");
    setForgotMessage("");
    setForgotSubmitting(true);
    try {
      await apiFetch("/api/auth/password-reset/request", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ identifier: idTrimmed }),
      });
      setForgotMessage("If this account exists, the owner has been notified.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit request.");
    } finally {
      setForgotSubmitting(false);
    }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setLoading(true);

    try {
      const loginId = identifier.trim();

      // Owner/Admin login using email
      if (loginId.includes("@")) {
        const { error: loginError } =
          await supabase.auth.signInWithPassword({
            email: loginId,
            password,
          });

        if (loginError) {
          throw loginError;
        }
      }

      // Staff login using mobile number
      else {
        const mobile = loginId.replace(/\D/g, "");

        if (!/^[6-9]\d{9}$/.test(mobile)) {
          throw new Error(
            "Enter a valid 10-digit mobile number or email address."
          );
        }

        const result = await apiFetch<{
          session?: { access_token: string; refresh_token: string };
        }>("/api/staff/login", {
          method: "POST",
          skipAuth: true,
          body: JSON.stringify({
            mobile: mobile,
            password,
          }),
        });

        if (!result.session) {
          throw new Error("Staff login failed. Please check your details.");
        }

        // Store Staff session in frontend Supabase client
        const { error: sessionError } =
          await supabase.auth.setSession({
            access_token: result.session.access_token,
            refresh_token: result.session.refresh_token,
          });

        if (sessionError) {
          throw sessionError;
        }
      }
    } catch (loginError) {
      setError(friendlyAuthError(loginError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
            <BrandLogo logoUrl={branding.logo_url} shopName={branding.shop_name} size={58} />
          </div>
          <h1>{branding.shop_name}</h1>
          <p>Shop Management System</p>
        </div>

        <h2>Welcome Back</h2>

        <p className="auth-subtitle">
          Sign in to access your shop dashboard.
        </p>

        <form onSubmit={handleLogin}>
          <div className="auth-field">
            <label htmlFor="login-identifier">
              Email Address or Mobile Number
            </label>

            <input
              id="login-identifier"
              type="text"
              placeholder="Enter email or 10-digit mobile number"
              value={identifier}
              onChange={(event) =>
                setIdentifier(event.target.value)
              }
              autoComplete="username"
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="login-password">Password</label>

            <div className="auth-password-wrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter your password"
                value={password}
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="auth-toggle-pw"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", fontSize: "13px" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "7px", cursor: "pointer", color: "#526277" }}>
              <input
                type="checkbox"
                checked={keepSignedIn}
                onChange={(e) => {
                  const val = e.target.checked;
                  setKeepSignedIn(val);
                  try {
                    localStorage.setItem("mt_keep_signed_in", String(val));
                  } catch {
                    // Ignore storage error
                  }
                }}
              />
              Keep me signed in
            </label>
            <button
              type="button"
              onClick={() => {
                setShowForgotPanel((prev) => !prev);
                setForgotMessage("");
                setError("");
              }}
              style={{
                background: "none",
                border: "none",
                color: "var(--brand-primary, #243e70)",
                fontWeight: 600,
                cursor: "pointer",
                padding: 0,
              }}
            >
              Forgot password?
            </button>
          </div>

          {error && (
            <div className="auth-error">
              {error}
            </div>
          )}

          <button
            className="auth-submit"
            type="submit"
            disabled={loading}
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        {showForgotPanel && (
          <form
            onSubmit={handleForgotSubmit}
            style={{
              marginTop: "16px",
              padding: "14px",
              borderRadius: "10px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
            }}
          >
            <p style={{ margin: "0 0 10px", fontSize: "13px", color: "#172033", fontWeight: 600 }}>
              Ask your owner to reset your password
            </p>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                type="text"
                placeholder="Your email or mobile number"
                value={forgotIdentifier}
                onChange={(e) => setForgotIdentifier(e.target.value)}
                maxLength={100}
                required
                style={{
                  flex: "1 1 180px",
                  padding: "9px 11px",
                  border: "1px solid #cbd5e1",
                  borderRadius: "7px",
                  fontSize: "13px",
                }}
              />
              <button
                type="submit"
                disabled={forgotSubmitting}
                style={{
                  padding: "9px 13px",
                  border: "none",
                  borderRadius: "7px",
                  background: "var(--brand-primary, #243e70)",
                  color: "#ffffff",
                  fontWeight: 600,
                  fontSize: "13px",
                  cursor: forgotSubmitting ? "not-allowed" : "pointer",
                }}
              >
                {forgotSubmitting ? "Sending..." : "Notify Owner"}
              </button>
            </div>
            {forgotMessage && (
              <p style={{ margin: "8px 0 0", fontSize: "12px", color: "#15803d", fontWeight: 600 }}>
                {forgotMessage}
              </p>
            )}
          </form>
        )}

        <div className="auth-footer">
          Designed &amp; Developed by Osama Rehman
          <br />
          Mobile Touch Software • Version 1.0
        </div>
      </div>
    </div>
  );
}
