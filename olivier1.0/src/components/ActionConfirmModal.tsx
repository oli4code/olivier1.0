import React from 'react';
import { ShieldAlert, Check, X } from 'lucide-react';
import type { PendingConfirmation } from '../types/olivier';

interface ActionConfirmModalProps {
  confirmation: PendingConfirmation | null;
  busy: boolean;
  onConfirm: (id: string, approved: boolean) => void;
}

export function ActionConfirmModal({
  confirmation,
  busy,
  onConfirm,
}: ActionConfirmModalProps) {
  if (!confirmation) return null;

  const remainingSec = Math.max(
    0,
    Math.ceil((confirmation.expiresAt - Date.now()) / 1000)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/28 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
    >
      <div className="ux-glass max-w-md w-full p-6 space-y-5 border border-amber-300/80 shadow-[0_28px_60px_-20px_rgba(42,54,72,0.35)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-amber-700" />
          </div>
          <div className="space-y-1">
            <p className="font-mono text-[10px] font-semibold tracking-[0.2em] text-amber-700 uppercase">
              Security Interlock
            </p>
            <h3 id="confirm-action-title" className="text-lg font-bold text-[#1E2430]">
              Owner Confirmation Required
            </h3>
            <p className="text-xs font-mono text-amber-800/85 tabular-nums">
              {confirmation.deviceName} · {confirmation.action} · expires in {remainingSec}s
            </p>
          </div>
        </div>

        <p className="text-sm text-[#1E2430] leading-relaxed">
          {confirmation.reason}
        </p>

        {Object.keys(confirmation.params).length > 0 && (
          <pre className="p-3 rounded-xl bg-white/75 border border-white/90 text-xs font-mono text-[#5D3FD3] overflow-x-auto olivier-scroll">
            {JSON.stringify(confirmation.params, null, 2)}
          </pre>
        )}

        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(confirmation.id, false)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full ux-glass-btn text-[#1E2430] text-xs font-semibold tracking-[0.04em] uppercase cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(confirmation.id, true)}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-amber-500 hover:bg-amber-600 text-white shadow-[0_8px_18px_-8px_rgba(217,119,6,0.55)] transition-colors text-xs font-semibold tracking-[0.04em] uppercase cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            Approve Action
          </button>
        </div>
      </div>
    </div>
  );
}
