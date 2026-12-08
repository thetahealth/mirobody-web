/**
 * A chat stream counts as stopped when the caller's signal says so, not when
 * an error's text contains "aborted": that test swallowed any failure worded
 * that way, and the answer ended with no error shown.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../utils", () => ({ getApiBaseUrl: () => "" }));
vi.mock("../utils/i18n.js", () => ({ requestLanguage: () => "en" }));

import { sseRequestInstance } from "./sse";

describe("sseRequestInstance", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => "jwt" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a failure whose text says aborted when nothing stopped it", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("The connection was aborted")));
    const onerror = vi.fn();
    await expect(
      sseRequestInstance("/api/chat", { signal: new AbortController().signal, onerror }),
    ).rejects.toThrow("The connection was aborted");
    expect(onerror).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the caller stopped the stream", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", () => {
      controller.abort();
      return Promise.reject(new TypeError("Load failed"));
    });
    const onerror = vi.fn();
    await expect(
      sseRequestInstance("/api/chat", { signal: controller.signal, onerror }),
    ).resolves.toBeUndefined();
    expect(onerror).not.toHaveBeenCalled();
  });

  it("stays quiet on an AbortError", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.reject(Object.assign(new Error("BodyStreamBuffer was aborted"), { name: "AbortError" })),
    );
    const onerror = vi.fn();
    await expect(sseRequestInstance("/api/chat", { onerror })).resolves.toBeUndefined();
    expect(onerror).not.toHaveBeenCalled();
  });
});
