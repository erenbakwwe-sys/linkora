import React from 'react';

/** Flat product scenes in the Linkora palette (ink #102A4D, blue #0B6FC4, wash #E8F3FC). */
const INK = '#102A4D';
const BLUE = '#0B6FC4';
const WASH = '#E8F3FC';
const MID = '#B5D3EE';
const SUN = '#FFC94D';

type P = { className?: string };
const Svg = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <svg viewBox="0 0 320 200" className={className} role="img" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
    {children}
  </svg>
);

export function StairliftScene({ className }: P) {
  const steps = Array.from({ length: 7 });
  return (
    <Svg className={className}>
      <rect width="320" height="200" fill={WASH} />
      <rect x="0" y="168" width="320" height="32" fill="#D6E7F7" />
      {/* staircase */}
      {steps.map((_, i) => (
        <rect key={i} x={70 + i * 26} y={168 - (i + 1) * 18} width={26 * (7 - i) + 40} height="18" fill={i % 2 ? '#FFFFFF' : '#F3F8FD'} stroke={MID} />
      ))}
      {/* rail */}
      <path d="M64 162 L246 36" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      <path d="M64 162 L246 36" stroke="#5B6B8A" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="2 6" />
      {/* carriage on the rail */}
      <g transform="translate(128 118) rotate(-34.7)">
        <rect x="-16" y="-9" width="32" height="14" rx="4" fill={INK} />
      </g>
      {/* chair: backrest, seat, armrest, footrest */}
      <rect x="120" y="62" width="14" height="46" rx="6" fill={BLUE} />
      <rect x="122" y="100" width="44" height="14" rx="6" fill={BLUE} />
      <rect x="134" y="86" width="30" height="6" rx="3" fill={INK} />
      <rect x="160" y="86" width="5" height="16" rx="2" fill={INK} />
      <rect x="150" y="114" width="6" height="22" rx="2" fill={INK} />
      <rect x="146" y="134" width="26" height="6" rx="3" fill={INK} />
      {/* banister posts */}
      <path d="M250 32 V168" stroke={MID} strokeWidth="3" />
    </Svg>
  );
}

export function SolarScene({ className }: P) {
  const cells = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) cells.push([r, c]);
  return (
    <Svg className={className}>
      <rect width="320" height="200" fill={WASH} />
      <circle cx="262" cy="46" r="22" fill={SUN} />
      <rect x="0" y="176" width="320" height="24" fill="#D6E7F7" />
      {/* house */}
      <rect x="70" y="104" width="170" height="72" fill="#FFFFFF" stroke={MID} />
      <path d="M52 108 L155 44 L258 108 Z" fill={INK} />
      {/* panels on roof */}
      <g transform="matrix(1 0 -0.62 0.62 0 0)">
        {cells.map(([r, c]) => (
          <rect key={`${r}-${c}`} x={205 + c * 21} y={106 + r * 22} width="19" height="20" fill={BLUE} stroke="#6FB3EA" strokeWidth="1" />
        ))}
      </g>
      {/* windows & door */}
      <rect x="92" y="122" width="34" height="26" fill={WASH} stroke={MID} />
      <rect x="184" y="122" width="34" height="26" fill={WASH} stroke={MID} />
      <rect x="140" y="132" width="30" height="44" fill={BLUE} />
    </Svg>
  );
}

export function HeatPumpScene({ className }: P) {
  return (
    <Svg className={className}>
      <rect width="320" height="200" fill={WASH} />
      {/* wall with siding */}
      {Array.from({ length: 9 }).map((_, i) => (
        <rect key={i} x="0" y={i * 20} width="320" height="20" fill={i % 2 ? '#F6FAFE' : '#FFFFFF'} />
      ))}
      <rect x="0" y="170" width="320" height="30" fill="#D6E7F7" />
      <rect x="28" y="40" width="62" height="78" fill={WASH} stroke={MID} />
      <path d="M59 40 V118 M28 79 H90" stroke={MID} />
      {/* outdoor unit */}
      <rect x="128" y="86" width="150" height="88" rx="8" fill="#FFFFFF" stroke={INK} strokeWidth="3" />
      <circle cx="188" cy="130" r="32" fill={WASH} stroke={INK} strokeWidth="3" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <path key={a} d="M188 130 q10 -18 0 -26" stroke={BLUE} strokeWidth="5" fill="none" strokeLinecap="round" transform={`rotate(${a} 188 130)`} />
      ))}
      <circle cx="188" cy="130" r="5" fill={INK} />
      {Array.from({ length: 6 }).map((_, i) => (
        <rect key={i} x="236" y={102 + i * 10} width="30" height="4" rx="2" fill={MID} />
      ))}
      <rect x="140" y="174" width="12" height="8" fill={INK} />
      <rect x="254" y="174" width="12" height="8" fill={INK} />
      <path d="M140 92 C120 60 100 70 96 40" stroke={INK} strokeWidth="3" fill="none" />
    </Svg>
  );
}

export function BathScene({ className }: P) {
  return (
    <Svg className={className}>
      <rect width="320" height="200" fill="#FFFFFF" />
      {/* tiles */}
      {Array.from({ length: 6 }).map((_, r) =>
        Array.from({ length: 12 }).map((__, c) => (
          <rect key={`${r}-${c}`} x={c * 28} y={r * 28} width="27" height="27" fill={(r + c) % 5 === 0 ? '#DCEDFA' : WASH} />
        )),
      )}
      <rect x="0" y="168" width="320" height="32" fill="#D6E7F7" />
      {/* walk-in shower glass */}
      <rect x="168" y="36" width="96" height="132" fill="#CFE5F7" opacity="0.55" stroke={MID} strokeWidth="2" />
      <path d="M190 48 L214 160" stroke="#FFFFFF" strokeWidth="4" opacity="0.8" />
      {/* rain shower */}
      <path d="M268 24 V40 H232" stroke={INK} strokeWidth="4" fill="none" />
      <rect x="214" y="38" width="36" height="7" rx="3" fill={INK} />
      {Array.from({ length: 6 }).map((_, i) => (
        <path key={i} d={`M${218 + i * 6} 52 v${10 + (i % 3) * 6}`} stroke={BLUE} strokeWidth="2.5" strokeLinecap="round" />
      ))}
      {/* vanity */}
      <rect x="40" y="110" width="96" height="40" rx="4" fill={INK} />
      <rect x="52" y="100" width="72" height="12" rx="6" fill="#FFFFFF" stroke={MID} />
      <path d="M88 86 v14" stroke={INK} strokeWidth="4" />
      <rect x="58" y="40" width="60" height="50" rx="25" fill="#FFFFFF" stroke={MID} strokeWidth="2" />
      {/* grab bar = barrier-free */}
      <rect x="150" y="96" width="6" height="44" rx="3" fill={BLUE} />
    </Svg>
  );
}

export function EmergencyScene({ className }: P) {
  return (
    <Svg className={className}>
      <rect width="320" height="200" fill={WASH} />
      {/* signal waves */}
      {[34, 54, 74].map((r, i) => (
        <path key={r} d={`M${160 - r} ${96 - r * 0.2} A ${r} ${r} 0 0 1 ${160 + r} ${96 - r * 0.2}`} stroke={BLUE} strokeWidth="5" fill="none" strokeLinecap="round" opacity={1 - i * 0.25} />
      ))}
      {/* cord */}
      <path d="M160 30 C120 60 120 90 140 104" stroke={INK} strokeWidth="3" fill="none" />
      <path d="M160 30 C200 60 200 90 180 104" stroke={INK} strokeWidth="3" fill="none" />
      {/* pendant */}
      <circle cx="160" cy="124" r="30" fill="#FFFFFF" stroke={INK} strokeWidth="4" />
      <circle cx="160" cy="124" r="18" fill="#E5484D" />
      <rect x="156" y="116" width="8" height="16" rx="2" fill="#FFFFFF" />
      <rect x="152" y="120" width="16" height="8" rx="2" fill="#FFFFFF" />
      {/* base station */}
      <rect x="226" y="146" width="66" height="30" rx="8" fill={INK} />
      <circle cx="244" cy="161" r="6" fill="#3FC48A" />
      <rect x="258" y="156" width="24" height="4" rx="2" fill={MID} />
      <rect x="258" y="164" width="16" height="4" rx="2" fill={MID} />
      <rect x="0" y="176" width="320" height="24" fill="#D6E7F7" />
    </Svg>
  );
}

export function ScooterScene({ className }: P) {
  return (
    <Svg className={className}>
      <rect width="320" height="200" fill={WASH} />
      <rect x="0" y="164" width="320" height="36" fill="#D6E7F7" />
      <path d="M0 164 H320" stroke={MID} strokeWidth="2" />
      {/* body */}
      <path d="M86 140 H222 L238 120 H120 Z" fill={BLUE} />
      <rect x="96" y="134" width="140" height="12" rx="6" fill={INK} />
      {/* seat */}
      <rect x="112" y="72" width="44" height="12" rx="6" fill={INK} />
      <rect x="146" y="44" width="12" height="40" rx="6" fill={INK} />
      <path d="M134 84 V120" stroke={INK} strokeWidth="6" />
      {/* tiller */}
      <path d="M224 122 L206 62" stroke={INK} strokeWidth="7" strokeLinecap="round" />
      <path d="M194 60 H220" stroke={INK} strokeWidth="7" strokeLinecap="round" />
      <rect x="212" y="88" width="22" height="16" rx="4" fill="#FFFFFF" stroke={INK} strokeWidth="2" />
      {/* basket */}
      <path d="M226 100 h28 l-4 20 h-20 z" fill="#FFFFFF" stroke={INK} strokeWidth="2" />
      {/* wheels */}
      {[104, 222].map((x) => (
        <g key={x}>
          <circle cx={x} cy="150" r="17" fill={INK} />
          <circle cx={x} cy="150" r="7" fill={MID} />
        </g>
      ))}
    </Svg>
  );
}

export const INDUSTRY_SCENES = [StairliftScene, SolarScene, HeatPumpScene, BathScene, EmergencyScene, ScooterScene];
