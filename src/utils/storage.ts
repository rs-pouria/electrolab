import { CircuitData, SimulationResult } from '../engine/types';

const STORAGE_KEY_PROJECTS = 'electrolab_projects_v1';
const STORAGE_KEY_ACTIVE = 'electrolab_active_project_v1';
const STORAGE_KEY_PREFS = 'electrolab_prefs_v1';

export interface UserPrefs {
  lang: 'fa' | 'en';
  theme: 'dark' | 'light';
  showVoltages: boolean;
  showCurrentDots: boolean;
  showGrid: boolean;
}

export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (raw) return { showVoltages: true, showCurrentDots: true, showGrid: true, lang: 'fa', theme: 'dark', ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return { lang: 'fa', theme: 'dark', showVoltages: true, showCurrentDots: true, showGrid: true };
}

export function savePrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadProjects(): CircuitData[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROJECTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveProjects(projects: CircuitData[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(projects));
  } catch {
    // ignore
  }
}

export function loadActiveProjectId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_ACTIVE);
  } catch {
    return null;
  }
}

export function saveActiveProjectId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_ACTIVE, id);
  } catch {
    // ignore
  }
}

export function encodeCircuitToHash(circuit: CircuitData): string {
  const json = JSON.stringify(circuit);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return '#circuit=' + encodeURIComponent(btoa(bin));
}

export function decodeCircuitFromHash(): CircuitData | null {
  try {
    const hash = window.location.hash;
    if (!hash.startsWith('#circuit=')) return null;
    const b64 = decodeURIComponent(hash.slice('#circuit='.length));
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as CircuitData;
    if (parsed && Array.isArray(parsed.components) && Array.isArray(parsed.wires)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCircuitJson(circuit: CircuitData): void {
  const safeName = circuit.name.replace(/[^\w\u0600-\u06FF-]+/g, '_') || 'circuit';
  downloadTextFile(`${safeName}.json`, JSON.stringify(circuit, null, 2), 'application/json');
}

export function exportSimulationCsv(circuit: CircuitData, sim: SimulationResult): void {
  const safeName = circuit.name.replace(/[^\w\u0600-\u06FF-]+/g, '_') || 'circuit';
  if (sim.mode === 'transient' && sim.transient) {
    const nodeKeys = Object.keys(sim.transient.nodeVoltages);
    const header = ['time_s', ...nodeKeys.map((k) => `V_${k}`)].join(',');
    const rows = sim.transient.times.map((t, i) =>
      [t.toExponential(6), ...nodeKeys.map((k) => sim.transient!.nodeVoltages[k][i].toExponential(6))].join(',')
    );
    downloadTextFile(`${safeName}_transient.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    return;
  }
  if (sim.mode === 'ac' && sim.ac) {
    const nodeKeys = Object.keys(sim.ac.magnitudeDb);
    const header = [
      'frequency_Hz',
      ...nodeKeys.map((k) => `Mag_${k}_dB`),
      ...nodeKeys.map((k) => `Phase_${k}_deg`),
    ].join(',');
    const rows = sim.ac.frequencies.map((f, i) =>
      [
        f.toExponential(6),
        ...nodeKeys.map((k) => sim.ac!.magnitudeDb[k][i].toFixed(4)),
        ...nodeKeys.map((k) => sim.ac!.phaseDeg[k][i].toFixed(4)),
      ].join(',')
    );
    downloadTextFile(`${safeName}_ac_sweep.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    return;
  }
  const header = 'label,type,value,voltage_V,current_A,power_W,region';
  const rows = circuit.components
    .filter((c) => c.type !== 'ground')
    .map((c) => {
      const r = sim.components[c.id];
      return [
        c.label,
        c.type,
        c.value,
        r ? r.voltage.toFixed(6) : 0,
        r ? r.current.toFixed(6) : 0,
        r ? r.power.toFixed(6) : 0,
        r?.region ?? '',
      ].join(',');
    });
  downloadTextFile(`${safeName}_dc.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
}

export function exportSvgElement(svg: SVGSVGElement | null, filename: string, asPng = false): void {
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const serializer = new XMLSerializer();
  const str = serializer.serializeToString(clone);
  if (!asPng) {
    downloadTextFile(`${filename}.svg`, str, 'image/svg+xml;charset=utf-8');
    return;
  }
  const img = new Image();
  const svgBlob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(800, svg.clientWidth * 2);
    canvas.height = Math.max(500, svg.clientHeight * 2);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = document.documentElement.dataset.theme === 'light' ? '#f8fafc' : '#0b0f14';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const a = document.createElement('a');
      a.download = `${filename}.png`;
      a.href = canvas.toDataURL('image/png');
      a.click();
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}
