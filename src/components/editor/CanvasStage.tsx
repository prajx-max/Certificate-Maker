import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
  Transformer,
} from 'react-konva';
import type Konva from 'konva';
import type { CanonicalDimensions, TemplateElement, TemplatePage } from '../../types/template';
import { getAsset } from '../../lib/storage/assetRepo';
import { renderPdfPageToBlob } from '../../lib/rendering/pdfBackground';
import { renderQrToCanvas } from '../../lib/qr/generate';
import { computeBackgroundPlacementRect, resolveElementQr, resolveElementText } from '../../lib/rendering/resolve';
import { computeImagePlacementRect, ptToCanonical } from '../../lib/units/convert';

interface GuideLine {
  orientation: 'H' | 'V';
  pos: number;
}

const SNAP_THRESHOLD = 5;
const GRID_STEP = 10;

function useDecodedImage(sourceBlob?: Blob | null): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!sourceBlob) {
      setImg(null);
      return;
    }
    let active = true;
    const url = URL.createObjectURL(sourceBlob);
    const el = new window.Image();
    el.onload = () => {
      if (active) setImg(el);
    };
    el.onerror = () => {
      if (active) setImg(null);
    };
    el.src = url;
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [sourceBlob]);
  return img;
}

function usePageBackgroundImage(page: TemplatePage): HTMLImageElement | null {
  const [blob, setBlob] = useState<Blob | null>(null);

  useEffect(() => {
    let active = true;
    const bg = page.background;
    if (bg.kind === 'none' || !bg.assetId) {
      setBlob(null);
      return;
    }
    (async () => {
      try {
        const asset = await getAsset(bg.assetId!);
        if (!asset || !active) return;
        if (bg.kind === 'pdf') {
          const rendered = await renderPdfPageToBlob(asset.blob, bg.pdfPageIndex ?? 0, 144);
          if (active) setBlob(rendered.blob);
        } else {
          if (active) setBlob(asset.blob);
        }
      } catch {
        if (active) setBlob(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [page.background.kind, page.background.assetId, page.background.pdfPageIndex]);

  return useDecodedImage(blob);
}

function StaticAssetImageNode({
  assetId,
  width,
  height,
  fit,
  cornerRadius,
}: {
  assetId?: string;
  width: number;
  height: number;
  fit: 'contain' | 'cover';
  cornerRadius: number;
}) {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let active = true;
    if (!assetId) {
      setBlob(null);
      return;
    }
    getAsset(assetId)
      .then((a) => {
        if (active) setBlob(a?.blob ?? null);
      })
      .catch(() => {
        if (active) setBlob(null);
      });
    return () => {
      active = false;
    };
  }, [assetId]);

  const img = useDecodedImage(blob);
  if (!img) {
    return (
      <Group>
        <Rect width={width} height={height} fill="#e2e8f0" cornerRadius={cornerRadius} />
        <Text
          text="Image"
          width={width}
          height={height}
          align="center"
          verticalAlign="middle"
          fill="#64748b"
          fontSize={Math.max(9, Math.min(13, width * 0.14))}
        />
      </Group>
    );
  }

  const rect = computeImagePlacementRect(img.naturalWidth || img.width, img.naturalHeight || img.height, width, height, fit);
  return (
    <Group
      clipFunc={(ctx) => {
        const r = Math.min(cornerRadius, width / 2, height / 2);
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(width - r, 0);
        ctx.quadraticCurveTo(width, 0, width, r);
        ctx.lineTo(width, height - r);
        ctx.quadraticCurveTo(width, height, width - r, height);
        ctx.lineTo(r, height);
        ctx.quadraticCurveTo(0, height, 0, height - r);
        ctx.lineTo(0, r);
        ctx.quadraticCurveTo(0, 0, r, 0);
        ctx.closePath();
      }}
    >
      <KonvaImage
        image={img}
        x={rect.dx}
        y={rect.dy}
        width={rect.dw}
        height={rect.dh}
        crop={{ x: rect.sx, y: rect.sy, width: rect.sw, height: rect.sh }}
      />
    </Group>
  );
}

function QrCanvasNode({ element }: { element: TemplateElement }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const { content } = useMemo(
    () => resolveElementQr(element, {}, 'editor'),
    [
      element.mode,
      element.qrMode,
      element.fieldKey,
      element.qrTemplate,
      element.staticValue,
      element.sampleValue,
      element.defaultValue,
    ],
  );

  useEffect(() => {
    let active = true;
    const size = Math.max(128, Math.round(Math.max(element.width, element.height) * 2));
    renderQrToCanvas(content || 'SAMPLE', size, {
      foreground: element.style.qrForeground ?? '#0f172a',
      background: element.style.qrBackground ?? '#ffffff',
      margin: element.style.qrMargin ?? 2,
      errorCorrectionLevel: element.style.qrErrorCorrection ?? 'M',
    })
      .then((c) => {
        if (active) setCanvas(c);
      })
      .catch(() => {
        if (active) setCanvas(null);
      });
    return () => {
      active = false;
    };
  }, [
    content,
    element.width,
    element.height,
    element.style.qrForeground,
    element.style.qrBackground,
    element.style.qrMargin,
    element.style.qrErrorCorrection,
  ]);

  if (!canvas) {
    return (
      <Rect
        width={element.width}
        height={element.height}
        fill={element.style.qrBackground ?? '#ffffff'}
        stroke="#cbd5e1"
        strokeWidth={1}
      />
    );
  }
  return (
    <KonvaImage
      image={canvas}
      width={element.width}
      height={element.height}
      cornerRadius={element.style.cornerRadius ?? 0}
    />
  );
}

export function CanvasStage({
  page,
  canonical,
  zoom,
  showGrid,
  snapEnabled,
  selectedId,
  onSelect,
  onElementChange,
  onCommitHistory,
  stageRef,
}: {
  page: TemplatePage;
  canonical: CanonicalDimensions;
  zoom: number;
  showGrid: boolean;
  snapEnabled: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onElementChange: (id: string, patch: Partial<TemplateElement>, options?: { skipHistory?: boolean }) => void;
  onCommitHistory: () => void;
  stageRef: React.MutableRefObject<Konva.Stage | null>;
}) {
  const bgImg = usePageBackgroundImage(page);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const nodeRefs = useRef<Map<string, Konva.Group>>(new Map());
  const [guides, setGuides] = useState<GuideLine[]>([]);

  const sortedElements = useMemo(
    () => [...page.elements].sort((a, b) => a.zIndex - b.zIndex),
    [page.elements],
  );

  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    const selectedEl = page.elements.find((e) => e.id === selectedId);
    const node = selectedId ? nodeRefs.current.get(selectedId) : null;
    if (node && selectedEl && !selectedEl.locked && selectedEl.visible) {
      tr.nodes([node]);
    } else {
      tr.nodes([]);
    }
    tr.getLayer()?.batchDraw();
  }, [selectedId, page.elements]);

  const bgRect = useMemo(() => {
    if (!bgImg) return null;
    return computeBackgroundPlacementRect(
      bgImg.naturalWidth || bgImg.width,
      bgImg.naturalHeight || bgImg.height,
      canonical.width,
      canonical.height,
      page.background.placement,
    );
  }, [bgImg, canonical.width, canonical.height, page.background.placement]);

  const computeSnapping = (movingEl: TemplateElement, nextX: number, nextY: number) => {
    if (!snapEnabled) {
      setGuides([]);
      return { x: nextX, y: nextY };
    }
    const lines: GuideLine[] = [];
    let snappedX = nextX;
    let snappedY = nextY;

    const vTargets = [0, canonical.width / 2, canonical.width];
    const hTargets = [0, canonical.height / 2, canonical.height];
    for (const other of page.elements) {
      if (other.id === movingEl.id || !other.visible) continue;
      vTargets.push(other.x, other.x + other.width / 2, other.x + other.width);
      hTargets.push(other.y, other.y + other.height / 2, other.y + other.height);
    }

    const xPoints = [
      { offset: 0, pos: nextX },
      { offset: movingEl.width / 2, pos: nextX + movingEl.width / 2 },
      { offset: movingEl.width, pos: nextX + movingEl.width },
    ];
    let bestVDiff = SNAP_THRESHOLD;
    let bestVTarget: number | null = null;
    for (const xp of xPoints) {
      for (const target of vTargets) {
        const diff = Math.abs(xp.pos - target);
        if (diff < bestVDiff) {
          bestVDiff = diff;
          snappedX = target - xp.offset;
          bestVTarget = target;
        }
      }
    }
    if (bestVTarget !== null) {
      lines.push({ orientation: 'V', pos: bestVTarget });
    } else if (showGrid) {
      snappedX = Math.round(nextX / GRID_STEP) * GRID_STEP;
    }

    const yPoints = [
      { offset: 0, pos: nextY },
      { offset: movingEl.height / 2, pos: nextY + movingEl.height / 2 },
      { offset: movingEl.height, pos: nextY + movingEl.height },
    ];
    let bestHDiff = SNAP_THRESHOLD;
    let bestHTarget: number | null = null;
    for (const yp of yPoints) {
      for (const target of hTargets) {
        const diff = Math.abs(yp.pos - target);
        if (diff < bestHDiff) {
          bestHDiff = diff;
          snappedY = target - yp.offset;
          bestHTarget = target;
        }
      }
    }
    if (bestHTarget !== null) {
      lines.push({ orientation: 'H', pos: bestHTarget });
    } else if (showGrid) {
      snappedY = Math.round(nextY / GRID_STEP) * GRID_STEP;
    }

    setGuides(lines);
    return { x: snappedX, y: snappedY };
  };

  const stageW = Math.max(100, Math.round(canonical.width * zoom));
  const stageH = Math.max(100, Math.round(canonical.height * zoom));

  const gridLines = useMemo(() => {
    if (!showGrid) return null;
    const step = canonical.width > 600 ? 40 : 20;
    const verticals: number[] = [];
    const horizontals: number[] = [];
    for (let x = step; x < canonical.width; x += step) verticals.push(x);
    for (let y = step; y < canonical.height; y += step) horizontals.push(y);
    return { verticals, horizontals };
  }, [showGrid, canonical.width, canonical.height]);

  return (
    <div
      className="relative inline-block rounded-sm shadow-canvas dark:shadow-canvas-dark"
      style={{ width: stageW, height: stageH }}
    >
      <Stage
        ref={(s) => {
          stageRef.current = s;
        }}
        width={stageW}
        height={stageH}
        scaleX={zoom}
        scaleY={zoom}
        onMouseDown={(e) => {
          const clickedEmpty =
            e.target === e.target.getStage() || e.target.name() === 'bg-hit';
          if (clickedEmpty) onSelect(null);
        }}
      >
        {/* Background Layer (locked) */}
        <Layer listening={true}>
          <Rect
            name="bg-hit"
            x={0}
            y={0}
            width={canonical.width}
            height={canonical.height}
            fill={page.background.color || '#ffffff'}
          />
          {bgImg && bgRect && (
            <Group
              listening={false}
              clipX={0}
              clipY={0}
              clipWidth={canonical.width}
              clipHeight={canonical.height}
            >
              <KonvaImage
                image={bgImg}
                x={bgRect.dx}
                y={bgRect.dy}
                width={bgRect.dw}
                height={bgRect.dh}
                crop={{ x: bgRect.sx, y: bgRect.sy, width: bgRect.sw, height: bgRect.sh }}
              />
            </Group>
          )}
          {gridLines && (
            <Group listening={false}>
              {gridLines.verticals.map((x) => (
                <Line
                  key={`v_${x}`}
                  points={[x, 0, x, canonical.height]}
                  stroke="rgba(79,70,229,0.12)"
                  strokeWidth={1 / Math.max(0.25, zoom)}
                />
              ))}
              {gridLines.horizontals.map((y) => (
                <Line
                  key={`h_${y}`}
                  points={[0, y, canonical.width, y]}
                  stroke="rgba(79,70,229,0.12)"
                  strokeWidth={1 / Math.max(0.25, zoom)}
                />
              ))}
            </Group>
          )}
          {/* Page Boundary */}
          <Rect
            x={0}
            y={0}
            width={canonical.width}
            height={canonical.height}
            stroke="rgba(15,23,42,0.14)"
            strokeWidth={1 / Math.max(0.25, zoom)}
            listening={false}
          />
        </Layer>

        {/* Interactive Elements Layer */}
        <Layer>
          {sortedElements.map((el) => {
            if (!el.visible) return null;
            const isSelected = el.id === selectedId;

            return (
              <Group
                key={el.id}
                ref={(node) => {
                  if (node) nodeRefs.current.set(el.id, node);
                  else nodeRefs.current.delete(el.id);
                }}
                x={el.x}
                y={el.y}
                width={el.width}
                height={el.height}
                rotation={el.rotation}
                opacity={el.style.opacity ?? 1}
                draggable={!el.locked}
                onMouseDown={(e) => {
                  e.cancelBubble = true;
                  onSelect(el.id);
                }}
                onTap={(e) => {
                  e.cancelBubble = true;
                  onSelect(el.id);
                }}
                onDragStart={() => {
                  onCommitHistory();
                }}
                onDragMove={(e) => {
                  const snapped = computeSnapping(el, e.target.x(), e.target.y());
                  e.target.x(snapped.x);
                  e.target.y(snapped.y);
                }}
                onDragEnd={(e) => {
                  setGuides([]);
                  onElementChange(
                    el.id,
                    {
                      x: Math.round(e.target.x() * 10) / 10,
                      y: Math.round(e.target.y() * 10) / 10,
                    },
                    { skipHistory: true },
                  );
                }}
                onTransformStart={() => {
                  onCommitHistory();
                }}
                onTransformEnd={(e) => {
                  const node = e.target;
                  const scaleX = node.scaleX();
                  const scaleY = node.scaleY();
                  node.scaleX(1);
                  node.scaleY(1);
                  const nextW = Math.max(12, Math.round(el.width * scaleX * 10) / 10);
                  const nextH = Math.max(
                    el.type === 'shape' && el.style.shapeKind === 'line' ? 2 : 12,
                    Math.round(el.height * scaleY * 10) / 10,
                  );
                  onElementChange(
                    el.id,
                    {
                      x: Math.round(node.x() * 10) / 10,
                      y: Math.round(node.y() * 10) / 10,
                      width: nextW,
                      height: nextH,
                      rotation: Math.round(node.rotation() * 10) / 10,
                    },
                    { skipHistory: true },
                  );
                }}
              >
                {el.type === 'text' && (
                  <Group>
                    {/* Subtle dashed guide for dynamic fields when unselected or selected */}
                    <Rect
                      width={el.width}
                      height={el.height}
                      fill={isSelected ? 'rgba(79,70,229,0.06)' : 'rgba(79,70,229,0.001)'}
                      stroke={
                        isSelected
                          ? 'rgba(79,70,229,0.5)'
                          : el.mode === 'dynamic'
                            ? 'rgba(99,102,241,0.28)'
                            : undefined
                      }
                      strokeWidth={1 / Math.max(0.25, zoom)}
                      dash={el.mode === 'dynamic' ? [4 / zoom, 3 / zoom] : undefined}
                    />
                    <Text
                      width={el.width}
                      height={el.height}
                      text={resolveElementText(el, {}, 'editor')}
                      fontFamily={el.style.fontFamily ?? 'Inter Variable, sans-serif'}
                      fontSize={ptToCanonical(el.style.fontSizePt ?? 14)}
                      fontStyle={`${el.style.fontStyle === 'italic' ? 'italic ' : ''}${Number(el.style.fontWeight ?? '400') >= 600 ? 'bold' : 'normal'}`.trim()}
                      fill={el.style.color ?? '#0f172a'}
                      align={el.style.textAlign ?? 'left'}
                      verticalAlign={el.style.verticalAlign ?? 'top'}
                      lineHeight={el.style.lineHeight ?? 1.2}
                      letterSpacing={el.style.letterSpacing ?? 0}
                      wrap={el.style.wordWrap === false ? 'none' : 'word'}
                      ellipsis={el.style.overflow === 'truncate'}
                    />
                  </Group>
                )}

                {el.type === 'shape' && el.style.shapeKind === 'line' && (
                  <Line
                    points={[0, el.height / 2, el.width, el.height / 2]}
                    stroke={el.style.stroke ?? el.style.fill ?? '#4f46e5'}
                    strokeWidth={Math.max(1, el.style.strokeWidth ?? 2)}
                    lineCap="round"
                    hitStrokeWidth={12}
                  />
                )}

                {el.type === 'shape' && el.style.shapeKind === 'ellipse' && (
                  <Ellipse
                    x={el.width / 2}
                    y={el.height / 2}
                    radiusX={el.width / 2}
                    radiusY={el.height / 2}
                    fill={el.style.fill === 'transparent' ? undefined : el.style.fill}
                    stroke={el.style.stroke}
                    strokeWidth={el.style.strokeWidth ?? 0}
                  />
                )}

                {el.type === 'shape' &&
                  el.style.shapeKind !== 'line' &&
                  el.style.shapeKind !== 'ellipse' && (
                    <Rect
                      width={el.width}
                      height={el.height}
                      fill={el.style.fill === 'transparent' ? undefined : el.style.fill}
                      stroke={el.style.stroke}
                      strokeWidth={el.style.strokeWidth ?? 0}
                      cornerRadius={
                        el.style.shapeKind === 'rounded_rect'
                          ? el.style.cornerRadius ?? 12
                          : el.style.cornerRadius ?? 0
                      }
                    />
                  )}

                {el.type === 'image' && el.mode === 'static' && (
                  <Group>
                    <StaticAssetImageNode
                      assetId={el.assetId}
                      width={el.width}
                      height={el.height}
                      fit={el.style.imageFit ?? 'contain'}
                      cornerRadius={el.style.cornerRadius ?? 0}
                    />
                    {el.style.stroke && (el.style.strokeWidth ?? 0) > 0 && (
                      <Rect
                        width={el.width}
                        height={el.height}
                        stroke={el.style.stroke}
                        strokeWidth={el.style.strokeWidth ?? 1}
                        cornerRadius={el.style.cornerRadius ?? 0}
                        listening={false}
                      />
                    )}
                  </Group>
                )}

                {el.type === 'image' && el.mode === 'dynamic' && (
                  <Group>
                    <Rect
                      width={el.width}
                      height={el.height}
                      fill={el.style.fill ?? '#eef2ff'}
                      stroke={el.style.stroke ?? '#6366f1'}
                      strokeWidth={Math.max(1, el.style.strokeWidth ?? 1.5)}
                      dash={[5 / zoom, 3 / zoom]}
                      cornerRadius={el.style.cornerRadius ?? 6}
                    />
                    <Circle
                      x={el.width / 2}
                      y={el.height * 0.38}
                      radius={Math.min(el.width, el.height) * 0.16}
                      fill="#a5b4fc"
                    />
                    <Text
                      text={`Photo\n{{${el.fieldKey || 'photo'}}}`}
                      x={4}
                      y={el.height * 0.56}
                      width={Math.max(10, el.width - 8)}
                      align="center"
                      fontSize={Math.max(7, Math.min(11, el.width * 0.11))}
                      fill="#4338ca"
                      fontFamily="Inter Variable, sans-serif"
                    />
                  </Group>
                )}

                {el.type === 'qrcode' && <QrCanvasNode element={el} />}
              </Group>
            );
          })}

          {/* Alignment Guides */}
          {guides.map((g, i) =>
            g.orientation === 'V' ? (
              <Line
                key={`gv_${i}`}
                points={[g.pos, 0, g.pos, canonical.height]}
                stroke="#ec4899"
                strokeWidth={1 / Math.max(0.25, zoom)}
                dash={[4 / zoom, 3 / zoom]}
                listening={false}
              />
            ) : (
              <Line
                key={`gh_${i}`}
                points={[0, g.pos, canonical.width, g.pos]}
                stroke="#ec4899"
                strokeWidth={1 / Math.max(0.25, zoom)}
                dash={[4 / zoom, 3 / zoom]}
                listening={false}
              />
            ),
          )}

          {/* Selection Transformer */}
          <Transformer
            ref={transformerRef}
            rotateEnabled={true}
            keepRatio={false}
            borderStroke="#4f46e5"
            borderStrokeWidth={1.5}
            anchorStroke="#4f46e5"
            anchorFill="#ffffff"
            anchorSize={8}
            anchorCornerRadius={2}
            boundBoxFunc={(oldBox, newBox) => {
              if (newBox.width < 12 || newBox.height < 6) return oldBox;
              return newBox;
            }}
          />
        </Layer>
      </Stage>
    </div>
  );
}
