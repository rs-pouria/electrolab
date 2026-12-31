import { formatSI } from './componentCatalog';
import { AssistantProposal, CircuitData, Language, SimulationResult } from './types';

function normalizeDigits(str: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  return str
    .replace(/[۰-۹]/g, (d) => String(persian.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(arabic.indexOf(d)));
}

function parsePersianNumberWord(word: string): number | null {
  const map: Record<string, number> = {
    یک: 1,
    یکی: 1,
    دو: 2,
    سه: 3,
    چهار: 4,
    پنج: 5,
    شش: 6,
    هفت: 7,
    هشت: 8,
    نه: 9,
    ده: 10,
    دوازده: 12,
    بیست: 20,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    nine: 9,
    ten: 10,
    twelve: 12,
  };
  return map[word.toLowerCase()] ?? null;
}

/**
 * Generates a grounded, deterministic analysis directly from the real MNA simulation result.
 * Never guesses voltages or currents!
 */
export function analyzeCurrentCircuit(
  circuit: CircuitData,
  sim: SimulationResult,
  lang: Language
): string {
  if (circuit.components.length === 0) {
    return lang === 'fa'
      ? 'صفحه مدار در حال حاضر خالی است. یک قطعه از پنل ابزار اضافه کنید، یا مثلاً بنویسید: «یک مدار شامل منبع ۱۲ ولت و دو مقاومت یک و دو کیلو اهم به‌صورت سری بساز.»'
      : 'The canvas is empty. Add components from the palette, or try: "Build a 12V source with two resistors 1k and 2k in series."';
  }

  const lines: string[] = [];

  if (lang === 'fa') {
    lines.push(`تحلیل واقعی مدار «${circuit.name}» (موتور MNA — ${sim.elapsedMs} ms):`);
    lines.push(`• تعداد قطعات: ${circuit.components.length} | تعداد سیم‌ها: ${circuit.wires.length}`);
    if (sim.equivalentResistance !== undefined && Number.isFinite(sim.equivalentResistance)) {
      lines.push(`• مقاومت معادل دیده‌شده از منبع: ${formatSI(sim.equivalentResistance, 'Ω')}`);
    }
    lines.push(`• توان کل تأمینی منابع: ${formatSI(sim.totalSuppliedPower, 'W')}`);

    const highlights = circuit.components
      .filter((c) => c.type !== 'ground')
      .slice(0, 8)
      .map((c) => {
        const r = sim.components[c.id];
        if (!r) return null;
        const reg = r.region ? ` [${r.region}]` : '';
        return `  - ${c.label}: V = ${formatSI(r.voltage, 'V')} | I = ${formatSI(r.current, 'A')} | P = ${formatSI(Math.abs(r.power), 'W')}${reg}`;
      })
      .filter(Boolean);

    if (highlights.length > 0) {
      lines.push('\nمقادیر محاسبه‌شده قطعات:');
      lines.push(...(highlights as string[]));
    }

    if (sim.issues.length > 0) {
      lines.push('\nخطاها و هشدارهای تشخیص‌داده‌شده:');
      for (const issue of sim.issues) {
        const icon = issue.severity === 'error' ? '🔴' : issue.severity === 'warning' ? '🟠' : '🔵';
        lines.push(`${icon} ${issue.messageFa}`);
      }
    } else {
      lines.push('\n✅ هیچ خطای اتصال کوتاه، مدار باز یا پایه معلق در این مدار یافت نشد.');
    }

    if (sim.ac?.cutoffFreq) {
      lines.push(`\n📉 فرکانس قطع (3dB-) شناسایی‌شده: ${formatSI(sim.ac.cutoffFreq, 'Hz')}`);
    }
  } else {
    lines.push(`Grounded analysis of "${circuit.name}" (MNA Engine — ${sim.elapsedMs} ms):`);
    lines.push(`• Components: ${circuit.components.length} | Wires: ${circuit.wires.length}`);
    if (sim.equivalentResistance !== undefined && Number.isFinite(sim.equivalentResistance)) {
      lines.push(`• Equivalent resistance seen by source: ${formatSI(sim.equivalentResistance, 'Ω')}`);
    }
    lines.push(`• Total supplied power: ${formatSI(sim.totalSuppliedPower, 'W')}`);

    const highlights = circuit.components
      .filter((c) => c.type !== 'ground')
      .slice(0, 8)
      .map((c) => {
        const r = sim.components[c.id];
        if (!r) return null;
        const reg = r.region ? ` [${r.region}]` : '';
        return `  - ${c.label}: V = ${formatSI(r.voltage, 'V')} | I = ${formatSI(r.current, 'A')} | P = ${formatSI(Math.abs(r.power), 'W')}${reg}`;
      })
      .filter(Boolean);

    if (highlights.length > 0) {
      lines.push('\nComputed component metrics:');
      lines.push(...(highlights as string[]));
    }

    if (sim.issues.length > 0) {
      lines.push('\nDetected ERC issues:');
      for (const issue of sim.issues) {
        const icon = issue.severity === 'error' ? '🔴' : issue.severity === 'warning' ? '🟠' : '🔵';
        lines.push(`${icon} ${issue.messageEn}`);
      }
    } else {
      lines.push('\n✅ No short circuits, open loops, or floating pins detected.');
    }

    if (sim.ac?.cutoffFreq) {
      lines.push(`\n📉 Detected -3 dB cutoff frequency: ${formatSI(sim.ac.cutoffFreq, 'Hz')}`);
    }
  }

  return lines.join('\n');
}

/**
 * Parses natural-language Persian or English circuit construction requests
 * into an approval-gated schematic proposal.
 */
export function parseCircuitPrompt(prompt: string): AssistantProposal | null {
  const raw = normalizeDigits(prompt.trim());
  const lower = raw.toLowerCase();

  const wantsBuild =
    /(بساز|ایجاد|طراحی|بکش|build|create|make|design|draw)/i.test(raw) ||
    /(منبع|مقاومت|خازن|دیود|led|series|parallel|rc|divider|source)/i.test(lower);

  if (!wantsBuild) return null;

  // Extract voltage value
  let voltage = 9;
  const vMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:ولت|v\b|volt)/i);
  if (vMatch) voltage = Math.max(0.5, Math.min(240, Number(vMatch[1])));

  // Extract resistor values in ohms / kohms
  const rValues: number[] = [];
  const rRegex = /(\d+(?:\.\d+)?)\s*(کیلو\s*اهم|کیلو|kΩ|kohm|k\b|اهم|ohm|Ω)/gi;
  let rm: RegExpExecArray | null;
  while ((rm = rRegex.exec(raw)) !== null) {
    const val = Number(rm[1]);
    const isK = /کیلو|k/i.test(rm[2]);
    rValues.push(isK ? val * 1000 : val);
  }

  // Handle Persian written pairs like "دو مقاومت یک و دو کیلو اهم"
  if (rValues.length === 0) {
    const pairMatch = raw.match(/(یک|دو|سه|چهار|پنج|one|two)\s*و\s*(یک|دو|سه|چهار|پنج|ten|two|three|four|five)\s*(کیلو\s*اهم|کیلو|kohm|k\b|اهم|ohm)?/i);
    if (pairMatch) {
      const a = parsePersianNumberWord(pairMatch[1]);
      const b = parsePersianNumberWord(pairMatch[2]);
      const mult = pairMatch[3] && /کیلو|k/i.test(pairMatch[3]) ? 1000 : 1;
      if (a && b) {
        rValues.push(a * mult, b * mult);
      }
    }
  }

  // Detect LED circuit
  if (/\bled\b|ال‌ای‌دی|دیود\s*نوری/i.test(raw)) {
    const rVal = rValues[0] ?? Math.max(100, Math.round((voltage - 2) / 0.02));
    return {
      id: `prop-${Date.now()}`,
      summaryFa: `مدار LED شامل منبع ${voltage}V و مقاومت محافظ ${formatSI(rVal, 'Ω')} به‌صورت سری`,
      summaryEn: `LED circuit with ${voltage}V source and ${formatSI(rVal, 'Ω')} current-limiting resistor`,
      recommendedMode: 'dc',
      circuit: {
        name: `LED ${voltage}V`,
        components: [
          { id: 'v1', type: 'dc_source', label: 'V1', x: 180, y: 240, rotation: 0, value: voltage },
          { id: 'r1', type: 'resistor', label: 'R1', x: 300, y: 140, rotation: 0, value: rVal },
          { id: 'led1', type: 'led', label: 'LED1', x: 440, y: 240, rotation: 90, value: 2.0, props: { vf: 2.0, ledColor: '#ef4444' } },
          { id: 'gnd1', type: 'ground', label: 'GND1', x: 180, y: 340, rotation: 0, value: 0 },
        ],
        wires: [
          { id: 'w1', points: [{ x: 180, y: 200 }, { x: 180, y: 140 }, { x: 260, y: 140 }] },
          { id: 'w2', points: [{ x: 340, y: 140 }, { x: 440, y: 140 }, { x: 440, y: 200 }] },
          { id: 'w3', points: [{ x: 440, y: 280 }, { x: 440, y: 320 }, { x: 180, y: 320 }, { x: 180, y: 280 }] },
        ],
      },
    };
  }

  // Detect RC circuit
  if (/\brc\b|خازن|capacitor/i.test(raw)) {
    const rVal = rValues[0] ?? 1000;
    let cVal = 100e-6;
    const cMatch = raw.match(/(\d+(?:\.\d+)?)\s*(میکروفاراد|میکرو|uF|µF|نانوفاراد|nF)/i);
    if (cMatch) {
      const n = Number(cMatch[1]);
      cVal = /نانو|n/i.test(cMatch[2]) ? n * 1e-9 : n * 1e-6;
    }
    const tau = rVal * cVal;
    return {
      id: `prop-${Date.now()}`,
      summaryFa: `مدار RC با منبع پالسی ${voltage}V، مقاومت ${formatSI(rVal, 'Ω')} و خازن ${formatSI(cVal, 'F')} (τ = ${formatSI(tau, 's')})`,
      summaryEn: `RC circuit with ${voltage}V pulse source, ${formatSI(rVal, 'Ω')} resistor, and ${formatSI(cVal, 'F')} capacitor (τ = ${formatSI(tau, 's')})`,
      recommendedMode: 'transient',
      transientConfig: { stopTime: Math.min(2, Math.max(0.005, tau * 6)), timeStep: 0 },
      circuit: {
        name: `RC ${formatSI(rVal, 'Ω')} ${formatSI(cVal, 'F')}`,
        components: [
          {
            id: 'v1',
            type: 'ac_source',
            label: 'VAC1',
            x: 180,
            y: 240,
            rotation: 0,
            value: voltage,
            props: { waveform: 'pulse', amplitude: voltage, frequency: Math.max(0.5, +(1 / (tau * 8)).toFixed(2)), offset: 0, duty: 0.5 },
          },
          { id: 'r1', type: 'resistor', label: 'R1', x: 300, y: 140, rotation: 0, value: rVal },
          { id: 'c1', type: 'capacitor', label: 'C1', x: 440, y: 240, rotation: 90, value: cVal },
          { id: 'gnd1', type: 'ground', label: 'GND1', x: 180, y: 340, rotation: 0, value: 0 },
        ],
        wires: [
          { id: 'w1', points: [{ x: 180, y: 200 }, { x: 180, y: 140 }, { x: 260, y: 140 }] },
          { id: 'w2', points: [{ x: 340, y: 140 }, { x: 440, y: 140 }, { x: 440, y: 200 }] },
          { id: 'w3', points: [{ x: 440, y: 280 }, { x: 440, y: 320 }, { x: 180, y: 320 }, { x: 180, y: 280 }] },
        ],
      },
    };
  }

  // Detect parallel resistors
  if (/موازی|parallel/i.test(raw)) {
    const r1 = rValues[0] ?? 1000;
    const r2 = rValues[1] ?? r1;
    const req = (r1 * r2) / (r1 + r2);
    return {
      id: `prop-${Date.now()}`,
      summaryFa: `مدار موازی شامل منبع ${voltage}V و مقاومت‌های ${formatSI(r1, 'Ω')} و ${formatSI(r2, 'Ω')} (Req = ${formatSI(req, 'Ω')})`,
      summaryEn: `Parallel circuit with ${voltage}V source, ${formatSI(r1, 'Ω')} and ${formatSI(r2, 'Ω')} (Req = ${formatSI(req, 'Ω')})`,
      recommendedMode: 'dc',
      circuit: {
        name: `Parallel ${voltage}V`,
        components: [
          { id: 'v1', type: 'dc_source', label: 'V1', x: 180, y: 240, rotation: 0, value: voltage },
          { id: 'r1', type: 'resistor', label: 'R1', x: 320, y: 240, rotation: 90, value: r1 },
          { id: 'r2', type: 'resistor', label: 'R2', x: 460, y: 240, rotation: 90, value: r2 },
          { id: 'gnd1', type: 'ground', label: 'GND1', x: 180, y: 340, rotation: 0, value: 0 },
        ],
        wires: [
          { id: 'w1', points: [{ x: 180, y: 200 }, { x: 180, y: 140 }, { x: 460, y: 140 }, { x: 460, y: 200 }] },
          { id: 'w2', points: [{ x: 320, y: 200 }, { x: 320, y: 140 }] },
          { id: 'w3', points: [{ x: 180, y: 280 }, { x: 180, y: 320 }, { x: 460, y: 320 }, { x: 460, y: 280 }] },
          { id: 'w4', points: [{ x: 320, y: 280 }, { x: 320, y: 320 }] },
        ],
      },
    };
  }

  // Detect series / divider resistors (handles user's exact example!)
  if (/سری|series|تقسیم|divider|مقاومت|resistor/i.test(raw)) {
    const r1 = rValues[0] ?? 1000;
    const r2 = rValues[1] ?? (rValues.length === 1 ? 0 : 2000);
    if (r2 > 0) {
      const iExp = voltage / (r1 + r2);
      return {
        id: `prop-${Date.now()}`,
        summaryFa: `مدار سری شامل منبع ${voltage}V و دو مقاومت ${formatSI(r1, 'Ω')} و ${formatSI(r2, 'Ω')} (جریان مورد انتظار: ${formatSI(iExp, 'A')})`,
        summaryEn: `Series circuit with ${voltage}V source, ${formatSI(r1, 'Ω')} and ${formatSI(r2, 'Ω')} (expected I: ${formatSI(iExp, 'A')})`,
        recommendedMode: 'dc',
        circuit: {
          name: `Series ${voltage}V`,
          components: [
            { id: 'v1', type: 'dc_source', label: 'V1', x: 180, y: 240, rotation: 0, value: voltage },
            { id: 'r1', type: 'resistor', label: 'R1', x: 300, y: 140, rotation: 0, value: r1 },
            { id: 'r2', type: 'resistor', label: 'R2', x: 440, y: 240, rotation: 90, value: r2 },
            { id: 'gnd1', type: 'ground', label: 'GND1', x: 180, y: 340, rotation: 0, value: 0 },
          ],
          wires: [
            { id: 'w1', points: [{ x: 180, y: 200 }, { x: 180, y: 140 }, { x: 260, y: 140 }] },
            { id: 'w2', points: [{ x: 340, y: 140 }, { x: 440, y: 140 }, { x: 440, y: 200 }] },
            { id: 'w3', points: [{ x: 440, y: 280 }, { x: 440, y: 320 }, { x: 180, y: 320 }, { x: 180, y: 280 }] },
          ],
        },
      };
    }

    return {
      id: `prop-${Date.now()}`,
      summaryFa: `مدار قانون اهم شامل منبع ${voltage}V و مقاومت ${formatSI(r1, 'Ω')}`,
      summaryEn: `Ohm's law circuit with ${voltage}V source and ${formatSI(r1, 'Ω')} resistor`,
      recommendedMode: 'dc',
      circuit: {
        name: `Ohms ${voltage}V`,
        components: [
          { id: 'v1', type: 'dc_source', label: 'V1', x: 200, y: 240, rotation: 0, value: voltage },
          { id: 'r1', type: 'resistor', label: 'R1', x: 400, y: 240, rotation: 90, value: r1 },
          { id: 'gnd1', type: 'ground', label: 'GND1', x: 200, y: 340, rotation: 0, value: 0 },
        ],
        wires: [
          { id: 'w1', points: [{ x: 200, y: 200 }, { x: 200, y: 140 }, { x: 400, y: 140 }, { x: 400, y: 200 }] },
          { id: 'w2', points: [{ x: 400, y: 280 }, { x: 400, y: 320 }, { x: 200, y: 320 }, { x: 200, y: 280 }] },
        ],
      },
    };
  }

  return null;
}

/**
 * Generates contextual electronics Q&A answer using live simulation state.
 * Note: For Phase 3 LLM upgrades, send the serialized circuit + real SimulationResult
 * to a secure backend endpoint (POST /api/assistant). NEVER store API keys in the browser.
 */
export function answerAssistantQuestion(
  prompt: string,
  circuit: CircuitData,
  sim: SimulationResult,
  lang: Language
): { text: string; proposal?: AssistantProposal } {
  const proposal = parseCircuitPrompt(prompt);
  if (proposal) {
    return {
      text:
        lang === 'fa'
          ? `مدار پیشنهادی را آماده کردم:\n${proposal.summaryFa}\n\nلطفاً پیش‌نمایش را تأیید کنید تا روی صفحه اعمال و بلافاصله با موتور MNA شبیه‌سازی شود.`
          : `I prepared the requested circuit:\n${proposal.summaryEn}\n\nPlease approve or reject below before applying it to the canvas.`,
      proposal,
    };
  }

  const lower = prompt.toLowerCase();

  if (/خطا|ایراد|مشکل|error|fault|short|اتصال کوتاه|باز|open/i.test(lower)) {
    if (sim.issues.length === 0) {
      return {
        text:
          lang === 'fa'
            ? 'در بررسی فعلی هیچ خطای اتصال کوتاه، مدار باز یا پایه معلق پیدا نشد. مدار به‌درستی بسته شده و مرجع زمین دارد.'
            : 'No short circuits, open loops, or floating pins were found. The circuit is properly closed and grounded.',
      };
    }
    const list = sim.issues.map((i) => `• ${lang === 'fa' ? i.messageFa : i.messageEn}`).join('\n');
    return {
      text:
        lang === 'fa'
          ? `موتور بررسی خطا (ERC) موارد زیر را در مدار شما یافت:\n${list}`
          : `ERC detected the following issues in your circuit:\n${list}`,
    };
  }

  if (/قانون اهم|ohm/i.test(lower)) {
    return {
      text:
        lang === 'fa'
          ? 'قانون اهم: V = I × R\nیعنی جریان (آمپر) برابر ولتاژ (ولت) تقسیم بر مقاومت (اهم) است.\nمثلاً با منبع 9V و مقاومت 1kΩ، جریان دقیقاً 9mA و توان تلف‌شده 81mW خواهد بود.'
          : "Ohm's Law: V = I × R\nCurrent (A) equals Voltage (V) divided by Resistance (Ω).\nFor example, 9 V across 1 kΩ yields exactly 9 mA and 81 mW.",
    };
  }

  return {
    text: analyzeCurrentCircuit(circuit, sim, lang),
  };
}
