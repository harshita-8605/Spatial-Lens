from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

class HandTracker:
    def __init__(self, model_asset_path=None):
        if model_asset_path is None:
            model_asset_path = Path(__file__).with_name("hand_landmarker.task")
        base_options = python.BaseOptions(model_asset_path=str(model_asset_path))
        options = vision.HandLandmarkerOptions(
            base_options=base_options,
            num_hands=2,
            min_hand_detection_confidence=0.7,
            min_hand_presence_confidence=0.7,
            min_tracking_confidence=0.7
        )
        self.detector = vision.HandLandmarker.create_from_options(options)
        
        self.prev_corners = None
        self.smoothing_factor = 0.65  # Smooth tracking coefficient
        self.missing_frames = 0 

    def close(self):
        self.detector.close()

    def get_portal_corners(self, frame, retain_missing=True):
        h, w, _ = frame.shape
        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
        results = self.detector.detect(mp_image)

        # CHECK 1: Are hands missing?
        if not results.hand_landmarks or len(results.hand_landmarks) < 2:
            if not retain_missing:
                self.prev_corners = None
                self.missing_frames = 0
                return None
            self.missing_frames += 1
            if self.missing_frames > 5:
                self.prev_corners = None
                return None
            # Return previous corners as a list to prevent frame drop flicker
            return self.prev_corners.tolist() if self.prev_corners is not None else None

        # CHECK 2: Hands found! Reset counter.
        self.missing_frames = 0

        hand_1 = results.hand_landmarks[0]
        hand_2 = results.hand_landmarks[1]

        pts_1 = [
            np.array([hand_1[8].x * w, hand_1[8].y * h]),
            np.array([hand_1[4].x * w, hand_1[4].y * h])
        ]
        pts_2 = [
            np.array([hand_2[8].x * w, hand_2[8].y * h]),
            np.array([hand_2[4].x * w, hand_2[4].y * h])
        ]

        if np.mean([p[0] for p in pts_1]) < np.mean([p[0] for p in pts_2]):
            left_hand_pts = pts_1
            right_hand_pts = pts_2
        else:
            left_hand_pts = pts_2
            right_hand_pts = pts_1

        left_hand_pts = sorted(left_hand_pts, key=lambda p: p[1])
        tl = left_hand_pts[0]
        bl = left_hand_pts[1]

        right_hand_pts = sorted(right_hand_pts, key=lambda p: p[1])
        tr = right_hand_pts[0]
        br = right_hand_pts[1]

        current_corners = np.array([tl, bl, br, tr], dtype=np.float32)

        # Apply Exponential Moving Average (EMA) Smoothing properly
        if self.prev_corners is not None:
            current_corners = self.prev_corners + self.smoothing_factor * (current_corners - self.prev_corners)
        
        # Save state for the next frame
        self.prev_corners = current_corners

        # Return as a Python list so compositor and main loop read it cleanly
        return current_corners.tolist()