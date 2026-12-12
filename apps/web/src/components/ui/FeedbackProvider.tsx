import {
  useCallback,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  FeedbackContext,
  type ConfirmOptions,
  type PromptOptions,
} from "./feedbackContext";

type ToastKind = "success" | "error" | "info";
type ToastItem = { id: number; kind: ToastKind; message: string };

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<
    (ConfirmOptions & { open: true }) | null
  >(null);
  const [promptState, setPromptState] = useState<
    (PromptOptions & { open: true }) | null
  >(null);
  const [promptValue, setPromptValue] = useState("");
  const resolverRef = useRef<((accepted: boolean) => void) | null>(null);
  const promptResolverRef = useRef<((value: string | null) => void) | null>(null);
  const nextIdRef = useRef(1);

  const pushToast = useCallback((kind: ToastKind, message: string) => {
    const id = nextIdRef.current++;
    setToasts((prev) => [...prev, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setConfirmState({ ...options, open: true });
    });
  }, []);

  const prompt = useCallback((options: PromptOptions) => {
    return new Promise<string | null>((resolve) => {
      promptResolverRef.current = resolve;
      setPromptValue("");
      setPromptState({ ...options, open: true });
    });
  }, []);

  const closeConfirm = (accepted: boolean) => {
    setConfirmState(null);
    resolverRef.current?.(accepted);
    resolverRef.current = null;
  };

  const closePrompt = (submitted: boolean) => {
    const trimmed = promptValue.trim();
    if (submitted && promptState?.required && !trimmed) {
      return;
    }
    setPromptState(null);
    promptResolverRef.current?.(submitted ? trimmed : null);
    promptResolverRef.current = null;
  };

  return (
    <FeedbackContext.Provider
      value={{
        toast: {
          success: (msg) => pushToast("success", msg),
          error: (msg) => pushToast("error", msg),
          info: (msg) => pushToast("info", msg),
        },
        confirm,
        prompt,
      }}
    >
      {children}

      <div className="mt-toast-stack" role="status" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`mt-toast mt-toast-${item.kind}`}>
            <span>{item.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() =>
                setToasts((prev) => prev.filter((t) => t.id !== item.id))
              }
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {confirmState && (
        <div className="mt-modal-backdrop" role="dialog" aria-modal="true">
          <div className="mt-modal-card">
            <h3>{confirmState.title}</h3>
            <p>{confirmState.message}</p>
            <div className="mt-modal-actions">
              <button
                type="button"
                className="module-secondary"
                onClick={() => closeConfirm(false)}
              >
                {confirmState.cancelLabel || "Cancel"}
              </button>
              <button
                type="button"
                className={confirmState.danger ? "mt-btn-danger" : "module-primary"}
                onClick={() => closeConfirm(true)}
              >
                {confirmState.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {promptState && (
        <div className="mt-modal-backdrop" role="dialog" aria-modal="true">
          <div className="mt-modal-card">
            <h3>{promptState.title}</h3>
            <p>{promptState.message}</p>
            <input
              autoFocus
              type="text"
              value={promptValue}
              onChange={(e) => setPromptValue(e.target.value)}
              placeholder={promptState.placeholder || "Enter details..."}
              style={{
                width: "100%",
                padding: "9px 11px",
                borderRadius: "8px",
                border: "1px solid var(--border-color, #cbd5e1)",
                marginBottom: "16px",
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  closePrompt(true);
                }
              }}
            />
            <div className="mt-modal-actions">
              <button
                type="button"
                className="module-secondary"
                onClick={() => closePrompt(false)}
              >
                {promptState.cancelLabel || "Cancel"}
              </button>
              <button
                type="button"
                className={promptState.danger ? "mt-btn-danger" : "module-primary"}
                disabled={Boolean(promptState.required && !promptValue.trim())}
                onClick={() => closePrompt(true)}
              >
                {promptState.confirmLabel || "Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  );
}
