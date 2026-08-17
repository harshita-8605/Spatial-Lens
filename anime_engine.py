import cv2
import numpy as np

class AnimeEngine:
    def __init__(self):
        print("🎨 Loaded Clean Stylized Engine (No AI Distortion)")

    def process_frame(self, frame):
        # 1. Edge-preserving smoothing softens skin and background like a painting
        smooth = cv2.edgePreservingFilter(frame, flags=1, sigma_s=60, sigma_r=0.4)
        
        # 2. Extract clean comic book outlines
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        gray = cv2.medianBlur(gray, 7)
        edges = cv2.adaptiveThreshold(
            gray, 255, 
            cv2.ADAPTIVE_THRESH_MEAN_C, 
            cv2.THRESH_BINARY, 
            blockSize=9, 
            C=7
        )
        edges_colored = cv2.cvtColor(edges, cv2.COLOR_GRAY2BGR)
        
        # 3. Combine smooth painting colors with crisp ink lines
        anime = cv2.bitwise_and(smooth, edges_colored)
        
        # 4. Boost saturation so it pops
        hsv = cv2.cvtColor(anime, cv2.COLOR_BGR2HSV)
        h, s, v = cv2.split(hsv)
        s = cv2.add(s, 35)
        anime = cv2.cvtColor(cv2.merge((h, s, v)), cv2.COLOR_HSV2BGR)
        
        return anime