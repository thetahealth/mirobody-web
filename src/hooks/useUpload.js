import { useCallback, useEffect, useState, useRef, useMemo } from "react";
import { formatFileSize } from "../utils/file";
import { v4 as uuidv4 } from "uuid";
import consola from "consola";
import { t } from "i18next";
import { useUploadStore } from "../store/upload";
import { useDriveStore } from "../store/Drive";
import getWebSocketManager from "../utils/websocket/WebSocketManager";
import api from "../api";
import { requestLanguage } from "../utils/i18n.js";
import {
  createUploadMessageHandlers,
  processUploadMessage,
} from "../utils/uploadMessageHandlers";

// Constants
const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB per chunk

const useUpload = () => {
  const updateUploadingProgress = useUploadStore(
    (state) => state.updateUploadingProgress,
  );
  const addUploadingFile = useUploadStore((state) => state.addUploadingFile);

  // State for WebSocket connection
  const [lastMessage, setLastMessage] = useState(null);
  const [lastJsonMessage, setLastJsonMessage] = useState(null);
  const wsManagerRef = useRef(null); // Lazy initialization - will be created on first use

  // WebSocket event handler
  const handleWebSocketEvent = useCallback((eventType, data, userId) => {
    const current_drive_user_id =
      useDriveStore.getState().current_drive_user_id || "";

    // Only process messages for current user (ignore messages from other users)
    if (userId && userId !== current_drive_user_id) {
      return;
    }

    if (eventType === "error") {
      consola.error("useUpload:: handleWebSocketEvent:: error", data);
    } else if (eventType === "message" && data) {
      const messageEvent = {
        data: JSON.stringify(data),
      };
      setLastMessage(messageEvent);
      setLastJsonMessage(data);
    }
  }, []);

  // Get or create WebSocketManager instance (lazy initialization)
  const getWsManager = useCallback(() => {
    if (!wsManagerRef.current) {
      wsManagerRef.current = getWebSocketManager();
    }
    return wsManagerRef.current;
  }, []);

  useEffect(() => {
    const wsManager = getWsManager();

    // Add listener to receive messages (both from direct connection and broadcast)
    wsManager.addListener(handleWebSocketEvent);

    // Cleanup
    return () => {
      if (wsManager) {
        wsManager.removeListener(handleWebSocketEvent);
      }
    };
  }, [handleWebSocketEvent, getWsManager]);

  // Send message wrapper
  const sendMessage = useCallback(
    (message) => {
      const wsManager = getWsManager();
      return wsManager.sendMessage(message);
    },
    [getWsManager],
  );

  // Create message handlers (memoized to avoid recreation)
  const notePendingDate = useUploadStore((state) => state.notePendingDate);
  const fetchFileList = useUploadStore((state) => state.fetchFileList);
  const removeUploadingFile = useUploadStore((state) => state.removeUploadingFile);
  const messageHandlers = useMemo(
    () =>
      createUploadMessageHandlers({
        addUploadingFile,
        updateUploadingProgress,
        notePendingDate,
        refreshFileList: fetchFileList,
        removeUploadingFile,
      }),
    [addUploadingFile, updateUploadingProgress, notePendingDate, fetchFileList, removeUploadingFile],
  );

  // Process WebSocket messages using Handler Map (Strategy Pattern)
  useEffect(() => {
    if (!lastMessage || !lastJsonMessage) return;

    // No message on this socket signs the person out. Every one of them is
    // progress or a failure the server words itself, and the progress lines
    // carry the file's name: reading "401" or "token … invalid" out of that
    // text logged out whoever uploaded IMG_5401.jpeg (thetahealth/mirobody-web#44).
    // A refused sign-in never arrives here at all; see startUpload.
    try {
      processUploadMessage(lastJsonMessage, messageHandlers);
    } catch (error) {
      consola.error("useUpload::WebSocket message processing error", error);
    }
  }, [lastMessage, lastJsonMessage, messageHandlers]);

  // Convert file to base64
  const fileToBase64 = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // Convert file chunk to base64
  const fileChunkToBase64 = (file, start, end) => {
    return new Promise((resolve, reject) => {
      const chunk = file.slice(start, end);
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(chunk);
    });
  };

  // Start file upload with chunking
  const startUpload = useCallback(
    async (files, uploadOptions = {}) => {
      const wsManager = getWsManager();

      if (!wsManagerRef.current) {
        wsManagerRef.current = wsManager;
        wsManager.addListener(handleWebSocketEvent);
      }

      // Ensure WebSocket connection is available (connects if needed)
      try {
        await wsManager.ensureConnected();
      } catch (error) {
        consola.error(
          "useUpload:: startUpload:: Failed to ensure connection:",
          error,
        );
        // The server refuses an expired or invalid token at the handshake,
        // before the socket opens, and a browser reports that refusal as code
        // 1006, the same as a dropped network. So the socket cannot say why it
        // would not open; one authenticated request can. Its 401 or 403 goes
        // through the HTTP client's interceptor, the one place that signs a
        // person back in or sends them to /login, decided by status code.
        await api.getUserSettings().catch(() => {});
        return { error: t("upload_error_connection") };
      }

      const sessionId = uploadOptions.sessionId || uuidv4();
      const messageIds = [];

      // Get current user ID for storing upload progress (once for all files)
      const current_drive_user_id =
        useDriveStore.getState().current_drive_user_id || "";

      if (!current_drive_user_id) {
        consola.error(
          "useUpload::startUpload - No current_drive_user_id, cannot add files to uploading_files",
        );
      }

      // A message that did not go out fails its file at once: the row used to
      // sit at "uploading" waiting for an answer to something never sent.
      const failUnsent = (messageId) => {
        const error = t("upload_error_connection");
        updateUploadingProgress(messageId, 0, "failed", error, current_drive_user_id);
        return { error };
      };

      // Upload each file with chunking
      for (const file of files) {
        try {
          const messageId = uploadOptions.messageId || uuidv4();
          messageIds.push(messageId);

          // Add file to uploading_files FIRST (before sending message)
          // This ensures file info is available even if server response doesn't include it
          if (current_drive_user_id) {
            addUploadingFile(
              messageId,
              {
                file_name: file.name,
                file_size: file.size,
                file_type: file.type,
              },
              current_drive_user_id,
            );
          }

          // Each message states the page's language: the socket's handshake
          // carries only the browser's, and switching language does not reopen
          // the socket, so what the server said while an upload ran came back
          // in a language the page was not drawn in (thetahealth/mirobody#275).
          const language = requestLanguage();

          // Send upload start for each file
          const startMessage = {
            type: "upload_start",
            messageId,
            sessionId,
            language,
            query: uploadOptions.query || "",
            isFirstMessage: uploadOptions.isFirstMessage || false,
            files: [
              {
                filename: file.name,
                contentType: file.type,
                size: file.size,
              },
            ],
            query_user_id: uploadOptions.query_user_id || "",
            ...(uploadOptions.metadata && { metadata: uploadOptions.metadata }),
          };

          if (!sendMessage(JSON.stringify(startMessage))) {
            return failUnsent(messageId);
          }

          const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

          if (file.size <= CHUNK_SIZE) {
            // Small file: single chunk
            const base64Data = await fileToBase64(file);
            const sent = sendMessage(
              JSON.stringify({
                type: "upload_chunk",
                messageId,
                filename: file.name,
                contentType: file.type,
                chunk: base64Data,
                chunkIndex: 0,
                totalChunks: 1,
                fileSize: file.size,
                language,
              }),
            );
            if (!sent) {
              return failUnsent(messageId);
            }
          } else {
            // Large file: multiple chunks
            for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
              const start = chunkIndex * CHUNK_SIZE;
              const end = Math.min(start + CHUNK_SIZE, file.size);
              const base64Data = await fileChunkToBase64(file, start, end);

              const sent = sendMessage(
                JSON.stringify({
                  type: "upload_chunk",
                  messageId,
                  filename: file.name,
                  contentType: file.type,
                  chunk: base64Data,
                  chunkIndex,
                  totalChunks,
                  fileSize: file.size,
                  language,
                }),
              );
              if (!sent) {
                return failUnsent(messageId);
              }
            }
          }

          // Send upload end for each file
          const ended = sendMessage(
            JSON.stringify({
              type: "upload_end",
              messageId,
              sessionId,
              language,
            }),
          );
          if (!ended) {
            return failUnsent(messageId);
          }
        } catch (error) {
          consola.error("ERROR: startUpload", error);
          return null;
        }
      }

      return messageIds;
    },
    [
      sendMessage,
      getWsManager,
      handleWebSocketEvent,
      addUploadingFile,
      updateUploadingProgress,
    ],
  );

  /**
   * Simple upload function
   * @param {Array<{file: File, file_name: string, file_size: number, file_type: string}>} files - Array of file info objects
   * @param {Object} payload - Upload options (e.g., { query_user_id: string })
   * @returns {Promise<Array<string>|null>} Array of messageIds if successful, null otherwise
   * @note Files should be validated by validateFilesPromiseConfirm before calling this function
   */
  const uploadFiles = useCallback(
    async (files, payload = {}) => {
      try {
        // Extract File objects from file info objects
        const fileObjects = files.map((f) => f.file);

        // Start upload with File objects
        const messageIds = await startUpload(fileObjects, payload);

        // If upload started successfully, add files to store
        if (messageIds && messageIds.length === files.length) {
          files.forEach((fileInfo, index) => {
            addUploadingFile(messageIds[index], {
              ...fileInfo,
              show_file_size: formatFileSize(fileInfo.file_size),
            });
          });
        }

        return messageIds;
      } catch (error) {
        consola.error("ERROR:: uploadFiles::", error);
        return null;
      }
    },
    [startUpload, addUploadingFile],
  );

  // Get upload status
  const getUploadStatus = useCallback(
    (messageId) => {
      sendMessage(JSON.stringify({ type: "get_status", messageId }));
    },
    [sendMessage],
  );

  return {
    sendMessage,
    lastMessage,
    uploadFiles,
    startUpload,
    getUploadStatus,
  };
};

export default useUpload;
