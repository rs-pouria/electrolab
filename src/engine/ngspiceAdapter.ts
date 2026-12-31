import { mnaEngine } from './mnaSolver';
import { AcSweepConfig, AnalysisMode, CircuitData, ISimulationEngine, SimulationResult, TransientConfig } from './types';

/**
 * Pluggable ngspice-WebAssembly Engine Adapter (Phase 2 Integration Point).
 *
 * Evaluated open-source packages:
 * - `@o.z/ngspice-wasm` (BSD-3-Clause, ~7.3 MB unpacked) — Recommended lightweight WASM target
 * - `eecircuit-engine` (MIT, ~50.5 MB unpacked) — Mature Emscripten ngspice build used by EEcircuit & tscircuit
 *
 * Both accept the EXACT standard SPICE netlist produced by `src/engine/netlist.ts`.
 * In Phase 1 (MVP), ElectroLab defaults to the zero-download MNA engine (< 30 KB)
 * and transparently exposes this adapter contract so Phase 2 can enable full
 * BSIM / PDK / subcircuit SPICE simulation without changing any UI or editor code.
 */
export interface NgspiceWasmModule {
  setNetList(netlist: string): void;
  runSim(): Promise<{ data: Array<{ name: string; values: number[] }> }>;
}

export class NgspiceWasmAdapter implements ISimulationEngine {
  readonly id = 'ngspice-wasm' as const;
  readonly name = 'ngspice-WASM (Adapter)';
  private loaded = false;

  isAvailable(): boolean {
    return this.loaded;
  }

  /**
   * Placeholder lazy-loader for Phase 2:
   * ```ts
   * const { Simulation } = await import('eecircuit-engine'); // or '@o.z/ngspice-wasm'
   * ```
   */
  async load(): Promise<boolean> {
    this.loaded = false;
    return false;
  }

  async simulate(
    circuit: CircuitData,
    mode: AnalysisMode,
    options?: { transient?: TransientConfig; ac?: AcSweepConfig }
  ): Promise<SimulationResult> {
    // Graceful fallback to verified MNA engine until ngspice WASM bundle is opted-in
    const res = mnaEngine.simulate(circuit, mode, options);
    return res;
  }
}

export const ngspiceAdapter = new NgspiceWasmAdapter();
