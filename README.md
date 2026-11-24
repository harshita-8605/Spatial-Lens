# Spatial Lens

A real-time webcam application that turns a live camera feed into an anime-style AR experience. The app detects two hands, creates a portal-like mask from their geometry, and composites a stylized anime version of the video inside that region.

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
    A[Webcam Input] --> B[HandTracker]
    B --> C[Portal Corner Estimation]
    A --> D[AnimeEngine]
    C --> E[Compositor]
    D --> E
    E --> F[Display Window]
```

## What the app does

- Tracks two hands in real time using MediaPipe
- Detects a portal region defined by the positions of the hands
- Applies an anime-style filter to the live camera feed
- Composites the processed feed only inside the tracked polygon
- Supports:
  - idle mode
  - portal mode
  - fullscreen anime mode

## Current implementation

The actual codebase is organized around three main components:

- `main.py` — application loop, state machine, keyboard controls, display window
- `perception.py` — MediaPipe hand tracking and portal corner extraction
- `anime_engine.py` — stylization pipeline using OpenCV filters
- `compositor.py` — mask blending and polygon border rendering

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
├── main.py                 # Main app loop and state handling
├── perception.py           # MediaPipe hand detection / geometry logic
├── anime_engine.py         # Anime stylization engine
├── compositor.py           # Masking and AR blending
├── hand_landmarker.task    # MediaPipe model asset
├── requirements.txt        # Python dependencies
├── animegan.onnx           # Extra model asset in the repo
├── face_paint_512_v2.pt    # Extra model asset in the repo
├── ARvenv/                 # Local virtual environment
├── .gitignore
└── README.md
```

> Note: the repo contains additional model files such as `animegan.onnx` and `face_paint_512_v2.pt`, but the currently implemented pipeline in `anime_engine.py` uses OpenCV-based stylization rather than these specific model assets.

## Requirements

- Python 3.10+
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

## Deploy the browser experience to Vercel

The original desktop demo requires a local webcam and OpenCV window, so it cannot run directly on Vercel. This repository also includes a static browser version (`index.html`, `app.js`, and `styles.css`) that uses the browser camera and MediaPipe hand tracking.

1. Push the repository to GitHub.
2. Import `Spatial-Lens` in the Vercel dashboard.
3. Leave the framework preset as **Other**.
4. Leave the build command empty and set the output directory to `.` if prompted.
5. Deploy.

Vercel deployments use HTTPS, which is required by browsers for camera access.
Web Analytics is integrated through `@vercel/analytics`; enable it from the project's **Analytics** page in Vercel, then deploy and visit the site to start collecting page views.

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
