import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FlipHorizontal2,
  Maximize2,
  RotateCw,
  Shuffle,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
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
  placeRotation: number;
  selectedIds: string[];
  selectedWireIds: string[];
  showGrid: boolean;
  showVoltages: boolean;
  showCurrentDots: boolean;
  isRunning: boolean;
  onSelect: (compIds: string[], wireIds: string[]) => void;
  onMoveComponents: (positions: Record<string, Point>, commit: boolean) => void;
  onPlaceComponent: (type: ComponentType, pos: Point, rotation: number) => void;
  onAddWire: (points: Point[]) => void;
  onToggleSwitch: (compId: string) => void;
  onRotateSelected: () => void;
  onFlipSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onSwitchTool?: (tool: EditorTool) => void;
}

interface SnapResult {
  point: Point;
  kind: 'pin' | 'wire' | 'grid';
}

function buildOrthogonalPath(a: Point, b: Point, verticalFirst = false): Point[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  return verticalFirst ? [a, { x: a.x, y: b.y }, b] : [a, { x: b.x, y: a.y }, b];
}

function simplifyPolyline(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts;
  const dedup: Point[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = dedup[dedup.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 0.5) {
      dedup.push(pts[i]);
    }
  }
  if (dedup.length <= 2) return dedup;
  const out: Point[] = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1];
    const b = dedup[i];
    const c = dedup[i + 1];
    const collinear = (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
    if (!collinear) out.push(b);
  }
  out.push(dedup[dedup.length - 1]);
  return out;
}

function pointsToSvg(points: Point[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ');
}

function projectOntoSegment(p: Point, a: Point, b: Point): { point: Point; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return { point: { x: a.x, y: a.y }, dist: Math.hypot(p.x - a.x, p.y - a.y) };
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const rawX = a.x + t * dx;
  const rawY = a.y + t * dy;
  // Snap along orthogonal axis so T-junction sits mathematically on the wire
  if (Math.abs(dy) < 0.5) {
    const sx = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), snapToGrid(rawX)));
    return { point: { x: sx, y: a.y }, dist: Math.hypot(p.x - rawX, p.y - rawY) };
  }
  if (Math.abs(dx) < 0.5) {
    const sy = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), snapToGrid(rawY)));
    return { point: { x: a.x, y: sy }, dist: Math.hypot(p.x - rawX, p.y - rawY) };
  }
  return { point: { x: Math.round(rawX), y: Math.round(rawY) }, dist: Math.hypot(p.x - rawX, p.y - rawY) };
}

function ptKey(p: Point): string {
  return `${Math.round(p.x)},${Math.round(p.y)}`;
}

export const SchematicCanvas: React.FC<Props> = ({
  svgRef,
  circuit,
  sim,
  lang,
  tool,
  placingType,
  placeRotation,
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
  onFlipSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onSwitchTool,
}) => {
  const t = UI_TEXT[lang];
  const containerRef = useRef<HTMLDivElement>(null);

  const [view, setView] = useState({ x: 40, y: 10, zoom: 1.05 });
  const [snapTarget, setSnapTarget] = useState<SnapResult>({ point: { x: 0, y: 0 }, kind: 'grid' });
  const [wirePoints, setWirePoints] = useState<Point[]>([]);
  const [verticalFirst, setVerticalFirst] = useState(false);
  const [panState, setPanState] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [dragState, setDragState] = useState<{
    startWorld: Point;
    originals: Record<string, Point>;
    moved: boolean;
  } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  // Refs for stable pointerup commits & two-finger touch pinch-zoom
  const lastDragPositionsRef = useRef<Record<string, Point> | null>(null);
  const wireDragStartRef = useRef<{ point: Point; startedAt: number; dragged: boolean } | null>(null);
  const activePointersRef = useRef<Map<number, Point>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    origZoom: number;
    origX: number;
    origY: number;
  } | null>(null);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - view.x) / view.zoom,
        y: (clientY - rect.top - view.y) / view.zoom,
      };
    },
    [svgRef, view]
  );

  // Count total connections (pins + wire endpoints) at each coordinate so unconnected pins look hollow
  const connectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (p: Point) => {
      const k = ptKey(p);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    };
    for (const c of circuit.components) {
      for (const { pos } of getComponentPinsWorld(c)) bump(pos);
    }
    for (const w of circuit.wires) {
      if (w.points.length > 0) bump(w.points[0]);
      if (w.points.length > 1) bump(w.points[w.points.length - 1]);
    }
    return counts;
  }, [circuit.components, circuit.wires]);

  // Also check if a pin lies strictly on any wire segment
  const isPinConnected = useCallback(
    (pos: Point): boolean => {
      if ((connectionCounts.get(ptKey(pos)) ?? 0) >= 2) return true;
      for (const w of circuit.wires) {
        for (let i = 1; i < w.points.length; i++) {
          if (projectOntoSegment(pos, w.points[i - 1], w.points[i]).dist <= 1.5) return true;
        }
      }
      return false;
    },
    [circuit.wires, connectionCounts]
  );

  const getSnapPoint = useCallback(
    (world: Point, preferPinRadiusPx = 22, preferWireRadiusPx = 14): SnapResult => {
      const pinThresh = preferPinRadiusPx / Math.max(0.5, view.zoom);
      const wireThresh = preferWireRadiusPx / Math.max(0.5, view.zoom);

      let bestPin: { point: Point; dist: number } | null = null;
      for (const comp of circuit.components) {
        for (const { pos } of getComponentPinsWorld(comp)) {
          const d = Math.hypot(world.x - pos.x, world.y - pos.y);
          if (d <= pinThresh && (!bestPin || d < bestPin.dist)) {
            bestPin = { point: pos, dist: d };
          }
        }
      }
      if (bestPin) return { point: bestPin.point, kind: 'pin' };

      let bestWire: { point: Point; dist: number } | null = null;
      for (const wire of circuit.wires) {
        for (let i = 1; i < wire.points.length; i++) {
          const proj = projectOntoSegment(world, wire.points[i - 1], wire.points[i]);
          if (proj.dist <= wireThresh && (!bestWire || proj.dist < bestWire.dist)) {
            bestWire = proj;
          }
        }
      }
      if (bestWire) return { point: bestWire.point, kind: 'wire' };

      return { point: { x: snapToGrid(world.x), y: snapToGrid(world.y) }, kind: 'grid' };
    },
    [circuit.components, circuit.wires, view.zoom]
  );

  const commitWire = useCallback(
    (pts: Point[]) => {
      const clean = simplifyPolyline(pts);
      if (clean.length >= 2) {
        onAddWire(clean);
      }
      setWirePoints([]);
      wireDragStartRef.current = null;
    },
    [onAddWire]
  );

  // Keyboard shortcuts using e.code so they work on BOTH Persian and English keyboards!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        setSpacePressed(true);
      } else if (e.code === 'Escape') {
        setWirePoints([]);
        wireDragStartRef.current = null;
        if (tool === 'place' && onSwitchTool) onSwitchTool('select');
      } else if (e.code === 'Enter' && wirePoints.length >= 2) {
        commitWire(wirePoints);
      } else if (e.code === 'KeyE' && wirePoints.length >= 1) {
        setVerticalFirst((v) => !v);
      } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        onRotateSelected();
      } else if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && selectedIds.length > 0) {
        e.preventDefault();
        onFlipSelected();
      } else if (e.code === 'KeyD' && (e.ctrlKey || e.metaKey) && selectedIds.length > 0) {
        e.preventDefault();
        onDuplicateSelected();
      } else if (e.code === 'KeyW' && !e.ctrlKey && !e.metaKey && onSwitchTool) {
        onSwitchTool('wire');
      } else if (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey && onSwitchTool) {
        onSwitchTool('select');
      } else if (
        (e.code === 'Delete' || e.code === 'Backspace') &&
        (selectedIds.length > 0 || selectedWireIds.length > 0)
      ) {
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
  }, [
    commitWire,
    onDeleteSelected,
    onDuplicateSelected,
    onFlipSelected,
    onRotateSelected,
    onSwitchTool,
    selectedIds.length,
    selectedWireIds.length,
    tool,
    wirePoints,
  ]);

  // Fit circuit to view
  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el || circuit.components.length === 0) {
      setView({ x: 40, y: 20, zoom: 1 });
      return;
    }
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const c of circuit.components) {
      minX = Math.min(minX, c.x - 75);
      maxX = Math.max(maxX, c.x + 75);
      minY = Math.min(minY, c.y - 75);
      maxY = Math.max(maxY, c.y + 75);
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
    const zoom = Math.max(0.42, Math.min(1.5, Math.min((cw - 60) / bw, (ch - 80) / bh)));
    setView({
      x: cw / 2 - ((minX + maxX) / 2) * zoom,
      y: ch / 2 - ((minY + maxY) / 2) * zoom,
      zoom,
    });
  }, [circuit.components, circuit.wires]);

  useEffect(() => {
    fitToView();
    setWirePoints([]);
    wireDragStartRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuit.id]);

  // Clear wire draft if user leaves wire tool cleanly
  useEffect(() => {
    if (tool !== 'wire') {
      setWirePoints([]);
      wireDragStartRef.current = null;
    }
  }, [tool]);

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

  // Handle advancing or finishing a multi-segment wire
  const handleWirePoint = useCallback(
    (snap: SnapResult, isFromDragRelease = false) => {
      if (wirePoints.length === 0) {
        setWirePoints([snap.point]);
        return;
      }
      const last = wirePoints[wirePoints.length - 1];
      if (last.x === snap.point.x && last.y === snap.point.y) {
        if (!isFromDragRelease) {
          // Clicking same last point finishes the wire
          commitWire(wirePoints);
        }
        return;
      }
      const segment = buildOrthogonalPath(last, snap.point, verticalFirst);
      const next = [...wirePoints, ...segment.slice(1)];
      if (snap.kind === 'pin' || snap.kind === 'wire' || isFromDragRelease) {
        // Connected cleanly to a pin or existing wire branch -> commit!
        commitWire(next);
      } else {
        // Empty grid -> add corner waypoint and keep routing around components!
        setWirePoints(simplifyPolyline(next));
      }
    },
    [commitWire, verticalFirst, wirePoints]
  );

  // Two-finger pinch helper
  const updatePinchState = (e: React.PointerEvent<SVGSVGElement>): boolean => {
    if (e.pointerType !== 'touch') return false;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      if (!pinchRef.current) {
        pinchRef.current = { dist, midX, midY, origZoom: view.zoom, origX: view.x, origY: view.y };
        setDragState(null);
        setPanState(null);
      } else {
        const rect = svgRef.current?.getBoundingClientRect();
        if (rect) {
          const p = pinchRef.current;
          const nextZoom = Math.max(0.35, Math.min(2.8, p.origZoom * (dist / p.dist)));
          const wx = (p.midX - rect.left - p.origX) / p.origZoom;
          const wy = (p.midY - rect.top - p.origY) / p.origZoom;
          setView({
            zoom: nextZoom,
            x: midX - rect.left - wx * nextZoom,
            y: midY - rect.top - wy * nextZoom,
          });
        }
      }
      return true;
    }
    return false;
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 2) {
      if (wirePoints.length >= 2) commitWire(wirePoints);
      else setWirePoints([]);
      wireDragStartRef.current = null;
      return;
    }
    if (updatePinchState(e)) return;

    const world = screenToWorld(e.clientX, e.clientY);
    const snap = getSnapPoint(world, e.pointerType === 'touch' ? 28 : 20, e.pointerType === 'touch' ? 18 : 14);
    setSnapTarget(snap);

    if (e.button === 1 || spacePressed) {
      setPanState({ startX: e.clientX, startY: e.clientY, origX: view.x, origY: view.y });
      return;
    }

    if (tool === 'place' && placingType) {
      onPlaceComponent(placingType, { x: snapToGrid(world.x), y: snapToGrid(world.y) }, placeRotation);
      return;
    }

    if (tool === 'wire') {
      if (wirePoints.length === 0) {
        setWirePoints([snap.point]);
        wireDragStartRef.current = { point: snap.point, startedAt: Date.now(), dragged: false };
      } else {
        handleWirePoint(snap, false);
      }
      return;
    }

    // Select mode: quick wire only on desktop precise pin click
    if (e.pointerType !== 'touch' && snap.kind === 'pin' && !e.shiftKey) {
      setWirePoints([snap.point]);
      wireDragStartRef.current = { point: snap.point, startedAt: Date.now(), dragged: false };
      return;
    }

    // Empty background -> clear selection & pan
    const targetBg = e.target === svgRef.current || (e.target as Element).getAttribute('data-bg') === 'true';
    if (targetBg) {
      if (wirePoints.length > 0) {
        setWirePoints([]);
        wireDragStartRef.current = null;
      } else {
        onSelect([], []);
        setPanState({ startX: e.clientX, startY: e.clientY, origX: view.x, origY: view.y });
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size === 2) {
        updatePinchState(e);
        return;
      }
    }

    const world = screenToWorld(e.clientX, e.clientY);
    const snap = getSnapPoint(world, e.pointerType === 'touch' ? 28 : 20, e.pointerType === 'touch' ? 18 : 14);
    setSnapTarget(snap);

    if (wireDragStartRef.current) {
      const dist = Math.hypot(snap.point.x - wireDragStartRef.current.point.x, snap.point.y - wireDragStartRef.current.point.y);
      if (dist >= GRID_SIZE) {
        wireDragStartRef.current.dragged = true;
      }
    }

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
        lastDragPositionsRef.current = nextPositions;
        onMoveComponents(nextPositions, false);
        if (!dragState.moved) setDragState({ ...dragState, moved: true });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) pinchRef.current = null;

    if (panState) setPanState(null);

    if (dragState) {
      if (dragState.moved && lastDragPositionsRef.current) {
        onMoveComponents(lastDragPositionsRef.current, true);
      }
      lastDragPositionsRef.current = null;
      setDragState(null);
    }

    // Complete press-drag-release wire gesture directly onto another pin or wire!
    if (wireDragStartRef.current?.dragged && wirePoints.length >= 1) {
      const world = screenToWorld(e.clientX, e.clientY);
      const snap = getSnapPoint(world, e.pointerType === 'touch' ? 28 : 20, e.pointerType === 'touch' ? 18 : 14);
      const last = wirePoints[wirePoints.length - 1];
      if (snap.point.x !== last.x || snap.point.y !== last.y) {
        if (snap.kind === 'pin' || snap.kind === 'wire') {
          handleWirePoint(snap, true);
        } else if (tool !== 'wire') {
          // Quick-wire from select mode: release commits straight wire or cancels
          commitWire([...wirePoints, ...buildOrthogonalPath(last, snap.point, verticalFirst).slice(1)]);
        }
      }
      wireDragStartRef.current = null;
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
    if (updatePinchState(e as unknown as React.PointerEvent<SVGSVGElement>)) return;
    e.stopPropagation();
    const world = screenToWorld(e.clientX, e.clientY);
    const snap = getSnapPoint(world, e.pointerType === 'touch' ? 28 : 20, 14);

    if (tool === 'wire') {
      if (snap.kind === 'pin') {
        if (wirePoints.length === 0) {
          setWirePoints([snap.point]);
          wireDragStartRef.current = { point: snap.point, startedAt: Date.now(), dragged: false };
        } else {
          handleWirePoint(snap, false);
        }
      }
      return;
    }

    // Select mode: quick-wire only when clicking tightly on a pin with mouse
    if (e.pointerType !== 'touch' && snap.kind === 'pin' && !e.shiftKey) {
      const d = Math.hypot(world.x - snap.point.x, world.y - snap.point.y);
      if (d <= 9) {
        if (wirePoints.length === 0) {
          setWirePoints([snap.point]);
          wireDragStartRef.current = { point: snap.point, startedAt: Date.now(), dragged: false };
        } else {
          handleWirePoint(snap, false);
        }
        return;
      }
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
    lastDragPositionsRef.current = null;
    setDragState({ startWorld: world, originals, moved: false });
  };

  const handlePinPointerDown = (e: React.PointerEvent, pos: Point) => {
    if (e.pointerType === 'touch' && tool === 'select') return; // On touch, tap component body cleanly unless in wire mode!
    e.stopPropagation();
    if (wirePoints.length === 0) {
      setWirePoints([pos]);
      wireDragStartRef.current = { point: pos, startedAt: Date.now(), dragged: false };
    } else {
      handleWirePoint({ point: pos, kind: 'pin' }, false);
    }
  };

  const handleWirePointerDown = (e: React.PointerEvent, wire: Wire) => {
    e.stopPropagation();
    const world = screenToWorld(e.clientX, e.clientY);
    let bestProj: Point = { x: snapToGrid(world.x), y: snapToGrid(world.y) };
    let bestD = Infinity;
    for (let i = 1; i < wire.points.length; i++) {
      const p = projectOntoSegment(world, wire.points[i - 1], wire.points[i]);
      if (p.dist < bestD) {
        bestD = p.dist;
        bestProj = p.point;
      }
    }
    if (tool === 'wire' || wirePoints.length > 0) {
      if (wirePoints.length === 0) {
        setWirePoints([bestProj]);
        wireDragStartRef.current = { point: bestProj, startedAt: Date.now(), dragged: false };
      } else {
        handleWirePoint({ point: bestProj, kind: 'wire' }, false);
      }
      return;
    }
    onSelect([], [wire.id]);
  };

  // Compute floating action bar screen coordinates for the selected component(s)
  const floatingBarPos = useMemo(() => {
    if (selectedIds.length === 0 && selectedWireIds.length === 0) return null;
    const el = containerRef.current;
    if (!el) return null;
    let cx = 0;
    let topY = Infinity;
    let count = 0;
    for (const c of circuit.components) {
      if (selectedIds.includes(c.id)) {
        cx += c.x;
        topY = Math.min(topY, c.y - 52);
        count++;
      }
    }
    if (count === 0 && selectedWireIds.length > 0) {
      for (const w of circuit.wires) {
        if (selectedWireIds.includes(w.id) && w.points.length > 0) {
          for (const p of w.points) {
            cx += p.x;
            topY = Math.min(topY, p.y - 16);
            count++;
          }
        }
      }
    }
    if (count === 0) return null;
    const sx = (cx / count) * view.zoom + view.x;
    const sy = topY * view.zoom + view.y;
    const clampedX = Math.max(96, Math.min(el.clientWidth - 96, sx));
    const clampedY = Math.max(82, Math.min(el.clientHeight - 54, sy - 10));
    return { x: clampedX, y: clampedY, isComp: selectedIds.length > 0 };
  }, [circuit.components, circuit.wires, selectedIds, selectedWireIds, view]);

  const svgClass = [
    'canvas-svg',
    tool === 'wire' || wirePoints.length > 0 ? 'mode-wire' : '',
    tool === 'place' ? 'mode-place' : '',
    panState ? 'panning' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const liveWireTail =
    wirePoints.length > 0
      ? buildOrthogonalPath(wirePoints[wirePoints.length - 1], snapTarget.point, verticalFirst)
      : [];

  return (
    <div className="canvas-wrapper" ref={containerRef}>
      <svg
        ref={svgRef}
        className={svgClass}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => {
          if (wirePoints.length >= 2) commitWire(wirePoints);
        }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        role="img"
        aria-label="ElectroLab Schematic Canvas"
      >
        <defs>
          <pattern id="electrolab-grid" width={GRID_SIZE} height={GRID_SIZE} patternUnits="userSpaceOnUse">
            <circle cx={0} cy={0} r={1.1} fill="var(--grid-dot)" />
          </pattern>
        </defs>

        <g transform={`translate(${view.x}, ${view.y}) scale(${view.zoom})`}>
          <rect
            data-bg="true"
            x={-4000}
            y={-4000}
            width={8000}
            height={8000}
            fill={showGrid ? 'url(#electrolab-grid)' : 'transparent'}
          />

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
                <polyline
                  points={pointsToSvg(wire.points)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  onPointerDown={(e) => handleWirePointerDown(e, wire)}
                  style={{ cursor: tool === 'wire' || wirePoints.length > 0 ? 'crosshair' : 'pointer' }}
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
              r={4.2}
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
              comp.type === 'npn' || comp.type === 'pnp' || comp.type === 'mosfet' ? 42 : 34;

            return (
              <g
                key={comp.id}
                onPointerDown={(e) => handleComponentPointerDown(e, comp)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (comp.type === 'switch') {
                    onToggleSwitch(comp.id);
                  } else {
                    onRotateSelected();
                  }
                }}
                style={{ cursor: tool === 'wire' ? 'crosshair' : 'grab' }}
              >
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

                <g
                  transform={`translate(${comp.x}, ${comp.y}) rotate(${comp.rotation})${
                    comp.flipX ? ' scale(-1, 1)' : ''
                  }`}
                >
                  <rect x={-36} y={-24} width={72} height={48} fill="transparent" />
                  <SchematicSymbol type={comp.type} comp={comp} result={res} />
                </g>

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

                {comp.type === 'switch' && (
                  <g
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onToggleSwitch(comp.id);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle cx={comp.x} cy={comp.y - 28} r={11} fill="var(--bg-elevated)" stroke="var(--border-strong)" />
                    <circle
                      cx={comp.x}
                      cy={comp.y - 28}
                      r={4.5}
                      fill={comp.props?.closed ?? true ? 'var(--success)' : 'var(--warning)'}
                    />
                  </g>
                )}

                {/* Interactive Pins with large invisible touch target + connected/open state */}
                {pins.map(({ pin, pos }) => {
                  const connected = isPinConnected(pos);
                  const isStart = wirePoints.length > 0 && wirePoints[0].x === pos.x && wirePoints[0].y === pos.y;
                  return (
                    <g key={`${comp.id}:${pin.id}`}>
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={tool === 'wire' || wirePoints.length > 0 ? 15 : 8}
                        fill="transparent"
                        style={{ cursor: 'crosshair' }}
                        onPointerDown={(e) => handlePinPointerDown(e, pos)}
                      />
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={tool === 'wire' || wirePoints.length > 0 ? 5.2 : connected ? 3.2 : 3.9}
                        fill={
                          isStart
                            ? 'var(--warning)'
                            : tool === 'wire'
                            ? 'var(--accent-strong)'
                            : connected
                            ? 'var(--accent-strong)'
                            : 'var(--bg-surface)'
                        }
                        stroke={isStart ? 'var(--warning)' : 'var(--accent-strong)'}
                        strokeWidth={connected && tool !== 'wire' ? 1 : 1.7}
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Multi-segment wire draft preview */}
          {wirePoints.length > 0 && (
            <g pointerEvents="none">
              {wirePoints.length >= 2 && (
                <polyline
                  points={pointsToSvg(wirePoints)}
                  fill="none"
                  stroke="var(--warning)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <polyline
                points={pointsToSvg(liveWireTail)}
                fill="none"
                stroke="var(--warning)"
                strokeWidth={2.2}
                strokeDasharray="6 4"
                strokeLinecap="round"
              />
              <circle cx={wirePoints[0].x} cy={wirePoints[0].y} r={5.5} fill="var(--warning)" />
            </g>
          )}

          {/* Magnetic Snap Halo in Wire Mode */}
          {(tool === 'wire' || wirePoints.length > 0) && (snapTarget.kind === 'pin' || snapTarget.kind === 'wire') && (
            <g pointerEvents="none">
              <circle
                cx={snapTarget.point.x}
                cy={snapTarget.point.y}
                r={11}
                fill="rgba(56, 189, 248, 0.22)"
                stroke="var(--accent-strong)"
                strokeWidth={1.8}
              />
              <circle cx={snapTarget.point.x} cy={snapTarget.point.y} r={3.5} fill="#fef08a" />
            </g>
          )}

          {/* Ghost preview while placing a new component (shows live rotation!) */}
          {tool === 'place' && placingType && (
            <g
              transform={`translate(${snapTarget.point.x}, ${snapTarget.point.y}) rotate(${placeRotation})`}
              opacity={0.62}
              pointerEvents="none"
            >
              <SchematicSymbol type={placingType} />
            </g>
          )}
        </g>
      </svg>

      {/* Floating on-canvas quick action bar for selected component(s) or wire */}
      {floatingBarPos && tool === 'select' && wirePoints.length === 0 && (
        <div
          className="floating-action-bar"
          style={{ left: `${floatingBarPos.x}px`, top: `${floatingBarPos.y}px` }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {floatingBarPos.isComp && (
            <>
              <button className="btn btn-sm btn-icon" onClick={onRotateSelected} title={`${t.rotate} (R)`} aria-label={t.rotate}>
                <RotateCw size={15} />
              </button>
              <button className="btn btn-sm btn-icon" onClick={onFlipSelected} title="Flip (F)" aria-label="Flip">
                <FlipHorizontal2 size={15} />
              </button>
              <button className="btn btn-sm btn-icon" onClick={onDuplicateSelected} title={`${t.duplicate} (Ctrl+D)`} aria-label={t.duplicate}>
                <Copy size={14} />
              </button>
            </>
          )}
          <button
            className="btn btn-sm btn-icon"
            style={{ color: 'var(--danger)' }}
            onClick={onDeleteSelected}
            title={`${t.delete} (Del)`}
            aria-label={t.delete}
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}

      {/* Top Overlay Badges & Live Wire Controls */}
      <div className="canvas-overlay-top">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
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

          {wirePoints.length > 0 && (
            <div className="floating-pill" style={{ color: 'var(--warning)', borderColor: 'rgba(245,158,11,0.45)', gap: 4 }}>
              <span>{lang === 'fa' ? 'در حال سیم‌کشی' : 'Wiring'}</span>
              <button
                className="btn btn-sm btn-icon"
                style={{ blockSize: 22, inlineSize: 24, color: 'var(--text)' }}
                onClick={() => setVerticalFirst((v) => !v)}
                title={lang === 'fa' ? 'تغییر جهت خم (E)' : 'Flip Elbow (E)'}
              >
                <Shuffle size={12} />
              </button>
              {wirePoints.length >= 2 && (
                <button
                  className="btn btn-sm btn-icon"
                  style={{ blockSize: 22, inlineSize: 24, color: 'var(--success)' }}
                  onClick={() => commitWire(wirePoints)}
                  title={lang === 'fa' ? 'اتمام سیم (Enter)' : 'Finish Wire (Enter)'}
                >
                  <Check size={13} />
                </button>
              )}
              <button
                className="btn btn-sm btn-icon"
                style={{ blockSize: 22, inlineSize: 24, color: 'var(--danger)' }}
                onClick={() => {
                  setWirePoints([]);
                  wireDragStartRef.current = null;
                }}
                title={lang === 'fa' ? 'لغو (Esc)' : 'Cancel (Esc)'}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {tool === 'place' && placingType && (
            <div className="floating-pill" style={{ color: 'var(--accent-strong)', gap: 6 }}>
              <span>
                {lang === 'fa'
                  ? `قرار دادن ${COMPONENT_DEFINITIONS[placingType].nameFa} (${placeRotation}°)`
                  : `Place ${COMPONENT_DEFINITIONS[placingType].nameEn} (${placeRotation}°)`}
              </span>
              <button
                className="btn btn-sm btn-icon"
                style={{ blockSize: 22, inlineSize: 24 }}
                onClick={onRotateSelected}
                title={`${t.rotate} (R)`}
              >
                <RotateCw size={12} />
              </button>
              <button
                className="btn btn-sm btn-icon"
                style={{ blockSize: 22, inlineSize: 24, color: 'var(--danger)' }}
                onClick={() => onSwitchTool?.('select')}
                title="Cancel (Esc)"
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Canvas Hint */}
      <div className="canvas-hint">
        {lang === 'fa'
          ? 'کلید R چرخش (سازگار با کیبورد فارسی) • در حالت سیم، کلیک یا درگ نامحدود روی پایه‌ها و سیم‌ها • E تغییر خم سیم'
          : 'R Rotate • W Wire • Click or drag pins/wires for unlimited branches • E Flip elbow'}
      </div>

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
