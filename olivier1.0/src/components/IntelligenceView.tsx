import React, { useRef, useState } from 'react';
import {
  Plus,
  Send,
  Image as ImageIcon,
  Globe,
  Code2,
  Eye,
  Sparkles,
  Volume2,
  Trash2,
  X,
  ExternalLink,
} from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import type { ChatMessage, ConversationMeta } from '../types/olivier';

type ModeType = 'intelligence' | 'research' | 'coding' | 'vision';

interface IntelligenceViewProps {
  conversations: ConversationMeta[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  busy: boolean;
  signedIn: boolean;
  onSelectConversation: (id: string) => void;
  onNewConversation: (mode: ModeType) => void;
  onDeleteConversation: (id: string) => void;
  onSend: (
    prompt: string,
    mode: ModeType,
    enableSearch: boolean,
    attachment?: { file: File; base64: string; preview?: string }
  ) => void;
  onSpeakMessage: (text: string) => void;
}

const MODES: Array<{ id: ModeType; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'intelligence', label: 'General', icon: Sparkles },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'coding', label: 'Coding', icon: Code2 },
  { id: 'vision', label: 'Vision & Docs', icon: Eye },
];

export function IntelligenceView({
  conversations,
  activeConversationId,
  messages,
  busy,
  signedIn,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onSend,
  onSpeakMessage,
}: IntelligenceViewProps) {
  const [mode, setMode] = useState<ModeType>('intelligence');
  const [enableSearch, setEnableSearch] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [attachment, setAttachment] = useState<{
    file: File;
    base64: string;
    preview?: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 7 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setAttachment({
        file,
        base64,
        preview: file.type.startsWith('image/') ? dataUrl : undefined,
      });
      setMode('vision');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if ((!trimmed && !attachment) || busy) return;
    onSend(
      trimmed || 'Analyze this attached image or document thoroughly.',
      mode,
      enableSearch || mode === 'research',
      attachment ?? undefined
    );
    setPrompt('');
    setAttachment(null);
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  };

  return (
    <div className="hud-enter max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100vh-148px)]">
      {/* Thread Rail */}
      <aside className="lg:col-span-3 ux-panel ux-corners p-4 flex flex-col gap-3 max-h-[calc(100vh-148px)]">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/70">
          <h2 className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#1E2430] uppercase">
            Threads
          </h2>
          <button
            type="button"
            onClick={() => onNewConversation(mode)}
            className="lg-coral-pill inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 olivier-scroll">
          {!signedIn && (
            <p className="text-xs text-[#546072] p-2 leading-relaxed">
              Sign in with Google to save conversation threads across sessions and devices.
            </p>
          )}
          {signedIn && conversations.length === 0 && (
            <p className="text-xs text-[#546072] p-2">
              No saved threads yet. Send a message to begin.
            </p>
          )}
          {conversations.map((conv) => {
            const active = conv.id === activeConversationId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl border transition-all ${
                  active
                    ? 'lg-tile-coral text-[#1E2430]'
                    : 'bg-white/40 border-transparent text-[#546072] hover:bg-white/70 hover:border-white/80 hover:text-[#1E2430]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <p className="text-xs font-semibold truncate text-[#1E2430]">{conv.title}</p>
                  <p className="text-[10px] text-[#768295] font-mono truncate uppercase mt-0.5">
                    {conv.mode} · {conv.messageCount} turns
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteConversation(conv.id)}
                  aria-label={`Delete ${conv.title}`}
                  className="opacity-0 group-hover:opacity-100 text-[#768295] hover:text-rose-600 transition-opacity cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Intelligence Console */}
      <section className="lg:col-span-9 ux-panel ux-corners p-4 sm:p-5 flex flex-col gap-4 max-h-[calc(100vh-148px)]">
        {/* Segmented Mode Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/70">
          <div className="flex items-center gap-1 p-1 rounded-full bg-white/55 border border-white/80 overflow-x-auto">
            {MODES.map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'lg-coral-pill text-white'
                      : 'text-[#546072] hover:text-[#1E2430]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {m.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#546072] cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={enableSearch || mode === 'research'}
              disabled={mode === 'research'}
              onChange={(e) => setEnableSearch(e.target.checked)}
              className="accent-[#F28475]"
            />
            Web grounding
          </label>
        </div>

        {/* Message Transcript */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1 olivier-scroll min-h-[260px]">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-4">
              <div className="unitrix-jewel-badge w-20 h-20 rounded-3xl flex items-center justify-center">
                <img
                  src="/assets/aistudio/unitrix_logo_03f60afb.png"
                  alt="UNITRIX logo"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 object-contain unitrix-logo-blend"
                />
              </div>
              <div className="space-y-1.5">
                <p className="font-mono text-[10px] font-semibold tracking-[0.22em] text-[#8B6DF0] uppercase">
                  UNITRIX Intelligence Studio
                </p>
                <h3 className="text-xl sm:text-2xl font-bold text-[#1E2430]">
                  Ready for Analysis
                </h3>
              </div>
              <p className="text-sm text-[#546072] max-w-md leading-relaxed">
                Ask complex engineering questions, run web-grounded research, upload screenshots or PDFs for visual inspection, or draft structured plans.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl p-4 space-y-2.5 border ${
                  m.role === 'user'
                    ? 'lg-tile-lavender ml-auto max-w-[82%]'
                    : 'bg-white/72 border-white/85 mr-auto max-w-[94%] shadow-[0_8px_20px_-14px_rgba(42,54,72,0.18)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono font-semibold tracking-[0.14em] uppercase text-[#768295]">
                    {m.role === 'user' ? 'You' : 'OLIVIER'} · {m.channel}
                    {m.attachmentName ? ` · ${m.attachmentName}` : ''}
                  </span>
                  {m.role === 'assistant' && m.content && (
                    <button
                      type="button"
                      onClick={() => onSpeakMessage(m.content)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-[#546072] hover:text-[#7B5CE6] cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Speak
                    </button>
                  )}
                </div>

                {m.attachmentPreview && (
                  <img
                    src={m.attachmentPreview}
                    alt={m.attachmentName || 'Uploaded attachment'}
                    referrerPolicy="no-referrer"
                    className="max-h-56 rounded-xl border border-white/80 object-contain"
                  />
                )}

                {m.role === 'assistant' ? (
                  <MarkdownContent content={m.content} />
                ) : (
                  <p className="text-sm text-[#1E2430] leading-relaxed whitespace-pre-wrap">
                    {m.content}
                  </p>
                )}

                {m.sources && m.sources.length > 0 && (
                  <div className="pt-2.5 border-t border-slate-900/10 space-y-1.5">
                    <p className="text-[10px] font-mono font-semibold uppercase tracking-[0.14em] text-[#768295]">
                      Grounded Sources
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {m.sources.map((src, i) => (
                        <a
                          key={`${src.url}-${i}`}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#5D3FD3] hover:text-[#1E2430] underline decoration-[#8B6DF0]/45"
                        >
                          <ExternalLink className="w-3 h-3" />
                          {src.title || src.url.replace(/^https?:\/\//, '').slice(0, 42)}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        {/* Frosted Composer */}
        <form onSubmit={handleSubmit} className="space-y-2 pt-3 border-t border-white/70">
          {attachment && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/75 border border-white/90 w-fit">
              {attachment.preview ? (
                <img
                  src={attachment.preview}
                  alt={attachment.file.name}
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-full object-cover"
                />
              ) : (
                <ImageIcon className="w-4 h-4 text-[#8B6DF0]" />
              )}
              <span className="text-xs font-medium text-[#1E2430] max-w-[200px] truncate">
                {attachment.file.name}
              </span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Remove file"
                className="text-[#768295] hover:text-rose-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf,text/plain,text/markdown,text/csv"
              className="hidden"
              onChange={handleFile}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              title="Attach image, screenshot, PDF, or text file"
              className="h-11 w-11 rounded-full ux-glass-btn text-[#546072] hover:text-[#1E2430] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder="Ask OLIVIER to reason, code, research, or inspect an image..."
              className="flex-1 resize-none px-4 py-2.5 rounded-2xl bg-white/75 border border-white/90 text-sm text-[#1E2430] placeholder:text-[#768295]/75 focus:outline-none focus:border-[#F28475] shadow-[inset_0_1px_2px_rgba(42,54,72,0.06)]"
            />
            <button
              type="submit"
              disabled={busy || (!prompt.trim() && !attachment)}
              className="lg-coral-pill h-11 px-5 font-semibold text-xs tracking-[0.06em] uppercase inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
              {busy ? 'Thinking' : 'Send'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
