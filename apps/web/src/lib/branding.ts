import { apiFetch } from "./api";

export type BrandingInfo = {
  shop_name: string;
  logo_url: string | null;
  theme_color: string;
};

export const DEFAULT_BRANDING: BrandingInfo = {
  shop_name: "Mobile Touch",
  logo_url: null,
  theme_color: "#243e70",
};

function darkenHex(hex: string, amount = 0.14): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#1b2f56";
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function defaultFaviconDataUri(color: string, letter: string): string {
  const safeLetter = (letter || "M").charAt(0).toUpperCase().replace(/[^A-Z0-9]/g, "M");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${color}"/><text x="32" y="42" text-anchor="middle" fill="#ffffff" font-family="Arial,sans-serif" font-size="32" font-weight="700">${safeLetter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function applyBrandingToDocument(branding: BrandingInfo): void {
  const color = /^#[0-9a-fA-F]{6}$/.test(branding.theme_color)
    ? branding.theme_color
    : DEFAULT_BRANDING.theme_color;

  const root = document.documentElement;
  root.style.setProperty("--brand-primary", color);
  root.style.setProperty("--brand-primary-hover", darkenHex(color, 0.14));
  root.style.setProperty("--brand-soft", `${color}18`);

  document.title = `${branding.shop_name || "Mobile Touch"} — Shop Management`;

  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = branding.logo_url || defaultFaviconDataUri(color, branding.shop_name);
}

export async function fetchBranding(branchId?: string | null): Promise<BrandingInfo> {
  try {
    const query = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : "";
    const result = await apiFetch<Partial<BrandingInfo>>(`/api/branding${query}`, {
      skipAuth: true,
    });
    return {
      shop_name: result.shop_name || DEFAULT_BRANDING.shop_name,
      logo_url: result.logo_url || null,
      theme_color: result.theme_color || DEFAULT_BRANDING.theme_color,
    };
  } catch {
    return DEFAULT_BRANDING;
  }
}
