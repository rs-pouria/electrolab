import React, { useEffect, useRef, useState } from 'react';
import { formatSI } from '../engine/componentCatalog';
import { AcSweepResult, Language, TransientResult } from '../engine/types';

const TRACE_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#f43f5e', '#a3e635', '#fb923c'];

interface ScopeProps {
  transient?: TransientResult;
  lang: Language;
  stopTime: number;
  onChangeStopTime: (val: number) => void;
}

export const OscilloscopePlot: React.FC<ScopeProps> = ({ transient, lang, stopTime, onChangeStopTime }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hiddenNodes, setHiddenNodes] = useState<Set<string>>(new Set());

  const nodeKeys = transient ? Object.keys(transient.nodeVoltages) : [];
  const visibleKeys = nodeKeys.filter((k) => !hiddenNodes.has(k));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !transient || transient.times.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 175;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.direction = 'ltr';

    const isLight = document.documentElement.dataset.theme === 'light';
    ctx.fillStyle = isLight ? '#f8fafc' : '#070d14';
    ctx.fillRect(0, 0, w, h);

    const padL = 48, padR = 14, padT = 12, padB = 22;
    const pw = w - padL - padR;
    const ph = h - padT - padB;

    // Grid
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.09)' : 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (ph * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();
    }
    for (let i = 0; i <= 8; i++) {
      const x = padL + (pw * i) / 8;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();
    }

    // Y Range
    let minV = Infinity, maxV = -Infinity;
    for (const k of visibleKeys) {
      for (const v of transient.nodeVoltages[k]) {
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
    }
    if (!Number.isFinite(minV) || minV === maxV) {
      minV = -1;
      maxV = 5;
    }
    const margin = (maxV - minV) * 0.12 || 1;
    minV -= margin;
    maxV += margin;

    const tMax = transient.times[transient.times.length - 1] || 1;
    const xOf = (t: number) => padL + (t / tMax) * pw;
    const yOf = (v: number) => padT + ph - ((v - minV) / (maxV - minV)) * ph;

    // Zero line
    if (minV < 0 && maxV > 0) {
      ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.28)' : 'rgba(226,232,240,0.28)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(0));
      ctx.lineTo(padL + pw, yOf(0));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Axis labels
    ctx.fillStyle = isLight ? '#475569' : '#94a3b8';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const val = maxV - ((maxV - minV) * i) / 4;
      ctx.fillText(val.toFixed(1) + 'V', padL - 6, padT + (ph * i) / 4 + 3);
    }
    ctx.textAlign = 'center';
    for (let i = 0; i <= 4; i++) {
      const tv = (tMax * i) / 4;
      ctx.fillText(formatSI(tv, 's', 1), padL + (pw * i) / 4, h - 6);
    }

    // Plot traces
    nodeKeys.forEach((key, kIdx) => {
      if (hiddenNodes.has(key)) return;
      const vals = transient.nodeVoltages[key];
      ctx.strokeStyle = TRACE_COLORS[kIdx % TRACE_COLORS.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      vals.forEach((v, i) => {
        const px = xOf(transient.times[i]);
        const py = yOf(v);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });

    // Crosshair
    if (hoverIdx !== null && hoverIdx < transient.times.length) {
      const cx = xOf(transient.times[hoverIdx]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + ph);
      ctx.stroke();
    }
  }, [transient, hoverIdx, hiddenNodes, nodeKeys, visibleKeys]);

  const toggleNode = (k: string) => {
    setHiddenNodes((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  if (!transient || transient.times.length < 2) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: 12.5, padding: 12 }}>
        {lang === 'fa'
          ? 'برای مشاهده شکل موج اسیلوسکوپ، حالت تحلیل را روی «گذرا / اسیلوسکوپ» قرار دهید.'
          : 'Switch analysis mode to "Transient / Scope" to view live waveforms.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, blockSize: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {nodeKeys.map((k, idx) => {
            const color = TRACE_COLORS[idx % TRACE_COLORS.length];
            const active = !hiddenNodes.has(k);
            const val = hoverIdx !== null ? transient.nodeVoltages[k][hoverIdx] : undefined;
            const arr = transient.nodeVoltages[k];
            const vpp = Math.max(...arr) - Math.min(...arr);
            return (
              <button
                key={k}
                className="chip mono"
                onClick={() => toggleNode(k)}
                style={{
                  borderColor: active ? color : 'var(--border)',
                  opacity: active ? 1 : 0.45,
                  color: active ? color : 'var(--text-muted)',
                }}
              >
                {`V(${k}): ${val !== undefined ? val.toFixed(2) + 'V' : 'Vpp=' + vpp.toFixed(2) + 'V'}`}
              </button>
            );
          })}
          {hoverIdx !== null && (
            <span className="mono" style={{ fontSize: 11, color: 'var(--warning)' }}>
              t = {formatSI(transient.times[hoverIdx], 's', 2)}
            </span>
          )}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
          {lang === 'fa' ? 'زمان کل (s):' : 'Stop (s):'}
          <input
            type="number"
            step="any"
            min="0.0001"
            max="20"
            value={stopTime}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n > 0) onChangeStopTime(n);
            }}
            className="mono"
            style={{
              inlineSize: 78,
              blockSize: 24,
              paddingInline: 6,
              borderRadius: 5,
              border: '1px solid var(--border)',
              background: 'var(--bg-canvas)',
            }}
          />
        </label>
      </div>
      <canvas
        ref={canvasRef}
        style={{ inlineSize: '100%', flex: 1, minBlockSize: 145, borderRadius: 8, border: '1px solid var(--border)', cursor: 'crosshair', display: 'block' }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - 48) / Math.max(1, rect.width - 62)));
          setHoverIdx(Math.round(frac * (transient.times.length - 1)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      />
    </div>
  );
};

interface BodeProps {
  ac?: AcSweepResult;
  lang: Language;
}

export const BodePlot: React.FC<BodeProps> = ({ ac, lang }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const nodeKeys = ac ? Object.keys(ac.magnitudeDb) : [];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ac || ac.frequencies.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 175;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.direction = 'ltr';

    const isLight = document.documentElement.dataset.theme === 'light';
    ctx.fillStyle = isLight ? '#f8fafc' : '#070d14';
    ctx.fillRect(0, 0, w, h);

    const padL = 52, padR = 46, padT = 12, padB = 22;
    const pw = w - padL - padR;
    const ph = h - padT - padB;

    const logMin = Math.log10(ac.frequencies[0]);
    const logMax = Math.log10(ac.frequencies[ac.frequencies.length - 1]);
    const xOf = (f: number) => padL + ((Math.log10(f) - logMin) / (logMax - logMin)) * pw;
    const yDb = (db: number) => padT + ph - ((db - -60) / (10 - -60)) * ph;

    // Decade vertical grid
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.09)' : 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = isLight ? '#475569' : '#94a3b8';
    ctx.textAlign = 'center';
    for (let d = Math.ceil(logMin); d <= Math.floor(logMax); d++) {
      const f = Math.pow(10, d);
      const x = xOf(f);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();
      ctx.fillText(formatSI(f, 'Hz', 0), x, h - 6);
    }

    ctx.textAlign = 'right';
    [-60, -40, -20, -3, 0, 10].forEach((db) => {
      const y = yDb(db);
      ctx.strokeStyle = db === -3 ? 'rgba(245,158,11,0.45)' : isLight ? 'rgba(15,23,42,0.09)' : 'rgba(148,163,184,0.14)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();
      if (db === -3) {
        ctx.save();
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f59e0b';
        ctx.fillText('-3dB', padL + pw + 5, y + 3);
        ctx.restore();
      } else {
        ctx.fillText(`${db}dB`, padL - 6, y + 3);
      }
    });

    // Plot magnitude curves
    nodeKeys.forEach((k, idx) => {
      ctx.strokeStyle = TRACE_COLORS[idx % TRACE_COLORS.length];
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ac.magnitudeDb[k].forEach((db, i) => {
        const x = xOf(ac.frequencies[i]);
        const y = Math.max(padT, Math.min(padT + ph, yDb(db)));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });

    // Draw cutoff frequency marker
    if (ac.cutoffFreq) {
      const fx = xOf(ac.cutoffFreq);
      ctx.strokeStyle = '#f59e0b';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(fx, padT);
      ctx.lineTo(fx, padT + ph);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (hoverIdx !== null && hoverIdx < ac.frequencies.length) {
      const hx = xOf(ac.frequencies[hoverIdx]);
      ctx.strokeStyle = 'rgba(245,158,11,0.75)';
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + ph);
      ctx.stroke();
    }
  }, [ac, hoverIdx, nodeKeys]);

  if (!ac || ac.frequencies.length < 2) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: 12.5, padding: 12 }}>
        {lang === 'fa'
          ? 'برای مشاهده نمودار پاسخ فرکانسی (Bode)، حالت تحلیل را روی «پاسخ فرکانسی AC» قرار دهید.'
          : 'Switch analysis mode to "AC Sweep (Bode)" to view frequency response.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, blockSize: '100%' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 11.5 }}>
        {ac.cutoffFreq && (
          <span className="floating-pill" style={{ color: 'var(--warning)', borderColor: 'rgba(245,158,11,0.4)' }}>
            <span>
              {lang === 'fa' ? 'فرکانس قطع' : 'Cutoff'}{' '}
              <span className="mono" dir="ltr">(-3dB)</span>:
            </span>
            <strong className="mono">{formatSI(ac.cutoffFreq, 'Hz', 2)}</strong>
          </span>
        )}
        {nodeKeys.map((k, idx) => {
          const color = TRACE_COLORS[idx % TRACE_COLORS.length];
          const db = hoverIdx !== null ? ac.magnitudeDb[k][hoverIdx] : undefined;
          const ph = hoverIdx !== null ? ac.phaseDeg[k][hoverIdx] : undefined;
          return (
            <span key={k} className="mono" style={{ color, fontSize: 11 }}>
              {k}
              {db !== undefined ? `: ${db.toFixed(1)} dB (${ph?.toFixed(0)}°)` : ''}
            </span>
          );
        })}
        {hoverIdx !== null && (
          <span className="mono" style={{ color: 'var(--warning)', fontSize: 11 }}>
            f = {formatSI(ac.frequencies[hoverIdx], 'Hz', 1)}
          </span>
        )}
      </div>
      <canvas
        ref={canvasRef}
        style={{ inlineSize: '100%', flex: 1, minBlockSize: 145, borderRadius: 8, border: '1px solid var(--border)', cursor: 'crosshair', display: 'block' }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - 52) / Math.max(1, rect.width - 98)));
          setHoverIdx(Math.round(frac * (ac.frequencies.length - 1)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      />
    </div>
  );
};
