import React, { useEffect, useRef } from 'react';
import type { ReactorState } from '../types/olivier';

interface OlivierReactorProps {
  state: ReactorState;
  levelsRef: React.MutableRefObject<Float32Array>;
  amplitudeRef: React.MutableRefObject<number>;
  size?: number;
  onClick?: () => void;
}

const STATE_PALETTES: Record<
  ReactorState,
  {
    core: string;
    mid: string;
    outer: string;
    ring: string;
    accent: string;
    glow: string;
    label: string;
    sublabel: string;
  }
> = {
  IDLE: {
    core: 'rgba(160, 32, 255, 0.72)',
    mid: 'rgba(23, 107, 255, 0.76)',
    outer: 'rgba(0, 229, 255, 0.84)',
    ring: 'rgba(0, 229, 255, 0.56)',
    accent: 'rgba(160, 32, 255, 0.45)',
    glow: 'rgba(23, 107, 255, 0.16)',
    label: 'STANDBY',
    sublabel: 'TAP TO SPEAK',
  },
  LISTENING: {
    core: 'rgba(23, 107, 255, 0.94)',
    mid: 'rgba(0, 229, 255, 0.94)',
    outer: 'rgba(168, 199, 255, 0.98)',
    ring: 'rgba(0, 229, 255, 0.96)',
    accent: 'rgba(0, 229, 255, 0.72)',
    glow: 'rgba(0, 229, 255, 0.28)',
    label: 'LISTENING',
    sublabel: 'LIVE AUDIO',
  },
  THINKING: {
    core: 'rgba(160, 32, 255, 0.94)',
    mid: 'rgba(23, 107, 255, 0.92)',
    outer: 'rgba(0, 229, 255, 0.96)',
    ring: 'rgba(168, 199, 255, 0.9)',
    accent: 'rgba(160, 32, 255, 0.88)',
    glow: 'rgba(160, 32, 255, 0.24)',
    label: 'THINKING',
    sublabel: 'SYNTHESIZING',
  },
  SPEAKING: {
    core: 'rgba(160, 32, 255, 0.96)',
    mid: 'rgba(23, 107, 255, 0.96)',
    outer: 'rgba(0, 229, 255, 1)',
    ring: 'rgba(0, 229, 255, 0.94)',
    accent: 'rgba(160, 32, 255, 0.82)',
    glow: 'rgba(0, 229, 255, 0.26)',
    label: 'SPEAKING',
    sublabel: 'VOICE OUTPUT',
  },
  EXECUTING: {
    core: 'rgba(23, 107, 255, 0.94)',
    mid: 'rgba(0, 229, 255, 0.94)',
    outer: 'rgba(234, 244, 255, 0.98)',
    ring: 'rgba(0, 229, 255, 0.98)',
    accent: 'rgba(23, 107, 255, 0.85)',
    glow: 'rgba(0, 229, 255, 0.25)',
    label: 'EXECUTING',
    sublabel: 'COMMAND LOCK',
  },
  ERROR: {
    core: 'rgba(251, 146, 60, 0.92)',
    mid: 'rgba(244, 63, 94, 0.86)',
    outer: 'rgba(253, 164, 175, 0.94)',
    ring: 'rgba(248, 113, 113, 0.92)',
    accent: 'rgba(251, 146, 60, 0.78)',
    glow: 'rgba(244, 63, 94, 0.22)',
    label: 'ATTENTION',
    sublabel: 'CHECK ALERT',
  },
};

interface OrbitParticle {
  angle: number;
  radiusMul: number;
  speed: number;
  size: number;
  alpha: number;
  hue: 'cyan' | 'ice' | 'purple';
}

function createParticles(count: number): OrbitParticle[] {
  const list: OrbitParticle[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / count;
    list.push({
      angle: t * Math.PI * 2 + (i % 7) * 0.21,
      radiusMul: 0.34 + ((i * 37) % 100) / 720,
      speed: (i % 2 === 0 ? 1 : -1) * (0.002 + ((i * 19) % 10) * 0.00055),
      size: 0.9 + (i % 3) * 0.55,
      alpha: 0.28 + ((i * 13) % 10) * 0.055,
      hue: i % 5 === 0 ? 'purple' : i % 2 === 0 ? 'cyan' : 'ice',
    });
  }
  return list;
}

/**
 * Central OLIVIER 1.0 holographic reactor inspired by ITACHI AI, Iron Man JARVIS,
 * and SpaceX telemetry reticles. Driven strictly by real application state and live FFT data.
 */
export function OlivierReactor({
  state,
  levelsRef,
  amplitudeRef,
  size = 400,
  onClick,
}: OlivierReactorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<ReactorState>(state);
  const particlesRef = useRef<OrbitParticle[]>(createParticles(34));
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let time = 0;
    let smoothedAmp = 0;

    const render = () => {
      const st = stateRef.current;
      const palette = STATE_PALETTES[st];
      const rawAmp = st === 'LISTENING' || st === 'SPEAKING' ? amplitudeRef.current || 0 : 0;
      smoothedAmp += (rawAmp - smoothedAmp) * 0.22;

      const baseSpeed = prefersReduced
        ? 0
        : st === 'SPEAKING'
          ? 0.044
          : st === 'LISTENING'
            ? 0.032
            : st === 'THINKING'
              ? 0.052
              : st === 'EXECUTING'
                ? 0.048
                : st === 'ERROR'
                  ? 0.018
                  : 0.011;
      time += baseSpeed;

      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.242;

      ctx.clearRect(0, 0, size, size);

      // Volumetric core aura
      const auraGrad = ctx.createRadialGradient(cx, cy, baseR * 0.14, cx, cy, size * 0.5);
      if (st === 'ERROR') {
        auraGrad.addColorStop(0, 'rgba(244, 63, 94, 0.26)');
        auraGrad.addColorStop(0.5, 'rgba(251, 146, 60, 0.08)');
        auraGrad.addColorStop(1, 'rgba(8, 13, 24, 0)');
      } else {
        auraGrad.addColorStop(0, palette.glow);
        auraGrad.addColorStop(0.38, 'rgba(23, 107, 255, 0.12)');
        auraGrad.addColorStop(0.66, 'rgba(160, 32, 255, 0.06)');
        auraGrad.addColorStop(1, 'rgba(8, 13, 24, 0)');
      }
      ctx.fillStyle = auraGrad;
      ctx.fillRect(0, 0, size, size);

      // Cardinal aerospace crosshair ticks (static frame for precision)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = st === 'ERROR' ? 'rgba(248, 113, 113, 0.48)' : 'rgba(0, 229, 255, 0.4)';
      ctx.lineWidth = 1.25;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const rInner = size * 0.468;
        const rOuter = size * 0.49;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * rInner, Math.sin(a) * rInner);
        ctx.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
        ctx.stroke();
      }
      ctx.restore();

      // Outermost precision azimuth ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.456, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(168, 199, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      // Outer rotating degree tick compass
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.22);
      const tickCount = 96;
      const levels = levelsRef.current;
      for (let i = 0; i < tickCount; i++) {
        const angle = (i / tickCount) * Math.PI * 2;
        const isMajor = i % 8 === 0;
        const isMid = i % 4 === 0;
        const binIdx = Math.floor((i / tickCount) * levels.length) % levels.length;
        const fft = st === 'LISTENING' || st === 'SPEAKING' ? levels[binIdx] || 0 : 0;
        const r1 = size * 0.422;
        const extra = fft * (size * 0.036);
        const r2 = r1 + (isMajor ? 11 : isMid ? 7 : 3.5) + extra;
        ctx.beginPath();
        ctx.moveTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
        ctx.lineTo(Math.cos(angle) * r2, Math.sin(angle) * r2);
        if (fft > 0.18) {
          ctx.strokeStyle = palette.outer;
        } else {
          ctx.strokeStyle = isMajor
            ? palette.ring
            : isMid
              ? 'rgba(168, 199, 255, 0.34)'
              : 'rgba(0, 229, 255, 0.16)';
        }
        ctx.lineWidth = isMajor ? 1.6 : fft > 0.25 ? 1.8 : 0.95;
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating segmented holographic arcs (outer pair)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-time * 0.48);
      for (let k = 0; k < 3; k++) {
        const start = k * ((Math.PI * 2) / 3) + 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.39, start, start + 1.15);
        ctx.strokeStyle = k === 1 ? palette.accent : palette.ring;
        ctx.lineWidth = k === 1 ? 2.2 : 1.75;
        ctx.stroke();
      }
      ctx.restore();

      // Secondary rotating thin scanner arc for THINKING / EXECUTING / LISTENING
      if (st === 'THINKING' || st === 'EXECUTING' || st === 'LISTENING' || st === 'SPEAKING') {
        ctx.save();
        ctx.translate(cx, cy);
        const sweepStart = time * (st === 'EXECUTING' ? 2.6 : st === 'THINKING' ? 1.9 : 1.2);
        const sweepSpan = st === 'EXECUTING' ? Math.PI * 0.72 : st === 'THINKING' ? Math.PI * 0.55 : Math.PI * 0.4;
        ctx.beginPath();
        ctx.arc(0, 0, size * 0.41, sweepStart, sweepStart + sweepSpan);
        ctx.strokeStyle = palette.outer;
        ctx.lineWidth = st === 'EXECUTING' ? 3.2 : 2.2;
        ctx.lineCap = 'round';
        ctx.stroke();

        if (st === 'THINKING') {
          ctx.beginPath();
          ctx.arc(0, 0, size * 0.41, sweepStart + Math.PI, sweepStart + Math.PI + sweepSpan * 0.85);
          ctx.strokeStyle = palette.accent;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Inner dashed telemetry track
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 0.58);
      ctx.setLineDash([3, 9]);
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.348, 0, Math.PI * 2);
      ctx.strokeStyle = st === 'ERROR' ? 'rgba(251, 146, 60, 0.38)' : 'rgba(168, 199, 255, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Expanding acoustic pulse ring strictly when LISTENING or SPEAKING
      if ((st === 'LISTENING' || st === 'SPEAKING') && smoothedAmp > 0.04) {
        const pulseR = baseR * (1.18 + ((time * 0.8) % 0.45) + smoothedAmp * 0.2);
        const pulseAlpha = Math.max(0, 0.48 - ((time * 0.8) % 0.45));
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = st === 'SPEAKING' ? palette.accent : palette.outer;
        ctx.globalAlpha = pulseAlpha * Math.min(1, smoothedAmp * 3.5);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // Orbiting energy particles
      const particles = particlesRef.current;
      const pSpeedMul =
        st === 'THINKING' ? 2.4 : st === 'SPEAKING' || st === 'LISTENING' ? 1.8 : 0.7;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!prefersReduced) {
          p.angle += p.speed * pSpeedMul;
        }
        const pr = size * p.radiusMul + Math.sin(time + i) * 3.5 + smoothedAmp * 14;
        const px = cx + Math.cos(p.angle) * pr;
        const py = cy + Math.sin(p.angle) * pr;
        ctx.save();
        ctx.globalAlpha = p.alpha * (st === 'IDLE' ? 0.65 : 1);
        ctx.fillStyle =
          st === 'ERROR'
            ? '#fb923c'
            : p.hue === 'purple'
              ? '#A020FF'
              : p.hue === 'cyan'
                ? '#00E5FF'
                : '#A8C7FF';
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Layered fluid particle-wave mesh core
      const layers = [
        { scale: 1.15, color: palette.outer, alpha: 0.45, freqA: 5, freqB: 3, phase: 0.4, dots: true },
        { scale: 0.99, color: palette.mid, alpha: 0.64, freqA: 4, freqB: 6, phase: 1.8, dots: true },
        { scale: 0.85, color: palette.core, alpha: 0.8, freqA: 6, freqB: 4, phase: 3.1, dots: false },
      ];

      const samples = 96;
      const ampBoost =
        st === 'SPEAKING'
          ? 24 * smoothedAmp + 5
          : st === 'LISTENING'
            ? 20 * smoothedAmp + 4
            : st === 'THINKING'
              ? 9 + Math.sin(time * 2.8) * 3
              : 2.8;

      for (const layer of layers) {
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i <= samples; i++) {
          const theta = (i / samples) * Math.PI * 2;
          const binIdx = Math.floor((i / samples) * levels.length) % levels.length;
          const fft = st === 'SPEAKING' || st === 'LISTENING' ? levels[binIdx] || 0 : 0;
          const wave =
            Math.sin(theta * layer.freqA + time * 1.35 + layer.phase) * (3.5 + ampBoost * 0.34) +
            Math.cos(theta * layer.freqB - time * 1.05 + layer.phase * 0.7) * (2.2 + ampBoost * 0.24) +
            fft * (st === 'SPEAKING' || st === 'LISTENING' ? 26 : 0);

          const pulse =
            st === 'THINKING'
              ? 1 + Math.sin(time * 2.6) * 0.045
              : 1 + smoothedAmp * 0.13 + (st === 'IDLE' ? Math.sin(time * 1.2) * 0.012 : 0);
          const r = baseR * layer.scale * pulse + wave;
          pts.push({ x: cx + Math.cos(theta) * r, y: cy + Math.sin(theta) * r });
        }

        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();

        const layerGrad = ctx.createRadialGradient(
          cx - baseR * 0.2,
          cy - baseR * 0.2,
          baseR * 0.08,
          cx,
          cy,
          baseR * layer.scale * 1.28
        );
        if (st === 'ERROR') {
          layerGrad.addColorStop(0, 'rgba(254, 215, 170, 0.32)');
          layerGrad.addColorStop(0.56, layer.color);
          layerGrad.addColorStop(1, 'rgba(190, 18, 60, 0.04)');
        } else {
          layerGrad.addColorStop(0, 'rgba(234, 244, 255, 0.28)');
          layerGrad.addColorStop(0.42, layer.color);
          layerGrad.addColorStop(1, 'rgba(8, 13, 24, 0.04)');
        }
        ctx.globalAlpha = layer.alpha * 0.42;
        ctx.fillStyle = layerGrad;
        ctx.fill();

        ctx.globalAlpha = layer.alpha;
        ctx.strokeStyle = layer.color;
        ctx.lineWidth = layer.dots ? 1.25 : 1.9;
        ctx.stroke();

        if (layer.dots) {
          ctx.fillStyle = '#EAF4FF';
          for (let i = 0; i < samples; i += 3) {
            const p = pts[i];
            const dotAlpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(i * 0.45 + time * 1.8));
            ctx.globalAlpha = dotAlpha * layer.alpha;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 1.0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Inner dark obsidian iris backing for sharp center readability
      ctx.save();
      const irisGrad = ctx.createRadialGradient(cx, cy, baseR * 0.04, cx, cy, baseR * 0.78);
      irisGrad.addColorStop(0, 'rgba(8, 13, 24, 0.78)');
      irisGrad.addColorStop(0.6, 'rgba(8, 13, 24, 0.45)');
      irisGrad.addColorStop(1, 'rgba(8, 13, 24, 0)');
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Spherical wireframe meridians inside core
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const meshLines = 8;
      ctx.strokeStyle =
        st === 'ERROR' ? 'rgba(254, 202, 202, 0.22)' : 'rgba(168, 199, 255, 0.2)';
      ctx.lineWidth = 0.75;
      for (let m = 0; m < meshLines; m++) {
        const phase = (m / meshLines) * Math.PI + time * 0.42;
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy,
          baseR * 0.74,
          Math.max(4, Math.abs(Math.sin(phase)) * baseR * 0.58),
          phase * 0.35,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
      ctx.restore();

      // Crisp inner lock ring
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 0.6, 0, Math.PI * 2);
      ctx.strokeStyle = st === 'ERROR' ? 'rgba(248, 113, 113, 0.5)' : 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      if (!prefersReduced) {
        rafId = requestAnimationFrame(render);
      }
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [size, levelsRef, amplitudeRef]);

  const activePalette = STATE_PALETTES[state];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`OLIVIER Reactor — ${activePalette.label}. Click to toggle voice.`}
      className="group relative flex flex-col items-center justify-center rounded-full cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]/70"
      style={{ width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="block transition-transform duration-300 group-hover:scale-[1.02]"
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
        <span className="font-mono text-[10px] tracking-[0.26em] text-[#A8C7FF]/75 uppercase">
          UNITRIX
        </span>
        <span className="font-display text-2xl sm:text-[26px] font-semibold tracking-[0.24em] text-[#EAF4FF] drop-shadow-[0_0_20px_rgba(0,229,255,0.75)] mt-0.5 pl-[0.24em]">
          OLIVIER
        </span>
        <div
          className={`mt-2 h-[1px] w-14 ${
            state === 'ERROR'
              ? 'bg-rose-400/70'
              : state === 'THINKING'
                ? 'bg-[#A020FF]/80'
                : 'bg-[#00E5FF]/70'
          }`}
        />
        <span
          className={`font-mono text-[11px] font-medium tracking-[0.22em] mt-2 ${
            state === 'ERROR'
              ? 'text-rose-200'
              : state === 'SPEAKING' || state === 'LISTENING'
                ? 'text-[#00E5FF]'
                : 'text-[#A8C7FF]'
          }`}
        >
          {activePalette.label}
        </span>
        <span className="font-mono text-[9px] tracking-[0.2em] text-[#A8C7FF]/60 mt-1 opacity-85 group-hover:text-[#00E5FF] transition-colors">
          {activePalette.sublabel}
        </span>
      </div>
    </button>
  );
}
