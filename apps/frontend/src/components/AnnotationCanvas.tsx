import { useRef, useState, useEffect } from 'react';
import { Stage, Layer, Arrow, Circle, Line } from 'react-konva';
import type Konva from 'konva';
import { useVideoStore } from '../store/useVideoStore';
import { VideoPlayerRef } from './VideoPlayer';
import { AnnotationItem } from '../lib/api';

interface AnnotationCanvasProps {
  width: number;
  height: number;
  playerRef: React.RefObject<VideoPlayerRef>;
  videoTransform?: { zoom: number; x: number; y: number };
}

// Konva event types
type KonvaMouseEvent = Konva.KonvaEventObject<MouseEvent>;

export function AnnotationCanvas({ width, height, playerRef, videoTransform }: AnnotationCanvasProps) {
  const {
    currentAnnotation,
    currentTime,
    selectedTool,
    strokeColor,
    strokeWidth,
    annotationDuration,
    addAnnotationItem,
  } = useVideoStore();

  const [videoNaturalDimensions, setVideoNaturalDimensions] =
    useState<{ width: number; height: number } | null>(null);

  const stageRef = useRef<Konva.Stage>(null);

  // Detect natural video dimensions
  useEffect(() => {
    const videoElement = document.querySelector('video');
    if (videoElement && videoElement.videoWidth > 0 && videoElement.videoHeight > 0) {
      setVideoNaturalDimensions({
        width: videoElement.videoWidth,
        height: videoElement.videoHeight,
      });
    }
  }, [playerRef, width, height]);

  // ---------- Helpers ----------
  const isNorm = (v: number) => v >= 0 && v <= 1.000001;

  const canvasToNorm = (cx: number, cy: number) => ({ x: cx / width, y: cy / height });
  const normToCanvas = (nx: number, ny: number) => ({ x: nx * width, y: ny * height });

  const videoToCanvas = (vx: number, vy: number) => {
    if (!videoNaturalDimensions) return { x: vx, y: vy };
    const sx = width / videoNaturalDimensions.width;
    const sy = height / videoNaturalDimensions.height;
    return { x: vx * sx, y: vy * sy };
  };

  const pixelStrokeToCanvas = (px: number) => {
    if (!videoNaturalDimensions) return px;
    const sx = width / videoNaturalDimensions.width;
    return px * sx;
  };
  const normStrokeToCanvas = (nw: number) => nw * width;

  // Keep stage in sync with size
  useEffect(() => {
    if (stageRef.current && width > 0 && height > 0) {
      stageRef.current.width(width);
      stageRef.current.height(height);
      stageRef.current.batchDraw();
    }
  }, [width, height, selectedTool]);

  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [currentPath, setCurrentPath] = useState<number[][]>([]);
  const [currentPoint, setCurrentPoint] = useState<{ x: number; y: number } | null>(null);

  const handleMouseDown = (e: KonvaMouseEvent) => {
    if (!selectedTool) return;
    const stage = e.target.getStage();
    const point = stage?.getPointerPosition();
    if (!point) return;

    setIsDrawing(true);
    setDrawStart(point);
    if (selectedTool === 'freehand') setCurrentPath([[point.x, point.y]]);
  };

  const handleMouseMove = (e: KonvaMouseEvent) => {
    if (!isDrawing || !selectedTool) return;
    const stage = e.target.getStage();
    const point = stage?.getPointerPosition();
    if (!point) return;

    setCurrentPoint(point);
    if (selectedTool === 'freehand' && drawStart) {
      setCurrentPath((prev) => [...prev, [point.x, point.y]]);
    }
  };

  const handleMouseUp = (e: KonvaMouseEvent) => {
    if (!isDrawing || !selectedTool || !drawStart) {
      setIsDrawing(false);
      return;
    }
    const stage = e.target.getStage();
    const point = stage?.getPointerPosition();
    if (!point) {
      setIsDrawing(false);
      return;
    }

    // Inverse transform (translate then scale) to remove visual pan/zoom
    const zoom = videoTransform?.zoom ?? 1;
    const offX = videoTransform?.x ?? 0;
    const offY = videoTransform?.y ?? 0;
    const invX = (val: number) => (val - offX) / zoom;
    const invY = (val: number) => (val - offY) / zoom;

    const zStart = { x: invX(drawStart.x), y: invY(drawStart.y) };
    const zEnd   = { x: invX(point.x),     y: invY(point.y) };

    // Normalize to canvas
    const nStart = canvasToNorm(zStart.x, zStart.y);
    const nEnd   = canvasToNorm(zEnd.x,   zEnd.y);

    const normStroke = strokeWidth / width;

    let item: AnnotationItem | null = null;

    if (selectedTool === 'arrow') {
      item = {
        type: 'arrow',
        at: currentTime,
        props: {
          points: [nStart.x, nStart.y, nEnd.x, nEnd.y],
          stroke: strokeColor,
          width: normStroke,
        },
      };
    } else if (selectedTool === 'circle') {
      const canvasRadius = Math.sqrt(Math.pow(zEnd.x - zStart.x, 2) + Math.pow(zEnd.y - zStart.y, 2));
      const normRadius = canvasRadius / width;
      item = {
        type: 'circle',
        at: currentTime,
        props: {
          x: nStart.x,
          y: nStart.y,
          r: normRadius,
          stroke: strokeColor,
          width: normStroke,
        },
      };
    } else if (selectedTool === 'freehand') {
      const normPath = currentPath.map(([cx, cy]) => {
        const zx = invX(cx);
        const zy = invY(cy);
        const n = canvasToNorm(zx, zy);
        return [n.x, n.y];
      });
      item = {
        type: 'freehand',
        at: currentTime,
        props: {
          path: normPath,
          stroke: strokeColor,
          width: normStroke,
        },
      };
    }

    if (item) addAnnotationItem(item);

    setIsDrawing(false);
    setDrawStart(null);
    setCurrentPath([]);
    setCurrentPoint(null);
  };

  const visibleItems =
    currentAnnotation?.items.filter(
      (item) => currentTime >= item.at && currentTime <= item.at + annotationDuration
    ) || [];

  const renderArrow = (item: AnnotationItem, idx: number) => {
    const [x1, y1, x2, y2] = item.props.points ?? [];
    let p1, p2, strokeW: number;

    if (isNorm(x1) && isNorm(y1) && isNorm(x2) && isNorm(y2)) {
      p1 = normToCanvas(x1, y1);
      p2 = normToCanvas(x2, y2);
      strokeW = normStrokeToCanvas(item.props.width ?? 0.002);
    } else {
      p1 = videoToCanvas(x1, y1);
      p2 = videoToCanvas(x2, y2);
      strokeW = pixelStrokeToCanvas(item.props.width ?? 3);
    }

    return (
      <Arrow
        key={idx}
        points={[p1.x, p1.y, p2.x, p2.y]}
        stroke={item.props.stroke}
        strokeWidth={strokeW}
        fill={item.props.stroke}
        pointerLength={10}
        pointerWidth={10}
      />
    );
  };

  const renderCircle = (item: AnnotationItem, idx: number) => {
    let center, radius, strokeW: number;

    if (isNorm(item.props.x) && isNorm(item.props.y)) {
      center = normToCanvas(item.props.x, item.props.y);
      radius = (item.props.r ?? 0.05) * width;
      strokeW = normStrokeToCanvas(item.props.width ?? 0.002);
    } else {
      center = videoToCanvas(item.props.x, item.props.y);
      if (!videoNaturalDimensions) return null;
      const sx = width / videoNaturalDimensions.width;
      radius = (item.props.r ?? 20) * sx;
      strokeW = pixelStrokeToCanvas(item.props.width ?? 3);
    }

    return (
      <Circle
        key={idx}
        x={center.x}
        y={center.y}
        radius={radius}
        stroke={item.props.stroke}
        strokeWidth={strokeW}
      />
    );
  };

  const renderFreehand = (item: AnnotationItem, idx: number) => {
    const path = item.props.path || [];
    if (path.length < 2) return null;

    let canvasPath: number[][];
    let strokeW: number;

    if (isNorm(path[0][0]) && isNorm(path[0][1])) {
      canvasPath = path.map(([nx, ny]: number[]) => {
        const c = normToCanvas(nx, ny);
        return [c.x, c.y];
      });
      strokeW = normStrokeToCanvas(item.props.width ?? 0.002);
    } else {
      canvasPath = path.map(([vx, vy]: number[]) => {
        const c = videoToCanvas(vx, vy);
        return [c.x, c.y];
      });
      strokeW = pixelStrokeToCanvas(item.props.width ?? 3);
    }

    return (
      <Line
        key={idx}
        points={canvasPath.flat()}
        stroke={item.props.stroke}
        strokeWidth={strokeW}
        tension={0.5}
        lineCap="round"
        lineJoin="round"
      />
    );
  };

  return (
    <div
      className="absolute top-0 left-0 w-full h-full"
      style={{
        zIndex: 20,
        // Only capture pointer events when a tool is selected
        pointerEvents: selectedTool ? 'auto' : 'none',
        // Match video transform EXACTLY: translate first, then scale
        transform:
          videoTransform
            ? `translate(${videoTransform.x}px, ${videoTransform.y}px) scale(${videoTransform.zoom})`
            : undefined,
        transformOrigin: 'top left',
      }}
    >
      <Stage
        ref={stageRef}
        width={width}
        height={height}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        listening={selectedTool !== null}
      >
        <Layer>
          {visibleItems.map((item, idx) => {
            if (item.type === 'arrow') return renderArrow(item, idx);
            if (item.type === 'circle') return renderCircle(item, idx);
            if (item.type === 'freehand') return renderFreehand(item, idx);
            return null;
          })}

          {/* Live preview */}
          {isDrawing && drawStart && currentPoint && selectedTool === 'arrow' && (
            <Arrow
              points={[drawStart.x, drawStart.y, currentPoint.x, currentPoint.y]}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              fill={strokeColor}
              pointerLength={10}
              pointerWidth={10}
            />
          )}

          {isDrawing && drawStart && currentPoint && selectedTool === 'circle' && (
            <Circle
              x={drawStart.x}
              y={drawStart.y}
              radius={Math.sqrt(
                Math.pow(currentPoint.x - drawStart.x, 2) + Math.pow(currentPoint.y - drawStart.y, 2)
              )}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
            />
          )}

          {isDrawing && selectedTool === 'freehand' && currentPath.length > 0 && (
            <Line
              points={currentPath.flat()}
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              tension={0.5}
              lineCap="round"
              lineJoin="round"
            />
          )}
        </Layer>
      </Stage>
    </div>
  );
}
