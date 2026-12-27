import React, { useEffect, useRef } from 'react';
import type { ReactorState } from '../types/olivier';

interface VoiceWaveformProps {
  state: ReactorState;
  levelsRef: React.MutableRefObject<Float32Array>;
  amplitudeRef: React.MutableRefObject<number>;
  height?: number;
}

/**
 * Dual-mirrored mission-control spectrum analyzer + oscilloscope envelope.
 * Displays calm flat baseline when IDLE and authentic FFT bars during active voice states.
 */
export function VoiceWaveform({
  state,
  levelsRef,
  amplitudeRef,
  height = 68,
}: VoiceWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<ReactorState>(state);
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(160, Math.floor(rect.width)) * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(160, rect.width);
      const h = height;
      const midY = h / 2;
      const st = stateRef.current;
      const amp = st === 'LISTENING' || st === 'SPEAKING' ? amplitudeRef.current || 0 : 0;
      const levels = levelsRef.current;

      if (!prefersReduced) {
        phase +=
          st === 'SPEAKING'
            ? 0.16
            : st === 'LISTENING'
              ? 0.12
              : st === 'THINKING' || st === 'EXECUTING'
                ? 0.08
                : 0.025;
      }
      ctx.clearRect(0, 0, w, h);

      // Subtle reference horizontal rails
      ctx.strokeStyle = 'rgba(139, 109, 240, 0.14)';
      ctx.lineWidth = 1;
      for (const frac of [0.22, 0.78]) {
        ctx.beginPath();
        ctx.moveTo(0, h * frac);
        ctx.lineTo(w, h * frac);
        ctx.stroke();
      }

      // Precision center axis
      ctx.strokeStyle =
        st === 'ERROR'
          ? 'rgba(229, 72, 97, 0.45)'
          : st === 'LISTENING'
            ? 'rgba(72, 184, 140, 0.5)'
            : st === 'IDLE'
              ? 'rgba(118, 130, 149, 0.25)'
              : 'rgba(139, 109, 240, 0.45)';
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      const bars = 40;
      const gap = w / bars;
      const barW = Math.max(2, gap * 0.48);

      const curvePoints: Array<{ x: number; y: number }> = [];

      for (let i = 0; i < bars; i++) {
        const norm = i / (bars - 1);
        const envelope = Math.sin(norm * Math.PI);
        const bin = Math.floor(norm * levels.length) % levels.length;
        const levelVal = levels[bin] || 0;

        let barH: number;
        if (st === 'SPEAKING' || st === 'LISTENING') {
          barH = Math.max(
            3.5,
            envelope *
              (7 + levelVal * (h * 0.74) + Math.abs(Math.sin(phase + i * 0.4)) * (amp * 24 + 4))
          );
        } else if (st === 'THINKING' || st === 'EXECUTING') {
          barH = Math.max(3, envelope * (4 + Math.abs(Math.sin(phase * 1.45 + i * 0.32)) * 16));
        } else if (st === 'ERROR') {
          barH = 3.5;
        } else {
          barH = Math.max(2.5, envelope * 5.5);
        }

        const clampedH = Math.min(h - 6, barH);
        const x = i * gap + (gap - barW) / 2;
        const y = midY - clampedH / 2;

        curvePoints.push({ x: x + barW / 2, y: midY - clampedH * 0.56 });

        const grad = ctx.createLinearGradient(0, y, 0, y + clampedH);
        if (st === 'ERROR') {
          grad.addColorStop(0, '#F28475');
          grad.addColorStop(1, '#E54861');
        } else if (st === 'SPEAKING') {
          grad.addColorStop(0, '#F28475');
          grad.addColorStop(0.5, '#8B6DF0');
          grad.addColorStop(1, '#5A9CF6');
        } else if (st === 'LISTENING') {
          grad.addColorStop(0, '#48B88C');
          grad.addColorStop(0.55, '#5A9CF6');
          grad.addColorStop(1, '#8B6DF0');
        } else if (st === 'THINKING') {
          grad.addColorStop(0, '#8B6DF0');
          grad.addColorStop(1, '#F28475');
        } else {
          grad.addColorStop(0, 'rgba(139, 109, 240, 0.52)');
          grad.addColorStop(1, 'rgba(242, 132, 117, 0.4)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, clampedH, 2);
        ctx.fill();
      }

      if ((st === 'SPEAKING' || st === 'LISTENING') && curvePoints.length > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(curvePoints[0].x, curvePoints[0].y);
        for (let i = 1; i < curvePoints.length; i++) {
          ctx.lineTo(curvePoints[i].x, curvePoints[i].y);
        }
        ctx.strokeStyle =
          st === 'LISTENING' ? 'rgba(72, 184, 140, 0.72)' : 'rgba(139, 109, 240, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [height, levelsRef, amplitudeRef]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height }}
      className="w-full block"
      aria-hidden="true"
    />
  );
}
