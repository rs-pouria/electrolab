import { EXPERIMENTS } from '../src/data/experiments';
import { mnaEngine } from '../src/engine/mnaSolver';
import { parseCircuitPrompt } from '../src/engine/assistant';
import { CircuitData } from '../src/engine/types';

function assertClose(label: string, actual: number, expected: number, tol: number): void {
  const diff = Math.abs(actual - expected);
  const ok = diff <= tol;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${label}: actual=${actual.toFixed(6)}, expected=${expected.toFixed(6)} (tol=${tol})`);
  if (!ok) {
    process.exitCode = 1;
  }
}

function makeCircuit(expId: string): CircuitData {
  const exp = EXPERIMENTS.find((e) => e.id === expId);
  if (!exp) throw new Error(`Missing experiment: ${expId}`);
  return { id: exp.id, updatedAt: Date.now(), ...exp.circuit };
}

console.log('=== ElectroLab MNA Acceptance Test Suite ===\n');

// Test 1: 9V + 1kΩ -> I = 9 mA, P = 81 mW
{
  const c = makeCircuit('ohms-law');
  const res = mnaEngine.simulate(c, 'dc');
  assertClose('Test 1: 9V/1kΩ Ok', res.ok ? 1 : 0, 1, 0);
  assertClose('Test 1: I(R1) [mA]', Math.abs(res.components['r1'].current) * 1000, 9.0, 1e-3);
  assertClose('Test 1: V(R1) [V]', Math.abs(res.components['r1'].voltage), 9.0, 1e-3);
  assertClose('Test 1: P(R1) [mW]', Math.abs(res.components['r1'].power) * 1000, 81.0, 1e-2);
  assertClose('Test 1: Req [Ω]', res.equivalentResistance ?? 0, 1000.0, 0.5);
}

// Test 2: 9V + 1kΩ + 2kΩ series -> I = 3 mA, V1 = 3V, V2 = 6V
{
  const c = makeCircuit('series-resistors');
  const res = mnaEngine.simulate(c, 'dc');
  assertClose('Test 2: I(R1) [mA]', Math.abs(res.components['r1'].current) * 1000, 3.0, 1e-3);
  assertClose('Test 2: I(R2) [mA]', Math.abs(res.components['r2'].current) * 1000, 3.0, 1e-3);
  assertClose('Test 2: V(R1) [V]', Math.abs(res.components['r1'].voltage), 3.0, 1e-3);
  assertClose('Test 2: V(R2) [V]', Math.abs(res.components['r2'].voltage), 6.0, 1e-3);
  assertClose('Test 2: Req [Ω]', res.equivalentResistance ?? 0, 3000.0, 0.5);
}

// Test 3: 9V + 1kΩ || 1kΩ parallel -> Req = 500Ω, I_total = 18 mA, I_branch = 9 mA
{
  const c = makeCircuit('parallel-resistors');
  const res = mnaEngine.simulate(c, 'dc');
  assertClose('Test 3: Req [Ω]', res.equivalentResistance ?? 0, 500.0, 0.5);
  assertClose('Test 3: I(R1) [mA]', Math.abs(res.components['r1'].current) * 1000, 9.0, 1e-3);
  assertClose('Test 3: I(R2) [mA]', Math.abs(res.components['r2'].current) * 1000, 9.0, 1e-3);
  assertClose('Test 3: I(V1) [mA]', Math.abs(res.components['v1'].current) * 1000, 18.0, 1e-3);
}

// Test 4: Voltage Divider 12V -> 6V
{
  const c = makeCircuit('voltage-divider');
  const res = mnaEngine.simulate(c, 'dc');
  assertClose('Test 4: VM1 [V]', Math.abs(res.components['vm1'].voltage), 6.0, 1e-2);
}

// Test 5: RC Charge step (5V DC, 1kΩ, 10µF, τ = 10ms)
{
  const rcStep: CircuitData = {
    id: 'rc-step',
    name: 'RC Step',
    updatedAt: 0,
    components: [
      { id: 'v1', type: 'dc_source', label: 'V1', x: 180, y: 240, rotation: 0, value: 5 },
      { id: 'r1', type: 'resistor', label: 'R1', x: 300, y: 140, rotation: 0, value: 1000 },
      { id: 'c1', type: 'capacitor', label: 'C1', x: 440, y: 240, rotation: 90, value: 10e-6 },
      { id: 'gnd1', type: 'ground', label: 'GND1', x: 180, y: 340, rotation: 0, value: 0 },
    ],
    wires: [
      { id: 'w1', points: [{ x: 180, y: 200 }, { x: 180, y: 140 }, { x: 260, y: 140 }] },
      { id: 'w2', points: [{ x: 340, y: 140 }, { x: 440, y: 140 }, { x: 440, y: 200 }] },
      { id: 'w3', points: [{ x: 440, y: 280 }, { x: 440, y: 320 }, { x: 180, y: 320 }, { x: 180, y: 280 }] },
    ],
  };
  const res = mnaEngine.simulate(rcStep, 'transient', { transient: { stopTime: 0.05, timeStep: 0.00025 } });
  const tr = res.transient!;
  const idxTau = tr.times.findIndex((t) => t >= 0.01);
  const idx5Tau = tr.times.length - 1;
  assertClose('Test 5: RC Vc(1τ) [V] (~63.2%)', tr.componentVoltages['c1'][idxTau], 5 * (1 - Math.exp(-1)), 0.15);
  assertClose('Test 5: RC Vc(5τ) [V] (~99.3%)', tr.componentVoltages['c1'][idx5Tau], 5 * (1 - Math.exp(-5)), 0.1);
}

// Test 6: AC Low-Pass Filter cutoff frequency (fc = 1/(2π*1k*1µF) = 159.15 Hz)
{
  const c = makeCircuit('rc-lowpass');
  const res = mnaEngine.simulate(c, 'ac', { ac: { startFreq: 1, stopFreq: 1e5, pointsPerDecade: 30 } });
  assertClose('Test 6: LPF -3dB fc [Hz]', res.ac?.cutoffFreq ?? 0, 159.15, 10);
}

// Test 7: LED circuit safe current & glow
{
  const c = makeCircuit('led-circuit');
  const res = mnaEngine.simulate(c, 'dc');
  const iMa = res.components['led1'].current * 1000;
  console.log(`INFO | Test 7: LED current = ${iMa.toFixed(2)} mA, region=${res.components['led1'].region}, brightness=${res.components['led1'].brightness?.toFixed(2)}`);
  assertClose('Test 7: LED lit (~20.6mA)', iMa, 20.6, 2.0);
}

// Test 8: Zener regulator near 5.1V
{
  const c = makeCircuit('zener-regulator');
  const res = mnaEngine.simulate(c, 'dc');
  const vOut = Math.abs(res.components['r2'].voltage);
  console.log(`INFO | Test 8: Zener Vout = ${vOut.toFixed(3)} V, region=${res.components['dz1'].region}`);
  assertClose('Test 8: Zener clamped [V]', vOut, 5.2, 0.3);
}

// Test 9: NPN switch ON
{
  const c = makeCircuit('npn-switch');
  const res = mnaEngine.simulate(c, 'dc');
  console.log(`INFO | Test 9: NPN region=${res.components['q1'].region}, Ic=${(res.components['q1'].current * 1000).toFixed(2)} mA, LED=${(res.components['led1'].current * 1000).toFixed(2)} mA`);
  if (res.components['led1'].current * 1000 < 5) {
    console.log('FAIL | Test 9: LED did not turn on through NPN switch');
    process.exitCode = 1;
  } else {
    console.log('PASS | Test 9: NPN switch drives LED');
  }
}

// Test 10: Fault detection (Short circuit, missing ground, dangling wire)
{
  const shortC = makeCircuit('fault-short-circuit');
  const shortRes = mnaEngine.simulate(shortC, 'dc');
  const hasShort = shortRes.issues.some((i) => i.code === 'SHORT_CIRCUIT');
  console.log(`${hasShort ? 'PASS' : 'FAIL'} | Test 10a: Short circuit detected = ${hasShort}`);
  if (!hasShort) process.exitCode = 1;

  const noGnd: CircuitData = {
    id: 'no-gnd',
    name: 'No GND',
    updatedAt: 0,
    components: [
      { id: 'v1', type: 'dc_source', label: 'V1', x: 200, y: 200, rotation: 0, value: 9 },
      { id: 'r1', type: 'resistor', label: 'R1', x: 360, y: 200, rotation: 90, value: 1000 },
    ],
    wires: [{ id: 'w1', points: [{ x: 100, y: 100 }, { x: 140, y: 100 }] }],
  };
  const noGndRes = mnaEngine.simulate(noGnd, 'dc');
  const hasMissingGnd = noGndRes.issues.some((i) => i.code === 'MISSING_GROUND');
  const hasDangling = noGndRes.issues.some((i) => i.code === 'DANGLING_WIRE');
  console.log(`${hasMissingGnd ? 'PASS' : 'FAIL'} | Test 10b: Missing ground detected = ${hasMissingGnd}`);
  console.log(`${hasDangling ? 'PASS' : 'FAIL'} | Test 10c: Dangling wire detected = ${hasDangling}`);
  if (!hasMissingGnd || !hasDangling) process.exitCode = 1;
}

// Test 11: Persian NLP Prompt Builder
{
  const prop = parseCircuitPrompt('یک مدار شامل منبع ۱۲ ولت و دو مقاومت یک و دو کیلو اهم به‌صورت سری بساز.');
  const ok = !!prop && prop.circuit.components.length === 4;
  console.log(`${ok ? 'PASS' : 'FAIL'} | Test 11: Persian NLP series circuit prompt -> ${prop?.summaryEn ?? 'null'}`);
  if (!ok) process.exitCode = 1;
  if (prop) {
    const sim = mnaEngine.simulate({ id: 'nlp', updatedAt: 0, ...prop.circuit }, 'dc');
    assertClose('Test 11: NLP 12V 1k+2k I [mA]', Math.abs(sim.components['r1'].current) * 1000, 4.0, 1e-2);
  }
}

// Test 12: Unlimited wiring (4 parallel 1kΩ resistors branching directly off V1's single + pin)
{
  const star: CircuitData = {
    id: 'star-4',
    name: '4-Branch Star',
    updatedAt: 0,
    components: [
      { id: 'v1', type: 'dc_source', label: 'V1', x: 100, y: 200, rotation: 0, value: 10 },
      { id: 'r1', type: 'resistor', label: 'R1', x: 220, y: 200, rotation: 90, value: 1000 },
      { id: 'r2', type: 'resistor', label: 'R2', x: 300, y: 200, rotation: 90, value: 1000 },
      { id: 'r3', type: 'resistor', label: 'R3', x: 380, y: 200, rotation: 90, value: 1000 },
      { id: 'r4', type: 'resistor', label: 'R4', x: 460, y: 200, rotation: 90, value: 1000 },
      { id: 'gnd1', type: 'ground', label: 'GND1', x: 100, y: 300, rotation: 0, value: 0 },
    ],
    wires: [
      { id: 'wt1', points: [{ x: 100, y: 160 }, { x: 220, y: 160 }] },
      { id: 'wt2', points: [{ x: 100, y: 160 }, { x: 300, y: 160 }] },
      { id: 'wt3', points: [{ x: 100, y: 160 }, { x: 380, y: 160 }] },
      { id: 'wt4', points: [{ x: 100, y: 160 }, { x: 460, y: 160 }] },
      { id: 'wb1', points: [{ x: 100, y: 240 }, { x: 220, y: 240 }] },
      { id: 'wb2', points: [{ x: 100, y: 240 }, { x: 300, y: 240 }] },
      { id: 'wb3', points: [{ x: 100, y: 240 }, { x: 380, y: 240 }] },
      { id: 'wb4', points: [{ x: 100, y: 240 }, { x: 460, y: 240 }] },
      { id: 'wg', points: [{ x: 100, y: 240 }, { x: 100, y: 280 }] },
    ],
  };
  const res = mnaEngine.simulate(star, 'dc');
  assertClose('Test 12: 4-branch Req [Ω]', res.equivalentResistance ?? 0, 250.0, 0.5);
  assertClose('Test 12: 4-branch I(V1) [mA]', Math.abs(res.components['v1'].current) * 1000, 40.0, 1e-2);
}

// Test 13: Rotated 180° & flipX LED conducts identically to 0°
{
  const flippedLed: CircuitData = {
    id: 'led-flip',
    name: 'LED Flipped',
    updatedAt: 0,
    components: [
      { id: 'v1', type: 'dc_source', label: 'V1', x: 180, y: 240, rotation: 0, value: 9 },
      { id: 'r1', type: 'resistor', label: 'R1', x: 300, y: 140, rotation: 180, value: 330 },
      { id: 'led1', type: 'led', label: 'LED1', x: 420, y: 240, rotation: 270, flipX: true, value: 2.0, props: { vf: 2.0 } },
      { id: 'gnd1', type: 'ground', label: 'GND1', x: 180, y: 340, rotation: 0, value: 0 },
    ],
    wires: [
      { id: 'w1', points: [{ x: 180, y: 200 }, { x: 180, y: 140 }, { x: 260, y: 140 }] },
      { id: 'w2', points: [{ x: 340, y: 140 }, { x: 420, y: 140 }, { x: 420, y: 200 }] },
      { id: 'w3', points: [{ x: 420, y: 280 }, { x: 420, y: 320 }, { x: 180, y: 320 }, { x: 180, y: 280 }] },
    ],
  };
  const res = mnaEngine.simulate(flippedLed, 'dc');
  assertClose('Test 13: Rotated 270°+flipX LED I [mA]', res.components['led1'].current * 1000, 20.59, 0.5);
}

// Verify every experiment runs cleanly without exceptions
console.log('\n--- Checking all pre-built experiments ---');
for (const exp of EXPERIMENTS) {
  const c: CircuitData = { id: exp.id, updatedAt: 0, ...exp.circuit };
  const res = mnaEngine.simulate(c, exp.recommendedMode, {
    transient: exp.transientConfig,
    ac: exp.acConfig,
  });
  console.log(`${res.ok ? 'OK' : 'ERR'} | ${exp.id} (${exp.recommendedMode}): ${res.elapsedMs}ms, issues=${res.issues.length}, req=${res.equivalentResistance?.toFixed(1) ?? '-'}`);
}
