import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  COMPONENT_DEFINITIONS,
  formatSI,
  getComponentPinsWorld,
  GRID_SIZE,
  snapToGrid,
} from '../engine/componentCatalog';
import {
  CircuitData,
  ComponentInstance,
  ComponentType,
  Language,
  Point,
  SimulationResult,
  Wire,
} from '../engine/types';
import { UI_TEXT } from '../i18n';
import { SchematicSymbol } from './SchematicSymbol';

export type EditorTool = 'select' | 'wire' | 'place';

interface Props {
  svgRef: React.RefObject<SVGSVGElement | null>;
  circuit: CircuitData;
  sim: SimulationResult;
  lang: Language;
  tool: EditorTool;
  placingType: ComponentType | null;
  selectedIds: string[];
  selectedWireIds: string[];
  showGrid: boolean;
  showVoltages: boolean;
  showCurrentDots: boolean;
  isRunning: boolean;
  onSelect: (compIds: string[], wireIds: string[]) => void;
  onMoveComponents: (deltas: Record<string, Point>, commit: boolean) => void;
  onPlaceComponent: (type: ComponentType, pos: Point) => void;
  onAddWire: (points: Point[]) => void;
  onToggleSwitch: (compId: string) => void;
  onRotateSelected: () => void;
  onDeleteSelected: () => void;
  onFinishWireMode?: () => void;
}

function buildOrthogonalPath(a: Point, b: Point): Point[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  return [a, { x: b.x, y: a.y }, b];
}

function pointsToSvg(points: Point[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ');
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export const SchematicCanvas: React.FC<Props> = ({
  svgRef,
  circuit,
  sim,
  lang,
  tool,
  placingType,
  selectedIds,
  selectedWireIds,
  showGrid,
  showVoltages,
  showCurrentDots,
  isRunning,
  onSelect,
  onMoveComponents,
  onPlaceComponent,
  onAddWire,
  onToggleSwitch,
  onRotateSelected,
  onDeleteSelected,
}) => {
  const t = UI_TEXT[lang];
  const containerRef = useRef<HTMLDivElement>(null);

  const [view, setView] = useState({ x: 40, y: 10, zoom: 1.05 });
  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });
  const [wireStart, setWireStart] = useState<Point | null>(null);
  const [panState, setPanState] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [dragState, setDragState] = useState<{
    startWorld: Point;
    originals: Record<string, Point>;
    moved: boolean;
  } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - view.x) / view.zoom,
        y: (sy - view.y) / view.zoom,
      };
    },
    [svgRef, view]
  );

  // Track keyboard shortcuts (Space for pan, Escape to cancel wire)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.code === 'Space') {
        setSpacePressed(true);
      } else if (e.key === 'Escape') {
        setWireStart(null);
      } else if ((e.key === 'r' || e.key === 'R') && selectedIds.length > 0) {
        onRotateSelected();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedIds.length > 0 || selectedWireIds.length > 0)) {
        e.preventDefault();
        onDeleteSelected();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [onDeleteSelected, onRotateSelected, selectedIds.length, selectedWireIds.length]);

  // Fit circuit to view
  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el || circuit.components.length === 0) {
      setView({ x: 40, y: 20, zoom: 1 });
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of circuit.components) {
      minX = Math.min(minX, c.x - 70);
      maxX = Math.max(maxX, c.x + 70);
      minY = Math.min(minY, c.y - 70);
      maxY = Math.max(maxY, c.y + 70);
    }
    for (const w of circuit.wires) {
      for (const p of w.points) {
        minX = Math.min(minX, p.x - 20);
        maxX = Math.max(maxX, p.x + 20);
        minY = Math.min(minY, p.y - 20);
        maxY = Math.max(maxY, p.y + 20);
      }
    }
    const cw = el.clientWidth || 700;
    const ch = el.clientHeight || 420;
    const bw = Math.max(200, maxX - minX);
    const bh = Math.max(160, maxY - minY);
    const zoom = Math.max(0.45, Math.min(1.6, Math.min((cw - 60) / bw, (ch - 60) / bh)));
    const x = cw / 2 - ((minX + maxX) / 2) * zoom;
    const y = ch / 2 - ((minY + maxY) / 2) * zoom;
    setView({ x, y, zoom });
  }, [circuit.components, circuit.wires]);

  // Auto-fit when a new project loads
  useEffect(() => {
    fitToView();
    setWireStart(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuit.id]);

  // Build map of ERC-flagged component IDs
  const issueCompMap = useMemo(() => {
    const map = new Map<string, 'error' | 'warning' | 'info'>();
    for (const issue of sim.issues) {
      for (const cid of issue.componentIds ?? []) {
        const prev = map.get(cid);
        if (!prev || issue.severity === 'error' || (issue.severity === 'warning' && prev === 'info')) {
          map.set(cid, issue.severity);
        }
      }
    }
    return map;
  }, [sim.issues]);

  const errorCount = sim.issues.filter((i) => i.severity === 'error').length;
  const warnCount = sim.issues.filter((i) => i.severity === 'warning').length;

  const findNearestPin = useCallback(
    (world: Point, threshold = 16): Point | null => {
      let best: Point | null = null;
      let bestD = threshold;
      for (const comp of circuit.components) {
        const pins = getComponentPinsWorld(comp);
        for (const { pos } of pins) {
          const d = Math.hypot(world.x - pos.x, world.y - pos.y);
          if (d < bestD) {
            bestD = d;
            best = pos;
          }
        }
      }
      return best;
    },
    [circuit.components]
  );

  const findNearestWireSnap = useCallback(
    (world: Point, threshold = 10): Point | null => {
      for (const wire of circuit.wires) {
        for (let i = 1; i < wire.points.length; i++) {
          if (distToSegment(world, wire.points[i - 1], wire.points[i]) <= threshold) {
            return { x: snapToGrid(world.x), y: snapToGrid(world.y) };
          }
        }
      }
      return null;
    },
    [circuit.wires]
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 2) {
      setWireStart(null);
      return;
    }
    const world = screenToWorld(e.clientX, e.clientY);
    const snapped = { x: snapToGrid(world.x), y: snapToGrid(world.y) };

    // Middle mouse or Space+click -> Pan
    if (e.button === 1 || spacePressed) {
      setPanState({ startX: e.clientX, startY: e.clientY, origX: view.x, origY: view.y });
      return;
    }

    if (tool === 'place' && placingType) {
      onPlaceComponent(placingType, snapped);
      return;
    }

    if (tool === 'wire') {
      const pinSnap = findNearestPin(world, 18) ?? findNearestWireSnap(world, 12) ?? snapped;
      if (!wireStart) {
        setWireStart(pinSnap);
      } else {
        if (pinSnap.x !== wireStart.x || pinSnap.y !== wireStart.y) {
          onAddWire(buildOrthogonalPath(wireStart, pinSnap));
        }
        setWireStart(null);
      }
      return;
    }

    // Select mode: check if clicking near a pin starts quick wiring
    const pinSnap = findNearestPin(world, 10);
    if (pinSnap && !e.shiftKey) {
      setWireStart(pinSnap);
      return;
    }

    // Otherwise clicking empty canvas starts panning & clears selection
    if (e.target === svgRef.current || (e.target as Element).getAttribute('data-bg') === 'true') {
      if (wireStart) {
        setWireStart(null);
      } else {
        onSelect([], []);
        setPanState({ startX: e.clientX, startY: e.clientY, origX: view.x, origY: view.y });
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const world = screenToWorld(e.clientX, e.clientY);
    const pinSnap = findNearestPin(world, 16);
    setCursorWorld(pinSnap ?? { x: snapToGrid(world.x), y: snapToGrid(world.y) });

    if (panState) {
      setView((v) => ({
        ...v,
        x: panState.origX + (e.clientX - panState.startX),
        y: panState.origY + (e.clientY - panState.startY),
      }));
      return;
    }

    if (dragState) {
      const dx = snapToGrid(world.x - dragState.startWorld.x);
      const dy = snapToGrid(world.y - dragState.startWorld.y);
      if (dx !== 0 || dy !== 0 || dragState.moved) {
        const nextPositions: Record<string, Point> = {};
        for (const [id, orig] of Object.entries(dragState.originals)) {
          nextPositions[id] = { x: orig.x + dx, y: orig.y + dy };
        }
        onMoveComponents(nextPositions, false);
        if (!dragState.moved) setDragState({ ...dragState, moved: true });
      }
    }
  };

  const handlePointerUp = () => {
    if (panState) setPanState(null);
    if (dragState) {
      if (dragState.moved) {
        const dx = snapToGrid(cursorWorld.x - dragState.startWorld.x);
        const dy = snapToGrid(cursorWorld.y - dragState.startWorld.y);
        const nextPositions: Record<string, Point> = {};
        for (const [id, orig] of Object.entries(dragState.originals)) {
          nextPositions[id] = { x: orig.x + dx, y: orig.y + dy };
        }
        onMoveComponents(nextPositions, true);
      }
      setDragState(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.35, Math.min(2.8, view.zoom * factor));
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wx = (sx - view.x) / view.zoom;
    const wy = (sy - view.y) / view.zoom;
    setView({
      zoom: nextZoom,
      x: sx - wx * nextZoom,
      y: sy - wy * nextZoom,
    });
  };

  const handleComponentPointerDown = (e: React.PointerEvent, comp: ComponentInstance) => {
    e.stopPropagation();
    const world = screenToWorld(e.clientX, e.clientY);

    if (tool === 'wire') {
      const pinSnap = findNearestPin(world, 22);
      if (pinSnap) {
        if (!wireStart) setWireStart(pinSnap);
        else {
          if (pinSnap.x !== wireStart.x || pinSnap.y !== wireStart.y) {
            onAddWire(buildOrthogonalPath(wireStart, pinSnap));
          }
          setWireStart(null);
        }
      }
      return;
    }

    // Check if user clicked right on a pin (quick-wire)
    const pinSnap = findNearestPin(world, 11);
    if (pinSnap && !e.shiftKey) {
      if (!wireStart) setWireStart(pinSnap);
      else {
        if (pinSnap.x !== wireStart.x || pinSnap.y !== wireStart.y) {
          onAddWire(buildOrthogonalPath(wireStart, pinSnap));
        }
        setWireStart(null);
      }
      return;
    }

    let nextSelected = selectedIds;
    if (e.shiftKey) {
      nextSelected = selectedIds.includes(comp.id)
        ? selectedIds.filter((id) => id !== comp.id)
        : [...selectedIds, comp.id];
      onSelect(nextSelected, []);
    } else if (!selectedIds.includes(comp.id)) {
      nextSelected = [comp.id];
      onSelect(nextSelected, []);
    }

    const originals: Record<string, Point> = {};
    for (const c of circuit.components) {
      if (nextSelected.includes(c.id)) {
        originals[c.id] = { x: c.x, y: c.y };
      }
    }
    setDragState({ startWorld: world, originals, moved: false });
  };

  const handleWirePointerDown = (e: React.PointerEvent, wire: Wire) => {
    e.stopPropagation();
    const world = screenToWorld(e.clientX, e.clientY);
    const snapped = { x: snapToGrid(world.x), y: snapToGrid(world.y) };
    if (tool === 'wire' || wireStart) {
      if (!wireStart) setWireStart(snapped);
      else {
        if (snapped.x !== wireStart.x || snapped.y !== wireStart.y) {
          onAddWire(buildOrthogonalPath(wireStart, snapped));
        }
        setWireStart(null);
      }
      return;
    }
    onSelect([], [wire.id]);
  };

  const svgClass = [
    'canvas-svg',
    tool === 'wire' || wireStart ? 'mode-wire' : '',
    tool === 'place' ? 'mode-place' : '',
    panState ? 'panning' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="canvas-wrapper" ref={containerRef}>
      <svg
        ref={svgRef}
        className={svgClass}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        role="img"
        aria-label="ElectroLab Schematic Canvas"
      >
        <defs>
          <pattern
            id="electrolab-grid"
            width={GRID_SIZE}
            height={GRID_SIZE}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={0} cy={0} r={1.1} fill="var(--grid-dot)" />
          </pattern>
        </defs>

        <g transform={`translate(${view.x}, ${view.y}) scale(${view.zoom})`}>
          {showGrid && (
            <rect
              data-bg="true"
              x={-4000}
              y={-4000}
              width={8000}
              height={8000}
              fill="url(#electrolab-grid)"
            />
          )}
          {!showGrid && (
            <rect data-bg="true" x={-4000} y={-4000} width={8000} height={8000} fill="transparent" />
          )}

          {/* Wires */}
          {circuit.wires.map((wire) => {
            const isSel = selectedWireIds.includes(wire.id);
            const current = sim.wireCurrents[wire.id] ?? 0;
            const energized = isRunning && sim.ok && current > 1e-5;
            const speedSec = energized
              ? Math.max(0.28, Math.min(2.2, 0.015 / Math.max(current, 1e-4)))
              : 1.5;

            return (
              <g key={wire.id}>
                {/* Wider invisible hit target for easy touch selection & T-junction wiring */}
                <polyline
                  points={pointsToSvg(wire.points)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  onPointerDown={(e) => handleWirePointerDown(e, wire)}
                  style={{ cursor: tool === 'wire' || wireStart ? 'crosshair' : 'pointer' }}
                />
                <polyline
                  points={pointsToSvg(wire.points)}
                  fill="none"
                  stroke={isSel ? 'var(--wire-selected)' : energized ? 'var(--wire-energized)' : 'var(--wire)'}
                  strokeWidth={isSel ? 3.2 : 2.3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
                {showCurrentDots && energized && (
                  <polyline
                    points={pointsToSvg(wire.points)}
                    fill="none"
                    stroke="#fef08a"
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="wire-current-flow"
                    style={{ animationDuration: `${speedSec}s` }}
                  />
                )}
              </g>
            );
          })}

          {/* Real electrical junction dots (3+ connections or T-junctions) */}
          {sim.junctions.map((j, idx) => (
            <circle
              key={`j-${idx}`}
              cx={j.x}
              cy={j.y}
              r={4}
              fill="var(--wire-energized)"
              stroke="var(--bg-canvas)"
              strokeWidth={1.2}
              pointerEvents="none"
            />
          ))}

          {/* Components */}
          {circuit.components.map((comp) => {
            const def = COMPONENT_DEFINITIONS[comp.type];
            const isSel = selectedIds.includes(comp.id);
            const res = sim.components[comp.id];
            const issueSev = issueCompMap.get(comp.id);
            const pins = getComponentPinsWorld(comp);
            const isVertical =
              comp.rotation % 180 !== 0 ||
              comp.type === 'dc_source' ||
              comp.type === 'ac_source' ||
              comp.type === 'current_source' ||
              comp.type === 'npn' ||
              comp.type === 'pnp' ||
              comp.type === 'mosfet';
            const labelOffsetX =
              comp.type === 'npn' || comp.type === 'pnp' || comp.type === 'mosfet' ? 36 : 28;

            return (
              <g
                key={comp.id}
                onPointerDown={(e) => handleComponentPointerDown(e, comp)}
                onDoubleClick={(e) => {
                  if (comp.type === 'switch') {
                    e.stopPropagation();
                    onToggleSwitch(comp.id);
                  }
                }}
                style={{ cursor: tool === 'wire' ? 'crosshair' : 'grab' }}
              >
                {/* ERC issue highlight halo */}
                {issueSev && (
                  <rect
                    x={comp.x - (isVertical ? 26 : 44)}
                    y={comp.y - (isVertical ? 44 : 26)}
                    width={isVertical ? 52 : 88}
                    height={isVertical ? 88 : 52}
                    rx={10}
                    fill={issueSev === 'error' ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.1)'}
                    stroke={issueSev === 'error' ? 'var(--danger)' : 'var(--warning)'}
                    strokeWidth={1.4}
                    strokeDasharray="4 3"
                    pointerEvents="none"
                  />
                )}

                {/* Selection bounding box */}
                {isSel && (
                  <rect
                    x={comp.x - (isVertical ? 28 : 46)}
                    y={comp.y - (isVertical ? 46 : 28)}
                    width={isVertical ? 56 : 92}
                    height={isVertical ? 92 : 56}
                    rx={9}
                    fill="var(--accent-soft)"
                    stroke="var(--accent-strong)"
                    strokeWidth={1.6}
                    strokeDasharray="5 3"
                    pointerEvents="none"
                  />
                )}

                {/* Symbol body */}
                <g
                  transform={`translate(${comp.x}, ${comp.y}) rotate(${comp.rotation})${
                    comp.flipX ? ' scale(-1, 1)' : ''
                  }`}
                >
                  {/* Generous invisible hit area */}
                  <rect x={-36} y={-22} width={72} height={44} fill="transparent" />
                  <SchematicSymbol type={comp.type} comp={comp} result={res} />
                </g>

                {/* Label & Value */}
                {comp.type !== 'ground' && (
                  <g pointerEvents="none">
                    <text
                      x={comp.x + (isVertical ? labelOffsetX : 0)}
                      y={comp.y + (isVertical ? -4 : -22)}
                      textAnchor={isVertical ? 'start' : 'middle'}
                      fontSize={11}
                      fontWeight={700}
                      fill="var(--text)"
                      className="mono"
                      direction="ltr"
                    >
                      {comp.label}
                    </text>
                    {def.hasValue && (
                      <text
                        x={comp.x + (isVertical ? labelOffsetX : 0)}
                        y={comp.y + (isVertical ? 10 : 30)}
                        textAnchor={isVertical ? 'start' : 'middle'}
                        fontSize={10.5}
                        fill="var(--text-muted)"
                        className="mono"
                        direction="ltr"
                      >
                        {comp.type === 'ac_source'
                          ? `${comp.props?.amplitude ?? comp.value}V ${comp.props?.frequency ?? 50}Hz`
                          : formatSI(comp.value, def.unit)}
                      </text>
                    )}
                    {/* Live voltage & current readout pill */}
                    {showVoltages && res && sim.ok && comp.type !== 'voltmeter' && comp.type !== 'ammeter' && (
                      <text
                        x={comp.x + (isVertical ? labelOffsetX : 0)}
                        y={comp.y + (isVertical ? 23 : 42)}
                        textAnchor={isVertical ? 'start' : 'middle'}
                        fontSize={9.5}
                        fill={issueSev === 'error' ? 'var(--danger)' : 'var(--accent-strong)'}
                        className="mono"
                        direction="ltr"
                      >
                        {`${formatSI(res.current, 'A', 1)} · ${formatSI(res.voltage, 'V', 1)}`}
                      </text>
                    )}
                  </g>
                )}

                {/* Interactive Switch toggle hint */}
                {comp.type === 'switch' && (
                  <g
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onToggleSwitch(comp.id);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle cx={comp.x} cy={comp.y - 28} r={9} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
                    <circle
                      cx={comp.x}
                      cy={comp.y - 28}
                      r={4}
                      fill={comp.props?.closed ?? true ? 'var(--success)' : 'var(--warning)'}
                    />
                  </g>
                )}

                {/* Interactive Pins */}
                {pins.map(({ pin, pos }) => (
                  <circle
                    key={`${comp.id}:${pin.id}`}
                    cx={pos.x}
                    cy={pos.y}
                    r={tool === 'wire' || wireStart ? 5.2 : 3.4}
                    fill={
                      wireStart && wireStart.x === pos.x && wireStart.y === pos.y
                        ? 'var(--warning)'
                        : tool === 'wire'
                        ? 'var(--accent-strong)'
                        : 'var(--bg-surface)'
                    }
                    stroke="var(--accent-strong)"
                    strokeWidth={1.6}
                    style={{ cursor: 'crosshair' }}
                  />
                ))}
              </g>
            );
          })}

          {/* Ghost preview while wiring */}
          {wireStart && (
            <g pointerEvents="none">
              <polyline
                points={pointsToSvg(buildOrthogonalPath(wireStart, cursorWorld))}
                fill="none"
                stroke="var(--warning)"
                strokeWidth={2.2}
                strokeDasharray="6 4"
              />
              <circle cx={wireStart.x} cy={wireStart.y} r={5} fill="var(--warning)" />
              <circle cx={cursorWorld.x} cy={cursorWorld.y} r={4} fill="var(--accent-strong)" />
            </g>
          )}

          {/* Ghost preview while placing a new component */}
          {tool === 'place' && placingType && (
            <g transform={`translate(${cursorWorld.x}, ${cursorWorld.y})`} opacity={0.55} pointerEvents="none">
              <SchematicSymbol type={placingType} />
            </g>
          )}
        </g>
      </svg>

      {/* Top Overlay Badges */}
      <div className="canvas-overlay-top">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {errorCount > 0 ? (
            <span className="floating-pill error">
              <span>●</span>
              {lang === 'fa' ? `${errorCount} خطای مدار` : `${errorCount} Circuit Error(s)`}
            </span>
          ) : warnCount > 0 ? (
            <span className="floating-pill" style={{ color: 'var(--warning)', borderColor: 'rgba(245,158,11,0.4)' }}>
              <span>●</span>
              {lang === 'fa' ? `${warnCount} هشدار ERC` : `${warnCount} Warning(s)`}
            </span>
          ) : circuit.components.length > 0 && sim.ok ? (
            <span className="floating-pill success">
              <span>●</span>
              {lang === 'fa' ? 'مدار معتبر است' : 'Circuit Valid'}
            </span>
          ) : null}

          {wireStart && (
            <span className="floating-pill" style={{ color: 'var(--warning)' }}>
              {lang === 'fa' ? 'پایه مقصد را انتخاب کنید (Esc برای لغو)' : 'Click destination pin (Esc to cancel)'}
            </span>
          )}
          {tool === 'place' && placingType && (
            <span className="floating-pill" style={{ color: 'var(--accent-strong)' }}>
              {lang === 'fa'
                ? `کلیک روی صفحه برای قرار دادن ${COMPONENT_DEFINITIONS[placingType].nameFa}`
                : `Click canvas to place ${COMPONENT_DEFINITIONS[placingType].nameEn}`}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Canvas Hint */}
      <div className="canvas-hint">{t.canvasHint}</div>

      {/* Bottom Zoom Controls */}
      <div className="canvas-zoom-bar">
        <button
          className="btn btn-icon btn-sm"
          title={t.zoomOut}
          onClick={() => setView((v) => ({ ...v, zoom: Math.max(0.35, v.zoom * 0.85) }))}
        >
          <ZoomOut size={15} />
        </button>
        <span className="mono" style={{ fontSize: 11, paddingInline: 4, color: 'var(--text-muted)' }}>
          {Math.round(view.zoom * 100)}%
        </span>
        <button
          className="btn btn-icon btn-sm"
          title={t.zoomIn}
          onClick={() => setView((v) => ({ ...v, zoom: Math.min(2.8, v.zoom * 1.18) }))}
        >
          <ZoomIn size={15} />
        </button>
        <button className="btn btn-icon btn-sm" title={t.fitView} onClick={fitToView}>
          <Maximize2 size={14} />
        </button>
      </div>
    </div>
  );
};
