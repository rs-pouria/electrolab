import React from 'react';
import { formatSI } from '../engine/componentCatalog';
import { ComponentInstance, ComponentResult } from '../engine/types';

interface Props {
  type: ComponentInstance['type'];
  comp?: ComponentInstance;
  result?: ComponentResult;
  compact?: boolean;
}

/** Authentic IEC/IEEE schematic SVG symbols for all 18 ElectroLab components */
export const SchematicSymbol: React.FC<Props> = ({ type, comp, result, compact = false }) => {
  const stroke = 'var(--symbol-stroke)';
  const fill = 'var(--symbol-fill)';
  const sw = compact ? 2 : 2.1;

  switch (type) {
    case 'resistor':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={-40} y1={0} x2={-24} y2={0} />
          <polyline points="-24,0 -19,-9 -11,9 -3,-9 5,9 13,-9 21,9 24,0" />
          <line x1={24} y1={0} x2={40} y2={0} />
        </g>
      );

    case 'potentiometer': {
      const wiper = comp?.props?.wiper ?? 0.5;
      const wx = -20 + wiper * 40;
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={-40} y1={0} x2={-24} y2={0} />
          <polyline points="-24,0 -19,-9 -11,9 -3,-9 5,9 13,-9 21,9 24,0" />
          <line x1={24} y1={0} x2={40} y2={0} />
          <line x1={0} y1={-40} x2={0} y2={-22} />
          <line x1={0} y1={-22} x2={wx} y2={-12} />
          <polyline points={`${wx - 5},-18 ${wx},-11 ${wx + 5},-18`} />
        </g>
      );
    }

    case 'capacitor':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round">
          <line x1={-40} y1={0} x2={-5} y2={0} />
          <line x1={-5} y1={-15} x2={-5} y2={15} strokeWidth={sw + 0.4} />
          <line x1={5} y1={-15} x2={5} y2={15} strokeWidth={sw + 0.4} />
          <line x1={5} y1={0} x2={40} y2={0} />
        </g>
      );

    case 'inductor':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round">
          <line x1={-40} y1={0} x2={-24} y2={0} />
          <path d="M-24 0 A6 7 0 0 1 -12 0 A6 7 0 0 1 0 0 A6 7 0 0 1 12 0 A6 7 0 0 1 24 0" />
          <line x1={24} y1={0} x2={40} y2={0} />
        </g>
      );

    case 'dc_source':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round">
          <line x1={0} y1={-40} x2={0} y2={-20} />
          <circle cx={0} cy={0} r={20} fill={fill} />
          <line x1={-6} y1={-7} x2={6} y2={-7} stroke="var(--danger)" />
          <line x1={0} y1={-13} x2={0} y2={-1} stroke="var(--danger)" />
          <line x1={-6} y1={8} x2={6} y2={8} />
          <line x1={0} y1={20} x2={0} y2={40} />
        </g>
      );

    case 'ac_source':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round">
          <line x1={0} y1={-40} x2={0} y2={-20} />
          <circle cx={0} cy={0} r={20} fill={fill} />
          <path
            d="M-11 0 Q-5.5 -10 0 0 T11 0"
            stroke="var(--accent-strong)"
            strokeWidth={sw}
          />
          <line x1={0} y1={20} x2={0} y2={40} />
        </g>
      );

    case 'current_source':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={0} y1={-40} x2={0} y2={-20} />
          <circle cx={0} cy={0} r={20} fill={fill} />
          <line x1={0} y1={11} x2={0} y2={-11} stroke="var(--success)" />
          <polyline points="-5,-5 0,-11 5,-5" stroke="var(--success)" />
          <line x1={0} y1={20} x2={0} y2={40} />
        </g>
      );

    case 'switch': {
      const closed = comp?.props?.closed ?? true;
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round">
          <line x1={-40} y1={0} x2={-16} y2={0} />
          <line x1={16} y1={0} x2={40} y2={0} />
          <circle cx={-16} cy={0} r={3.5} fill={fill} />
          <circle cx={16} cy={0} r={3.5} fill={fill} />
          {closed ? (
            <line x1={-13} y1={-1} x2={13} y2={-1} stroke="var(--success)" strokeWidth={sw + 0.5} />
          ) : (
            <line x1={-13} y1={-2} x2={12} y2={-15} stroke="var(--warning)" strokeWidth={sw + 0.5} />
          )}
        </g>
      );
    }

    case 'ground':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round">
          <line x1={0} y1={-20} x2={0} y2={0} />
          <line x1={-14} y1={0} x2={14} y2={0} />
          <line x1={-9} y1={6} x2={9} y2={6} />
          <line x1={-4} y1={12} x2={4} y2={12} />
        </g>
      );

    case 'diode':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={-40} y1={0} x2={-10} y2={0} />
          <polygon points="-10,-11 -10,11 10,0" fill={fill} />
          <line x1={10} y1={-11} x2={10} y2={11} />
          <line x1={10} y1={0} x2={40} y2={0} />
        </g>
      );

    case 'led': {
      const ledColor = comp?.props?.ledColor ?? '#ef4444';
      const brightness = result?.brightness ?? 0;
      const overload = result?.region === 'OVERLOAD';
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {brightness > 0.02 && !compact && (
            <circle
              cx={0}
              cy={0}
              r={16 + brightness * 14}
              fill={overload ? '#ff4400' : ledColor}
              fillOpacity={0.18 + brightness * 0.32}
              stroke="none"
            />
          )}
          <line x1={-40} y1={0} x2={-10} y2={0} />
          <polygon
            points="-10,-11 -10,11 10,0"
            fill={brightness > 0.05 ? ledColor : fill}
            fillOpacity={brightness > 0.05 ? 0.35 + brightness * 0.65 : 1}
          />
          <line x1={10} y1={-11} x2={10} y2={11} />
          <line x1={10} y1={0} x2={40} y2={0} />
          <path d="M2 -14 L10 -22 M8 -11 L16 -19" stroke={brightness > 0.05 ? ledColor : stroke} strokeWidth={1.6} />
          <polyline points="6,-22 10,-22 10,-18" stroke={brightness > 0.05 ? ledColor : stroke} strokeWidth={1.5} />
          <polyline points="12,-19 16,-19 16,-15" stroke={brightness > 0.05 ? ledColor : stroke} strokeWidth={1.5} />
        </g>
      );
    }

    case 'zener':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={-40} y1={0} x2={-10} y2={0} />
          <polygon points="-10,-11 -10,11 10,0" fill={fill} />
          <polyline points="5,-14 10,-11 10,11 15,14" />
          <line x1={10} y1={0} x2={40} y2={0} />
        </g>
      );

    case 'npn':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={6} cy={0} r={22} fill={fill} strokeWidth={1.5} strokeOpacity={0.7} />
          <line x1={-40} y1={0} x2={-2} y2={0} />
          <line x1={-2} y1={-14} x2={-2} y2={14} strokeWidth={sw + 0.8} />
          <line x1={-2} y1={-6} x2={20} y2={-22} />
          <line x1={20} y1={-22} x2={20} y2={-40} />
          <line x1={-2} y1={6} x2={20} y2={22} />
          <line x1={20} y1={22} x2={20} y2={40} />
          <polygon points="10,15 19,21 15,11" fill={stroke} stroke="none" />
        </g>
      );

    case 'pnp':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={6} cy={0} r={22} fill={fill} strokeWidth={1.5} strokeOpacity={0.7} />
          <line x1={-40} y1={0} x2={-2} y2={0} />
          <line x1={-2} y1={-14} x2={-2} y2={14} strokeWidth={sw + 0.8} />
          <line x1={-2} y1={-6} x2={20} y2={-22} />
          <line x1={20} y1={-22} x2={20} y2={-40} />
          <line x1={-2} y1={6} x2={20} y2={22} />
          <line x1={20} y1={22} x2={20} y2={40} />
          <polygon points="10,-15 1,-8 7,-19" fill={stroke} stroke="none" />
        </g>
      );

    case 'mosfet':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx={6} cy={0} r={22} fill={fill} strokeWidth={1.5} strokeOpacity={0.7} />
          <line x1={-40} y1={0} x2={-6} y2={0} />
          <line x1={-6} y1={-13} x2={-6} y2={13} />
          <line x1={1} y1={-15} x2={1} y2={-7} strokeWidth={sw + 0.5} />
          <line x1={1} y1={-4} x2={1} y2={4} strokeWidth={sw + 0.5} />
          <line x1={1} y1={7} x2={1} y2={15} strokeWidth={sw + 0.5} />
          <polyline points="1,-11 20,-11 20,-40" />
          <polyline points="1,11 20,11 20,40" />
          <line x1={1} y1={0} x2={20} y2={0} />
          <line x1={20} y1={0} x2={20} y2={11} />
          <polygon points="1,0 9,-4 9,4" fill={stroke} stroke="none" />
        </g>
      );

    case 'opamp':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={-40} y1={-20} x2={-22} y2={-20} />
          <line x1={-40} y1={20} x2={-22} y2={20} />
          <polygon points="-22,-30 -22,30 28,0" fill={fill} />
          <line x1={28} y1={0} x2={40} y2={0} />
          <text x={-16} y={-14} fontSize={12} fill="var(--success)" stroke="none" fontWeight="700">+</text>
          <text x={-16} y={24} fontSize={14} fill="var(--danger)" stroke="none" fontWeight="700">−</text>
        </g>
      );

    case 'voltmeter':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none">
          <line x1={-40} y1={0} x2={-18} y2={0} />
          <circle cx={0} cy={0} r={18} fill="var(--lcd-bg)" stroke="var(--accent)" />
          <text
            x={0}
            y={compact ? 5 : result ? -2 : 5}
            textAnchor="middle"
            fontSize={compact ? 13 : 11}
            fill="var(--lcd-text)"
            stroke="none"
            fontWeight="700"
            className="mono"
          >
            V
          </text>
          {!compact && result && (
            <text
              x={0}
              y={10}
              textAnchor="middle"
              fontSize={7.8}
              fill="var(--lcd-text)"
              stroke="none"
              fontWeight="600"
              className="mono"
            >
              {formatSI(result.voltage, '', 1)}
            </text>
          )}
          <line x1={18} y1={0} x2={40} y2={0} />
        </g>
      );

    case 'ammeter':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none">
          <line x1={-40} y1={0} x2={-18} y2={0} />
          <circle cx={0} cy={0} r={18} fill="var(--lcd-bg)" stroke="var(--success)" />
          <text
            x={0}
            y={compact ? 5 : result ? -2 : 5}
            textAnchor="middle"
            fontSize={compact ? 13 : 11}
            fill="var(--success)"
            stroke="none"
            fontWeight="700"
            className="mono"
          >
            A
          </text>
          {!compact && result && (
            <text
              x={0}
              y={10}
              textAnchor="middle"
              fontSize={7.8}
              fill="var(--success)"
              stroke="none"
              fontWeight="600"
              className="mono"
            >
              {formatSI(result.current, '', 1)}
            </text>
          )}
          <line x1={18} y1={0} x2={40} y2={0} />
        </g>
      );
  }
};
