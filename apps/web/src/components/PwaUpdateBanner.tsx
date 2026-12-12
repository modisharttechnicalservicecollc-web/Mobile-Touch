import { useEffect, useState } from "react";

export function PwaUpdateBanner() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        if (registration.waiting) {
          setWaitingWorker(registration.waiting);
        }
        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingWorker(installing);
            }
          });
        });
      })
      .catch(() => {});

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  if (!waitingWorker) return null;

  return (
    <div
      role="status"
      style={{
        position: "fixed",
        bottom: "16px",
        right: "16px",
        zIndex: 1050,
        background: "var(--brand-primary, #243e70)",
        color: "#ffffff",
        padding: "12px 16px",
        borderRadius: "10px",
        boxShadow: "0 10px 28px rgba(15, 23, 42, 0.28)",
        display: "flex",
        alignItems: "center",
        gap: "12px",
        fontSize: "13px",
        fontWeight: 600,
      }}
    >
      <span>Update available</span>
      <button
        type="button"
        onClick={() => waitingWorker.postMessage({ type: "SKIP_WAITING" })}
        style={{
          background: "#ffffff",
          color: "var(--brand-primary, #243e70)",
          border: "none",
          borderRadius: "6px",
          padding: "5px 10px",
          fontWeight: 700,
        }}
      >
        Refresh
      </button>
    </div>
  );
}
