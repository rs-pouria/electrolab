export type Language = 'fa' | 'en';
export type Theme = 'dark' | 'light';

export type ComponentType =
  | 'resistor'
  | 'potentiometer'
  | 'capacitor'
  | 'inductor'
  | 'dc_source'
  | 'ac_source'
  | 'current_source'
  | 'switch'
  | 'diode'
  | 'led'
  | 'zener'
  | 'npn'
  | 'pnp'
  | 'mosfet'
  | 'opamp'
  | 'ground'
  | 'voltmeter'
  | 'ammeter';

export type WaveformType = 'sine' | 'square' | 'triangle' | 'pulse';

export interface PinDef {
  id: string;
  label: string;
  /** Offset from component center in schematic units (snapped to 20px grid) */
  x: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface ComponentInstance {
  id: string;
  type: ComponentType;
  label: string;
  x: number;
  y: number;
  /** Rotation in degrees: 0, 90, 180, 270 */
  rotation: number;
  flipX?: boolean;
  /** Numeric value in base SI units (Ω, F, H, V, A) */
  value: number;
  /** Extra component-specific parameters */
  props?: {
    /** Potentiometer wiper ratio 0..1 */
    wiper?: number;
    /** Switch closed state */
    closed?: boolean;
    /** AC / Signal source frequency in Hz */
    frequency?: number;
    /** AC / Signal source amplitude (peak) in V */
    amplitude?: number;
    /** AC / Signal source DC offset in V */
    offset?: number;
    /** AC / Signal source waveform */
    waveform?: WaveformType;
    /** Pulse duty cycle 0..1 */
    duty?: number;
    /** LED color hex */
    ledColor?: string;
    /** Diode / LED forward voltage */
    vf?: number;
    /** Zener breakdown voltage */
    vz?: number;
    /** BJT current gain beta */
    beta?: number;
    /** MOSFET threshold voltage */
    vth?: number;
    /** MOSFET transconductance kn (A/V^2) */
    kn?: number;
    /** Op-amp rail voltage magnitude */
    vsat?: number;
    /** Op-amp open-loop gain */
    gain?: number;
  };
}

export interface Wire {
  id: string;
  points: Point[];
}

export interface CircuitData {
  id: string;
  name: string;
  updatedAt: number;
  components: ComponentInstance[];
  wires: Wire[];
}

export type AnalysisMode = 'dc' | 'transient' | 'ac';

export interface TransientConfig {
  /** Stop time in seconds */
  stopTime: number;
  /** Time step in seconds (0 = auto) */
  timeStep: number;
}

export interface AcSweepConfig {
  /** Start frequency in Hz */
  startFreq: number;
  /** Stop frequency in Hz */
  stopFreq: number;
  /** Number of points per decade */
  pointsPerDecade: number;
}

export type ErcSeverity = 'error' | 'warning' | 'info';

export interface ErcIssue {
  id: string;
  severity: ErcSeverity;
  code:
    | 'MISSING_GROUND'
    | 'SHORT_CIRCUIT'
    | 'OPEN_CIRCUIT'
    | 'FLOATING_PIN'
    | 'DANGLING_WIRE'
    | 'LED_OVERCURRENT'
    | 'LED_REVERSE'
    | 'NO_SOURCE'
    | 'CONVERGENCE_WARNING'
    | 'ZERO_RESISTANCE';
  messageFa: string;
  messageEn: string;
  componentIds?: string[];
  wireIds?: string[];
}

export interface ComponentResult {
  componentId: string;
  /** Voltage across component (pin0 - pin1 for 2-pin devices) */
  voltage: number;
  /** Current through component (entering pin0, leaving pin1) */
  current: number;
  /** Power dissipated (positive = absorbing, negative = supplying) */
  power: number;
  /** Individual pin node voltages */
  pinVoltages: Record<string, number>;
  /** Extra status (e.g., LED brightness 0..1, region for BJT/MOS) */
  brightness?: number;
  region?: string;
}

export interface TransientResult {
  times: number[];
  /** Node voltage waveforms keyed by node name (e.g. "N1", "N2") */
  nodeVoltages: Record<string, number[]>;
  /** Component current waveforms keyed by component ID */
  componentCurrents: Record<string, number[]>;
  /** Component voltage waveforms keyed by component ID */
  componentVoltages: Record<string, number[]>;
}

export interface AcSweepResult {
  frequencies: number[];
  /** Magnitude in dB for each node relative to reference source */
  magnitudeDb: Record<string, number[]>;
  /** Phase in degrees for each node */
  phaseDeg: Record<string, number[]>;
  /** Detected -3 dB cutoff frequency if applicable */
  cutoffFreq?: number;
  sourceLabel?: string;
}

export interface TopologyInfo {
  /** Mapping from "compId:pinId" to canonical node ID (0 = ground) */
  pinToNode: Map<string, number>;
  /** Mapping from wire ID to canonical node ID */
  wireToNode: Map<string, number>;
  /** Junction dots where 3+ connections meet */
  junctions: Point[];
  /** Total unique non-ground node IDs */
  nodes: number[];
  /** Human-readable node labels (0 => "GND", n => "N{n}") */
  nodeNames: Map<number, string>;
  /** Pin world positions */
  pinPositions: Map<string, Point>;
}

export interface SimulationResult {
  ok: boolean;
  engine: 'mna' | 'ngspice-wasm';
  mode: AnalysisMode;
  elapsedMs: number;
  /** Node ID -> DC Voltage (V) */
  nodeVoltages: Record<number, number>;
  /** Node ID -> label ("GND", "N1", ...) */
  nodeNames: Record<number, string>;
  /** Component ID -> DC metrics */
  components: Record<string, ComponentResult>;
  /** Wire ID -> approximate current magnitude for animation */
  wireCurrents: Record<string, number>;
  /** Wire ID -> node voltage */
  wireVoltages: Record<string, number>;
  /** Junction dots calculated from real electrical connectivity */
  junctions: Point[];
  /** Electrical Rule Check issues */
  issues: ErcIssue[];
  /** Generated standard SPICE netlist */
  netlist: string;
  /** Transient analysis waveform data */
  transient?: TransientResult;
  /** AC sweep Bode plot data */
  ac?: AcSweepResult;
  /** Total power supplied by sources (W) */
  totalSuppliedPower: number;
  /** Equivalent resistance seen by single DC source if applicable */
  equivalentResistance?: number;
  /** Error message if solver failed */
  error?: string;
}

export interface ISimulationEngine {
  readonly id: 'mna' | 'ngspice-wasm';
  readonly name: string;
  simulate(
    circuit: CircuitData,
    mode: AnalysisMode,
    options?: {
      transient?: TransientConfig;
      ac?: AcSweepConfig;
    }
  ): Promise<SimulationResult> | SimulationResult;
}

export interface ExperimentItem {
  id: string;
  category: 'basics' | 'reactive' | 'semiconductor' | 'opamp' | 'faults';
  titleFa: string;
  titleEn: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  recommendedMode: AnalysisMode;
  goalFa: string;
  goalEn: string;
  theoryFa: string;
  theoryEn: string;
  formula?: string;
  stepsFa: string[];
  stepsEn: string[];
  expectedFa: string;
  expectedEn: string;
  transientConfig?: TransientConfig;
  acConfig?: AcSweepConfig;
  circuit: Omit<CircuitData, 'id' | 'updatedAt'>;
}

export interface AssistantProposal {
  id: string;
  summaryFa: string;
  summaryEn: string;
  circuit: Omit<CircuitData, 'id' | 'updatedAt'>;
  recommendedMode?: AnalysisMode;
  transientConfig?: TransientConfig;
  acConfig?: AcSweepConfig;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  proposal?: AssistantProposal;
  proposalStatus?: 'pending' | 'accepted' | 'rejected';
  suggestions?: string[];
}
