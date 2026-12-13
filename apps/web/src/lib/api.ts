import { supabase } from "./supabase";

const configuredApiUrl = import.meta.env.VITE_API_URL;
const defaultApiUrl = import.meta.env.PROD
  ? ""
  : `${window.location.protocol}//${window.location.hostname}:5000`;

export const API_URL = (configuredApiUrl || defaultApiUrl).replace(/\/+$/, "");

export async function getAuthToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) {
    throw new Error("Login session expired. Please login again.");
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

  const response = await fetch(url, {
    cache: !rest.method || rest.method.toUpperCase() === "GET" ? "no-store" : rest.cache,
    ...rest,
    headers,
    body,
  });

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
