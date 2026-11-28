# Spatial Lens

A webcam application that turns a camera feed into an anime-style AR experience. Its Python implementation uses MediaPipe and OpenCV for hand tracking, stylization, and compositing. The Vercel browser app sends reduced-size camera frames to that Python API; a JavaScript implementation remains available as an automatic local fallback.

This project follows a lightweight pipeline:

- Input: webcam frames
- Perception: MediaPipe hand landmark detection
- Geometry: portal corner estimation from hand positions
- Anime processing: OpenCV-based comic/anime stylization
- Compositing: mask-based blending back into the original frame

### Try here
https://anime-portal-five.vercel.app

## High-Level Architecture

```mermaid
flowchart LR
    A[Browser webcam] --> B[Compressed JPEG frame]
    B --> C[FastAPI on Vercel]
    C --> D[Python MediaPipe hand tracking]
    C --> E[OpenCV stylization]
    D --> F[OpenCV compositing]
    E --> F
    F --> G[Processed JPEG]
    G --> H[Browser canvas]
    C -. API error or sustained latency .-> I[JavaScript fallback]
    A --> I
```

## What the app does

- Tracks up to two hands using MediaPipe
- Detects a portal region defined by the positions of the hands
- Applies an anime-style filter to the live camera feed
- Composites the processed feed only inside the tracked polygon
- Supports:
  - idle mode
  - portal mode
  - fullscreen anime mode

## Current implementation

The Python processing pipeline is organized around these components:

- `main.py` — application loop, state machine, keyboard controls, display window
- `perception.py` — MediaPipe hand tracking and portal corner extraction
- `anime_engine.py` — stylization pipeline using OpenCV filters
- `compositor.py` — mask blending and polygon border rendering
- `api/process.py` — Vercel FastAPI endpoint that runs the Python pipeline for browser-submitted frames

The Vercel frontend keeps camera access in the browser, sends one reduced JPEG frame at a time to the Python API, and displays the returned OpenCV image. The original JavaScript tracking and stylization code is retained only as an automatic client-side fallback.

## Key features

### 1. Input and control
The app reads from the default webcam using OpenCV and keeps a state machine:

- `IDLE` — normal webcam view
- `PORTAL` — anime image blended into a hand-defined portal
- `FULLSCREEN` — entire frame converted to anime style

### 2. Perception and geometry subsystem
`HandTracker` loads the MediaPipe hand landmarker model from `hand_landmarker.task` and detects up to two hands in each frame. It extracts key fingertip points, identifies left/right hand orientation, and computes four portal corners used to define a polygon.

### 3. Anime image processing engine
`AnimeEngine` applies an OpenCV-based stylization pipeline:

- edge-preserving smoothing
- grayscale conversion and median blur
- adaptive threshold for ink-like outlines
- color enhancement for stronger comic/anime look

This is a lightweight stylization approach rather than a full neural-network face editor.

### 4. Transform and compositing pipeline
`Compositor.apply_portal()` creates a binary mask for the polygon region, smooths the mask edges, and blends the anime image with the original frame using alpha-style masking. A glowing outline is then drawn around the portal to help sell the AR effect.

## Project structure

```text
spatial-lens/
├── api/
│   └── process.py           # Vercel FastAPI frame-processing endpoint
├── app.js                   # Browser camera UI and JavaScript fallback
├── index.html               # Browser application
├── main.py                 # Main app loop and state handling
├── perception.py           # MediaPipe hand detection / geometry logic
├── anime_engine.py         # Anime stylization engine
├── compositor.py           # Masking and AR blending
├── hand_landmarker.task    # MediaPipe model asset
├── package.json            # Vite frontend scripts and dependencies
├── package-lock.json
├── requirements.txt        # Python dependencies
├── pyproject.toml          # Python runtime version
├── animegan.onnx           # Extra model asset in the repo
├── face_paint_512_v2.pt    # Extra model asset in the repo
├── styles.css              # Browser UI styling
├── vercel.json             # Vite build and Python Function configuration
├── .gitignore
└── README.md
```

> Note: the repo contains additional model files such as `animegan.onnx` and `face_paint_512_v2.pt`, but the currently implemented pipeline in `anime_engine.py` uses OpenCV-based stylization rather than these specific model assets.

## Requirements

- Python 3.12
- Webcam-enabled machine
- OpenCV + MediaPipe dependencies

Install dependencies:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Run the app

```bash
python main.py
```

## Deploy the Python/OpenCV browser experience to Vercel

The desktop demo (`main.py`) opens a local webcam and an OpenCV GUI window, so it cannot run directly on Vercel. The Vercel deployment instead serves the browser UI and a Python FastAPI function at `/api/process`. The browser captures the camera locally, downsizes and JPEG-compresses each frame, and the Python function uses the repository's `HandTracker`, `AnimeEngine`, and `Compositor` to return a processed JPEG. No camera stream is opened on the server and no `cv2.imshow()` call is used by the API.

The project is configured for the free Vercel Hobby plan; it does not require a paid plan, paid add-on, or external paid hosting. The existing JavaScript/MediaPipe canvas pipeline stays in the browser as a fallback. The UI switches to it if an API call fails or times out, or after two consecutive API frame requests take more than 1.5 seconds. The Retry Python API button attempts to switch back.

Vercel Hobby is free but has usage limits; exceeding a limit can pause service until it resets. Python Functions have a 300-second maximum duration, a standard 500 MB uncompressed bundle limit, and a 4.5 MB request/response payload limit. The API applies stricter frame limits (2 MB, at most 307,200 pixels, and no dimension over 640 pixels), excludes unused model weights from its bundle, and receives frames sequentially at a best-effort interval. These are safeguards, not a promise of desktop-like real-time FPS. Slow serverless processing automatically uses the browser fallback.

To deploy, import this repository into Vercel and keep the Hobby plan. `vercel.json` builds the Vite frontend into `dist` while Vercel discovers the Python function under `api/`; `requirements.txt` contains only the API and image-processing runtime dependencies. Vercel deployments use HTTPS, which is required for browser camera access. Web Analytics is integrated through `@vercel/analytics`; it is optional and is not required for the OpenCV API.

For local development of both the Vite frontend and Python Function, use the Vercel CLI with `vercel dev`. `npm run dev` alone serves the frontend but does not run the Python function, so API requests will use the JavaScript fallback.

## Controls

| Key | Action |
| --- | --- |
| `p` | Switch to portal mode |
| `f` | Switch to fullscreen anime mode |
| `i` | Return to idle mode |
| `q` | Quit the application |

## How to use it

1. Run the script.
2. Allow webcam access.
3. Show both hands in frame.
4. Position your hands to form the portal region.
5. Press `p` to activate the Spatial Lens portal.
6. Press `f` for full-screen stylization.
7. Press `i` to return to the normal camera view.

## Recommended usage notes

- Best results are achieved with good lighting.
- The portal works best when both hands are clearly visible and separated.
- The effect depends on stable hand geometry and may need small adjustments if the camera is noisy or the hands move quickly.
- The project is best suited for demo, prototype, or creative experimentation contexts.

## Possible enhancements

- Add a toggle for portal border color and glow intensity
- Improve smoothing and tracking stability with Kalman filtering
- Add face-based anime enhancement with a dedicated model
- Add a proper GUI menu and settings panel
- Export a captured frame or video recording feature


## Summary

This project is a compact spatial AR prototype that combines real-time hand tracking, stylized image processing, and compositing. It is designed to feel like a live Spatial Lens overlay created directly from a webcam feed, and it is a good foundation for further experimentation with AR filters, gesture controls, and more advanced stylization models.
