import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageCropModalProps {
  file: File;
  title?: string;
  shape?: 'circle' | 'rounded';
  outputSize?: number;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
}

const VIEWPORT_SIZE = 280;

export function ImageCropModal({
  file,
  title = 'Edit Image',
  shape = 'circle',
  outputSize = 512,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const [imageUrl, setImageUrl] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [applying, setApplying] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number }>({
    x: 0,
    y: 0,
    ox: 0,
    oy: 0,
  });
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Base scale so the shorter side fills VIEWPORT_SIZE at zoom = 1
  const baseScale = naturalSize
    ? Math.max(VIEWPORT_SIZE / naturalSize.w, VIEWPORT_SIZE / naturalSize.h)
    : 1;
  const effectiveScale = baseScale * zoom;
  const renderedW = (naturalSize?.w || VIEWPORT_SIZE) * effectiveScale;
  const renderedH = (naturalSize?.h || VIEWPORT_SIZE) * effectiveScale;

  const clampOffset = (x: number, y: number, z = zoom) => {
    if (!naturalSize) return { x: 0, y: 0 };
    const s = baseScale * z;
    const maxX = Math.max(0, (naturalSize.w * s - VIEWPORT_SIZE) / 2);
    const maxY = Math.max(0, (naturalSize.h * s - VIEWPORT_SIZE) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZ = Math.max(1, Math.min(3, nextZoom));
    setZoom(clampedZ);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZ));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy));
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    handleZoomChange(zoom + delta);
  };

  const handleApply = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize) return;
    setApplying(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = outputSize;
      canvas.height = outputSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const ratio = outputSize / VIEWPORT_SIZE;
      const drawW = renderedW * ratio;
      const drawH = renderedH * ratio;
      const drawX = (outputSize - drawW) / 2 + offset.x * ratio;
      const drawY = (outputSize - drawH) / 2 + offset.y * ratio;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png', 0.95)
      );
      if (!blob) return;

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      const croppedFile = new File([blob], `${baseName}.png`, { type: 'image/png' });
      await onConfirm(croppedFile);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#313338] rounded-xl shadow-2xl border border-[#1e1f22] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#1e1f22] flex items-center justify-between">
          <h3 className="text-base font-bold text-white">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            className="text-[#949ba4] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Interactive Crop Stage */}
        <div className="p-6 flex flex-col items-center gap-4">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            className={`relative overflow-hidden bg-[#1e1f22] select-none touch-none ${
              dragging ? 'cursor-grabbing' : 'cursor-grab'
            } ${shape === 'circle' ? 'rounded-full' : 'rounded-2xl'} ring-2 ring-[#5865f2] shadow-inner`}
          >
            {imageUrl && (
              <img
                ref={imgRef}
                src={imageUrl}
                alt="Crop preview"
                draggable={false}
                onLoad={(e) => {
                  const target = e.currentTarget;
                  setNaturalSize({ w: target.naturalWidth, h: target.naturalHeight });
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                style={{
                  width: renderedW,
                  height: renderedH,
                  maxWidth: 'none',
                  transform: `translate(${(VIEWPORT_SIZE - renderedW) / 2 + offset.x}px, ${
                    (VIEWPORT_SIZE - renderedH) / 2 + offset.y
                  }px)`,
                }}
                className="pointer-events-none select-none"
              />
            )}
          </div>

          <p className="text-xs text-[#949ba4]">Drag to reposition • Scroll or slide to zoom</p>

          {/* Zoom Controls */}
          <div className="w-full flex items-center gap-3 px-2">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.15)}
              className="text-[#949ba4] hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => handleZoomChange(parseFloat(e.target.value))}
              className="flex-1 accent-[#5865f2] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.15)}
              className="text-[#949ba4] hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#2b2d31] border-t border-[#1e1f22] flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="flex items-center gap-1.5 text-xs font-medium text-[#b5bac1] hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-1.5 rounded text-sm text-[#dbdee1] hover:underline cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={applying || !naturalSize}
              onClick={() => void handleApply()}
              className="px-4 py-1.5 rounded bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              {applying ? 'Uploading...' : 'Apply'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
