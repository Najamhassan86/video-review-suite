import { useVideoStore } from '../store/useVideoStore';
import { api } from '../lib/api';

interface Props {
  videoId: string;
  onSaved?: () => void;
}

/**
 * AnnotationToolbar
 * - Select tools, color, width.
 * - Saves currentAnnotation to backend (keeps normalized coordinates).
 */
export function AnnotationToolbar({ videoId, onSaved }: Props) {
  const {
    currentAnnotation,
    resetAnnotation,
    selectedTool,
    setSelectedTool,
    strokeColor,
    setStrokeColor,
    strokeWidth,
    setStrokeWidth,
    annotationDuration,
  } = useVideoStore();

  const save = async () => {
    try {
      await api.saveVideoAnnotation(videoId, {
        name: currentAnnotation?.name || 'Annotation',
        annotationDuration,
        items: currentAnnotation?.items || [],
        comments: currentAnnotation?.comments || [],
      });
      onSaved?.();
    } catch (e: any) {
      console.error('Failed to save annotation', e);
      alert('Failed to save annotation');
    }
  };

  return (
    <div className="w-full bg-gray-900 border-t border-gray-800 px-4 py-3 flex items-center gap-3">
      <div className="flex items-center gap-2">
        <button
          className={`px-3 py-1 rounded ${selectedTool === 'arrow' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-200'}`}
          onClick={() => setSelectedTool(selectedTool === 'arrow' ? null : 'arrow')}
        >
          ➤ Arrow
        </button>
        <button
          className={`px-3 py-1 rounded ${selectedTool === 'circle' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-200'}`}
          onClick={() => setSelectedTool(selectedTool === 'circle' ? null : 'circle')}
        >
          ⭕ Circle
        </button>
        <button
          className={`px-3 py-1 rounded ${selectedTool === 'freehand' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-200'}`}
          onClick={() => setSelectedTool(selectedTool === 'freehand' ? null : 'freehand')}
        >
          ✏️ Freehand
        </button>
      </div>

      <div className="flex items-center gap-2">
        <label className="text-gray-300 text-sm">Color</label>
        <input
          type="color"
          value={strokeColor}
          onChange={(e) => setStrokeColor(e.target.value)}
          className="w-10 h-8 p-0 border-0 bg-transparent"
        />
      </div>

      <div className="flex items-center gap-2">
        <label className="text-gray-300 text-sm">Width</label>
        <input
          type="range"
          min={1}
          max={12}
          step={1}
          value={strokeWidth}
          onChange={(e) => setStrokeWidth(Number(e.target.value))}
        />
        <span className="text-gray-400 text-sm w-6 text-right">{strokeWidth}</span>
      </div>

      <div className="flex-1" />

      <button className="px-4 py-1.5 rounded bg-green-600 hover:bg-green-700 text-white" onClick={save}>
        Save
      </button>

      <button className="px-4 py-1.5 rounded bg-gray-700 hover:bg-gray-600 text-white" onClick={() => resetAnnotation()}>
        Clear
      </button>
    </div>
  );
}
