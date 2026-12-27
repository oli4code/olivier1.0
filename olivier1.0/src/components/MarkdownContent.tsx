import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const codeText = String(children ?? '').replace(/\n$/, '');
  const match = /language-(\w+)/.exec(className || '');
  const isBlock = Boolean(match || codeText.includes('\n'));

  if (!isBlock) {
    return (
      <code className="px-1.5 py-0.5 rounded-md bg-[#8B6DF0]/12 border border-[#8B6DF0]/22 text-[#5D3FD3] font-mono text-[0.86em]">
        {children}
      </code>
    );
  }

  const handleCopy = () => {
    void navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-3 rounded-2xl overflow-hidden border border-slate-200/80 bg-[#1E2430] shadow-[0_8px_20px_-10px_rgba(30,36,48,0.28)]">
      <div className="flex items-center justify-between px-3.5 py-2 bg-white/8 border-b border-white/10">
        <span className="text-[11px] font-mono text-white/75 uppercase tracking-[0.08em]">
          {match?.[1] || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-xs text-white/70 hover:text-white transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#48B88C]" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono text-[#F1F5F9] olivier-scroll">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

export function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="text-[14.5px] leading-relaxed text-[#1E2430] space-y-2.5">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 space-y-1 text-[#1E2430]/90">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1 text-[#1E2430]/90">{children}</ol>,
          h1: ({ children }) => <h3 className="text-lg font-bold text-[#1E2430] mt-3">{children}</h3>,
          h2: ({ children }) => <h4 className="text-base font-bold text-[#5D3FD3] mt-3">{children}</h4>,
          h3: ({ children }) => <h5 className="text-sm font-semibold text-[#546072] mt-2">{children}</h5>,
          a: ({ href, children }) => {
            const safe =
              href && (href.startsWith('https://') || href.startsWith('http://'))
                ? href
                : '#';
            return (
              <a
                href={safe}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#5D3FD3] font-medium underline decoration-[#8B6DF0]/45 hover:text-[#1E2430]"
              >
                {children}
              </a>
            );
          },
          code: ({ className, children }) => (
            <CodeBlock className={className}>{children}</CodeBlock>
          ),
          blockquote: ({ children }) => (
            <blockquote className="pl-3 border-l-2 border-[#8B6DF0]/55 text-[#546072] italic">
              {children}
            </blockquote>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
