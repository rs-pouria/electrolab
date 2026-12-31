import { ComponentInstance, ComponentType, PinDef, Point } from './types';

export const GRID_SIZE = 20;

export type ComponentCategory = 'passive' | 'sources' | 'semiconductors' | 'active' | 'meters';

export interface ComponentDefinition {
  type: ComponentType;
  category: ComponentCategory;
  nameFa: string;
  nameEn: string;
  prefix: string;
  unit: string;
  defaultValue: number;
  defaultProps?: ComponentInstance['props'];
  pins: PinDef[];
  /** Schematic body bounding box (before rotation) */
  width: number;
  height: number;
  descriptionFa: string;
  descriptionEn: string;
  quickValues?: { label: string; value: number }[];
  hasValue: boolean;
}

export const COMPONENT_DEFINITIONS: Record<ComponentType, ComponentDefinition> = {
  resistor: {
    type: 'resistor',
    category: 'passive',
    nameFa: 'مقاومت ثابت',
    nameEn: 'Resistor',
    prefix: 'R',
    unit: 'Ω',
    defaultValue: 1000,
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'B', x: 40, y: 0 },
    ],
    width: 80,
    height: 28,
    descriptionFa: 'جریان را طبق قانون اهم محدود می‌کند (V = I × R).',
    descriptionEn: 'Limits electric current according to Ohm’s law (V = I × R).',
    quickValues: [
      { label: '100Ω', value: 100 },
      { label: '330Ω', value: 330 },
      { label: '1kΩ', value: 1000 },
      { label: '2kΩ', value: 2000 },
      { label: '4.7kΩ', value: 4700 },
      { label: '10kΩ', value: 10000 },
    ],
    hasValue: true,
  },
  potentiometer: {
    type: 'potentiometer',
    category: 'passive',
    nameFa: 'مقاومت متغیر',
    nameEn: 'Potentiometer',
    prefix: 'RV',
    unit: 'Ω',
    defaultValue: 10000,
    defaultProps: { wiper: 0.5 },
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'B', x: 40, y: 0 },
      { id: 'w', label: 'W', x: 0, y: -40 },
    ],
    width: 80,
    height: 60,
    descriptionFa: 'تقسیم‌کننده ولتاژ قابل تنظیم با لغزنده (Wiper).',
    descriptionEn: 'Adjustable variable resistor with movable wiper tap.',
    quickValues: [
      { label: '1kΩ', value: 1000 },
      { label: '5kΩ', value: 5000 },
      { label: '10kΩ', value: 10000 },
      { label: '100kΩ', value: 100000 },
    ],
    hasValue: true,
  },
  capacitor: {
    type: 'capacitor',
    category: 'passive',
    nameFa: 'خازن',
    nameEn: 'Capacitor',
    prefix: 'C',
    unit: 'F',
    defaultValue: 100e-6,
    pins: [
      { id: '1', label: '+', x: -40, y: 0 },
      { id: '2', label: '-', x: 40, y: 0 },
    ],
    width: 80,
    height: 36,
    descriptionFa: 'انرژی را در میدان الکتریکی ذخیره می‌کند (I = C·dV/dt).',
    descriptionEn: 'Stores energy in an electric field (I = C·dV/dt).',
    quickValues: [
      { label: '10nF', value: 10e-9 },
      { label: '100nF', value: 100e-9 },
      { label: '1µF', value: 1e-6 },
      { label: '10µF', value: 10e-6 },
      { label: '100µF', value: 100e-6 },
      { label: '1000µF', value: 1000e-6 },
    ],
    hasValue: true,
  },
  inductor: {
    type: 'inductor',
    category: 'passive',
    nameFa: 'سلف',
    nameEn: 'Inductor',
    prefix: 'L',
    unit: 'H',
    defaultValue: 100e-3,
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'B', x: 40, y: 0 },
    ],
    width: 80,
    height: 30,
    descriptionFa: 'انرژی را در میدان مغناطیسی ذخیره می‌کند (V = L·dI/dt).',
    descriptionEn: 'Stores energy in a magnetic field (V = L·dI/dt).',
    quickValues: [
      { label: '1mH', value: 1e-3 },
      { label: '10mH', value: 10e-3 },
      { label: '100mH', value: 100e-3 },
      { label: '1H', value: 1 },
    ],
    hasValue: true,
  },
  dc_source: {
    type: 'dc_source',
    category: 'sources',
    nameFa: 'منبع ولتاژ DC',
    nameEn: 'DC Voltage Source',
    prefix: 'V',
    unit: 'V',
    defaultValue: 9,
    pins: [
      { id: '1', label: '+', x: 0, y: -40 },
      { id: '2', label: '-', x: 0, y: 40 },
    ],
    width: 48,
    height: 80,
    descriptionFa: 'اختلاف پتانسیل مستقیم و ثابت ایجاد می‌کند.',
    descriptionEn: 'Supplies a constant direct-current voltage.',
    quickValues: [
      { label: '3.3V', value: 3.3 },
      { label: '5V', value: 5 },
      { label: '9V', value: 9 },
      { label: '12V', value: 12 },
      { label: '24V', value: 24 },
    ],
    hasValue: true,
  },
  ac_source: {
    type: 'ac_source',
    category: 'sources',
    nameFa: 'منبع AC / مولد سیگنال',
    nameEn: 'AC / Signal Source',
    prefix: 'VAC',
    unit: 'V',
    defaultValue: 5,
    defaultProps: {
      waveform: 'sine',
      amplitude: 5,
      frequency: 50,
      offset: 0,
      duty: 0.5,
    },
    pins: [
      { id: '1', label: '+', x: 0, y: -40 },
      { id: '2', label: '-', x: 0, y: 40 },
    ],
    width: 48,
    height: 80,
    descriptionFa: 'موج سینوسی، مربعی، مثلثی یا پالسی تولید می‌کند.',
    descriptionEn: 'Generates sine, square, triangle, or pulse waveforms.',
    quickValues: [
      { label: '1V', value: 1 },
      { label: '5V', value: 5 },
      { label: '12V', value: 12 },
    ],
    hasValue: true,
  },
  current_source: {
    type: 'current_source',
    category: 'sources',
    nameFa: 'منبع جریان',
    nameEn: 'Current Source',
    prefix: 'I',
    unit: 'A',
    defaultValue: 0.01,
    pins: [
      { id: '1', label: 'OUT', x: 0, y: -40 },
      { id: '2', label: 'IN', x: 0, y: 40 },
    ],
    width: 48,
    height: 80,
    descriptionFa: 'جریان ثابت مستقل از بار تأمین می‌کند.',
    descriptionEn: 'Delivers a constant current independent of load.',
    quickValues: [
      { label: '1mA', value: 1e-3 },
      { label: '10mA', value: 10e-3 },
      { label: '20mA', value: 20e-3 },
      { label: '100mA', value: 100e-3 },
    ],
    hasValue: true,
  },
  switch: {
    type: 'switch',
    category: 'passive',
    nameFa: 'کلید',
    nameEn: 'Switch',
    prefix: 'SW',
    unit: '',
    defaultValue: 1,
    defaultProps: { closed: true },
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'B', x: 40, y: 0 },
    ],
    width: 80,
    height: 36,
    descriptionFa: 'برای قطع و وصل مسیر جریان روی کلید کلیک کنید.',
    descriptionEn: 'Click to toggle open or closed circuit path.',
    hasValue: false,
  },
  ground: {
    type: 'ground',
    category: 'sources',
    nameFa: 'زمین مدار (GND)',
    nameEn: 'Ground (GND)',
    prefix: 'GND',
    unit: 'V',
    defaultValue: 0,
    pins: [{ id: '1', label: '0', x: 0, y: -20 }],
    width: 36,
    height: 40,
    descriptionFa: 'مرجع صفر ولت برای تمام محاسبات ولتاژ گره‌ها.',
    descriptionEn: 'Zero-volt reference node required for circuit solving.',
    hasValue: false,
  },
  diode: {
    type: 'diode',
    category: 'semiconductors',
    nameFa: 'دیود (1N4148)',
    nameEn: 'Diode (1N4148)',
    prefix: 'D',
    unit: 'V',
    defaultValue: 0.7,
    defaultProps: { vf: 0.7 },
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'K', x: 40, y: 0 },
    ],
    width: 80,
    height: 32,
    descriptionFa: 'جریان را تنها در یک جهت (آند به کاتد) عبور می‌دهد.',
    descriptionEn: 'Conducts current primarily from anode (A) to cathode (K).',
    hasValue: true,
  },
  led: {
    type: 'led',
    category: 'semiconductors',
    nameFa: 'LED',
    nameEn: 'LED',
    prefix: 'LED',
    unit: 'V',
    defaultValue: 2.0,
    defaultProps: { vf: 2.0, ledColor: '#ef4444' },
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'K', x: 40, y: 0 },
    ],
    width: 80,
    height: 36,
    descriptionFa: 'دیود نورانی؛ شدت نور با جریان واقعی محاسبه‌شده تغییر می‌کند.',
    descriptionEn: 'Light-emitting diode; glow scales with real simulated current.',
    hasValue: true,
  },
  zener: {
    type: 'zener',
    category: 'semiconductors',
    nameFa: 'دیود زنر',
    nameEn: 'Zener Diode',
    prefix: 'DZ',
    unit: 'V',
    defaultValue: 5.1,
    defaultProps: { vf: 0.7, vz: 5.1 },
    pins: [
      { id: '1', label: 'A', x: -40, y: 0 },
      { id: '2', label: 'K', x: 40, y: 0 },
    ],
    width: 80,
    height: 34,
    descriptionFa: 'در بایاس معکوس، ولتاژ را در مقدار زنر (Vz) تثبیت می‌کند.',
    descriptionEn: 'Clamps reverse voltage at its breakdown rating (Vz).',
    quickValues: [
      { label: '3.3V', value: 3.3 },
      { label: '5.1V', value: 5.1 },
      { label: '6.8V', value: 6.8 },
      { label: '9.1V', value: 9.1 },
    ],
    hasValue: true,
  },
  npn: {
    type: 'npn',
    category: 'semiconductors',
    nameFa: 'ترانزیستور NPN',
    nameEn: 'NPN Transistor',
    prefix: 'Q',
    unit: 'β',
    defaultValue: 100,
    defaultProps: { beta: 100, vf: 0.7 },
    pins: [
      { id: 'b', label: 'B', x: -40, y: 0 },
      { id: 'c', label: 'C', x: 20, y: -40 },
      { id: 'e', label: 'E', x: 20, y: 40 },
    ],
    width: 60,
    height: 80,
    descriptionFa: 'کلید و تقویت‌کننده جریان دوقطبی نوع NPN (مدل 2N2222).',
    descriptionEn: 'Bipolar junction transistor NPN model (2N2222).',
    quickValues: [
      { label: 'β=100', value: 100 },
      { label: 'β=200', value: 200 },
      { label: 'β=300', value: 300 },
    ],
    hasValue: true,
  },
  pnp: {
    type: 'pnp',
    category: 'semiconductors',
    nameFa: 'ترانزیستور PNP',
    nameEn: 'PNP Transistor',
    prefix: 'Q',
    unit: 'β',
    defaultValue: 100,
    defaultProps: { beta: 100, vf: 0.7 },
    pins: [
      { id: 'b', label: 'B', x: -40, y: 0 },
      { id: 'e', label: 'E', x: 20, y: -40 },
      { id: 'c', label: 'C', x: 20, y: 40 },
    ],
    width: 60,
    height: 80,
    descriptionFa: 'ترانزیستور دوقطبی نوع PNP (مدل 2N2907).',
    descriptionEn: 'Bipolar junction transistor PNP model (2N2907).',
    hasValue: true,
  },
  mosfet: {
    type: 'mosfet',
    category: 'semiconductors',
    nameFa: 'MOSFET (کانال N)',
    nameEn: 'N-Channel MOSFET',
    prefix: 'M',
    unit: 'Vth',
    defaultValue: 2.0,
    defaultProps: { vth: 2.0, kn: 0.05 },
    pins: [
      { id: 'g', label: 'G', x: -40, y: 0 },
      { id: 'd', label: 'D', x: 20, y: -40 },
      { id: 's', label: 'S', x: 20, y: 40 },
    ],
    width: 60,
    height: 80,
    descriptionFa: 'ترانزیستور اثر میدانی کنترل‌شده با ولتاژ گیت (2N7000).',
    descriptionEn: 'Voltage-controlled N-channel MOSFET (2N7000).',
    hasValue: true,
  },
  opamp: {
    type: 'opamp',
    category: 'active',
    nameFa: 'تقویت‌کننده عملیاتی',
    nameEn: 'Op-Amp',
    prefix: 'U',
    unit: 'V',
    defaultValue: 15,
    defaultProps: { vsat: 15, gain: 1e5 },
    pins: [
      { id: 'inp', label: '+', x: -40, y: -20 },
      { id: 'inn', label: '-', x: -40, y: 20 },
      { id: 'out', label: 'OUT', x: 40, y: 0 },
    ],
    width: 80,
    height: 70,
    descriptionFa: 'آپ‌امپ ایده‌آل با بهره بالا و اشباع ±Vsat.',
    descriptionEn: 'High-gain differential operational amplifier with ±Vsat rails.',
    quickValues: [
      { label: '±5V', value: 5 },
      { label: '±12V', value: 12 },
      { label: '±15V', value: 15 },
    ],
    hasValue: true,
  },
  voltmeter: {
    type: 'voltmeter',
    category: 'meters',
    nameFa: 'ولت‌متر / پروب ولتاژ',
    nameEn: 'Voltmeter Probe',
    prefix: 'VM',
    unit: 'V',
    defaultValue: 0,
    pins: [
      { id: '1', label: '+', x: -40, y: 0 },
      { id: '2', label: '-', x: 40, y: 0 },
    ],
    width: 80,
    height: 44,
    descriptionFa: 'ولتاژ بین دو گره را بدون کشیدن جریان قابل توجه (1GΩ) می‌سنجد.',
    descriptionEn: 'Measures differential voltage with very high impedance (1GΩ).',
    hasValue: false,
  },
  ammeter: {
    type: 'ammeter',
    category: 'meters',
    nameFa: 'آمپرمتر / پروب جریان',
    nameEn: 'Ammeter Probe',
    prefix: 'AM',
    unit: 'A',
    defaultValue: 0,
    pins: [
      { id: '1', label: '+', x: -40, y: 0 },
      { id: '2', label: '-', x: 40, y: 0 },
    ],
    width: 80,
    height: 44,
    descriptionFa: 'به‌صورت سری در مسیر قرار می‌گیرد و جریان را با شنت 1mΩ می‌سنجد.',
    descriptionEn: 'Placed in series to measure branch current (1mΩ shunt).',
    hasValue: false,
  },
};

export const COMPONENT_LIST: ComponentDefinition[] = Object.values(COMPONENT_DEFINITIONS);

export const CATEGORY_LABELS: Record<ComponentCategory, { fa: string; en: string }> = {
  sources: { fa: 'منابع و مرجع', en: 'Sources & GND' },
  passive: { fa: 'قطعات پسیو', en: 'Passive' },
  semiconductors: { fa: 'نیمه‌رساناها', en: 'Semiconductors' },
  active: { fa: 'آی‌سی و فعال', en: 'Active / IC' },
  meters: { fa: 'اندازه‌گیری', en: 'Meters & Probes' },
};

export function snapToGrid(val: number): number {
  return Math.round(val / GRID_SIZE) * GRID_SIZE;
}

/** Computes world coordinates of a component's pin taking rotation & flipX into account */
export function getPinWorldPosition(comp: ComponentInstance, pin: PinDef): Point {
  const rad = ((comp.rotation % 360) * Math.PI) / 180;
  const px = comp.flipX ? -pin.x : pin.x;
  const py = pin.y;
  const rx = Math.round(px * Math.cos(rad) - py * Math.sin(rad));
  const ry = Math.round(px * Math.sin(rad) + py * Math.cos(rad));
  return {
    x: comp.x + rx,
    y: comp.y + ry,
  };
}

export function getComponentPinsWorld(comp: ComponentInstance): Array<{ pin: PinDef; pos: Point }> {
  const def = COMPONENT_DEFINITIONS[comp.type];
  return def.pins.map((pin) => ({
    pin,
    pos: getPinWorldPosition(comp, pin),
  }));
}

export function formatSI(value: number, unit: string, decimals = 2): string {
  if (!Number.isFinite(value)) return `— ${unit}`;
  const abs = Math.abs(value);
  if (abs === 0) return `0${unit ? ' ' + unit : ''}`;
  if (abs >= 1e9) return `${trimNum(value / 1e9, decimals)} G${unit}`;
  if (abs >= 1e6) return `${trimNum(value / 1e6, decimals)} M${unit}`;
  if (abs >= 1e3) return `${trimNum(value / 1e3, decimals)} k${unit}`;
  if (abs >= 1) return `${trimNum(value, decimals)} ${unit}`;
  if (abs >= 1e-3) return `${trimNum(value * 1e3, decimals)} m${unit}`;
  if (abs >= 1e-6) return `${trimNum(value * 1e6, decimals)} µ${unit}`;
  if (abs >= 1e-9) return `${trimNum(value * 1e9, decimals)} n${unit}`;
  return `${trimNum(value * 1e12, decimals)} p${unit}`;
}

function trimNum(n: number, decimals: number): string {
  const fixed = n.toFixed(decimals);
  if (!fixed.includes('.')) return fixed;
  return fixed.replace(/\.?0+$/, '') || '0';
}

/** Parses human SI input like "1k", "4.7M", "100u", "10m", "220n" */
export function parseSI(input: string): number | null {
  const cleaned = input.trim().replace(/[ΩΩVvAaFfHh\s]/g, '');
  const match = cleaned.match(/^([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)([GMkKmuµnp]?)$/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const multMap: Record<string, number> = {
    G: 1e9,
    M: 1e6,
    k: 1e3,
    K: 1e3,
    '': 1,
    m: 1e-3,
    u: 1e-6,
    µ: 1e-6,
    n: 1e-9,
    p: 1e-12,
  };
  return num * (multMap[match[2]] ?? 1);
}

export function nextComponentLabel(type: ComponentType, existing: ComponentInstance[]): string {
  const prefix = COMPONENT_DEFINITIONS[type].prefix;
  let max = 0;
  for (const c of existing) {
    if (c.label.startsWith(prefix)) {
      const rest = c.label.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        max = Math.max(max, parseInt(rest, 10));
      }
    }
  }
  return `${prefix}${max + 1}`;
}

export const LED_COLORS = [
  { nameFa: 'قرمز', nameEn: 'Red', hex: '#ef4444', vf: 2.0 },
  { nameFa: 'سبز', nameEn: 'Green', hex: '#22c55e', vf: 2.2 },
  { nameFa: 'زرد', nameEn: 'Yellow', hex: '#eab308', vf: 2.1 },
  { nameFa: 'آبی', nameEn: 'Blue', hex: '#3b82f6', vf: 3.1 },
  { nameFa: 'سفید', nameEn: 'White', hex: '#f8fafc', vf: 3.2 },
];
