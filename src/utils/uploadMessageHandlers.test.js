/**
 * An upload message is handled by its `type`, never by its text. The progress
 * lines carry the file's name ("Uploading IMG_5401.jpeg: 50.0%"), and the hook
 * once read "401" out of every message and signed the person out
 * (thetahealth/mirobody-web#44, whose cases these are). The server refuses an
 * expired sign-in at the socket's handshake, so no message is a sign-in
 * failure; the hook asks the HTTP client instead when the socket will not open.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, it, expect, vi } from "vitest";

vi.mock("../store/Drive", () => ({
  useDriveStore: { getState: () => ({ current_drive_user_id: "7" }) },
}));

vi.mock("../store/upload", () => ({
  useUploadStore: { getState: () => ({ uploading_files: new Map() }) },
}));

import { createUploadMessageHandlers, processUploadMessage } from "./uploadMessageHandlers";

const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

describe("upload messages carrying 401 or sign-in words", () => {
  let deps;
  beforeEach(() => {
    deps = {
      addUploadingFile: vi.fn(),
      updateUploadingProgress: vi.fn(),
      notePendingDate: vi.fn(),
      refreshFileList: vi.fn(),
      removeUploadingFile: vi.fn(),
    };
  });

  it("shows progress for a file named IMG_5401.jpeg", () => {
    const handled = processUploadMessage(
      {
        type: "file_progress",
        messageId: "m1",
        status: "uploading",
        progress: 50,
        filename: "IMG_5401.jpeg",
        message: "Uploading IMG_5401.jpeg: 50.0%",
      },
      createUploadMessageHandlers(deps),
    );
    expect(handled).toBe(true);
    expect(deps.updateUploadingProgress).toHaveBeenCalledWith(
      "m1",
      50,
      "uploading",
      "Uploading IMG_5401.jpeg: 50.0%",
      "7",
    );
  });

  it("marks a received file whose name reads like a sign-in failure", () => {
    processUploadMessage(
      {
        type: "file_received",
        messageId: "m2",
        status: "received",
        progress: 100,
        filename: "401 Unauthorized invalid token.pdf",
        message: "File 401 Unauthorized invalid token.pdf received successfully",
      },
      createUploadMessageHandlers(deps),
    );
    expect(deps.updateUploadingProgress).toHaveBeenCalledTimes(1);
    expect(deps.updateUploadingProgress.mock.calls[0][0]).toBe("m2");
  });

  it("fails the one file an upload_error names, whatever its words", () => {
    processUploadMessage(
      {
        type: "upload_error",
        messageId: "m3",
        status: "failed",
        message: "HTTP 401 Unauthorized: Token expired",
      },
      createUploadMessageHandlers(deps),
    );
    expect(deps.updateUploadingProgress).toHaveBeenCalledWith(
      "m3",
      0,
      "failed",
      "HTTP 401 Unauthorized: Token expired",
      "7",
    );
  });
});

describe("useUpload", () => {
  const hook = stripComments(
    readFileSync(new URL("../hooks/useUpload.js", import.meta.url), "utf8"),
  );

  it("never clears the sign-in or leaves the page because of a message", () => {
    expect(hook).not.toMatch(/ACCESS_TOKEN|removeItem|location\.href/);
  });

  it("asks the HTTP client why a socket would not open", () => {
    const connect = hook.slice(hook.indexOf("ensureConnected()"));
    expect(connect).toMatch(/catch \(error\) \{[\s\S]*?api\.getUserSettings\(\)/);
  });
});
