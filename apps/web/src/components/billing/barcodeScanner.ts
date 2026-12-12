import type { Product } from "./types";

export function findProductByScanCode(
  products: Product[],
  rawCode: string
): Product | null {
  const normalized = rawCode.trim().toLowerCase();
  if (!normalized) return null;

  return (
    products.find(
      (p) =>
        (p.barcode && p.barcode.trim().toLowerCase() === normalized) ||
        p.code.trim().toLowerCase() === normalized
    ) || null
  );
}

export function playScanBeep(success: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = success ? 880 : 240;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.08 : 0.18));
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 250);
  } catch {
    // Ignore audio errors when autoplay/audio context is unavailable
  }
}
