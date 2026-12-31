import { generateSpiceNetlist } from './netlist';
import { buildTopology, runErcChecks } from './topology';
import {
  AcSweepConfig,
  AcSweepResult,
  AnalysisMode,
  CircuitData,
  ComponentInstance,
  ComponentResult,
  ISimulationEngine,
  SimulationResult,
  TopologyInfo,
  TransientConfig,
  TransientResult,
} from './types';

const GMIN = 1e-12;
const SWITCH_ON_R = 1e-3;
const SWITCH_OFF_R = 1e9;
const AMMETER_R = 1e-3;
const VOLTMETER_R = 1e9;
const INDUCTOR_DCR = 0.05;
const SOURCE_R_SHORT_GUARD = 1e-4;

/** Real Gaussian elimination with partial pivoting */
function solveLinearReal(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  if (n === 0) return [];
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-15) {
      // Try tiny diagonal stabilization for floating sub-circuits
      M[col][col] = 1e-12;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-18) return null;

    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    x[i] = sum / M[i][i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

interface Complex {
  re: number;
  im: number;
}

const cAdd = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
const cSub = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
const cMul = (a: Complex, b: Complex): Complex => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
const cDiv = (a: Complex, b: Complex): Complex => {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-30) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
};
const cAbs = (a: Complex): number => Math.hypot(a.re, a.im);

/** Complex Gaussian elimination with partial pivoting for AC Sweep */
function solveLinearComplex(A: Complex[][], b: Complex[]): Complex[] | null {
  const n = b.length;
  if (n === 0) return [];
  const M: Complex[][] = A.map((row, i) => [...row.map((c) => ({ ...c })), { ...b[i] }]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = cAbs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = cAbs(M[row][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-18) {
      M[col][col] = { re: 1e-12, im: 0 };
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    if (cAbs(pivot) < 1e-24) return null;

    for (let row = col + 1; row < n; row++) {
      const factor = cDiv(M[row][col], pivot);
      if (factor.re === 0 && factor.im === 0) continue;
      for (let j = col; j <= n; j++) {
        M[row][j] = cSub(M[row][j], cMul(factor, M[col][j]));
      }
    }
  }

  const x: Complex[] = new Array(n).fill(null).map(() => ({ re: 0, im: 0 }));
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum = cSub(sum, cMul(M[i][j], x[j]));
    }
    x[i] = cDiv(sum, M[i][i]);
  }
  return x;
}

/** Evaluates AC / Signal Generator voltage at time t */
function evalSignalSource(comp: ComponentInstance, t: number): number {
  const amp = comp.props?.amplitude ?? comp.value ?? 5;
  const freq = Math.max(1e-6, comp.props?.frequency ?? 50);
  const offset = comp.props?.offset ?? 0;
  const wf = comp.props?.waveform ?? 'sine';
  const duty = Math.min(0.99, Math.max(0.01, comp.props?.duty ?? 0.5));
  const phase = ((t * freq) % 1 + 1) % 1;

  switch (wf) {
    case 'sine':
      return offset + amp * Math.sin(2 * Math.PI * freq * t);
    case 'square':
      return offset + (phase < duty ? amp : -amp);
    case 'pulse':
      return offset + (phase < duty ? amp : 0);
    case 'triangle':
      if (phase < 0.25) return offset + amp * (phase * 4);
      if (phase < 0.75) return offset + amp * (2 - phase * 4);
      return offset + amp * (phase * 4 - 4);
    default:
      return offset + amp * Math.sin(2 * Math.PI * freq * t);
  }
}

/** Smooth piecewise-linearized diode conductance & equivalent current source for Newton-Raphson */
function diodeCompanion(
  vd: number,
  vf: number,
  rOn = 4,
  rOff = 1e8,
  vz?: number
): { g: number; iEq: number; current: number } {
  // Smooth knee using soft exponential blend near Vf (and optional Zener breakdown -Vz)
  const clampedVd = Math.max(-50, Math.min(50, vd));
  if (vz !== undefined && clampedVd < -vz) {
    // Zener reverse breakdown region
    const g = 1 / 5; // 5 ohm dynamic Zener impedance
    const current = -(Math.abs(clampedVd) - vz) * g - vz / rOff;
    const iEq = current - g * clampedVd;
    return { g, iEq, current };
  }
  if (clampedVd > vf) {
    const g = 1 / rOn;
    const current = (clampedVd - vf) * g + vf / rOff;
    const iEq = current - g * clampedVd;
    return { g, iEq, current };
  }
  const g = 1 / rOff;
  const current = clampedVd * g;
  return { g, iEq: 0, current };
}

interface ReactiveState {
  capPrevV: Map<string, number>;
  indPrevI: Map<string, number>;
}

/** Builds and solves one MNA operating point (DC or one Transient time step) */
function solveOperatingPoint(
  circuit: CircuitData,
  topo: TopologyInfo,
  options: {
    t: number;
    dt?: number; // present in transient mode
    reactive?: ReactiveState;
    prevX?: number[];
    gmin?: number;
  }
): {
  x: number[];
  nodeMap: Map<number, number>;
  vSourceIndices: Map<string, number>;
  converged: boolean;
  opampStates: Map<string, number>;
} | null {
  const { t, dt, reactive, gmin = GMIN } = options;
  const nodeMap = new Map<number, number>();
  topo.nodes.forEach((n, idx) => nodeMap.set(n, idx));
  const numNodes = topo.nodes.length;

  // Auxiliary current variables for ideal voltage sources, op-amps, and inductors (in transient/DC)
  const vSourceIndices = new Map<string, number>();
  let numAux = 0;
  for (const comp of circuit.components) {
    if (comp.type === 'dc_source' || comp.type === 'ac_source' || comp.type === 'opamp') {
      vSourceIndices.set(comp.id, numNodes + numAux);
      numAux++;
    }
  }
  const dim = numNodes + numAux;
  if (dim === 0) {
    return { x: [], nodeMap, vSourceIndices, converged: true, opampStates: new Map() };
  }

  let x = options.prevX && options.prevX.length === dim ? [...options.prevX] : new Array<number>(dim).fill(0);
  const opampStates = new Map<string, number>();
  let converged = false;

  const getNodeV = (vec: number[], n: number | undefined): number => {
    if (n === undefined || n === 0) return 0;
    const idx = nodeMap.get(n);
    return idx !== undefined ? vec[idx] : 0;
  };

  const maxIter = 45;
  for (let iter = 0; iter < maxIter; iter++) {
    const A: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
    const b: number[] = new Array<number>(dim).fill(0);

    const stampG = (n1: number | undefined, n2: number | undefined, g: number) => {
      const i1 = n1 && n1 !== 0 ? nodeMap.get(n1) : undefined;
      const i2 = n2 && n2 !== 0 ? nodeMap.get(n2) : undefined;
      if (i1 !== undefined) A[i1][i1] += g;
      if (i2 !== undefined) A[i2][i2] += g;
      if (i1 !== undefined && i2 !== undefined) {
        A[i1][i2] -= g;
        A[i2][i1] -= g;
      }
    };

    const stampI = (nFrom: number | undefined, nTo: number | undefined, current: number) => {
      const i1 = nFrom && nFrom !== 0 ? nodeMap.get(nFrom) : undefined;
      const i2 = nTo && nTo !== 0 ? nodeMap.get(nTo) : undefined;
      if (i1 !== undefined) b[i1] -= current;
      if (i2 !== undefined) b[i2] += current;
    };

    // Baseline Gmin to ground on all nodes to guarantee non-singular matrix on floating nodes
    for (let i = 0; i < numNodes; i++) {
      A[i][i] += gmin;
    }

    for (const comp of circuit.components) {
      const pinN = (pid: string) => topo.pinToNode.get(`${comp.id}:${pid}`);

      switch (comp.type) {
        case 'ground':
          break;
        case 'resistor': {
          const r = Math.max(comp.value, 1e-4);
          stampG(pinN('1'), pinN('2'), 1 / r);
          break;
        }
        case 'potentiometer': {
          const total = Math.max(comp.value, 1e-3);
          const w = Math.min(0.999, Math.max(0.001, comp.props?.wiper ?? 0.5));
          stampG(pinN('1'), pinN('w'), 1 / (total * w));
          stampG(pinN('w'), pinN('2'), 1 / (total * (1 - w)));
          break;
        }
        case 'switch': {
          const r = comp.props?.closed ?? true ? SWITCH_ON_R : SWITCH_OFF_R;
          stampG(pinN('1'), pinN('2'), 1 / r);
          break;
        }
        case 'voltmeter': {
          stampG(pinN('1'), pinN('2'), 1 / VOLTMETER_R);
          break;
        }
        case 'ammeter': {
          stampG(pinN('1'), pinN('2'), 1 / AMMETER_R);
          break;
        }
        case 'capacitor': {
          const c = Math.max(comp.value, 1e-15);
          if (dt && dt > 0 && reactive) {
            // Backward Euler companion model: G = C/dt, Ieq = (C/dt)*Vprev (from pin2 to pin1)
            const g = c / dt;
            const vPrev = reactive.capPrevV.get(comp.id) ?? 0;
            const iEq = g * vPrev;
            stampG(pinN('1'), pinN('2'), g);
            stampI(pinN('2'), pinN('1'), iEq);
          } else {
            // DC: open circuit (tiny leakage for convergence)
            stampG(pinN('1'), pinN('2'), gmin);
          }
          break;
        }
        case 'inductor': {
          const l = Math.max(comp.value, 1e-12);
          if (dt && dt > 0 && reactive) {
            // Backward Euler companion model with small DCR
            const g = 1 / (l / dt + INDUCTOR_DCR);
            const iPrev = reactive.indPrevI.get(comp.id) ?? 0;
            const iEq = iPrev * ((l / dt) * g);
            stampG(pinN('1'), pinN('2'), g);
            stampI(pinN('1'), pinN('2'), iEq);
          } else {
            stampG(pinN('1'), pinN('2'), 1 / INDUCTOR_DCR);
          }
          break;
        }
        case 'dc_source': {
          const k = vSourceIndices.get(comp.id)!;
          const n1 = pinN('1');
          const n2 = pinN('2');
          const i1 = n1 && n1 !== 0 ? nodeMap.get(n1) : undefined;
          const i2 = n2 && n2 !== 0 ? nodeMap.get(n2) : undefined;
          if (i1 !== undefined) {
            A[i1][k] += 1;
            A[k][i1] += 1;
          }
          if (i2 !== undefined) {
            A[i2][k] -= 1;
            A[k][i2] -= 1;
          }
          // Tiny internal resistance prevents hard singularity on ideal voltage source short
          A[k][k] -= SOURCE_R_SHORT_GUARD;
          b[k] += comp.value;
          break;
        }
        case 'ac_source': {
          const k = vSourceIndices.get(comp.id)!;
          const n1 = pinN('1');
          const n2 = pinN('2');
          const i1 = n1 && n1 !== 0 ? nodeMap.get(n1) : undefined;
          const i2 = n2 && n2 !== 0 ? nodeMap.get(n2) : undefined;
          if (i1 !== undefined) {
            A[i1][k] += 1;
            A[k][i1] += 1;
          }
          if (i2 !== undefined) {
            A[i2][k] -= 1;
            A[k][i2] -= 1;
          }
          A[k][k] -= SOURCE_R_SHORT_GUARD;
          const vVal = dt ? evalSignalSource(comp, t) : comp.props?.offset ?? 0;
          b[k] += vVal;
          break;
        }
        case 'current_source': {
          // Current flows out of pin 1 ('OUT'), into pin 2 ('IN')
          stampI(pinN('2'), pinN('1'), comp.value);
          break;
        }
        case 'diode': {
          const n1 = pinN('1');
          const n2 = pinN('2');
          const vd = getNodeV(x, n1) - getNodeV(x, n2);
          const vf = comp.props?.vf ?? 0.7;
          const { g, iEq } = diodeCompanion(vd, vf, 5, 1e8);
          stampG(n1, n2, g);
          stampI(n1, n2, iEq);
          break;
        }
        case 'led': {
          const n1 = pinN('1');
          const n2 = pinN('2');
          const vd = getNodeV(x, n1) - getNodeV(x, n2);
          const vf = comp.props?.vf ?? comp.value ?? 2.0;
          const { g, iEq } = diodeCompanion(vd, vf, 10, 1e8);
          stampG(n1, n2, g);
          stampI(n1, n2, iEq);
          break;
        }
        case 'zener': {
          const n1 = pinN('1');
          const n2 = pinN('2');
          const vd = getNodeV(x, n1) - getNodeV(x, n2);
          const vf = comp.props?.vf ?? 0.7;
          const vz = Math.max(0.5, comp.props?.vz ?? comp.value ?? 5.1);
          const { g, iEq } = diodeCompanion(vd, vf, 5, 1e8, vz);
          stampG(n1, n2, g);
          stampI(n1, n2, iEq);
          break;
        }
        case 'npn': {
          const nb = pinN('b');
          const nc = pinN('c');
          const ne = pinN('e');
          const vbe = getNodeV(x, nb) - getNodeV(x, ne);
          const vce = getNodeV(x, nc) - getNodeV(x, ne);
          const vth = comp.props?.vf ?? 0.7;
          const beta = Math.max(10, comp.props?.beta ?? comp.value ?? 100);
          const be = diodeCompanion(vbe, vth, 25, 1e8);
          stampG(nb, ne, be.g);
          stampI(nb, ne, be.iEq);
          if (vbe > vth) {
            const ib = Math.max(0, be.current);
            const icMax = beta * ib;
            if (vce < 0.25) {
              const gSat = Math.max(1e-5, icMax / 0.25);
              stampG(nc, ne, gSat);
            } else {
              stampG(nc, ne, 1e-6);
              stampI(nc, ne, icMax);
            }
          } else {
            stampG(nc, ne, 1e-7);
          }
          break;
        }
        case 'pnp': {
          const nb = pinN('b');
          const nc = pinN('c');
          const ne = pinN('e');
          const veb = getNodeV(x, ne) - getNodeV(x, nb);
          const vec = getNodeV(x, ne) - getNodeV(x, nc);
          const vth = comp.props?.vf ?? 0.7;
          const beta = Math.max(10, comp.props?.beta ?? comp.value ?? 100);
          const eb = diodeCompanion(veb, vth, 25, 1e8);
          stampG(ne, nb, eb.g);
          stampI(ne, nb, eb.iEq);
          if (veb > vth) {
            const ib = Math.max(0, eb.current);
            const icMax = beta * ib;
            if (vec < 0.25) {
              const gSat = Math.max(1e-5, icMax / 0.25);
              stampG(ne, nc, gSat);
            } else {
              stampG(ne, nc, 1e-6);
              stampI(ne, nc, icMax);
            }
          } else {
            stampG(ne, nc, 1e-7);
          }
          break;
        }
        case 'mosfet': {
          const ng = pinN('g');
          const nd = pinN('d');
          const ns = pinN('s');
          const vgs = getNodeV(x, ng) - getNodeV(x, ns);
          const vds = getNodeV(x, nd) - getNodeV(x, ns);
          const vth = comp.props?.vth ?? comp.value ?? 2.0;
          const kn = comp.props?.kn ?? 0.05;
          // Insulated gate (huge resistance)
          stampG(ng, ns, 1e-10);
          if (vgs > vth && vds >= 0) {
            const vov = vgs - vth;
            let ids: number;
            let gds: number;
            if (vds < vov) {
              // Triode region
              ids = kn * (vov * vds - 0.5 * vds * vds);
              gds = Math.max(1e-6, kn * (vov - vds));
            } else {
              // Saturation region
              ids = 0.5 * kn * vov * vov * (1 + 0.02 * vds);
              gds = Math.max(1e-6, 0.5 * kn * vov * vov * 0.02);
            }
            const iEq = ids - gds * vds;
            stampG(nd, ns, gds);
            stampI(nd, ns, iEq);
          } else {
            stampG(nd, ns, 1e-7);
          }
          break;
        }
        case 'opamp': {
          const k = vSourceIndices.get(comp.id)!;
          const np = pinN('inp');
          const nn = pinN('inn');
          const no = pinN('out');
          const vp = getNodeV(x, np);
          const vn = getNodeV(x, nn);
          const vsat = comp.props?.vsat ?? comp.value ?? 15;
          const gain = comp.props?.gain ?? 1e4;
          // Input impedance
          stampG(np, nn, 1e-8);
          const io = no && no !== 0 ? nodeMap.get(no) : undefined;
          const ip = np && np !== 0 ? nodeMap.get(np) : undefined;
          const inn = nn && nn !== 0 ? nodeMap.get(nn) : undefined;

          if (io !== undefined) {
            A[io][k] += 1;
            A[k][io] += 1;
          }
          const rawV = gain * (vp - vn);
          if (rawV > vsat && iter > 2) {
            b[k] += vsat;
            opampStates.set(comp.id, vsat);
          } else if (rawV < -vsat && iter > 2) {
            b[k] += -vsat;
            opampStates.set(comp.id, -vsat);
          } else {
            if (ip !== undefined) A[k][ip] -= gain;
            if (inn !== undefined) A[k][inn] += gain;
            A[k][k] -= 1; // small output stability term
            opampStates.set(comp.id, Math.max(-vsat, Math.min(vsat, rawV)));
          }
          break;
        }
      }
    }

    const nextX = solveLinearReal(A, b);
    if (!nextX) return null;

    // Damped update for rock-solid convergence on diodes / transistors / op-amps
    const hasNonlinear = circuit.components.some((c) =>
      ['diode', 'led', 'zener', 'npn', 'pnp', 'mosfet', 'opamp'].includes(c.type)
    );
    const alpha = hasNonlinear ? 0.5 : 1.0;

    let maxDiff = 0;
    for (let i = 0; i < dim; i++) {
      const updated = hasNonlinear ? x[i] + alpha * (nextX[i] - x[i]) : nextX[i];
      maxDiff = Math.max(maxDiff, Math.abs(updated - x[i]));
      x[i] = updated;
    }

    if (maxDiff < 1e-6 || !hasNonlinear) {
      converged = true;
      break;
    }
  }

  return { x, nodeMap, vSourceIndices, converged, opampStates };
}

/** Computes detailed Voltage, Current, Power and status for every component from solution vector x */
function extractComponentMetrics(
  circuit: CircuitData,
  topo: TopologyInfo,
  x: number[],
  nodeMap: Map<number, number>,
  vSourceIndices: Map<string, number>,
  dt?: number,
  reactive?: ReactiveState
): {
  nodeVoltages: Record<number, number>;
  components: Record<string, ComponentResult>;
  wireVoltages: Record<string, number>;
  wireCurrents: Record<string, number>;
  totalSuppliedPower: number;
} {
  const getNodeV = (n: number | undefined): number => {
    if (n === undefined || n === 0) return 0;
    const idx = nodeMap.get(n);
    return idx !== undefined ? x[idx] : 0;
  };

  const nodeVoltages: Record<number, number> = { 0: 0 };
  for (const n of topo.nodes) {
    nodeVoltages[n] = getNodeV(n);
  }

  const components: Record<string, ComponentResult> = {};
  const nodeMaxCurrent = new Map<number, number>();
  const recordNodeCurrent = (n: number | undefined, mag: number) => {
    if (n === undefined) return;
    nodeMaxCurrent.set(n, Math.max(nodeMaxCurrent.get(n) ?? 0, Math.abs(mag)));
  };

  let totalSuppliedPower = 0;

  for (const comp of circuit.components) {
    const pinVoltages: Record<string, number> = {};
    let voltage = 0;
    let current = 0;
    let power = 0;
    let brightness: number | undefined;
    let region: string | undefined;

    const pinN = (pid: string) => topo.pinToNode.get(`${comp.id}:${pid}`);

    switch (comp.type) {
      case 'ground':
        pinVoltages['1'] = 0;
        break;
      case 'resistor': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        current = voltage / Math.max(comp.value, 1e-4);
        power = voltage * current;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'potentiometer': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        const vw = getNodeV(pinN('w'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        pinVoltages['w'] = vw;
        const w = Math.min(0.999, Math.max(0.001, comp.props?.wiper ?? 0.5));
        const i1 = (v1 - vw) / (comp.value * w);
        const i2 = (vw - v2) / (comp.value * (1 - w));
        voltage = v1 - v2;
        current = i1;
        power = (v1 - vw) * i1 + (vw - v2) * i2;
        recordNodeCurrent(pinN('1'), i1);
        recordNodeCurrent(pinN('2'), i2);
        recordNodeCurrent(pinN('w'), Math.abs(i1 - i2));
        break;
      }
      case 'switch': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        const r = comp.props?.closed ?? true ? SWITCH_ON_R : SWITCH_OFF_R;
        current = voltage / r;
        power = voltage * current;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'voltmeter': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        current = voltage / VOLTMETER_R;
        power = voltage * current;
        break;
      }
      case 'ammeter': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        current = voltage / AMMETER_R;
        power = voltage * current;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'capacitor': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        if (dt && dt > 0 && reactive) {
          const vPrev = reactive.capPrevV.get(comp.id) ?? 0;
          current = (comp.value * (voltage - vPrev)) / dt;
        } else {
          current = voltage * GMIN;
        }
        power = voltage * current;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'inductor': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        if (dt && dt > 0 && reactive) {
          const iPrev = reactive.indPrevI.get(comp.id) ?? 0;
          const l = Math.max(comp.value, 1e-12);
          current = (voltage + (l / dt) * iPrev) / (l / dt + INDUCTOR_DCR);
        } else {
          current = voltage / INDUCTOR_DCR;
        }
        power = voltage * current;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'dc_source':
      case 'ac_source': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        const k = vSourceIndices.get(comp.id);
        // MNA branch current flows from pin1 to pin2 inside source (negative when supplying)
        current = k !== undefined ? x[k] : 0;
        power = voltage * current;
        if (power < 0) totalSuppliedPower += -power;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'current_source': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        current = comp.value;
        power = -voltage * current;
        if (power < 0) totalSuppliedPower += -power;
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'diode': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        const vf = comp.props?.vf ?? 0.7;
        current = diodeCompanion(voltage, vf, 5, 1e8).current;
        power = voltage * current;
        region = voltage > vf ? 'ON' : 'OFF';
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'led': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        const vf = comp.props?.vf ?? comp.value ?? 2.0;
        current = diodeCompanion(voltage, vf, 10, 1e8).current;
        power = voltage * current;
        brightness = current > 0.0005 ? Math.min(1, current / 0.02) : 0;
        region = current > 0.0005 ? (current > 0.03 ? 'OVERLOAD' : 'ON') : 'OFF';
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'zener': {
        const v1 = getNodeV(pinN('1'));
        const v2 = getNodeV(pinN('2'));
        pinVoltages['1'] = v1;
        pinVoltages['2'] = v2;
        voltage = v1 - v2;
        const vf = comp.props?.vf ?? 0.7;
        const vz = Math.max(0.5, comp.props?.vz ?? comp.value ?? 5.1);
        current = diodeCompanion(voltage, vf, 5, 1e8, vz).current;
        power = voltage * current;
        region = voltage < -vz ? 'BREAKDOWN' : voltage > vf ? 'FORWARD' : 'BLOCKING';
        recordNodeCurrent(pinN('1'), current);
        recordNodeCurrent(pinN('2'), current);
        break;
      }
      case 'npn': {
        const vb = getNodeV(pinN('b'));
        const vc = getNodeV(pinN('c'));
        const ve = getNodeV(pinN('e'));
        pinVoltages['b'] = vb;
        pinVoltages['c'] = vc;
        pinVoltages['e'] = ve;
        const vbe = vb - ve;
        const vce = vc - ve;
        const vth = comp.props?.vf ?? 0.7;
        const beta = Math.max(10, comp.props?.beta ?? comp.value ?? 100);
        const ib = diodeCompanion(vbe, vth, 25, 1e8).current;
        const icMax = beta * Math.max(0, ib);
        const ic = vbe > vth ? (vce < 0.25 ? Math.max(1e-5, icMax / 0.25) * Math.max(0, vce) : icMax) : 0;
        voltage = vce;
        current = ic;
        power = vce * ic + vbe * ib;
        region = vbe <= vth ? 'CUTOFF' : vce < 0.25 ? 'SATURATION' : 'ACTIVE';
        recordNodeCurrent(pinN('c'), ic);
        recordNodeCurrent(pinN('e'), ic + ib);
        recordNodeCurrent(pinN('b'), ib);
        break;
      }
      case 'pnp': {
        const vb = getNodeV(pinN('b'));
        const vc = getNodeV(pinN('c'));
        const ve = getNodeV(pinN('e'));
        pinVoltages['b'] = vb;
        pinVoltages['c'] = vc;
        pinVoltages['e'] = ve;
        const veb = ve - vb;
        const vec = ve - vc;
        const vth = comp.props?.vf ?? 0.7;
        const beta = Math.max(10, comp.props?.beta ?? comp.value ?? 100);
        const ib = diodeCompanion(veb, vth, 25, 1e8).current;
        const icMax = beta * Math.max(0, ib);
        const ic = veb > vth ? (vec < 0.25 ? Math.max(1e-5, icMax / 0.25) * Math.max(0, vec) : icMax) : 0;
        voltage = vec;
        current = ic;
        power = vec * ic + veb * ib;
        region = veb <= vth ? 'CUTOFF' : vec < 0.25 ? 'SATURATION' : 'ACTIVE';
        recordNodeCurrent(pinN('c'), ic);
        recordNodeCurrent(pinN('e'), ic + ib);
        recordNodeCurrent(pinN('b'), ib);
        break;
      }
      case 'mosfet': {
        const vg = getNodeV(pinN('g'));
        const vd = getNodeV(pinN('d'));
        const vs = getNodeV(pinN('s'));
        pinVoltages['g'] = vg;
        pinVoltages['d'] = vd;
        pinVoltages['s'] = vs;
        const vgs = vg - vs;
        const vds = vd - vs;
        const vth = comp.props?.vth ?? comp.value ?? 2.0;
        const kn = comp.props?.kn ?? 0.05;
        if (vgs > vth && vds >= 0) {
          const vov = vgs - vth;
          current = vds < vov ? kn * (vov * vds - 0.5 * vds * vds) : 0.5 * kn * vov * vov;
          region = vds < vov ? 'TRIODE' : 'SATURATION';
        } else {
          current = 0;
          region = 'CUTOFF';
        }
        voltage = vds;
        power = vds * current;
        recordNodeCurrent(pinN('d'), current);
        recordNodeCurrent(pinN('s'), current);
        break;
      }
      case 'opamp': {
        const vp = getNodeV(pinN('inp'));
        const vn = getNodeV(pinN('inn'));
        const vo = getNodeV(pinN('out'));
        pinVoltages['inp'] = vp;
        pinVoltages['inn'] = vn;
        pinVoltages['out'] = vo;
        voltage = vo;
        const k = vSourceIndices.get(comp.id);
        current = k !== undefined ? -x[k] : 0;
        power = Math.abs(voltage * current);
        const vsat = comp.props?.vsat ?? comp.value ?? 15;
        region = Math.abs(vo) >= vsat - 0.01 ? 'SATURATED' : 'LINEAR';
        recordNodeCurrent(pinN('out'), current);
        break;
      }
    }

    components[comp.id] = {
      componentId: comp.id,
      voltage,
      current,
      power,
      pinVoltages,
      brightness,
      region,
    };
  }

  const wireVoltages: Record<string, number> = {};
  const wireCurrents: Record<string, number> = {};
  for (const wire of circuit.wires) {
    const n = topo.wireToNode.get(wire.id);
    wireVoltages[wire.id] = n !== undefined ? getNodeV(n) : 0;
    wireCurrents[wire.id] = n !== undefined ? nodeMaxCurrent.get(n) ?? 0 : 0;
  }

  return { nodeVoltages, components, wireVoltages, wireCurrents, totalSuppliedPower };
}

/** Runs Transient Analysis using Backward Euler companion models */
function runTransient(
  circuit: CircuitData,
  topo: TopologyInfo,
  config: TransientConfig
): TransientResult {
  const stopTime = Math.max(1e-6, config.stopTime);
  const steps = config.timeStep > 0 ? Math.min(800, Math.max(40, Math.round(stopTime / config.timeStep))) : 240;
  const dt = stopTime / steps;

  const times: number[] = [];
  const nodeVoltages: Record<string, number[]> = {};
  const componentCurrents: Record<string, number[]> = {};
  const componentVoltages: Record<string, number[]> = {};

  for (const n of topo.nodes) {
    nodeVoltages[`N${n}`] = [];
  }
  for (const c of circuit.components) {
    if (c.type !== 'ground') {
      componentCurrents[c.id] = [];
      componentVoltages[c.id] = [];
    }
  }

  const reactive: ReactiveState = {
    capPrevV: new Map(),
    indPrevI: new Map(),
  };

  let prevX: number[] | undefined;

  for (let s = 0; s <= steps; s++) {
    const t = s * dt;
    const sol = solveOperatingPoint(circuit, topo, { t, dt, reactive, prevX });
    if (!sol) break;
    prevX = sol.x;

    const metrics = extractComponentMetrics(circuit, topo, sol.x, sol.nodeMap, sol.vSourceIndices, dt, reactive);

    // Update reactive memory for next step
    for (const c of circuit.components) {
      if (c.type === 'capacitor') {
        reactive.capPrevV.set(c.id, metrics.components[c.id]?.voltage ?? 0);
      } else if (c.type === 'inductor') {
        reactive.indPrevI.set(c.id, metrics.components[c.id]?.current ?? 0);
      }
    }

    times.push(t);
    for (const n of topo.nodes) {
      nodeVoltages[`N${n}`].push(metrics.nodeVoltages[n] ?? 0);
    }
    for (const c of circuit.components) {
      if (c.type !== 'ground') {
        componentCurrents[c.id].push(metrics.components[c.id]?.current ?? 0);
        componentVoltages[c.id].push(metrics.components[c.id]?.voltage ?? 0);
      }
    }
  }

  return { times, nodeVoltages, componentCurrents, componentVoltages };
}

/** Runs exact Complex MNA AC Sweep (Frequency Response / Bode Plot) */
function runAcSweep(
  circuit: CircuitData,
  topo: TopologyInfo,
  config: AcSweepConfig
): AcSweepResult {
  const fStart = Math.max(0.01, config.startFreq);
  const fStop = Math.max(fStart * 10, config.stopFreq);
  const ppd = Math.min(50, Math.max(5, config.pointsPerDecade));
  const decades = Math.log10(fStop / fStart);
  const totalPoints = Math.min(300, Math.max(20, Math.round(decades * ppd)));

  const nodeMap = new Map<number, number>();
  topo.nodes.forEach((n, idx) => nodeMap.set(n, idx));
  const numNodes = topo.nodes.length;

  const vSourceIndices = new Map<string, number>();
  let numAux = 0;
  for (const c of circuit.components) {
    if (c.type === 'ac_source' || c.type === 'dc_source' || c.type === 'opamp') {
      vSourceIndices.set(c.id, numNodes + numAux);
      numAux++;
    }
  }
  const dim = numNodes + numAux;

  // Prefer an AC source as excitation; fall back to first DC source so RC filters work automatically
  const acSource =
    circuit.components.find((c) => c.type === 'ac_source') ??
    circuit.components.find((c) => c.type === 'dc_source');
  const acAmp = acSource ? Math.max(1e-6, acSource.props?.amplitude ?? (acSource.type === 'ac_source' ? acSource.value : 1)) : 1;

  const frequencies: number[] = [];
  const magnitudeDb: Record<string, number[]> = {};
  const phaseDeg: Record<string, number[]> = {};
  for (const n of topo.nodes) {
    magnitudeDb[`N${n}`] = [];
    phaseDeg[`N${n}`] = [];
  }

  for (let i = 0; i <= totalPoints; i++) {
    const freq = fStart * Math.pow(fStop / fStart, i / totalPoints);
    const omega = 2 * Math.PI * freq;
    frequencies.push(freq);

    const A: Complex[][] = Array.from({ length: dim }, () =>
      Array.from({ length: dim }, () => ({ re: 0, im: 0 }))
    );
    const b: Complex[] = Array.from({ length: dim }, () => ({ re: 0, im: 0 }));

    const stampY = (n1: number | undefined, n2: number | undefined, y: Complex) => {
      const i1 = n1 && n1 !== 0 ? nodeMap.get(n1) : undefined;
      const i2 = n2 && n2 !== 0 ? nodeMap.get(n2) : undefined;
      if (i1 !== undefined) A[i1][i1] = cAdd(A[i1][i1], y);
      if (i2 !== undefined) A[i2][i2] = cAdd(A[i2][i2], y);
      if (i1 !== undefined && i2 !== undefined) {
        A[i1][i2] = cSub(A[i1][i2], y);
        A[i2][i1] = cSub(A[i2][i1], y);
      }
    };

    for (let k = 0; k < numNodes; k++) {
      A[k][k] = cAdd(A[k][k], { re: GMIN, im: 0 });
    }

    for (const comp of circuit.components) {
      const pinN = (pid: string) => topo.pinToNode.get(`${comp.id}:${pid}`);
      switch (comp.type) {
        case 'resistor':
          stampY(pinN('1'), pinN('2'), { re: 1 / Math.max(comp.value, 1e-4), im: 0 });
          break;
        case 'potentiometer': {
          const w = Math.min(0.999, Math.max(0.001, comp.props?.wiper ?? 0.5));
          stampY(pinN('1'), pinN('w'), { re: 1 / (comp.value * w), im: 0 });
          stampY(pinN('w'), pinN('2'), { re: 1 / (comp.value * (1 - w)), im: 0 });
          break;
        }
        case 'capacitor':
          stampY(pinN('1'), pinN('2'), { re: 0, im: omega * Math.max(comp.value, 1e-15) });
          break;
        case 'inductor': {
          const z: Complex = { re: INDUCTOR_DCR, im: omega * Math.max(comp.value, 1e-12) };
          stampY(pinN('1'), pinN('2'), cDiv({ re: 1, im: 0 }, z));
          break;
        }
        case 'switch':
          stampY(pinN('1'), pinN('2'), { re: 1 / (comp.props?.closed ?? true ? SWITCH_ON_R : SWITCH_OFF_R), im: 0 });
          break;
        case 'ammeter':
          stampY(pinN('1'), pinN('2'), { re: 1 / AMMETER_R, im: 0 });
          break;
        case 'voltmeter':
          stampY(pinN('1'), pinN('2'), { re: 1 / VOLTMETER_R, im: 0 });
          break;
        case 'ac_source':
        case 'dc_source': {
          const k = vSourceIndices.get(comp.id)!;
          const n1 = pinN('1');
          const n2 = pinN('2');
          const i1 = n1 && n1 !== 0 ? nodeMap.get(n1) : undefined;
          const i2 = n2 && n2 !== 0 ? nodeMap.get(n2) : undefined;
          if (i1 !== undefined) {
            A[i1][k] = cAdd(A[i1][k], { re: 1, im: 0 });
            A[k][i1] = cAdd(A[k][i1], { re: 1, im: 0 });
          }
          if (i2 !== undefined) {
            A[i2][k] = cSub(A[i2][k], { re: 1, im: 0 });
            A[k][i2] = cSub(A[k][i2], { re: 1, im: 0 });
          }
          A[k][k] = cSub(A[k][k], { re: SOURCE_R_SHORT_GUARD, im: 0 });
          if (acSource && comp.id === acSource.id) {
            b[k] = { re: acAmp, im: 0 };
          }
          break;
        }
        case 'opamp': {
          const k = vSourceIndices.get(comp.id)!;
          const np = pinN('inp');
          const nn = pinN('inn');
          const no = pinN('out');
          const gain = comp.props?.gain ?? 1e4;
          const io = no && no !== 0 ? nodeMap.get(no) : undefined;
          const ip = np && np !== 0 ? nodeMap.get(np) : undefined;
          const inn = nn && nn !== 0 ? nodeMap.get(nn) : undefined;
          if (io !== undefined) {
            A[io][k] = cAdd(A[io][k], { re: 1, im: 0 });
            A[k][io] = cAdd(A[k][io], { re: 1, im: 0 });
          }
          if (ip !== undefined) A[k][ip] = cSub(A[k][ip], { re: gain, im: 0 });
          if (inn !== undefined) A[k][inn] = cAdd(A[k][inn], { re: gain, im: 0 });
          A[k][k] = cSub(A[k][k], { re: 1, im: 0 });
          break;
        }
        case 'diode':
        case 'led':
        case 'zener':
          stampY(pinN('1'), pinN('2'), { re: 1e-4, im: 0 });
          break;
      }
    }

    const sol = solveLinearComplex(A, b);
    for (const n of topo.nodes) {
      const idx = nodeMap.get(n)!;
      const v = sol ? sol[idx] : { re: 0, im: 0 };
      const ratio = cAbs(v) / acAmp;
      const db = 20 * Math.log10(Math.max(ratio, 1e-8));
      const deg = (Math.atan2(v.im, v.re) * 180) / Math.PI;
      magnitudeDb[`N${n}`].push(db);
      phaseDeg[`N${n}`].push(deg);
    }
  }

  // Auto-detect -3dB cutoff on the first non-source output node
  let cutoffFreq: number | undefined;
  const srcPin1 = acSource ? topo.pinToNode.get(`${acSource.id}:1`) : undefined;
  const outNode = topo.nodes.find((n) => n !== srcPin1) ?? topo.nodes[0];
  if (outNode !== undefined) {
    const mags = magnitudeDb[`N${outNode}`];
    if (mags && mags.length > 2) {
      const peakDb = Math.max(...mags);
      const target = peakDb - 3.01;
      for (let i = 1; i < mags.length; i++) {
        const prev = mags[i - 1];
        const cur = mags[i];
        if ((prev >= target && cur <= target) || (prev <= target && cur >= target)) {
          const frac = (target - prev) / (cur - prev || 1);
          cutoffFreq = frequencies[i - 1] * Math.pow(frequencies[i] / frequencies[i - 1], frac);
          break;
        }
      }
    }
  }

  return {
    frequencies,
    magnitudeDb,
    phaseDeg,
    cutoffFreq,
    sourceLabel: acSource?.label,
  };
}

/**
 * Primary built-in MNA simulation engine.
 * Fast, deterministic, zero-WASM-download, works completely offline in browser & Node.
 */
export class MnaSimulationEngine implements ISimulationEngine {
  readonly id = 'mna' as const;
  readonly name = 'ElectroLab MNA Solver';

  simulate(
    circuit: CircuitData,
    mode: AnalysisMode = 'dc',
    options?: { transient?: TransientConfig; ac?: AcSweepConfig }
  ): SimulationResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const topo = buildTopology(circuit);
    const issues = runErcChecks(circuit, topo);
    const netlist = generateSpiceNetlist(circuit, topo, mode, options?.transient, options?.ac);

    const nodeNamesObj: Record<number, string> = {};
    for (const [k, v] of topo.nodeNames.entries()) {
      nodeNamesObj[k] = v;
    }

    const emptyResult: SimulationResult = {
      ok: false,
      engine: 'mna',
      mode,
      elapsedMs: 0,
      nodeVoltages: { 0: 0 },
      nodeNames: nodeNamesObj,
      components: {},
      wireCurrents: {},
      wireVoltages: {},
      junctions: topo.junctions,
      issues,
      netlist,
      totalSuppliedPower: 0,
    };

    if (circuit.components.length === 0) {
      return { ...emptyResult, ok: true };
    }

    const hasGround = circuit.components.some((c) => c.type === 'ground');
    if (!hasGround) {
      return emptyResult;
    }

    // Always compute DC operating point first
    const dcSol = solveOperatingPoint(circuit, topo, { t: 0 });
    if (!dcSol) {
      issues.push({
        id: 'solver-fail',
        severity: 'error',
        code: 'CONVERGENCE_WARNING',
        messageFa: 'ماتریس مدار منفرد است (احتمالاً اتصال کوتاه یا گره ایزوله). لطفاً سیم‌کشی را بررسی کنید.',
        messageEn: 'Circuit matrix is singular (likely a short circuit or isolated node). Check wiring.',
      });
      return { ...emptyResult, issues, error: 'Matrix singular' };
    }

    const metrics = extractComponentMetrics(circuit, topo, dcSol.x, dcSol.nodeMap, dcSol.vSourceIndices);

    // Post-solve ERC diagnostics (LED overcurrent / reverse bias)
    for (const comp of circuit.components) {
      const res = metrics.components[comp.id];
      if (!res) continue;
      if (comp.type === 'led') {
        if (res.current > 0.03) {
          issues.push({
            id: `led-over-${comp.id}`,
            severity: 'warning',
            code: 'LED_OVERCURRENT',
            messageFa: `هشدار سوختن! جریان ${comp.label} برابر ${(res.current * 1000).toFixed(1)} mA است (بیشتر از 30 mA). یک مقاومت سری اضافه یا بزرگ‌تر کنید.`,
            messageEn: `Overcurrent warning! ${comp.label} current is ${(res.current * 1000).toFixed(1)} mA (> 30 mA). Add or increase a series resistor.`,
            componentIds: [comp.id],
          });
        } else if (res.voltage < -0.5) {
          issues.push({
            id: `led-rev-${comp.id}`,
            severity: 'info',
            code: 'LED_REVERSE',
            messageFa: `${comp.label} در بایاس معکوس است و روشن نمی‌شود. جهت آن را ۱۸۰° بچرخانید.`,
            messageEn: `${comp.label} is reverse-biased and will not light up. Rotate it 180°.`,
            componentIds: [comp.id],
          });
        }
      }
    }

    if (!dcSol.converged) {
      issues.push({
        id: 'conv-warn',
        severity: 'warning',
        code: 'CONVERGENCE_WARNING',
        messageFa: 'حل غیرخطی به تلرانس کامل نرسید؛ مقادیر تقریبی نمایش داده می‌شوند.',
        messageEn: 'Nonlinear solver reached iteration limit; showing approximate values.',
      });
    }

    // Calculate equivalent resistance seen by a single DC voltage source
    let equivalentResistance: number | undefined;
    const dcSources = circuit.components.filter((c) => c.type === 'dc_source');
    if (dcSources.length === 1 && !circuit.components.some((c) => c.type === 'ac_source')) {
      const srcRes = metrics.components[dcSources[0].id];
      if (srcRes && Math.abs(srcRes.current) > 1e-9) {
        equivalentResistance = Math.abs(srcRes.voltage / srcRes.current);
      }
    }

    // Run transient or AC sweep when requested (also auto-select smart defaults)
    let transient: TransientResult | undefined;
    let ac: AcSweepResult | undefined;

    if (mode === 'transient') {
      transient = runTransient(circuit, topo, options?.transient ?? inferTransientConfig(circuit));
    } else if (mode === 'ac') {
      ac = runAcSweep(circuit, topo, options?.ac ?? { startFreq: 1, stopFreq: 1e6, pointsPerDecade: 20 });
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    return {
      ok: true,
      engine: 'mna',
      mode,
      elapsedMs: Math.max(0.1, +(t1 - t0).toFixed(2)),
      nodeVoltages: metrics.nodeVoltages,
      nodeNames: nodeNamesObj,
      components: metrics.components,
      wireCurrents: metrics.wireCurrents,
      wireVoltages: metrics.wireVoltages,
      junctions: topo.junctions,
      issues,
      netlist,
      transient,
      ac,
      totalSuppliedPower: metrics.totalSuppliedPower,
      equivalentResistance,
    };
  }
}

/** Suggests a smart transient stopTime based on circuit RC time constant or AC frequency */
export function inferTransientConfig(circuit: CircuitData): TransientConfig {
  const ac = circuit.components.find((c) => c.type === 'ac_source');
  if (ac) {
    const f = Math.max(0.1, ac.props?.frequency ?? 50);
    const stop = Math.min(2, Math.max(1e-4, 4 / f));
    return { stopTime: stop, timeStep: 0 };
  }
  const r = circuit.components.find((c) => c.type === 'resistor');
  const c = circuit.components.find((c) => c.type === 'capacitor');
  if (r && c) {
    const tau = r.value * c.value;
    if (tau > 0 && Number.isFinite(tau)) {
      return { stopTime: Math.min(10, Math.max(1e-4, 5 * tau)), timeStep: 0 };
    }
  }
  const l = circuit.components.find((c) => c.type === 'inductor');
  if (r && l) {
    const tau = l.value / Math.max(r.value, 1e-3);
    if (tau > 0 && Number.isFinite(tau)) {
      return { stopTime: Math.min(10, Math.max(1e-4, 5 * tau)), timeStep: 0 };
    }
  }
  return { stopTime: 0.1, timeStep: 0 };
}

export const mnaEngine = new MnaSimulationEngine();
