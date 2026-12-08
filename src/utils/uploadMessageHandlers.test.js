import { describe, it, expect, vi } from "vitest";

vi.mock("../store/Drive", () => ({
  useDriveStore: { getState: () => ({ current_drive_user_id: "" }) },
}));

vi.mock("../store/upload", () => ({
  useUploadStore: { getState: () => ({ uploading_files: new Map() }) },
}));

import { isUploadAuthError } from "./uploadMessageHandlers";

describe("isUploadAuthError", () => {
  it("ignores normal upload messages even when the filename contains 401 or auth words", () => {
    expect(
      isUploadAuthError({
        type: "file_progress",
        status: "uploading",
        progress: 50,
        filename: "IMG_5401.jpeg",
        message: "Uploading IMG_5401.jpeg: 50.0%",
      }),
    ).toBe(false);

    expect(
      isUploadAuthError({
        type: "file_received",
        status: "received",
        filename: "20240115_report.pdf",
        message: "File 20240115_report.pdf received successfully",
      }),
    ).toBe(false);

    expect(
      isUploadAuthError({
        type: "upload_completed",
        status: "completed",
        message: "Processed Unauthorized_invalid_token_notes.txt",
      }),
    ).toBe(false);
  });

  it("ignores upload failures whose message happens to embed a filename containing 401", () => {
    expect(
      isUploadAuthError({
        type: "upload_error",
        status: "failed",
        message: "Failed to process IMG_5401.jpeg",
      }),
    ).toBe(false);

    expect(
      isUploadAuthError({
        type: "error",
        message: "Failed to process 20240115.pdf",
      }),
    ).toBe(false);
  });

  it("detects genuine 401 and invalid/expired token error payloads", () => {
    expect(
      isUploadAuthError({
        type: "error",
        message: "401 Unauthorized",
      }),
    ).toBe(true);

    expect(
      isUploadAuthError({
        type: "upload_error",
        status: "failed",
        message: "HTTP 401 while uploading",
      }),
    ).toBe(true);

    expect(
      isUploadAuthError({
        type: "error",
        message: "Token expired",
      }),
    ).toBe(true);

    expect(
      isUploadAuthError({
        type: "upload_error",
        message: "Authentication failed",
      }),
    ).toBe(true);

    expect(
      isUploadAuthError({
        type: "error",
        message: "Invalid access token",
      }),
    ).toBe(true);

    expect(isUploadAuthError({ code: 401, message: "Unauthorized" })).toBe(true);
    expect(isUploadAuthError({ statusCode: 401 })).toBe(true);
  });

  it("handles nullish or malformed payloads safely", () => {
    expect(isUploadAuthError(null)).toBe(false);
    expect(isUploadAuthError(undefined)).toBe(false);
    expect(isUploadAuthError("401")).toBe(false);
    expect(isUploadAuthError({ type: "error", message: null })).toBe(false);
    expect(isUploadAuthError({ type: "error", message: 401 })).toBe(false);
  });
});
