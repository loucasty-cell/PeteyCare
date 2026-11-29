import React, { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  ImagePlus,
  SquareDashedMousePointer,
  Trash2,
  X,
} from 'lucide-react';
import {
  AnnotationTask,
  BBOX_LABELS,
  BBoxLabel,
  BoundingBoxAnnotation,
} from '../types/annotation';
import { PlantCanvas } from './PlantCanvas';
import { UNKNOWN_SPECIES_ID } from '../engine/careEngine';

interface AnnotationCanvasProps {
  task: AnnotationTask;
  drawMode: boolean;
  activeBoxLabel: BBoxLabel;
  onActiveBoxLabelChange: (label: BBoxLabel) => void;
  onToggleDrawMode: () => void;
  onAddBox: (box: Omit<BoundingBoxAnnotation, 'id'>) => void;
  onDeleteBox: (boxId: string) => void;
  onAttachImage: (dataUrl: string | undefined, fileName?: string) => void;
}

interface DraftRect {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

/**
 * Downscales large uploaded plant photos safely on a temporary canvas (max 1024px)
 * so big vision-model fine-tuning datasets remain fast and under IndexedDB memory limits.
 */
export function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Only image files are supported.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      const img = new Image();
      img.onload = () => {
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const AnnotationCanvas: React.FC<AnnotationCanvasProps> = ({
  task,
  drawMode,
  activeBoxLabel,
  onActiveBoxLabelChange,
  onToggleDrawMode,
  onAddBox,
  onDeleteBox,
  onAttachImage,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<DraftRect | null>(null);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);

  // Clear stale selection & drag preview whenever switching to a different task
  useEffect(() => {
    setSelectedBoxId(null);
    setDraft(null);
  }, [task.id]);

  // Allow Delete / Backspace to remove the selected ROI bounding box cleanly
  useEffect(() => {
    if (!selectedBoxId) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDeleteBox(selectedBoxId);
        setSelectedBoxId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedBoxId, onDeleteBox]);

  const previewSpeciesId =
    task.groundTruthSpeciesId ??
    task.preAnnotation?.speciesId ??
    UNKNOWN_SPECIES_ID;

  const getRelativePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDraft({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
    setSelectedBoxId(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draft) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDraft((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
  };

  const handlePointerUp = () => {
    if (!draft) return;
    const x = Math.min(draft.startX, draft.curX);
    const y = Math.min(draft.startY, draft.curY);
    const width = Math.abs(draft.curX - draft.startX);
    const height = Math.abs(draft.curY - draft.startY);
    setDraft(null);

    // Ignore accidental micro-clicks under 2.5% width/height
    if (width >= 0.025 && height >= 0.025) {
      onAddBox({
        label: activeBoxLabel,
        x: +x.toFixed(4),
        y: +y.toFixed(4),
        width: +width.toFixed(4),
        height: +height.toFixed(4),
        source: 'human',
      });
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      onAttachImage(dataUrl, file.name);
    } catch {
      // Ignore non-image file
    }
    e.target.value = '';
  };

  const draftStyle = draft
    ? {
        left: `${Math.min(draft.startX, draft.curX) * 100}%`,
        top: `${Math.min(draft.startY, draft.curY) * 100}%`,
        width: `${Math.abs(draft.curX - draft.startX) * 100}%`,
        height: `${Math.abs(draft.curY - draft.startY) * 100}%`,
      }
    : null;

  const activeStyleMeta =
    BBOX_LABELS.find((b) => b.label === activeBoxLabel) ?? BBOX_LABELS[0];

  const isSafeImageUrl =
    typeof task.imageDataUrl === 'string' && task.imageDataUrl.startsWith('data:image/');

  return (
    <div className="space-y-3">
      {/* Annotation Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#DBDCD3]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleDrawMode}
            aria-pressed={drawMode}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              drawMode ? 'mac-button-primary' : 'mac-button-secondary'
            }`}
          >
            <SquareDashedMousePointer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{drawMode ? 'Drawing ROI (B)' : 'Draw ROI (B)'}</span>
          </button>

          <select
            aria-label="Bounding box category"
            value={activeBoxLabel}
            onChange={(e) => onActiveBoxLabelChange(e.target.value as BBoxLabel)}
            className="mac-input px-2.5 py-1.5 text-xs font-medium"
          >
            {BBOX_LABELS.map((b) => (
              <option key={b.label} value={b.label}>
                Box: {b.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#224434]" aria-hidden="true" />
            <span>{isSafeImageUrl ? 'Replace photo' : 'Attach photo'}</span>
          </button>

          {isSafeImageUrl && (
            <button
              type="button"
              onClick={() => onAttachImage(undefined, undefined)}
              aria-label="Detach photo"
              title="Detach uploaded photo"
              className="mac-button-secondary p-1.5 rounded-lg text-[#556258] hover:text-[#8A2B24] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="mac-button-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {showBoxes ? (
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{task.boxes.length}</span>
          </button>
        </div>
      </div>

      {/* Interactive Viewport */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className={`relative w-full overflow-hidden rounded-[12px] border border-[#DBDCD3] bg-[#E8EDE4] select-none touch-none ${
          drawMode ? 'cursor-crosshair' : 'cursor-default'
        }`}
        style={{ aspectRatio: '460 / 340' }}
      >
        {isSafeImageUrl ? (
          <img
            src={task.imageDataUrl}
            alt={`Specimen ${task.sampleId}`}
            referrerPolicy="no-referrer"
            draggable={false}
            className="w-full h-full object-contain bg-[#EAECE5] pointer-events-none"
          />
        ) : (
          <div className="w-full h-full pointer-events-none">
            <PlantCanvas
              speciesId={previewSpeciesId}
              level={
                task.diseaseLabel === 'root-rot-pythium' ||
                task.diseaseLabel === 'bacterial-blight' ||
                task.symptomTags.includes('Standing water') ||
                task.symptomTags.includes('Root rot cue')
                  ? 'Emergency'
                  : task.symptomTags.includes('Wilting') ||
                      task.symptomTags.includes('Pests')
                    ? 'Today'
                    : task.symptomTags.includes('Yellowing') ||
                        (task.diseaseLabel && task.diseaseLabel !== 'healthy')
                      ? 'Check'
                      : 'Routine'
              }
              ruleId={
                task.symptomTags.includes('Standing water')
                  ? 'standing'
                  : task.symptomTags.includes('Wilting')
                    ? 'drywilt'
                    : task.symptomTags.includes('Yellowing')
                      ? 'yellow'
                      : 'steady'
              }
              statusLabel={task.sampleId}
              animated={false}
              compact
            />
          </div>
        )}

        {/* Rendered Bounding Boxes */}
        {showBoxes &&
          task.boxes.map((box) => {
            const meta =
              BBOX_LABELS.find((b) => b.label === box.label) ?? BBOX_LABELS[0];
            const isSelected = box.id === selectedBoxId;
            return (
              <div
                key={box.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedBoxId(isSelected ? null : box.id);
                }}
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.width * 100}%`,
                  height: `${box.height * 100}%`,
                  borderColor: meta.stroke,
                  backgroundColor: meta.fill,
                }}
                className={`absolute border-2 rounded-[3px] transition-shadow ${
                  isSelected ? 'ring-2 ring-[#1B261E] ring-offset-1 z-20' : 'z-10'
                }`}
              >
                <span
                  style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                  className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-semibold rounded-[3px] whitespace-nowrap leading-none"
                >
                  {box.label}
                </span>
              </div>
            );
          })}

        {/* Active Drag Preview */}
        {draftStyle && (
          <div
            style={{
              ...draftStyle,
              borderColor: activeStyleMeta.stroke,
              backgroundColor: activeStyleMeta.fill,
            }}
            className="absolute border-2 border-dashed rounded-[3px] pointer-events-none z-30"
          />
        )}

        {/* Subtle Viewport Caption */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
          <span className="px-2 py-0.5 rounded bg-[#FCFBF8]/90 border border-[#DBDCD3] font-mono text-[11px] text-[#1B261E] truncate">
            {isSafeImageUrl ? task.imageFileName || 'Uploaded photo' : 'Botanical preview'} ·{' '}
            {task.sampleId}
          </span>
          {drawMode && (
            <span className="px-2 py-0.5 rounded bg-[#224434] text-white text-[11px] font-semibold shrink-0">
              Drag to draw {activeBoxLabel}
            </span>
          )}
        </div>
      </div>

      {/* Region List with Normalized Coordinates */}
      {task.boxes.length > 0 && (
        <div className="rounded-[10px] border border-[#DBDCD3] bg-[#F4F3EE] divide-y divide-[#DBDCD3]">
          {task.boxes.map((box) => (
            <div
              key={box.id}
              onClick={() => setSelectedBoxId(box.id)}
              className={`px-3 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer ${
                selectedBoxId === box.id ? 'bg-[#E3ECE0]' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-[#1B261E]">{box.label}</span>
                <span className="font-mono text-[11px] text-[#556258] tabular-nums truncate">
                  x:{box.x.toFixed(2)} y:{box.y.toFixed(2)} w:{box.width.toFixed(2)} h:
                  {box.height.toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteBox(box.id);
                  if (selectedBoxId === box.id) setSelectedBoxId(null);
                }}
                aria-label={`Delete ${box.label} box`}
                className="p-1 rounded hover:bg-[#F7DFDA] text-[#556258] hover:text-[#8A2B24] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
