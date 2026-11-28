import asyncio
import json
import unittest

import cv2
import numpy as np
from fastapi import HTTPException
from starlette.requests import Request

from api import process as index


def make_jpeg(width=64, height=48):
    frame = np.full((height, width, 3), 120, dtype=np.uint8)
    encoded, buffer = cv2.imencode(".jpg", frame)
    if not encoded:
        raise AssertionError("Could not encode test frame")
    return buffer.tobytes()


def make_request(body=b"", **headers):
    request_headers = [
        (key.lower().encode(), value.encode())
        for key, value in headers.items()
    ]
    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/process",
        "raw_path": b"/api/process",
        "query_string": b"",
        "headers": request_headers,
        "client": ("test", 1234),
        "server": ("test", 80),
    }

    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    return Request(scope, receive)


class ProcessFrameTests(unittest.TestCase):
    def test_idle_returns_a_jpeg(self):
        response = asyncio.run(
            index.process_frame(
                make_request(make_jpeg(), **{"content-type": "image/jpeg", "x-mode": "idle"})
            )
        )

        self.assertEqual(response.media_type, "image/jpeg")
        decoded = cv2.imdecode(
            np.frombuffer(response.body, dtype=np.uint8), cv2.IMREAD_COLOR
        )
        self.assertEqual(decoded.shape, (48, 64, 3))

    def test_rejects_non_jpeg_content_type(self):
        with self.assertRaises(HTTPException) as raised:
            asyncio.run(
                index.process_frame(
                    make_request(make_jpeg(), **{"content-type": "application/octet-stream"})
                )
            )

        self.assertEqual(raised.exception.status_code, 415)

    def test_rejects_oversized_frames_before_reading_body(self):
        with self.assertRaises(HTTPException) as raised:
            asyncio.run(
                index.process_frame(
                    make_request(
                        b"",
                        **{
                            "content-type": "image/jpeg",
                            "content-length": str(index.MAX_BODY_BYTES + 1),
                        },
                    )
                )
            )

        self.assertEqual(raised.exception.status_code, 413)

    def test_rejects_invalid_tracking_state(self):
        with self.assertRaises(HTTPException) as raised:
            asyncio.run(
                index.process_frame(
                    make_request(
                        make_jpeg(),
                        **{
                            "content-type": "image/jpeg",
                            "x-mode": "portal",
                            "x-portal-corners": json.dumps([[9999, 0]] * 4),
                        },
                    )
                )
            )

        self.assertEqual(raised.exception.status_code, 400)

    def test_portal_runs_python_opencv_with_browser_corners(self):
        corners = [[4, 4], [4, 40], [60, 40], [60, 4]]
        response = asyncio.run(
            index.process_frame(
                make_request(
                    make_jpeg(),
                    **{
                        "content-type": "image/jpeg",
                        "x-mode": "portal",
                        "x-portal-corners": json.dumps(corners),
                    },
                )
            )
        )

        self.assertEqual(response.media_type, "image/jpeg")
        self.assertIsNotNone(
            cv2.imdecode(
                np.frombuffer(response.body, dtype=np.uint8), cv2.IMREAD_COLOR
            )
        )

    def test_portal_accepts_no_detected_hands(self):
        response = asyncio.run(
            index.process_frame(
                make_request(
                    make_jpeg(),
                    **{
                        "content-type": "image/jpeg",
                        "x-mode": "portal",
                        "x-portal-corners": "null",
                    },
                )
            )
        )

        self.assertEqual(response.media_type, "image/jpeg")


if __name__ == "__main__":
    unittest.main()
