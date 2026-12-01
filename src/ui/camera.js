/* Vellum · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Camera access: the rear camera by default, any camera by choice, and a
// full-resolution frame grab. The stream never leaves the page.

/** @type {MediaStream | null} */
let stream = null;

/**
 * @param {HTMLVideoElement} video
 * @param {string} [deviceId] A specific camera; otherwise the rear one if there is one.
 */
export async function startCamera(video, deviceId) {
  stopCamera(video);
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser can't use the camera here. Add images instead, or open the app over https or on localhost.");
  }
  /** @type {MediaTrackConstraints} */
  const video_ = deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: 3840 }, height: { ideal: 2160 } }
    : { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } };
  stream = await navigator.mediaDevices.getUserMedia({ video: video_, audio: false });
  video.srcObject = stream;
  await video.play().catch(() => {});
  if (!video.videoWidth) {
    await new Promise((r) => video.addEventListener("loadedmetadata", r, { once: true }));
  }
  const track = stream.getVideoTracks()[0];
  return { deviceId: track?.getSettings().deviceId ?? "" };
}

/** @param {HTMLVideoElement} video */
export function stopCamera(video) {
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  video.srcObject = null;
}

/** Cameras the user can pick from (labels appear after permission is given). */
export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === "videoinput");
}

/**
 * @param {HTMLVideoElement} video
 * @returns {HTMLCanvasElement} The current frame at the stream's full size.
 */
export function grabFrame(video) {
  const c = document.createElement("canvas");
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  /** @type {CanvasRenderingContext2D} */ (c.getContext("2d")).drawImage(video, 0, 0);
  return c;
}

/** @param {unknown} err */
export function cameraErrorText(err) {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError") return "Camera access was blocked. Allow the camera for this page in the browser's site settings, or add images instead.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found. Add images instead.";
  if (name === "NotReadableError") return "The camera is in use by another app. Close it and try again.";
  return err instanceof Error ? err.message : String(err);
}
