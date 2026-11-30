// What to tell a computer user whose scanner runs without the graphics card (WebAssembly fallback, Nov 30, 2026).
// A friend's Windows PC did this until he turned on the browser's graphics acceleration. Phones never see the tip.

export type GpuTip = { browser: string; steps: string[] };

/** Steps for this browser, read from its user agent. */
export function gpuTipFor(userAgent: string): GpuTip {
  if (/Firefox\//.test(userAgent)) {
    return {
      browser: "Firefox",
      steps: [
        "Open Settings › General › Performance.",
        "Untick \"Use recommended performance settings\", then tick \"Use hardware acceleration when available\".",
        "Restart Firefox and start the scanner again.",
        "Still slow? Update your graphics driver, or try Chrome or Edge.",
      ],
    };
  }
  const edge = /Edg\//.test(userAgent);
  const name = edge ? "Edge" : "Chrome";
  const page = edge ? "edge://gpu" : "chrome://gpu";
  return {
    browser: name,
    steps: [
      `Open Settings › System and turn on "Use graphics acceleration when available".`,
      `Click Relaunch (or close ${name} and open it again), then start the scanner again.`,
      `Still slow? Type ${page} in the address bar. If WebGPU or WebGL doesn't say "Hardware accelerated", update your graphics driver.`,
    ],
  };
}

/** A computer with a mouse, not a phone or tablet. */
export function isDesktop(win: { matchMedia(q: string): { matches: boolean } }): boolean {
  return win.matchMedia("(pointer: fine)").matches && !win.matchMedia("(pointer: coarse)").matches;
}
