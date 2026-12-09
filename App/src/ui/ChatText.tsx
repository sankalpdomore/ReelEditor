// The agent's reply in the chat drawn as it wrote it (Sankalp, 9 Dec 2026: "when I ask this, the app doesn't give in
// bullets"): its replies are Markdown, and the bubble showed them as one run of text, the line breaks lost and the **
// left in. This draws the little of Markdown the agent uses: paragraphs and line breaks, bullet and numbered lists,
// headings, code blocks, and inside a line bold, italic and code. Built as React elements, never as HTML, so nothing
// in a reply can run.
import { Fragment, type ReactNode } from 'react';

// bold, italic and code inside one line
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_)/g;
  let last = 0, m: RegExpExecArray | null, n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0], k = `${key}-${n++}`;
    if (t.startsWith('`')) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (t.startsWith('**') || t.startsWith('__')) out.push(<strong key={k}>{inline(t.slice(2, -2), k)}</strong>);
    // a lone _ inside a word (file_name) is not italic
    else if (t.startsWith('_') && /\w/.test(text[m.index - 1] ?? '')) out.push(t);
    else out.push(<em key={k}>{inline(t.slice(1, -1), k)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const BULLET = /^\s*[-*•]\s+(.*)$/, NUMBER = /^\s*(\d+)[.)]\s+(.*)$/, HEADING = /^\s*#{1,6}\s+(.*)$/;

export function ChatText({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i], key = `b${i}`;
    if (!line.trim()) { i++; continue; }
    if (line.trim().startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i++]);
      i++; // the closing fence
      blocks.push(<pre key={key}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const h = line.match(HEADING);
    if (h) { blocks.push(<p key={key} className="md-h">{inline(h[1], key)}</p>); i++; continue; }
    if (BULLET.test(line) || NUMBER.test(line)) {
      const ordered = !BULLET.test(line), items: ReactNode[] = [];
      const start = ordered ? Number(line.match(NUMBER)![1]) : undefined;
      while (i < lines.length && (ordered ? NUMBER.test(lines[i]) : BULLET.test(lines[i]))) {
        const body = ordered ? lines[i].match(NUMBER)![2] : lines[i].match(BULLET)![1];
        items.push(<li key={i}>{inline(body, `${key}-${i}`)}</li>);
        i++;
      }
      blocks.push(ordered ? <ol key={key} start={start}>{items}</ol> : <ul key={key}>{items}</ul>);
      continue;
    }
    // a paragraph: lines until a blank line, a list, a heading or a code block, its single line breaks kept
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !BULLET.test(lines[i]) && !NUMBER.test(lines[i]) && !HEADING.test(lines[i]) && !lines[i].trim().startsWith('```')) para.push(lines[i++]);
    blocks.push(<p key={key}>{para.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l, `${key}-${j}`)}</Fragment>)}</p>);
  }
  return <div className="chat-md">{blocks}</div>;
}
