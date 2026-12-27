import React from 'react';
import {
  ArrowRight,
  Mic,
  Sparkles,
  ShieldCheck,
  Radio,
  Laptop,
  CheckCircle2,
  ChevronRight,
  Sun,
  Moon,
} from 'lucide-react';
import { UnitrixGlobe3D } from './UnitrixGlobe3D';
import type { ColorMode, ReactorState, UxThemeId } from '../types/olivier';

interface LandingPage3DProps {
  theme: UxThemeId;
  colorMode: ColorMode;
  reactorState: ReactorState;
  amplitudeRef: React.MutableRefObject<number>;
  mouseRef: React.MutableRefObject<{ x: number; y: number }>;
  onToggleColorMode: () => void;
  onEnterDashboard: () => void;
  onLaunchVoice: () => void;
}

/**
 * Dual-mode Cyberpunk Dark / Sunlit Liquid Glass 3D Homepage for OLIVIER 1.0 by UNITRIX.
 */
export function LandingPage3D({
  theme,
  colorMode,
  reactorState,
  amplitudeRef,
  mouseRef,
  onToggleColorMode,
  onEnterDashboard,
  onLaunchVoice,
}: LandingPage3DProps) {
  const isDark = colorMode === 'dark';
  return (
    <div className="relative min-h-screen w-full overflow-x-clip ux-backdrop text-[#1E2430] flex items-center justify-center p-3 sm:p-6 lg:p-10">
      {/* Subtle pearlescent ambient glow behind the glass pane */}
      <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-1" />
      <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-2" />
      <div aria-hidden="true" className="ux-aurora-orb ux-aurora-orb-3" />

      {/* Main Floating Crystal Liquid-Glass Window */}
      <div className="lg-shell relative z-10 w-full max-w-[1260px] p-5 sm:p-8 lg:p-10 flex flex-col gap-8">
        {/* Top Frosted Header Inside Glass Frame */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/65">
          <div className="flex items-center gap-3">
            <div className="unitrix-jewel-badge w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/unitrix_logo_03f60afb.png"
                alt="UNITRIX logo"
                referrerPolicy="no-referrer"
                className="w-6 h-6 object-contain unitrix-logo-blend"
              />
            </div>
            <div className="leading-none">
              <div className="font-display text-base font-bold tracking-[0.14em] text-[#1E2430]">
                UNITRIX
              </div>
              <div className="text-[10px] text-[#546072] font-medium mt-0.5">
                Build. Explore. Evolve.
              </div>
            </div>
          </div>

          {/* Segmented Glass Nav Pill */}
          <nav
            aria-label="Homepage navigation"
            className="hidden md:flex ux-glass-pill rounded-full p-1 items-center gap-1"
          >
            <span className="px-4 py-1.5 rounded-full bg-white/85 text-xs font-semibold text-[#1E2430] shadow-sm">
              Overview
            </span>
            <button
              type="button"
              onClick={onLaunchVoice}
              className="px-4 py-1.5 rounded-full text-xs font-medium text-[#546072] hover:text-[#1E2430] hover:bg-white/50 transition-colors cursor-pointer"
            >
              Voice AI
            </button>
            <button
              type="button"
              onClick={onEnterDashboard}
              className="px-4 py-1.5 rounded-full text-xs font-medium text-[#546072] hover:text-[#1E2430] hover:bg-white/50 transition-colors cursor-pointer"
            >
              Device Bridge
            </button>
            <button
              type="button"
              onClick={onEnterDashboard}
              className="px-4 py-1.5 rounded-full text-xs font-medium text-[#546072] hover:text-[#1E2430] hover:bg-white/50 transition-colors cursor-pointer"
            >
              Dashboard
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleColorMode}
              title={isDark ? 'Switch to Light Glass mode' : 'Switch to Cyberpunk Dark mode'}
              aria-label={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                isDark
                  ? 'bg-[#120C2C]/85 border border-[#00E5FF]/55 text-[#00E5FF] shadow-[0_0_18px_-6px_rgba(0,229,255,0.55)] hover:border-[#B44CFF]'
                  : 'ux-glass-btn text-[#1E2430]'
              }`}
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#7B5CE6]" />
                  <span className="hidden sm:inline">Cyber</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onEnterDashboard}
              className="lg-coral-pill inline-flex items-center gap-2 px-5 py-2.5 text-xs font-display font-bold tracking-[0.04em] cursor-pointer whitespace-nowrap"
            >
              <span>Open Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Center Hero Split: Crisp Charcoal Typography + Interactive 3D Globe */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-5 text-center lg:text-left">
            <div className="inline-flex ux-glass-pill rounded-full items-center gap-2 px-4 py-1.5 text-[11px] font-mono tracking-[0.12em] uppercase text-[#546072]">
              <span className="w-2 h-2 rounded-full bg-[#48B88C] hud-beacon" />
              Personal AI Companion
            </div>

            <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-tight text-[#1E2430] leading-[1.05]">
              Meet{' '}
              <span
                className={`bg-clip-text text-transparent bg-gradient-to-r ${
                  isDark
                    ? 'from-[#00E5FF] via-[#B44CFF] to-[#FF2E93] drop-shadow-[0_0_24px_rgba(180,76,255,0.45)]'
                    : 'from-[#F28475] via-[#8B6DF0] to-[#48B88C]'
                }`}
              >
                Olivier 1.0
              </span>
            </h1>

            <p className="text-base sm:text-lg text-[#546072] max-w-lg mx-auto lg:mx-0 leading-relaxed">
              Your futuristic AI operating intelligence. Converse naturally with live voice, think with multimodal vision, and connect authorized devices using one simple 6-character code.
            </p>

            {/* Primary Pill CTA Controls */}
            <div className="inline-flex flex-wrap items-center justify-center lg:justify-start gap-3 p-1.5 rounded-full ux-glass-pill">
              <button
                type="button"
                onClick={onEnterDashboard}
                className="lg-coral-pill inline-flex items-center gap-2 px-7 py-3 text-sm font-display font-bold cursor-pointer"
              >
                <span>Enter Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onLaunchVoice}
                className="ux-glass-btn inline-flex items-center gap-2 px-6 py-3 rounded-full text-sm font-display font-semibold text-[#1E2430] cursor-pointer"
              >
                <Mic className="w-4 h-4 text-[#8B6DF0]" />
                <span>Voice Mode</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-2 pt-2 text-xs font-medium text-[#546072]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#48B88C]" /> Instant Load
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#8B6DF0]" /> Zero-IP Pairing
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#F28475]" /> Duplex Voice AI
              </span>
            </div>
          </div>

          {/* Right Crystal Globe Pedestal */}
          <div className="lg:col-span-6 flex items-center justify-center">
            <div
              className={`relative w-full max-w-[440px] h-[300px] sm:h-[360px] rounded-[28px] bg-gradient-to-br from-[#2B1D55]/90 via-[#1E1442]/88 to-[#16203E]/90 flex items-center justify-center overflow-hidden ${
                isDark
                  ? 'border border-[#B44CFF]/65 shadow-[0_0_52px_-12px_rgba(180,76,255,0.6),0_0_26px_-8px_rgba(0,229,255,0.38)]'
                  : 'border-2 border-white/80 shadow-[0_24px_56px_-18px_rgba(42,54,72,0.34)]'
              }`}
            >
              <UnitrixGlobe3D
                state={reactorState}
                theme={theme}
                amplitudeRef={amplitudeRef}
                mouseRef={mouseRef}
                variant="hero"
                onClick={onEnterDashboard}
              />
              <button
                type="button"
                onClick={onLaunchVoice}
                className="ux-glass-pill absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 inline-flex items-center gap-2 text-[11px] font-semibold text-[#1E2430] cursor-pointer whitespace-nowrap"
              >
                <span className="w-2 h-2 rounded-full bg-[#48B88C]" />
                Interactive 3D Core · Tap for Voice
              </button>
            </div>
          </div>
        </div>

        {/* Bottom 3 Pastel Liquid-Glass Capability Tiles (Lavender, Mint, Coral) */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 pt-2">
          <button
            type="button"
            onClick={onLaunchVoice}
            className="lg-tile-lavender hud-panel-hover rounded-[22px] p-5 text-left flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#9D82F7] to-[#7150E5] shadow-[0_10px_20px_-6px_rgba(113,80,229,0.5)] border border-white/60 flex items-center justify-center">
                <Radio className="w-5 h-5 text-white" />
              </span>
              <ChevronRight className="w-4 h-4 text-[#546072]" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#1E2430]">Real-Time Voice</h2>
              <p className="text-xs text-[#546072] leading-relaxed">
                Natural full-duplex conversation, live spectrum waveforms, and customizable voice tones.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onEnterDashboard}
            className="lg-tile-mint hud-panel-hover rounded-[22px] p-5 text-left flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#62D0A4] to-[#39A97D] shadow-[0_10px_20px_-6px_rgba(57,169,125,0.48)] border border-white/60 flex items-center justify-center">
                <Sparkles className="w-5 h-5 text-white" />
              </span>
              <ChevronRight className="w-4 h-4 text-[#546072]" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#1E2430]">Smart Reasoning</h2>
              <p className="text-xs text-[#546072] leading-relaxed">
                Research, coding, vision analysis, and personal memory in one bright glass workspace.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onEnterDashboard}
            className="lg-tile-coral hud-panel-hover rounded-[22px] p-5 text-left flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <span className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#FF9F91] to-[#F27A6A] shadow-[0_10px_20px_-6px_rgba(242,122,106,0.5)] border border-white/60 flex items-center justify-center">
                <Laptop className="w-5 h-5 text-white" />
              </span>
              <ShieldCheck className="w-4 h-4 text-[#E06C5D]" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#1E2430]">Device Bridge</h2>
              <p className="text-xs text-[#546072] leading-relaxed">
                Link your devices effortlessly with single-use 6-character codes and live heartbeat monitoring.
              </p>
            </div>
          </button>
        </section>
      </div>
    </div>
  );
}
