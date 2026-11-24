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
const modeButtons = document.querySelectorAll("[data-mode]");

let handLandmarker;
let mode = "portal";
let previousCorners = null;
let stream = null;
let lastTimestamp = 0;

const animeCanvas = document.createElement("canvas");
const animeCtx = animeCanvas.getContext("2d", { willReadFrequently: true });

async function loadModel() {
  try {
    const vision = await FilesetResolver.forVisionTasks(
      "/wasm",
    );
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath:
          "/hand_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.7,
      minHandPresenceConfidence: 0.7,
      minTrackingConfidence: 0.7,
    });
    status.textContent = "Ready";
    status.dataset.state = "ready";
  } catch (error) {
    console.error(error);
    status.textContent = "Model unavailable";
    status.dataset.state = "error";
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

  if (previousCorners) {
    const smoothing = 0.65;
    return corners.map((corner, index) => ({
      x: previousCorners[index].x + smoothing * (corner.x - previousCorners[index].x),
      y: previousCorners[index].y + smoothing * (corner.y - previousCorners[index].y),
    }));
  }
  return corners;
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
    status.textContent = "Camera blocked";
    status.dataset.state = "error";
    startButton.disabled = false;
  }
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * devicePixelRatio);
  canvas.height = Math.round(rect.height * devicePixelRatio);
}

async function render(timestamp) {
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

  drawMirroredVideo();

  if (mode === "fullscreen") {
    stylizeFrame(canvas.width, canvas.height);
  } else if (mode === "portal" && handLandmarker) {
    const result = handLandmarker.detectForVideo(video, timestamp);
    const corners = getPortalCorners(result.landmarks, canvas.width, canvas.height);
    applyPortal(corners);
  }

  requestAnimationFrame(render);
}

startButton.addEventListener("click", startCamera);

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    previousCorners = null;
    modeButtons.forEach((item) => item.classList.toggle("active", item === button));
  });
});

window.addEventListener("resize", () => {
  if (stream) resizeCanvas();
});

loadModel();
