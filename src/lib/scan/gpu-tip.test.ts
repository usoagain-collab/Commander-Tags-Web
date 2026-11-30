import { describe, expect, it } from "vitest";
import { gpuTipFor, isDesktop } from "./gpu-tip";

const mm = (fine: boolean, coarse: boolean) => ({ matchMedia: (q: string) => ({ matches: q.includes("fine") ? fine : coarse }) });

describe("gpuTipFor", () => {
  it("names Edge and edge://gpu", () => {
    const t = gpuTipFor("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0");
    expect(t.browser).toBe("Edge");
    expect(t.steps.join(" ")).toContain("edge://gpu");
  });
  it("defaults to Chrome", () => {
    const t = gpuTipFor("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36");
    expect(t.browser).toBe("Chrome");
    expect(t.steps.join(" ")).toContain("chrome://gpu");
  });
  it("has Firefox steps", () => {
    expect(gpuTipFor("Mozilla/5.0 (Windows NT 10.0; rv:133.0) Gecko/20100101 Firefox/133.0").browser).toBe("Firefox");
  });
});

describe("isDesktop", () => {
  it("is true for a mouse only", () => {
    expect(isDesktop(mm(true, false))).toBe(true);
    expect(isDesktop(mm(false, true))).toBe(false);
    expect(isDesktop(mm(true, true))).toBe(false);
  });
});
