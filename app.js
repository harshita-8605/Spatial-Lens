import {
  FilesetResolver,
  HandLandmarker,
} from "@mediapipe/tasks-vision";
import { inject } from "@vercel/analytics";

inject();

const video = document.querySelector("#webcam");
const canvas = document.querySelector("#output");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const startButton = document.querySelector("#start-button");
const startOverlay = document.querySelector("#start-overlay");
const status = document.querySelector("#status");
const retryButton = document.querySelector("#retry-api");
const modeButtons = document.querySelectorAll("[data-mode]");

const API_FRAME_INTERVAL_MS = 400;
const API_TIMEOUT_MS = 4000;
const API_SLOW_THRESHOLD_MS = 1500;
const MAX_API_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_API_FRAME_PIXELS = 640 * 480;

let handLandmarker;
let handModelFailed = false;
let mode = "portal";
let backend = "python";
let previousCorners = null;
let stream = null;
let lastTimestamp = 0;
let lastApiRequest = 0;
let apiInFlight = false;
let apiSlowStreak = 0;
let apiFrame = null;

const captureCanvas = document.createElement("canvas");
const captureCtx = captureCanvas.getContext("2d");
const animeCanvas = document.createElement("canvas");
const animeCtx = animeCanvas.getContext("2d", { willReadFrequently: true });

function setStatus(message, state = "ready") {
  status.textContent = message;
  status.dataset.state = state;
}

async function loadModel() {
  try {
    const vision = await FilesetResolver.forVisionTasks("/wasm");
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "/hand_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.7,
      minHandPresenceConfidence: 0.7,
      minTrackingConfidence: 0.7,
    });
  } catch (error) {
    console.error("Could not load the JavaScript fallback hand model:", error);
    handModelFailed = true;
    if (backend === "javascript") {
      setStatus("Fallback hand model unavailable", "error");
    }
  }
}

function drawMirroredVideo() {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height);
  ctx.restore();
}

function stylizeFrame(sourceWidth, sourceHeight) {
  const maxWidth = 640;
  const scale = Math.min(1, maxWidth / sourceWidth);
  animeCanvas.width = Math.round(sourceWidth * scale);
  animeCanvas.height = Math.round(sourceHeight * scale);
  animeCtx.drawImage(canvas, 0, 0, animeCanvas.width, animeCanvas.height);

  const image = animeCtx.getImageData(0, 0, animeCanvas.width, animeCanvas.height);
  const data = image.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
    const saturated = 1.28;
    const posterized = Math.round(luminance / 32) * 32;
    data[i] = Math.max(0, Math.min(255, (r - luminance) * saturated + posterized * 1.05));
    data[i + 1] = Math.max(0, Math.min(255, (g - luminance) * saturated + posterized));
    data[i + 2] = Math.max(0, Math.min(255, (b - luminance) * saturated + posterized * 0.92));
  }
  animeCtx.putImageData(image, 0, 0);
  ctx.drawImage(animeCanvas, 0, 0, canvas.width, canvas.height);
}

function getPortalCorners(landmarks, width, height) {
  if (!landmarks || landmarks.length < 2) return null;

  const hands = landmarks.map((hand) => [
    { x: (1 - hand[8].x) * width, y: hand[8].y * height },
    { x: (1 - hand[4].x) * width, y: hand[4].y * height },
  ]);

  hands.sort((a, b) => a[0].x - b[0].x);
  const left = hands[0].sort((a, b) => a.y - b.y);
  const right = hands[1].sort((a, b) => a.y - b.y);
  const corners = [
    { x: left[0].x, y: left[0].y },
    { x: left[1].x, y: left[1].y },
    { x: right[1].x, y: right[1].y },
    { x: right[0].x, y: right[0].y },
  ];

  if (!previousCorners) return corners;
  const smoothing = 0.65;
  return corners.map((corner, index) => ({
    x: previousCorners[index].x + smoothing * (corner.x - previousCorners[index].x),
    y: previousCorners[index].y + smoothing * (corner.y - previousCorners[index].y),
  }));
}

function applyPortal(corners) {
  if (!corners) {
    previousCorners = null;
    ctx.save();
    ctx.fillStyle = "rgba(9, 9, 11, 0.7)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#fff";
    ctx.font = "600 18px Inter, system-ui";
    ctx.textAlign = "center";
    ctx.fillText("Show both hands", canvas.width / 2, 40);
    ctx.restore();
    return;
  }

  previousCorners = corners;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i += 1) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
  ctx.clip();
  stylizeFrame(canvas.width, canvas.height);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i += 1) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ec4899";
  ctx.shadowColor = "#d946ef";
  ctx.shadowBlur = 18;
  ctx.stroke();
  ctx.restore();
}

function switchToFallback(reason) {
  if (backend === "javascript") return;
  backend = "javascript";
  previousCorners = null;
  if (apiFrame) {
    apiFrame.close();
    apiFrame = null;
  }
  retryButton.hidden = false;
  const modelWarning = !handLandmarker && mode === "portal"
    ? " — hand model unavailable"
    : "";
  setStatus(`JavaScript fallback (${reason})${modelWarning}`, "error");
}

function resetToPython() {
  backend = "python";
  apiSlowStreak = 0;
  lastApiRequest = 0;
  previousCorners = null;
  if (apiFrame) {
    apiFrame.close();
    apiFrame = null;
  }
  retryButton.hidden = true;
  setStatus("Python/OpenCV API", "ready");
}

function captureFrame() {
  const displayWidth = canvas.width;
  const displayHeight = canvas.height;
  const scale = Math.min(
    1,
    640 / displayWidth,
    640 / displayHeight,
    Math.sqrt(MAX_API_FRAME_PIXELS / (displayWidth * displayHeight)),
  );
  captureCanvas.width = Math.max(1, Math.round(displayWidth * scale));
  captureCanvas.height = Math.max(1, Math.round(displayHeight * scale));

  captureCtx.save();
  captureCtx.scale(-1, 1);
  captureCtx.drawImage(video, -captureCanvas.width, 0, captureCanvas.width, captureCanvas.height);
  captureCtx.restore();

  return new Promise((resolve, reject) => {
    captureCanvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Could not encode the camera frame"));
      } else if (blob.size > MAX_API_FRAME_BYTES) {
        reject(new Error("Encoded camera frame exceeds the API payload limit"));
      } else {
        resolve(blob);
      }
    }, "image/jpeg", 0.68);
  });
}

async function processApiFrame() {
  if (apiInFlight || backend !== "python" || mode === "idle") return;
  if (mode === "portal" && !handLandmarker) {
    if (handModelFailed) {
      switchToFallback("hand model unavailable");
    } else {
      setStatus("Loading MediaPipe hand model", "loading");
    }
    return;
  }
  apiInFlight = true;
  const requestMode = mode;
  const startedAt = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

  try {
    const frame = await captureFrame();
    const headers = {
      "Content-Type": "image/jpeg",
      "X-Mode": requestMode,
    };
    if (requestMode === "portal") {
      const result = handLandmarker.detectForVideo(video, performance.now());
      const corners = getPortalCorners(
        result.landmarks,
        captureCanvas.width,
        captureCanvas.height,
      );
      previousCorners = corners;
      headers["X-Portal-Corners"] = JSON.stringify(
        corners?.map(({ x, y }) => [x, y]) ?? null,
      );
    }

    const response = await fetch("/api/process", {
      method: "POST",
      headers,
      body: frame,
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Python API returned ${response.status}`);
    }
    if (!response.headers.get("content-type")?.startsWith("image/jpeg")) {
      throw new Error("Python API returned an unexpected response");
    }

    const image = await createImageBitmap(await response.blob());
    const elapsed = performance.now() - startedAt;
    if (backend === "python" && mode === requestMode) {
      if (apiFrame) apiFrame.close();
      apiFrame = image;
      ctx.drawImage(apiFrame, 0, 0, canvas.width, canvas.height);
      if (elapsed > API_SLOW_THRESHOLD_MS) {
        apiSlowStreak += 1;
        if (apiSlowStreak >= 2) {
          switchToFallback("API latency");
        } else {
          setStatus("Python API slow (1/2)", "error");
        }
      } else {
        apiSlowStreak = 0;
        setStatus("Python/OpenCV API", "ready");
      }
    } else {
      image.close();
    }
  } catch (error) {
    console.error("Python/OpenCV API request failed:", error);
    if (backend === "python") {
      switchToFallback(error.name === "AbortError" ? "API timeout" : "API unavailable");
    }
  } finally {
    clearTimeout(timeout);
    apiInFlight = false;
  }
}

async function startCamera() {
  startButton.disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    resizeCanvas();
    startOverlay.classList.add("hidden");
    requestAnimationFrame(render);
  } catch (error) {
    console.error(error);
    setStatus("Camera blocked", "error");
    startButton.disabled = false;
  }
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const width = Math.round(rect.width * devicePixelRatio);
  const height = Math.round(rect.height * devicePixelRatio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    previousCorners = null;
    if (apiFrame) {
      apiFrame.close();
      apiFrame = null;
    }
  }
}

function render(timestamp) {
  if (!stream) return;
  if (timestamp - lastTimestamp < 33) {
    requestAnimationFrame(render);
    return;
  }
  lastTimestamp = timestamp;

  if (video.readyState < 2) {
    requestAnimationFrame(render);
    return;
  }

  if (backend === "python") {
    if (mode === "idle" || !apiFrame) {
      drawMirroredVideo();
    } else {
      ctx.drawImage(apiFrame, 0, 0, canvas.width, canvas.height);
    }
    if (mode !== "idle" && timestamp - lastApiRequest >= API_FRAME_INTERVAL_MS) {
      lastApiRequest = timestamp;
      void processApiFrame();
    }
  } else {
    drawMirroredVideo();
    if (mode === "fullscreen") {
      stylizeFrame(canvas.width, canvas.height);
    } else if (mode === "portal") {
      if (handLandmarker) {
        const result = handLandmarker.detectForVideo(video, timestamp);
        const corners = getPortalCorners(result.landmarks, canvas.width, canvas.height);
        applyPortal(corners);
      } else {
        ctx.save();
        ctx.fillStyle = "rgba(9, 9, 11, 0.7)";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#fff";
        ctx.font = "600 18px Inter, system-ui";
        ctx.textAlign = "center";
        ctx.fillText("Fallback hand model unavailable", canvas.width / 2, 40);
        ctx.restore();
      }
    }
  }

  requestAnimationFrame(render);
}

startButton.addEventListener("click", startCamera);
retryButton.addEventListener("click", resetToPython);

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    previousCorners = null;
    apiSlowStreak = 0;
    lastApiRequest = 0;
    if (apiFrame) {
      apiFrame.close();
      apiFrame = null;
    }
    if (backend === "python") {
      setStatus(mode === "idle" ? "Python/OpenCV idle" : "Python/OpenCV API", "ready");
    }
    modeButtons.forEach((item) => item.classList.toggle("active", item === button));
  });
});

window.addEventListener("resize", () => {
  if (stream) resizeCanvas();
});

loadModel();
