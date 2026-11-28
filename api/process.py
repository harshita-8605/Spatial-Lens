import atexit
import json
import threading
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from anime_engine import AnimeEngine
from compositor import Compositor
from perception import HandTracker


MAX_BODY_BYTES = 2 * 1024 * 1024
MAX_FRAME_DIMENSION = 640
MAX_FRAME_PIXELS = 640 * 480
JPEG_QUALITY = 78

app = FastAPI(title="Spatial Lens OpenCV API")
_pipeline_lock = threading.Lock()
_tracker = None
_anime = AnimeEngine()
_compositor = Compositor()


def _decode_previous_corners(header_value, width, height):
    if not header_value:
        return None
    if len(header_value) > 512:
        raise HTTPException(status_code=400, detail="Invalid tracking state")
    try:
        corners = json.loads(header_value)
        if (
            not isinstance(corners, list)
            or len(corners) != 4
            or any(not isinstance(point, list) or len(point) != 2 for point in corners)
        ):
            raise ValueError
        parsed = np.asarray(corners, dtype=np.float32)
        if (
            not np.isfinite(parsed).all()
            or np.any(parsed[:, 0] < 0)
            or np.any(parsed[:, 0] > width)
            or np.any(parsed[:, 1] < 0)
            or np.any(parsed[:, 1] > height)
        ):
            raise ValueError
        return parsed
    except (TypeError, ValueError, json.JSONDecodeError):
        raise HTTPException(status_code=400, detail="Invalid tracking state") from None


def _get_tracker():
    global _tracker
    if _tracker is None:
        model_path = Path(__file__).resolve().parents[1] / "hand_landmarker.task"
        if not model_path.is_file():
            raise RuntimeError("The hand landmark model is missing from the deployment")
        _tracker = HandTracker(model_asset_path=str(model_path))
    return _tracker


def _close_tracker():
    if _tracker is not None:
        _tracker.close()


atexit.register(_close_tracker)


def _process_decoded_frame(frame, mode, previous_corners):
    corners = None
    if mode == "portal":
        with _pipeline_lock:
            tracker = _get_tracker()
            tracker.prev_corners = previous_corners
            tracker.missing_frames = 0
            corners = tracker.get_portal_corners(frame, retain_missing=False)

    if mode == "fullscreen":
        output = _anime.process_frame(frame)
        cv2.putText(
            output,
            "FULLSCREEN ANIME ACTIVE",
            (12, 28),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.6,
            (255, 0, 255),
            2,
        )
    elif mode == "portal":
        stylized = _anime.process_frame(frame)
        output = _compositor.apply_portal(frame, stylized, corners)
        if corners is None:
            cv2.putText(
                output,
                "Show both hands making L shapes",
                (12, 28),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (0, 0, 255),
                2,
            )
        else:
            cv2.putText(
                output,
                "AR PORTAL ACTIVE",
                (12, 28),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.6,
                (0, 255, 255),
                2,
            )
    else:
        output = frame

    encoded, buffer = cv2.imencode(
        ".jpg", output, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY]
    )
    if not encoded:
        raise HTTPException(status_code=500, detail="Could not encode processed frame")

    headers = {}
    if mode == "portal":
        headers["X-Portal-Corners"] = json.dumps(corners, separators=(",", ":")) if corners else "null"
    return Response(content=buffer.tobytes(), media_type="image/jpeg", headers=headers)


@app.get("/")
@app.get("/api/process")
def health():
    return {"status": "ok", "processor": "python-opencv"}


@app.post("/")
@app.post("/api/process")
async def process_frame(request: Request):
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "image/jpeg":
        raise HTTPException(status_code=415, detail="Send a JPEG frame")

    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_BODY_BYTES:
                raise HTTPException(status_code=413, detail="Frame is too large")
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid content length") from None

    image_bytes = await request.body()
    if not image_bytes or len(image_bytes) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail="Frame is empty or too large")

    frame = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid JPEG frame")

    height, width = frame.shape[:2]
    if (
        max(width, height) > MAX_FRAME_DIMENSION
        or width * height > MAX_FRAME_PIXELS
    ):
        raise HTTPException(status_code=413, detail="Frame dimensions exceed the limit")

    mode = request.headers.get("x-mode", "portal")
    if mode not in {"idle", "portal", "fullscreen"}:
        raise HTTPException(status_code=400, detail="Unsupported effect mode")

    previous_corners = None
    if mode == "portal":
        previous_corners = _decode_previous_corners(
            request.headers.get("x-previous-corners"), width, height
        )
    return await run_in_threadpool(_process_decoded_frame, frame, mode, previous_corners)
