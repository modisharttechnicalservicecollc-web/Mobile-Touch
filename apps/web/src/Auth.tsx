
import { useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { apiFetch } from "./lib/api";
import "./Auth.css";

export default function Auth() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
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
      setError(
        loginError instanceof Error
          ? loginError.message
          : "Unable to sign in. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-brand-icon">M</div>
          <h1>MOBILE TOUCH</h1>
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

            <input
              id="login-password"
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) =>
                setPassword(event.target.value)
              }
              autoComplete="current-password"
              required
            />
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
