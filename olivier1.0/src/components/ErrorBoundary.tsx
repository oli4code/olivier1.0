import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('OLIVIER UI ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen ux-backdrop flex items-center justify-center p-6">
          <div className="ux-glass max-w-md w-full p-7 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-100 border border-amber-300 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-amber-700" />
            </div>
            <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#768295] uppercase">
              UNITRIX Diagnostics
            </p>
            <h2 className="text-xl font-bold text-[#1E2430]">Interface Recovery</h2>
            <p className="text-sm text-[#546072] leading-relaxed break-words">
              {this.state.message.slice(0, 260)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="lg-coral-pill inline-flex items-center gap-2 px-6 py-2.5 text-xs font-semibold tracking-[0.06em] uppercase cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload OLIVIER
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
