import React, { useState } from 'react';

function Spoiler({ text }: { text: string }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      onClick={() => setRevealed((r) => !r)}
      className={`rounded px-1 cursor-pointer transition-colors ${
        revealed ? 'bg-[#4e5058]/60 text-[#dbdee1]' : 'bg-[#1e1f22] text-transparent hover:bg-[#2b2d31]'
      }`}
    >
      {text}
    </span>
  );
}

/**
 * Discord-style lightweight Markdown renderer supporting:
 * fenced code blocks, inline code, bold, italic, underline, strikethrough,
 * spoilers (||text||), blockquotes, URLs, and @mentions.
 */
export function renderMarkdown(content: string): React.ReactNode {
  if (!content) return null;

  // Split by fenced code blocks first
  const codeBlockRegex = /```(\w*)\n?([\s\S]*?)```/g;
  const blocks: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = codeBlockRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      blocks.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {renderLines(content.slice(lastIndex, match.index))}
        </React.Fragment>
      );
    }
    const lang = match[1];
    const code = match[2];
    blocks.push(
      <pre
        key={`cb-${keyIdx++}`}
        className="my-1.5 rounded-md bg-[#2b2d31] border border-[#1e1f22] p-3 text-xs font-mono text-[#dbdee1] overflow-x-auto"
      >
        {lang && <div className="text-[10px] uppercase text-[#949ba4] mb-1">{lang}</div>}
        <code>{code}</code>
      </pre>
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < content.length) {
    blocks.push(
      <React.Fragment key={`t-${keyIdx++}`}>
        {renderLines(content.slice(lastIndex))}
      </React.Fragment>
    );
  }

  return blocks;
}

function renderLines(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, i) => {
    if (line.startsWith('> ')) {
      return (
        <div key={i} className="border-l-4 border-[#4e5058] pl-3 my-0.5 text-[#dbdee1]/90">
          {renderInline(line.slice(2))}
        </div>
      );
    }
    return (
      <React.Fragment key={i}>
        {renderInline(line)}
        {i < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

function renderInline(line: string): React.ReactNode {
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|\|\|[^|]+\|\||https?:\/\/[^\s<]+|@[a-zA-Z0-9_.-]+)/g;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = tokenRegex.exec(line)) !== null) {
    if (m.index > last) {
      parts.push(line.slice(last, m.index));
    }
    const tok = m[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(
        <code key={idx++} className="rounded bg-[#2b2d31] px-1.5 py-0.5 text-[13px] font-mono text-[#e8eaed]">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push(<strong key={idx++} className="font-semibold text-white">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('__') && tok.endsWith('__')) {
      parts.push(<u key={idx++}>{tok.slice(2, -2)}</u>);
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      parts.push(<del key={idx++} className="text-[#949ba4]">{tok.slice(2, -2)}</del>);
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      parts.push(<em key={idx++}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith('||') && tok.endsWith('||')) {
      parts.push(<Spoiler key={idx++} text={tok.slice(2, -2)} />);
    } else if (tok.startsWith('http://') || tok.startsWith('https://')) {
      parts.push(
        <a
          key={idx++}
          href={tok}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#00a8fc] hover:underline break-all"
        >
          {tok}
        </a>
      );
    } else if (tok.startsWith('@')) {
      parts.push(
        <span key={idx++} className="rounded bg-[#5865f2]/30 px-1 text-[#c9cdfb] font-medium hover:bg-[#5865f2] hover:text-white cursor-pointer">
          {tok}
        </span>
      );
    }
    last = m.index + tok.length;
  }
  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}
