import { getComponentPinsWorld } from './componentCatalog';
import { CircuitData, ErcIssue, Point, TopologyInfo } from './types';

class UnionFind {
  parent: Map<string, string> = new Map();

  ensure(key: string): void {
    if (!this.parent.has(key)) this.parent.set(key, key);
  }

  find(key: string): string {
    this.ensure(key);
    let root = key;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = key;
    while (cur !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

function pointKey(p: Point): string {
  return `${Math.round(p.x)},${Math.round(p.y)}`;
}

function pointOnSegment(p: Point, a: Point, b: Point, eps = 1): boolean {
  const minX = Math.min(a.x, b.x) - eps;
  const maxX = Math.max(a.x, b.x) + eps;
  const minY = Math.min(a.y, b.y) - eps;
  const maxY = Math.max(a.y, b.y) + eps;
  if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < eps) return Math.hypot(p.x - a.x, p.y - a.y) <= eps;
  const dist = Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
  return dist <= eps;
}

/**
 * Builds true electrical connectivity (nets) from physical schematic pins and wires.
 * Supports direct pin-to-pin contact, wire-to-pin contact, wire-to-wire endpoints,
 * and T-junctions where a pin or wire endpoint lands anywhere along a wire segment.
 */
export function buildTopology(circuit: CircuitData): TopologyInfo {
  const uf = new UnionFind();
  const pinPositions = new Map<string, Point>();
  const pointToPins = new Map<string, string[]>();
  const coordTouchCount = new Map<string, number>();

  const bumpTouch = (p: Point) => {
    const k = pointKey(p);
    coordTouchCount.set(k, (coordTouchCount.get(k) ?? 0) + 1);
  };

  // Register all component pins
  for (const comp of circuit.components) {
    const pins = getComponentPinsWorld(comp);
    for (const { pin, pos } of pins) {
      const pid = `${comp.id}:${pin.id}`;
      const pk = pointKey(pos);
      pinPositions.set(pid, pos);
      uf.ensure(pid);
      uf.ensure(`pt:${pk}`);
      uf.union(pid, `pt:${pk}`);
      if (!pointToPins.has(pk)) pointToPins.set(pk, []);
      pointToPins.get(pk)!.push(pid);
      bumpTouch(pos);
    }
  }

  // Register all wires and union consecutive points inside each wire
  for (const wire of circuit.wires) {
    if (wire.points.length === 0) continue;
    const wk = `wire:${wire.id}`;
    uf.ensure(wk);
    for (let i = 0; i < wire.points.length; i++) {
      const pt = wire.points[i];
      const pk = `pt:${pointKey(pt)}`;
      uf.ensure(pk);
      uf.union(wk, pk);
      if (i === 0 || i === wire.points.length - 1) {
        bumpTouch(pt);
      }
      if (i > 0) {
        uf.union(pk, `pt:${pointKey(wire.points[i - 1])}`);
      }
    }
  }

  // Check T-junctions: any pin or wire endpoint landing along another wire segment
  const candidatePoints: Array<{ key: string; pt: Point; isEndpoint: boolean; wireId?: string }> = [];
  for (const [pid, pt] of pinPositions.entries()) {
    candidatePoints.push({ key: pid, pt, isEndpoint: false });
  }
  for (const wire of circuit.wires) {
    if (wire.points.length > 0) {
      candidatePoints.push({
        key: `wire:${wire.id}`,
        pt: wire.points[0],
        isEndpoint: true,
        wireId: wire.id,
      });
      if (wire.points.length > 1) {
        candidatePoints.push({
          key: `wire:${wire.id}`,
          pt: wire.points[wire.points.length - 1],
          isEndpoint: true,
          wireId: wire.id,
        });
      }
    }
  }

  const junctionMap = new Map<string, Point>();

  for (const wire of circuit.wires) {
    for (let i = 1; i < wire.points.length; i++) {
      const a = wire.points[i - 1];
      const b = wire.points[i];
      for (const cand of candidatePoints) {
        if (cand.wireId === wire.id) continue;
        if (pointOnSegment(cand.pt, a, b, 1.5)) {
          uf.union(cand.key, `wire:${wire.id}`);
          const isStrictInterior =
            Math.hypot(cand.pt.x - a.x, cand.pt.y - a.y) > 2 &&
            Math.hypot(cand.pt.x - b.x, cand.pt.y - b.y) > 2;
          if (isStrictInterior) {
            junctionMap.set(pointKey(cand.pt), {
              x: Math.round(cand.pt.x),
              y: Math.round(cand.pt.y),
            });
          }
        }
      }
    }
  }

  // Coordinates where 3+ endpoints/pins meet are also junctions
  for (const [pk, count] of coordTouchCount.entries()) {
    if (count >= 3) {
      const [xs, ys] = pk.split(',').map(Number);
      junctionMap.set(pk, { x: xs, y: ys });
    }
  }

  // Identify ground roots
  const groundRoots = new Set<string>();
  for (const comp of circuit.components) {
    if (comp.type === 'ground') {
      groundRoots.add(uf.find(`${comp.id}:1`));
    }
  }

  // Assign integer node IDs (0 = GND, 1..N = active nodes)
  const rootToNode = new Map<string, number>();
  let nextNodeId = 1;

  for (const gr of groundRoots) {
    rootToNode.set(gr, 0);
  }

  const getNodeId = (key: string): number => {
    const r = uf.find(key);
    if (!rootToNode.has(r)) {
      rootToNode.set(r, nextNodeId++);
    }
    return rootToNode.get(r)!;
  };

  const pinToNode = new Map<string, number>();
  for (const pid of pinPositions.keys()) {
    pinToNode.set(pid, getNodeId(pid));
  }

  const wireToNode = new Map<string, number>();
  for (const wire of circuit.wires) {
    if (wire.points.length > 0) {
      wireToNode.set(wire.id, getNodeId(`wire:${wire.id}`));
    }
  }

  const uniqueNodes = new Set<number>();
  for (const n of pinToNode.values()) {
    if (n !== 0) uniqueNodes.add(n);
  }
  const nodes = Array.from(uniqueNodes).sort((a, b) => a - b);

  const nodeNames = new Map<number, string>();
  nodeNames.set(0, 'GND');
  for (const n of nodes) {
    nodeNames.set(n, `N${n}`);
  }

  return {
    pinToNode,
    wireToNode,
    junctions: Array.from(junctionMap.values()),
    nodes,
    nodeNames,
    pinPositions,
  };
}

/**
 * Runs Electrical Rule Checks (ERC) on the topology before/after simulation.
 */
export function runErcChecks(circuit: CircuitData, topo: TopologyInfo): ErcIssue[] {
  const issues: ErcIssue[] = [];
  if (circuit.components.length === 0) return issues;

  const hasGround = circuit.components.some((c) => c.type === 'ground');
  const hasSource = circuit.components.some(
    (c) => c.type === 'dc_source' || c.type === 'ac_source' || c.type === 'current_source'
  );

  if (!hasGround) {
    issues.push({
      id: 'missing-ground',
      severity: 'error',
      code: 'MISSING_GROUND',
      messageFa: 'مرجع زمین (GND) در مدار وجود ندارد. برای محاسبه ولتاژ گره‌ها یک زمین اضافه و متصل کنید.',
      messageEn: 'No ground (GND) reference found. Add and connect a GND symbol to solve node voltages.',
    });
  }

  if (!hasSource) {
    issues.push({
      id: 'no-source',
      severity: 'warning',
      code: 'NO_SOURCE',
      messageFa: 'هیچ منبع ولتاژ یا جریانی در مدار نیست. تمام ولتاژها و جریان‌ها صفر خواهند بود.',
      messageEn: 'No voltage or current source in the circuit. All voltages and currents are zero.',
    });
  }

  // Count how many pins/wire-ends attach to each node
  const nodeDegree = new Map<number, number>();
  for (const comp of circuit.components) {
    if (comp.type === 'ground') {
      const n = topo.pinToNode.get(`${comp.id}:1`);
      if (n !== undefined) nodeDegree.set(n, (nodeDegree.get(n) ?? 0) + 1);
      continue;
    }
    const pins = getComponentPinsWorld(comp);
    for (const { pin } of pins) {
      const n = topo.pinToNode.get(`${comp.id}:${pin.id}`);
      if (n !== undefined) nodeDegree.set(n, (nodeDegree.get(n) ?? 0) + 1);
    }
  }

  // Detect floating/unconnected pins
  const floatingComps: string[] = [];
  for (const comp of circuit.components) {
    if (comp.type === 'ground') continue;
    const pins = getComponentPinsWorld(comp);
    for (const { pin } of pins) {
      const n = topo.pinToNode.get(`${comp.id}:${pin.id}`);
      if (n !== undefined && (nodeDegree.get(n) ?? 0) < 2) {
        if (!floatingComps.includes(comp.id)) floatingComps.push(comp.id);
      }
    }
  }

  if (floatingComps.length > 0) {
    const labels = floatingComps
      .map((id) => circuit.components.find((c) => c.id === id)?.label ?? id)
      .join('، ');
    issues.push({
      id: 'floating-pins',
      severity: 'warning',
      code: 'FLOATING_PIN',
      messageFa: `پایه متصل‌نشده / مدار باز در قطعات: ${labels}`,
      messageEn: `Unconnected / open pin detected on: ${labels}`,
      componentIds: floatingComps,
    });
  }

  // Detect dangling wires not connected to any component pin
  const wireNodesWithPins = new Set<number>(topo.pinToNode.values());
  const danglingWires: string[] = [];
  for (const wire of circuit.wires) {
    const n = topo.wireToNode.get(wire.id);
    if (n !== undefined && !wireNodesWithPins.has(n)) {
      danglingWires.push(wire.id);
    }
  }
  if (danglingWires.length > 0) {
    issues.push({
      id: 'dangling-wires',
      severity: 'warning',
      code: 'DANGLING_WIRE',
      messageFa: `${danglingWires.length} سیم متصل‌نشده به هیچ قطعه‌ای وجود دارد.`,
      messageEn: `${danglingWires.length} dangling wire(s) are not connected to any component pin.`,
      wireIds: danglingWires,
    });
  }

  // Check zero resistance
  for (const comp of circuit.components) {
    if (comp.type === 'resistor' && comp.value <= 0) {
      issues.push({
        id: `zero-r-${comp.id}`,
        severity: 'error',
        code: 'ZERO_RESISTANCE',
        messageFa: `مقدار مقاومت ${comp.label} باید بزرگ‌تر از صفر باشد.`,
        messageEn: `Resistor ${comp.label} value must be greater than zero.`,
        componentIds: [comp.id],
      });
    }
  }

  // Detect direct short circuit across a voltage source via Union-Find of zero-ohm elements
  const shortUf = new UnionFind();
  for (const comp of circuit.components) {
    if (comp.type === 'switch' && (comp.props?.closed ?? true)) {
      const n1 = topo.pinToNode.get(`${comp.id}:1`);
      const n2 = topo.pinToNode.get(`${comp.id}:2`);
      if (n1 !== undefined && n2 !== undefined) shortUf.union(`n:${n1}`, `n:${n2}`);
    } else if (comp.type === 'ammeter') {
      const n1 = topo.pinToNode.get(`${comp.id}:1`);
      const n2 = topo.pinToNode.get(`${comp.id}:2`);
      if (n1 !== undefined && n2 !== undefined) shortUf.union(`n:${n1}`, `n:${n2}`);
    }
  }
  for (const comp of circuit.components) {
    if (comp.type === 'dc_source' || comp.type === 'ac_source') {
      const n1 = topo.pinToNode.get(`${comp.id}:1`);
      const n2 = topo.pinToNode.get(`${comp.id}:2`);
      if (n1 !== undefined && n2 !== undefined && shortUf.find(`n:${n1}`) === shortUf.find(`n:${n2}`)) {
        issues.push({
          id: `short-${comp.id}`,
          severity: 'error',
          code: 'SHORT_CIRCUIT',
          messageFa: `اتصال کوتاه! دو سر منبع ${comp.label} بدون مقاومت به یکدیگر متصل شده‌اند.`,
          messageEn: `Short circuit! Terminals of source ${comp.label} are directly shorted with zero resistance.`,
          componentIds: [comp.id],
        });
      }
    }
  }

  // Check if a voltage source has zero connected path (open circuit)
  if (hasSource && hasGround && floatingComps.length > 0 && circuit.components.length >= 2) {
    const anyActivePath = circuit.components.some(
      (c) =>
        (c.type === 'dc_source' || c.type === 'ac_source') &&
        !floatingComps.includes(c.id)
    );
    if (!anyActivePath) {
      issues.push({
        id: 'open-circuit',
        severity: 'warning',
        code: 'OPEN_CIRCUIT',
        messageFa: 'مسیر بسته برای منبع وجود ندارد (مدار باز).',
        messageEn: 'No closed current loop exists for the source (open circuit).',
      });
    }
  }

  return issues;
}
