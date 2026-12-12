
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
}: {
  branding?: BrandingInfo;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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

        <div className="auth-footer">
          Designed &amp; Developed by Osama Rehman
          <br />
          Mobile Touch Software • Version 1.0
        </div>
      </div>
    </div>
  );
}
