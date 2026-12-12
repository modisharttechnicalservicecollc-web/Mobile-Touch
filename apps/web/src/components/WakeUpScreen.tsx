import { useEffect, useState, type ReactNode } from "react";
import { API_URL } from "../lib/api";
import { BrandLogo } from "./ui/BrandLogo";
import type { BrandingInfo } from "../lib/branding";

export function WakeUpScreen({
  branding,
  children,
}: {
  branding: BrandingInfo;
  children: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [waking, setWaking] = useState(false);
  const [attempts, setAttempts] = useState(1);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;

    async function checkHealth(attemptNumber: number) {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 3000);
      const showTimer = window.setTimeout(() => {
        if (active) setWaking(true);
      }, 1500);

      try {
        const res = await fetch(`${API_URL}/api/health`, {
          signal: controller.signal,
          cache: "no-store",
        });
        window.clearTimeout(timeoutId);
        window.clearTimeout(showTimer);

        if (res.ok) {
          if (active) {
            setReady(true);
            setWaking(false);
          }
          return;
        }
      } catch {
        window.clearTimeout(timeoutId);
        window.clearTimeout(showTimer);
      }

      if (!active) return;
      setWaking(true);
      setAttempts(attemptNumber);
      timer = window.setTimeout(() => {
        void checkHealth(attemptNumber + 1);
      }, 3000);
    }

    void checkHealth(1);
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (ready) return <>{children}</>;

  if (!waking) {
    return (
      <div className="auth-loading">
        Connecting to {branding.shop_name}...
      </div>
    );
  }

  return (
    <div className="wakeup-screen">
      <div className="wakeup-card">
        <BrandLogo
          logoUrl={branding.logo_url}
          shopName={branding.shop_name}
          size={56}
        />
        <h1>{branding.shop_name}</h1>
        <div className="wakeup-spinner" aria-hidden="true" />
        <h2>Starting up, please wait…</h2>
        <p>
          The server is waking up from idle mode. This usually takes 20–45 seconds.
        </p>
        <small>
          Checking connection automatically (attempt {attempts})…
        </small>
      </div>
    </div>
  );
}
