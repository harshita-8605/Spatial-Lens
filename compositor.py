import cv2
import numpy as np

class Compositor:
    def __init__(self):
        pass

    def apply_portal(self, original_frame, anime_frame, corners):
        """Blends the anime frame into the original frame strictly inside the tracked hand polygon."""
        if corners is None or len(corners) != 4:
            return original_frame

        h, w = original_frame.shape[:2]

        # 1. Create a blank black mask the size of your video frame
        mask = np.zeros((h, w), dtype=np.uint8)

        # 2. Convert the hand coordinates into an integer numpy array for OpenCV
        pts = np.array(corners, dtype=np.int32)

        # 3. Draw a filled white polygon on the mask where your hands are framing the portal
        cv2.fillPoly(mask, [pts], 255)

        # 4. Smooth out the edges of the mask so the portal has a glowing, soft border
        mask = cv2.GaussianBlur(mask, (15, 15), 0)

        # 5. Normalize the mask to float values between 0.0 and 1.0 for smooth alpha blending
        mask_float = mask.astype(float) / 255.0
        mask_3ch = cv2.merge([mask_float, mask_float, mask_float])

        # 6. Mathematically blend the original frame and the anime frame using the mask
        foreground = cv2.multiply(anime_frame.astype(float), mask_3ch)
        background = cv2.multiply(original_frame.astype(float), 1.0 - mask_3ch)
        
        output_frame = cv2.add(foreground, background).astype(np.uint8)

        # 7. Draw a clean neon glowing border around your polygon shape to sell the AR effect
        cv2.polylines(output_frame, [pts], isClosed=True, color=(255, 0, 255), thickness=3)

        return output_frame