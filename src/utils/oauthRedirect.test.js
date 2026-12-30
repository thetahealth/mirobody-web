/**
 * The sign-in page assigned the authorize answer's `location` to
 * `window.location.href` unchecked, so a client registered with a
 * `javascript:` redirect URI ran script in this origin after sign-in
 * (reported 2026-12-21). These pin the second check, which still holds
 * against a server that has not been upgraded.
 */
import { describe, it, expect } from "vitest";
import {
  isSafeOAuthRedirect,
  getOAuthRedirectInfo,
} from "./oauthRedirect";

const ORIGIN = "http://192.168.1.5:18080";
const XSS = "javascript:alert(document.domain)//";

describe("isSafeOAuthRedirect", () => {
  it.each([
    "https://claude.ai/api/mcp/auth_callback",
    "http://localhost:8787/callback",
    "cursor://anysphere.cursor-mcp/oauth/callback",
    "com.example.app:/oauth2redirect",
    // A self-hosted server's own fallback on a LAN address.
    `${ORIGIN}/data`,
  ])("keeps %s", (url) => {
    expect(isSafeOAuthRedirect(url)).toBe(true);
  });

  it.each([
    XSS,
    `${XSS}?code=auth_code_x&state=s`,
    "JavaScript:alert(1)",
    "java\tscript:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "blob:https://app.example/0b5c",
    "about:blank",
    "/data",
    "",
    undefined,
  ])("refuses %s", (url) => {
    expect(isSafeOAuthRedirect(url)).toBe(false);
  });
});

describe("getOAuthRedirectInfo", () => {
  const params = (redirectUri) =>
    new URLSearchParams({ redirect_uri: redirectUri, state: "s" });

  it("follows a server location to an https callback", () => {
    const location = "https://app.example/cb?code=c&state=s";
    expect(getOAuthRedirectInfo({ location }, params(""), ORIGIN)).toEqual({
      url: location,
      type: "location",
    });
  });

  it("replaces a javascript: location with the data page", () => {
    const location = `${XSS}?code=auth_code_x&state=s`;
    expect(getOAuthRedirectInfo({ location }, params(XSS), ORIGIN)).toEqual({
      url: `${ORIGIN}/data`,
      type: "refused",
    });
  });

  it("replaces a code callback built on a javascript: redirect_uri", () => {
    expect(getOAuthRedirectInfo({ code: "c" }, params(XSS), ORIGIN)).toEqual({
      url: `${ORIGIN}/data`,
      type: "refused",
    });
  });

  it("falls back to the data page when the answer names no target", () => {
    expect(getOAuthRedirectInfo({}, params(""), ORIGIN)).toEqual({
      url: `${ORIGIN}/data`,
      type: "fallback",
    });
  });
});
