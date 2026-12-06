import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnnotationTask } from '../types/annotation';
import { getSpeciesById } from '../engine/careEngine';
import { getDiseaseById } from '../engine/botanicalScience';

interface VirtualTaskListProps {
  tasks: AnnotationTask[];
  activeTaskId: string | null;
  selectedIds: Set<string>;
  onSelectActive: (id: string) => void;
  onToggleChecked: (id: string) => void;
  height?: number;
}

const ROW_HEIGHT = 86;
const OVERSCAN = 8;

/**
 * Zero-dependency windowed virtual list engineered for smooth 60fps scrolling
 * across thousands of Petey Plant annotation tasks with automatic keyboard-focus scrolling.
 */
export const VirtualTaskList: React.FC<VirtualTaskListProps> = ({
  tasks,
  activeTaskId,
  selectedIds,
  onSelectActive,
  onToggleChecked,
  height = 560,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const totalHeight = tasks.length * ROW_HEIGHT;

  // Clamp scroll offset whenever filters narrow the queue drastically
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, totalHeight - height);
    if (el.scrollTop > maxScroll) {
      el.scrollTop = maxScroll;
      setScrollTop(maxScroll);
    }
  }, [totalHeight, height]);

  // Keep active keyboard-focused row smoothly inside the visible viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !activeTaskId) return;
    const idx = tasks.findIndex((t) => t.id === activeTaskId);
    if (idx < 0) return;

    const rowTop = idx * ROW_HEIGHT;
    const rowBottom = rowTop + ROW_HEIGHT;
    const viewTop = el.scrollTop;
    const viewBottom = viewTop + height;

    if (rowTop < viewTop) {
      el.scrollTop = rowTop;
      setScrollTop(rowTop);
    } else if (rowBottom > viewBottom) {
      const nextTop = rowBottom - height;
      el.scrollTop = nextTop;
      setScrollTop(nextTop);
    }
  }, [activeTaskId, tasks, height]);

  const { startIndex, endIndex, offsetY } = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const visibleCount = Math.ceil(height / ROW_HEIGHT) + OVERSCAN * 2;
    const end = Math.min(tasks.length, start + visibleCount);
    return {
      startIndex: start,
      endIndex: end,
      offsetY: start * ROW_HEIGHT,
    };
  }, [scrollTop, height, tasks.length]);

  const visibleSlice = useMemo(
    () => tasks.slice(startIndex, endIndex),
    [tasks, startIndex, endIndex]
  );

  if (tasks.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center text-center px-6 type-meta text-[#556258]"
        style={{ height }}
      >
        <p className="type-label text-[#1B261E]">No tasks match this filter</p>
        <p className="mt-1 type-meta leading-relaxed">
          Upload plant photos, pull scans from Detection Lens, or load a synthetic multimodal fixture batch.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className="overflow-y-auto relative select-none"
      style={{ height }}
      role="listbox"
      aria-label="Annotation task queue"
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${offsetY}px)` }}>
          {visibleSlice.map((task) => {
            const isActive = task.id === activeTaskId;
            const isChecked = selectedIds.has(task.id);
            const gtName = task.groundTruthSpeciesId
              ? getSpeciesById(task.groundTruthSpeciesId).commonName
              : 'Unlabeled';
            const predName = task.preAnnotation
              ? getSpeciesById(task.preAnnotation.speciesId).commonName
              : null;
            const hasDisagreement =
              Boolean(task.groundTruthSpeciesId && task.preAnnotation) &&
              task.groundTruthSpeciesId !== task.preAnnotation?.speciesId;
            const disease = getDiseaseById(task.diseaseLabel);

            return (
              <div
                key={task.id}
                role="option"
                aria-selected={isActive}
                style={{ height: ROW_HEIGHT }}
                onClick={() => onSelectActive(task.id)}
                className={`px-3.5 py-2 border-b border-[#ECECE5] flex items-start gap-2.5 cursor-pointer transition-colors ${
                  isActive ? 'bg-[#E3ECE0]' : 'bg-[#FCFBF8] hover:bg-[#F5F5F0]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => onToggleChecked(task.id)}
                  aria-label={`Select ${task.sampleId}`}
                  className="mt-1 accent-[#224434] shrink-0 cursor-pointer"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-data text-[13px] font-semibold text-[#1B261E] truncate">
                      {task.sampleId}
                    </span>
                    <span className="type-meta font-semibold uppercase tracking-wider text-[#4B5950] shrink-0">
                      {task.split === 'unassigned' ? '—' : task.split}
                    </span>
                  </div>

                  <p className="mt-0.5 type-label font-normal text-[#334138] truncate">
                    <span className="font-semibold text-[#162019]">{gtName}</span>
                    {predName && (
                      <span className="text-[#4B5950]">
                        {' '}
                        · Pred {predName}{' '}
                        <span className="type-data text-[13px]">
                          ({task.preAnnotation?.confidence}%)
                        </span>
                      </span>
                    )}
                  </p>

                  <p className="mt-0.5 type-meta text-[#4B5950] truncate">
                    <span
                      className={
                        hasDisagreement || task.status === 'review'
                          ? 'text-[#8F241E] font-semibold'
                          : task.status === 'labeled'
                            ? 'text-[#1E4332] font-semibold'
                            : 'text-[#78490B] font-semibold'
                      }
                    >
                      {hasDisagreement ? 'Disagreement' : task.status}
                    </span>
                    {disease && <span className="text-[#8F241E]"> · {disease.name.split(' (')[0]}</span>}
                    {task.imageDataUrl && <span> · Photo</span>}
                    {task.boxes.length > 0 && <span> · {task.boxes.length} ROI</span>}
                    {task.source === 'fixture-batch' && <span> · Fixture</span>}
                    {task.source === 'mcp-agent' && <span> · MCP</span>}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
