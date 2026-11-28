import cv2
import numpy as np
from perception import HandTracker 
from anime_engine import AnimeEngine
from compositor import Compositor

def main():
    # 1. Initialize the Webcam
    cap = cv2.VideoCapture(0)
    
    if not cap.isOpened():
        print("Error: Could not open webcam.")
        return

    # Initialize our Tracker, Engine, and Compositor
    tracker = HandTracker()
    anime = AnimeEngine()
    compositor = Compositor()

    # 2. Define our State Machine
    # States: "IDLE", "PORTAL", "FULLSCREEN"
    current_state = "PORTAL" # Defaulting to PORTAL so you can test the tracking right away
    
    print("🚀 Spatial Lens Initialized!")
    print("Controls:")
    print("  Press 'p' - Toggle Portal Mode (Gestures)")
    print("  Press 'f' - Toggle Fullscreen Anime Mode")
    print("  Press 'i' - Return to Idle (Normal Webcam)")
    print("  Press 'q' - Quit Application")

    # 3. The Real-Time Frame Loop
    while True:
        success, frame = cap.read()
        if not success:
            print("Failed to grab frame.")
            break
            
        # Flip frame horizontally for a natural mirror view
        frame = cv2.flip(frame, 1)

        # Process hand tracking coordinates for the portal
        corners = tracker.get_portal_corners(frame)

        # ---------------------------------------------------------
        # STATE LOGIC
        # ---------------------------------------------------------
        if current_state == "IDLE":
            display_frame = frame.copy()
            cv2.putText(display_frame, "IDLE (Press 'p' for Portal, 'f' for Fullscreen)", (30, 50),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
            
        elif current_state == "PORTAL":
            # 1. Generate the clean anime version of the frame
            anime_feed = anime.process_frame(frame)
            
            # 2. Composite it strictly inside the tracked hand coordinates
            display_frame = compositor.apply_portal(frame, anime_feed, corners)
            
            # 3. Fallback message if hands aren't detected yet
            if corners is None:
                cv2.putText(display_frame, "Show both hands making 'L' shapes", (50, 90), 
                            cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2)

            cv2.putText(display_frame, "AR PORTAL ACTIVE", (50, 50), 
                        cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 255), 2)
            
        elif current_state == "FULLSCREEN":
            # 1. Apply the anime filter across the whole screen
            display_frame = anime.process_frame(frame)
            
            # 2. Draw the text directly onto the new anime display_frame
            cv2.putText(display_frame, "FULLSCREEN ANIME ACTIVE", (50, 50), 
                        cv2.FONT_HERSHEY_SIMPLEX, 1, (255, 0, 255), 2)
            
        # ---------------------------------------------------------

        # Display the resulting frame
        cv2.imshow('Spatial Lens', display_frame)

        # 4. Asynchronous Keystroke Listener
        key = cv2.waitKey(1) & 0xFF
        
        # DEBUG: Print every key press to the terminal
        if key != 255: # 255 is the code for 'no key pressed'
            print(f"Key pressed code: {key}")

        # State switching logic
        if key == ord('p'):
            current_state = "PORTAL"
            print("Switched to: PORTAL MODE")
        elif key == ord('f'):
            current_state = "FULLSCREEN"
            print("Switched to: FULLSCREEN MODE")
        elif key == ord('i'):
            current_state = "IDLE"
            print("Switched to: IDLE")
        elif key == ord('q'):
            print("Shutting down...")
            break

    # Cleanup
    cap.release()
    cv2.destroyAllWindows()
    tracker.close()

if __name__ == "__main__":
    main()