import { AcSweepConfig, AnalysisMode, CircuitData, TopologyInfo, TransientConfig } from './types';

function spiceNode(n: number | undefined): string {
  if (n === undefined || n === 0) return '0';
  return `N${n}`;
}

function fmtSpiceVal(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${+(v / 1e6).toPrecision(5)}MEG`;
  if (abs >= 1e3) return `${+(v / 1e3).toPrecision(5)}K`;
  if (abs >= 1) return `${+v.toPrecision(5)}`;
  if (abs >= 1e-3) return `${+(v * 1e3).toPrecision(5)}M`;
  if (abs >= 1e-6) return `${+(v * 1e6).toPrecision(5)}U`;
  if (abs >= 1e-9) return `${+(v * 1e9).toPrecision(5)}N`;
  return `${+(v * 1e12).toPrecision(5)}P`;
}

/**
 * Generates a standard ngspice-compatible SPICE netlist from the schematic and topology.
 * Shared identically by the built-in MNA engine and the pluggable ngspice-wasm adapter.
 */
export function generateSpiceNetlist(
  circuit: CircuitData,
  topo: TopologyInfo,
  mode: AnalysisMode = 'dc',
  transient?: TransientConfig,
  ac?: AcSweepConfig
): string {
  const lines: string[] = [];
  lines.push(`* ElectroLab Generated SPICE Netlist`);
  lines.push(`* Project: ${circuit.name}`);
  lines.push(`* Analysis: ${mode.toUpperCase()}`);
  lines.push('');

  const usedModels = new Set<string>();

  for (const comp of circuit.components) {
    const n = (pinId: string) => spiceNode(topo.pinToNode.get(`${comp.id}:${pinId}`));
    switch (comp.type) {
      case 'ground':
        break;
      case 'resistor':
        lines.push(`R_${comp.label} ${n('1')} ${n('2')} ${fmtSpiceVal(Math.max(comp.value, 1e-3))}`);
        break;
      case 'potentiometer': {
        const w = Math.min(0.99, Math.max(0.01, comp.props?.wiper ?? 0.5));
        const r1 = comp.value * w;
        const r2 = comp.value * (1 - w);
        lines.push(`R_${comp.label}A ${n('1')} ${n('w')} ${fmtSpiceVal(r1)}`);
        lines.push(`R_${comp.label}B ${n('w')} ${n('2')} ${fmtSpiceVal(r2)}`);
        break;
      }
      case 'capacitor':
        lines.push(`C_${comp.label} ${n('1')} ${n('2')} ${fmtSpiceVal(comp.value)}`);
        break;
      case 'inductor':
        lines.push(`L_${comp.label} ${n('1')} ${n('2')} ${fmtSpiceVal(comp.value)}`);
        break;
      case 'dc_source':
        lines.push(`V_${comp.label} ${n('1')} ${n('2')} DC ${fmtSpiceVal(comp.value)}`);
        break;
      case 'ac_source': {
        const amp = comp.props?.amplitude ?? comp.value ?? 5;
        const freq = comp.props?.frequency ?? 50;
        const off = comp.props?.offset ?? 0;
        const wf = comp.props?.waveform ?? 'sine';
        const duty = comp.props?.duty ?? 0.5;
        if (wf === 'sine') {
          lines.push(`V_${comp.label} ${n('1')} ${n('2')} DC ${off} AC ${amp} SIN(${off} ${amp} ${freq})`);
        } else {
          const period = 1 / Math.max(freq, 1e-6);
          const pw = period * duty;
          lines.push(
            `V_${comp.label} ${n('1')} ${n('2')} DC ${off} AC ${amp} PULSE(${off} ${off + amp} 0 1n 1n ${fmtSpiceVal(pw)} ${fmtSpiceVal(period)})`
          );
        }
        break;
      }
      case 'current_source':
        lines.push(`I_${comp.label} ${n('2')} ${n('1')} DC ${fmtSpiceVal(comp.value)}`);
        break;
      case 'switch': {
        const r = comp.props?.closed ?? true ? '0.01' : '1G';
        lines.push(`R_${comp.label} ${n('1')} ${n('2')} ${r}`);
        break;
      }
      case 'diode':
        usedModels.add('1N4148');
        lines.push(`D_${comp.label} ${n('1')} ${n('2')} D1N4148`);
        break;
      case 'led':
        usedModels.add('LED');
        lines.push(`D_${comp.label} ${n('1')} ${n('2')} DLED`);
        break;
      case 'zener':
        usedModels.add('ZENER');
        lines.push(`D_${comp.label} ${n('1')} ${n('2')} DZENER`);
        break;
      case 'npn':
        usedModels.add('2N2222');
        lines.push(`Q_${comp.label} ${n('c')} ${n('b')} ${n('e')} Q2N2222`);
        break;
      case 'pnp':
        usedModels.add('2N2907');
        lines.push(`Q_${comp.label} ${n('c')} ${n('b')} ${n('e')} Q2N2907`);
        break;
      case 'mosfet':
        usedModels.add('2N7000');
        lines.push(`M_${comp.label} ${n('d')} ${n('g')} ${n('s')} ${n('s')} M2N7000`);
        break;
      case 'opamp': {
        const gain = comp.props?.gain ?? 1e5;
        lines.push(`E_${comp.label} ${n('out')} 0 ${n('inp')} ${n('inn')} ${gain}`);
        break;
      }
      case 'voltmeter':
        lines.push(`R_${comp.label} ${n('1')} ${n('2')} 1G`);
        break;
      case 'ammeter':
        lines.push(`V_${comp.label} ${n('1')} ${n('2')} DC 0`);
        break;
    }
  }

  if (usedModels.size > 0) {
    lines.push('');
    if (usedModels.has('1N4148')) {
      lines.push('.model D1N4148 D(IS=2.52n RS=0.568 N=1.752 BV=100 IBV=100u)');
    }
    if (usedModels.has('LED')) {
      lines.push('.model DLED D(IS=1e-22 RS=5 N=1.8)');
    }
    if (usedModels.has('ZENER')) {
      lines.push('.model DZENER D(IS=1e-14 N=1.1 BV=5.1 IBV=10m)');
    }
    if (usedModels.has('2N2222')) {
      lines.push('.model Q2N2222 NPN(IS=14.34f BF=100 VAF=74)');
    }
    if (usedModels.has('2N2907')) {
      lines.push('.model Q2N2907 PNP(IS=650f BF=100 VAF=115)');
    }
    if (usedModels.has('2N7000')) {
      lines.push('.model M2N7000 NMOS(VTO=2.0 KP=0.05)');
    }
  }

  lines.push('');
  if (mode === 'dc') {
    lines.push('.op');
  } else if (mode === 'transient') {
    const tstop = transient?.stopTime ?? 0.1;
    const tstep = transient?.timeStep && transient.timeStep > 0 ? transient.timeStep : tstop / 250;
    lines.push(`.tran ${fmtSpiceVal(tstep)} ${fmtSpiceVal(tstop)}`);
  } else if (mode === 'ac') {
    const f1 = ac?.startFreq ?? 1;
    const f2 = ac?.stopFreq ?? 1e6;
    const ppd = ac?.pointsPerDecade ?? 20;
    lines.push(`.ac dec ${ppd} ${fmtSpiceVal(f1)} ${fmtSpiceVal(f2)}`);
  }

  lines.push('.end');
  return lines.join('\n');
}
