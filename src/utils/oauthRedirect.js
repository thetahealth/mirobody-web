/**
 * Where the sign-in page sends the browser after an MCP client's OAuth
 * authorize request. Kept apart from `auth.js`, which reaches the stores and
 * localStorage on import, so the vitest node environment can load it.
 */

/**
 * Schemes a browser runs or reads by itself when sent there. The authorize
 * answer's `location` is a redirect URI that any client may register, and the
 * server used to store `javascript:alert(document.domain)//` as given:
 * assigning it to `window.location.href` ran that script in this origin
 * right after sign-in, where it could read the session token (reported
 * 2026-12-21). The server refuses such URIs now; this is the second check,
 * for a server that has not been upgraded.
 */
const BROWSER_LOCAL_PROTOCOLS = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "file:",
  "blob:",
  "about:",
  "filesystem:",
]);

/**
 * May the browser be sent to `rawUrl`? `new URL` parses the way navigation
 * does, so `java\tscript:` and ` javascript:` come out as `javascript:`; a
 * relative or unparsable value is refused. Plain http to any host is kept:
 * a self-hosted server on a LAN address falls back to its own http origin.
 */
export const isSafeOAuthRedirect = (rawUrl) => {
  if (typeof rawUrl !== "string" || rawUrl === "") return false;
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return false;
  }
  return !BROWSER_LOCAL_PROTOCOLS.has(u.protocol);
};

/**
 * Build OAuth callback URL with authorization code
 * @param {string} redirectUri - Base redirect URI
 * @param {string} code - Authorization code
 * @param {string|null} state - Optional state parameter
 * @returns {string} - Complete callback URL
 */
export const buildOAuthCallbackUrl = (redirectUri, code, state = null) => {
  const callbackUrl = new URL(redirectUri);
  callbackUrl.searchParams.set("code", code);
  if (state) {
    callbackUrl.searchParams.set("state", state);
  }
  return callbackUrl.toString();
};

const pickOAuthRedirect = (data, oauthParams, fallback) => {
  // Direct location redirect
  if (data.location) {
    return { url: data.location, type: "location" };
  }

  // Authorization code flow
  if (data.code) {
    const url = buildOAuthCallbackUrl(
      oauthParams.get("redirect_uri"),
      data.code,
      oauthParams.get("state"),
    );
    return { url, type: "code" };
  }

  // Backend provided redirect
  if (data.redirect) {
    return { url: data.redirect, type: "redirect" };
  }

  return { url: fallback, type: "fallback" };
};

/**
 * Determine OAuth redirect URL based on response data. A target with a
 * scheme the browser would run or read itself is replaced by this app's data
 * page, typed `refused`, so the caller can log it.
 * @param {Object} data - OAuth response data
 * @param {URLSearchParams} oauthParams - OAuth request parameters
 * @param {string} origin - This app's origin
 * @returns {{ url: string, type: string }} - Redirect info
 */
export const getOAuthRedirectInfo = (
  data,
  oauthParams,
  origin = window.location.origin,
) => {
  const fallback = `${origin}/data`;
  const info = pickOAuthRedirect(data, oauthParams, fallback);
  return isSafeOAuthRedirect(info.url)
    ? info
    : { url: fallback, type: "refused" };
};
