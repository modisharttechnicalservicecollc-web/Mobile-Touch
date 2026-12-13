import { supabase } from "./supabase";

const configuredApiUrl = import.meta.env.VITE_API_URL;
const defaultApiUrl = import.meta.env.PROD
  ? ""
  : `${window.location.protocol}//${window.location.hostname}:5000`;

export const API_URL = (configuredApiUrl || defaultApiUrl).replace(/\/+$/, "");

function notifyAuthExpired(): Error & { status?: number; isAuthError?: boolean } {
  const err = new Error("Your session expired, please sign in again.") as Error & {
    status?: number;
    isAuthError?: boolean;
  };
  err.status = 401;
  err.isAuthError = true;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("mt-auth-expired", {
        detail: "Your session expired, please sign in again.",
      })
    );
  }
  return err;
}

export async function getAuthToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    await supabase.auth.signOut().catch(() => {});
    throw notifyAuthExpired();
  }
  let token = data.session?.access_token;
  if (!token) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    token = !refreshError ? refreshed.session?.access_token : undefined;
  }
  if (!token) {
    await supabase.auth.signOut().catch(() => {});
    throw notifyAuthExpired();
  }
  return token;
}

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const { skipAuth = false, headers: customHeaders, body, ...rest } = options;

  const headers = new Headers(customHeaders);
  if (body !== undefined && !(body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (!skipAuth && !headers.has("Authorization")) {
    const token = await getAuthToken();
    headers.set("Authorization", `Bearer ${token}`);
  }

  const url = path.startsWith("http")
    ? path
    : `${API_URL}${path.startsWith("/") ? path : `/${path}`}`;

  const doFetch = () =>
    fetch(url, {
      cache: !rest.method || rest.method.toUpperCase() === "GET" ? "no-store" : rest.cache,
      ...rest,
      headers,
      body,
    });

  let response = await doFetch();

  if (response.status === 401 && !skipAuth) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    const freshToken = !refreshError ? refreshed.session?.access_token : undefined;
    if (freshToken) {
      headers.set("Authorization", `Bearer ${freshToken}`);
      response = await doFetch();
    }
    if (response.status === 401) {
      await supabase.auth.signOut().catch(() => {});
      throw notifyAuthExpired();
    }
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || (payload && payload.success === false)) {
    const err = new Error(
      payload?.message || payload?.error || `Request failed (${response.status}).`
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  if (payload && typeof payload === "object" && "data" in payload && payload.data !== null) {
    return payload.data as T;
  }

  return payload as T;
}
