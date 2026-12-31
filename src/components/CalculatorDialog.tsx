import React, { useEffect, useRef, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import { formatSI } from '../engine/componentCatalog';
import { Language } from '../engine/types';

interface Props {
  open: boolean;
  onClose: () => void;
  lang: Language;
}

const E24 = [100, 120, 150, 180, 220, 270, 330, 390, 470, 560, 680, 820, 1000, 1200, 1500, 2200, 3300, 4700, 10000];

export const CalculatorDialog: React.FC<Props> = ({ open, onClose, lang }) => {
  const ref = useRef<HTMLDialogElement>(null);

  // Ohm's law state
  const [ohmV, setOhmV] = useState(9);
  const [ohmR, setOhmR] = useState(1000);

  // Series / Parallel state
  const [resList, setResList] = useState('1000, 2000');

  // Voltage divider state
  const [divVin, setDivVin] = useState(12);
  const [divR1, setDivR1] = useState(1000);
  const [divR2, setDivR2] = useState(1000);

  // LED resistor state
  const [ledVs, setLedVs] = useState(9);
  const [ledVf, setLedVf] = useState(2);
  const [ledImA, setLedImA] = useState(20);

  // Reactive / AC state
  const [acFreq, setAcFreq] = useState(1000);
  const [acCuf, setAcCuf] = useState(1);
  const [acLmH, setAcLmH] = useState(10);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  // Fallback light-dismiss for Safari
  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    const dlg = ref.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return;
    if (e.target !== dlg) return;
    const rect = dlg.getBoundingClientRect();
    const inside =
      rect.top <= e.clientY &&
      e.clientY <= rect.top + rect.height &&
      rect.left <= e.clientX &&
      e.clientX <= rect.left + rect.width;
    if (!inside) dlg.close();
  };

  // Calculations
  const ohmI = ohmR > 0 ? ohmV / ohmR : 0;
  const ohmP = ohmV * ohmI;

  const parsedR = resList
    .split(/[,،\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  const rSeries = parsedR.reduce((a, b) => a + b, 0);
  const rParallel = parsedR.length > 0 ? 1 / parsedR.reduce((a, b) => a + 1 / b, 0) : 0;

  const vOut = divR1 + divR2 > 0 ? (divVin * divR2) / (divR1 + divR2) : 0;
  const divI = divR1 + divR2 > 0 ? divVin / (divR1 + divR2) : 0;

  const ledI = Math.max(0.0001, ledImA / 1000);
  const ledR = Math.max(0, (ledVs - ledVf) / ledI);
  const ledP = Math.max(0, (ledVs - ledVf) * ledI);
  const nearestE24 = E24.find((v) => v >= ledR) ?? Math.ceil(ledR);

  const cFarad = Math.max(1e-12, acCuf * 1e-6);
  const lHenry = Math.max(1e-9, acLmH * 1e-3);
  const fSafe = Math.max(1e-3, acFreq);
  const xc = 1 / (2 * Math.PI * fSafe * cFarad);
  const xl = 2 * Math.PI * fSafe * lHenry;
  const tau = ohmR * cFarad;
  const fRes = 1 / (2 * Math.PI * Math.sqrt(lHenry * cFarad));

  return (
    <dialog
      ref={ref}
      className="app-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="calc-dialog-title"
      onClose={onClose}
      onClick={handleBackdropClick}
    >
      <div className="dialog-header">
        <h2 id="calc-dialog-title">
          <Calculator size={18} color="var(--accent-strong)" />
          {lang === 'fa' ? 'ماشین‌حساب جامع الکترونیک' : 'Electronics Calculator'}
        </h2>
        <button className="btn btn-icon" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="dialog-body">
        <div className="calc-grid">
          {/* Ohm's Law & Power */}
          <div className="calc-card">
            <strong>{lang === 'fa' ? 'قانون اهم و توان الکتریکی' : "Ohm's Law & Power"}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field">
                <label>V (Volt)</label>
                <input type="number" value={ohmV} onChange={(e) => setOhmV(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>R (Ω)</label>
                <input type="number" min="0.1" value={ohmR} onChange={(e) => setOhmR(Number(e.target.value))} />
              </div>
            </div>
            <div className="calc-result mono">
              {`I = V / R = ${ohmV} / ${ohmR} = ${formatSI(ohmI, 'A', 3)}\nP = V × I = ${formatSI(ohmP, 'W', 3)}`}
            </div>
          </div>

          {/* Series & Parallel */}
          <div className="calc-card">
            <strong>{lang === 'fa' ? 'مقاومت معادل سری و موازی' : 'Series & Parallel Resistors'}</strong>
            <div className="field">
              <label>{lang === 'fa' ? 'لیست مقاومت‌ها (Ω با کاما):' : 'Resistors in Ω (comma-separated):'}</label>
              <input type="text" value={resList} onChange={(e) => setResList(e.target.value)} className="mono" />
            </div>
            <div className="calc-result mono">
              {`R(series)   = ${formatSI(rSeries, 'Ω', 3)}\nR(parallel) = ${formatSI(rParallel, 'Ω', 3)}`}
            </div>
          </div>

          {/* Voltage Divider */}
          <div className="calc-card">
            <strong>{lang === 'fa' ? 'تقسیم‌کننده ولتاژ' : 'Voltage Divider'}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              <div className="field">
                <label>Vin (V)</label>
                <input type="number" value={divVin} onChange={(e) => setDivVin(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>R1 (Ω)</label>
                <input type="number" value={divR1} onChange={(e) => setDivR1(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>R2 (Ω)</label>
                <input type="number" value={divR2} onChange={(e) => setDivR2(Number(e.target.value))} />
              </div>
            </div>
            <div className="calc-result mono">
              {`Vout = Vin × R2/(R1+R2)\n     = ${vOut.toFixed(3)} V\nI    = ${formatSI(divI, 'A', 3)}`}
            </div>
          </div>

          {/* LED Resistor */}
          <div className="calc-card">
            <strong>{lang === 'fa' ? 'مقاومت محدودکننده جریان LED' : 'LED Current-Limiting Resistor'}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              <div className="field">
                <label>Vs (V)</label>
                <input type="number" value={ledVs} onChange={(e) => setLedVs(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>Vf (V)</label>
                <input type="number" step="0.1" value={ledVf} onChange={(e) => setLedVf(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>I (mA)</label>
                <input type="number" value={ledImA} onChange={(e) => setLedImA(Number(e.target.value))} />
              </div>
            </div>
            <div className="calc-result mono">
              {`R = (${ledVs} - ${ledVf}) / ${ledImA}mA = ${ledR.toFixed(1)} Ω\nE24 Standard: ${nearestE24} Ω\nPower: ${formatSI(ledP, 'W', 2)}`}
            </div>
          </div>

          {/* Reactance, RC Tau, Resonance */}
          <div className="calc-card" style={{ gridColumn: '1 / -1' }}>
            <strong>{lang === 'fa' ? 'راکتانس خازنی/سلفی، ثابت زمانی RC و تشدید AC' : 'Reactance (Xc/XL), RC Time Constant & RLC Resonance'}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              <div className="field">
                <label>f (Hz)</label>
                <input type="number" min="0.1" value={acFreq} onChange={(e) => setAcFreq(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>C (µF)</label>
                <input type="number" step="0.1" min="0.001" value={acCuf} onChange={(e) => setAcCuf(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>L (mH)</label>
                <input type="number" step="0.1" min="0.001" value={acLmH} onChange={(e) => setAcLmH(Number(e.target.value))} />
              </div>
              <div className="field">
                <label>R (Ω)</label>
                <input type="number" min="1" value={ohmR} onChange={(e) => setOhmR(Number(e.target.value))} />
              </div>
            </div>
            <div className="calc-result mono">
              {`Xc = 1/(2πfC) = ${formatSI(xc, 'Ω', 2)}   |   XL = 2πfL = ${formatSI(xl, 'Ω', 2)}\nτ (RC) = R×C = ${formatSI(tau, 's', 3)}   |   fc = 1/(2πRC) = ${formatSI(1 / (2 * Math.PI * ohmR * cFarad), 'Hz', 2)}\nf₀ (RLC Resonance) = 1/(2π√LC) = ${formatSI(fRes, 'Hz', 2)}`}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
};
