import React, { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { useVideoStore } from '../store/useVideoStore';

export interface VideoPlayerRef {
  getDuration: () => number;
  getCurrentTime: () => number;
  seekTo: (seconds: number) => void;
  play: () => void;
  pause: () => void;
}

interface VideoPlayerProps {
  src: string;
  onLoadedMetadata?: () => void;
  onZoomChange?: (t: { zoom: number; x: number; y: number }) => void;
}

/**
 * VideoPlayer
 * - Emits onZoomChange({ zoom, x, y }) as user zooms (Ctrl/Cmd + wheel) or pans (right/middle drag).
 * - Keeps the video fully interactive; drawing suppression is handled by a click-shield in the parent.
 */
export const VideoPlayer = forwardRef<VideoPlayerRef, VideoPlayerProps>(function VideoPlayer(
  { src, onLoadedMetadata, onZoomChange },
  ref
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { setIsPlaying, setCurrentTime, playbackRate } = useVideoStore();

  const [transform, setTransform] = useState({ zoom: 1, x: 0, y: 0 });

  useImperativeHandle(ref, () => ({
    getDuration: () => (videoRef.current ? videoRef.current.duration || 0 : 0),
    getCurrentTime: () => (videoRef.current ? videoRef.current.currentTime || 0 : 0),
    seekTo: (seconds: number) => {
      if (videoRef.current) videoRef.current.currentTime = Math.max(0, seconds);
    },
    play: () => videoRef.current?.play(),
    pause: () => videoRef.current?.pause(),
  }));

  useEffect(() => {
    onZoomChange?.(transform);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transform]);

  // Sync video playback rate with store
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Sync play/pause events with store
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleTimeUpdate = () => setCurrentTime(video.currentTime);

    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('timeupdate', handleTimeUpdate);

    return () => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [setIsPlaying, setCurrentTime]);

  // Zoom with Ctrl/Cmd + wheel
  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    if (!containerRef.current) return;
    if (!(e.ctrlKey || e.metaKey)) return; // only zoom when modifier held
    e.preventDefault();

    const rect = containerRef.current.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;

    const prev = transform.zoom;
    let next = prev * (e.deltaY < 0 ? 1.1 : 0.9);
    next = Math.max(1, Math.min(8, next));

    // Keep cursor point stationary in view during zoom
    const scale = next / prev;
    const nx = cx - scale * (cx - transform.x);
    const ny = cy - scale * (cy - transform.y);

    setTransform({ zoom: next, x: nx, y: ny });
  };

  // Pan with right/middle mouse button
  const dragging = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  const onMouseDown: React.MouseEventHandler<HTMLDivElement> = (e) => {
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      dragging.current = true;
      last.current = { x: e.clientX, y: e.clientY };
    }
  };
  const onMouseMove: React.MouseEventHandler<HTMLDivElement> = (e) => {
    if (!dragging.current || !last.current) return;
    const dx = e.clientX - last.current.x;
    const dy = e.clientY - last.current.y;
    last.current = { x: e.clientX, y: e.clientY };
    setTransform((t) => ({ ...t, x: t.x + dx, y: t.y + dy }));
  };
  const onMouseUpLeave: React.MouseEventHandler<HTMLDivElement> = () => {
    dragging.current = false;
    last.current = null;
  };

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 select-none"
      onWheel={handleWheel}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUpLeave}
      onMouseLeave={onMouseUpLeave}
      onContextMenu={(e) => e.preventDefault()}
      style={{ overflow: 'hidden' }}
    >
      <div
        // IMPORTANT: translate first, then scale (stable & matches canvas)
        style={{
          width: '100%',
          height: '100%',
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.zoom})`,
          transformOrigin: 'top left',
        }}
      >
        <video
          ref={videoRef}
          src={src}
          className="w-full h-full object-contain bg-black"
          onLoadedMetadata={onLoadedMetadata}
          playsInline
        />
      </div>
    </div>
  );
});
