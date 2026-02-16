#!/usr/bin/env python3
"""
Video Annotation Burn-in using OpenCV
- Supports arrows, circles, freehand
- AUTO-DETECTS normalized (0–1) vs absolute-pixel coordinates (backward compatible).
- Stroke widths and radii scale to video resolution.
"""

import cv2
import numpy as np
import json
import sys
import math

def hex_to_bgr(hex_color):
    hex_color = hex_color.lstrip('#')
    r = int(hex_color[0:2], 16)
    g = int(hex_color[2:4], 16)
    b = int(hex_color[4:6], 16)
    return (b, g, r)

def is_normalized(val):
    try:
        f = float(val)
        return 0.0 <= f <= 1.000001
    except Exception:
        return False

def to_px_x(x, width):
    return int(round(float(x) * width)) if is_normalized(x) else int(round(float(x)))

def to_px_y(y, height):
    return int(round(float(y) * height)) if is_normalized(y) else int(round(float(y)))

def scale_stroke(w, video_width):
    try:
        val = float(w)
    except Exception:
        return 3
    return max(1, int(round(val * video_width))) if is_normalized(val) else max(1, int(round(val)))

def scale_radius(r, video_width):
    try:
        val = float(r)
    except Exception:
        return 10
    return max(1, int(round(val * video_width))) if is_normalized(val) else max(1, int(round(val)))

def draw_arrow(frame, x1, y1, x2, y2, color_bgr, thickness):
    cv2.line(frame, (x1, y1), (x2, y2), color_bgr, thickness, cv2.LINE_AA)
    angle = math.atan2((y2 - y1), (x2 - x1))
    arrow_len = max(15, thickness * 3)
    half_angle = math.pi / 6
    p1 = (int(x2 - arrow_len * math.cos(angle - half_angle)),
          int(y2 - arrow_len * math.sin(angle - half_angle)))
    p2 = (int(x2 - arrow_len * math.cos(angle + half_angle)),
          int(y2 - arrow_len * math.sin(angle + half_angle)))
    pts = np.array([[x2, y2], [p1[0], p1[1]], [p2[0], p2[1]]], np.int32)
    cv2.fillPoly(frame, [pts], color_bgr, cv2.LINE_AA)

def draw_circle(frame, x, y, radius, color_bgr, thickness):
    cv2.circle(frame, (x, y), radius, color_bgr, thickness, cv2.LINE_AA)

def draw_freehand(frame, path_pts, color_bgr, thickness):
    if len(path_pts) < 2:
        return
    pts = np.array([[int(p[0]), int(p[1])] for p in path_pts], np.int32)
    cv2.polylines(frame, [pts], False, color_bgr, thickness, cv2.LINE_AA)

def process_video(input_path, output_path, annotations, clip_start, clip_end):
    cap = cv2.VideoCapture(input_path)
    if not cap.isOpened():
        print("[PYTHON] ERROR: Could not open video file", file=sys.stderr)
        return False

    width  = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps    = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(output_path, fourcc, fps, (width, height))
    if not out.isOpened():
        print("[PYTHON] ERROR: Could not create output video", file=sys.stderr)
        cap.release()
        return False

    frame_idx = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        current_time = frame_idx / fps

        for item in annotations:
            item_start = item.get('at', 0) - clip_start
            duration = item.get('duration', 3)
            item_end = item_start + duration

            if item_start <= current_time <= item_end:
                props = item.get('props', {})
                color_bgr = hex_to_bgr(props.get('stroke', '#ff0000'))
                thickness = scale_stroke(props.get('width', 0.002), width)

                t = item.get('type')
                if t == 'arrow':
                    pts = props.get('points', [])
                    if len(pts) == 4:
                        x1 = to_px_x(pts[0], width)
                        y1 = to_px_y(pts[1], height)
                        x2 = to_px_x(pts[2], width)
                        y2 = to_px_y(pts[3], height)
                        draw_arrow(frame, x1, y1, x2, y2, color_bgr, thickness)

                elif t == 'circle':
                    x = to_px_x(props.get('x', 0), width)
                    y = to_px_y(props.get('y', 0), height)
                    r = scale_radius(props.get('r', 0.05), width)
                    draw_circle(frame, x, y, r, color_bgr, thickness)

                elif t == 'freehand':
                    raw_path = props.get('path', [])
                    if len(raw_path) > 1:
                        path_px = [[to_px_x(p[0], width), to_px_y(p[1], height)] for p in raw_path]
                        draw_freehand(frame, path_px, color_bgr, thickness)

        out.write(frame)
        frame_idx += 1

        if frame_idx % 30 == 0:
            progress = (frame_idx / max(1, total_frames)) * 100
            print(f"[PYTHON] Progress: {progress:.1f}%", file=sys.stderr)

    cap.release()
    out.release()
    print(f"[PYTHON] Successfully processed {frame_idx} frames", file=sys.stderr)
    return True

def main():
    if len(sys.argv) != 6:
        print("Usage: burnin-opencv.py <input_video> <output_video> <annotations_json> <clip_start> <clip_end>", file=sys.stderr)
        sys.exit(1)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    annotations_json = sys.argv[3]
    clip_start = float(sys.argv[4])
    clip_end = float(sys.argv[5])

    print("[PYTHON] Starting burn-in process", file=sys.stderr)

    try:
        annotations = json.loads(annotations_json)
        print(f"[PYTHON] Loaded {len(annotations)} annotations", file=sys.stderr)
    except json.JSONDecodeError as e:
        print(f"[PYTHON] ERROR: Invalid JSON: {e}", file=sys.stderr)
        sys.exit(1)

    ok = process_video(input_path, output_path, annotations, clip_start, clip_end)
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
