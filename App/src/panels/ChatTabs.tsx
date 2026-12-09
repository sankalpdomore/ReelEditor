// The chat's tabs, as Canvas Studio has them (DesignApp/MacApp/src/claude/ChatTabs.tsx; Sankalp, 6 Dec 2026), in a
// row inside the chat card under the rule books (Sankalp moved them there the same day): each tab a conversation with
// its agent's logo and its name, the open one underlined, a close button on the open tab and on hover, scrolling
// sideways when there are many, then New chat (+) at the row's end. The clock opens the reel's chat from the Mac app
// in a tab, when the reel in front has one.
import { useEffect, useRef, useState } from 'react';
import { Plus, X, ClockCounterClockwise } from '@phosphor-icons/react';
import { useChats, chatLabel, newChat, switchChat, closeChat, openMacChat, projectOf } from '../lib/chats';
import { useStore } from '../lib/store';
import { getChatHistory } from '../lib/api';
import { AgentLogo } from '../ui/AgentLogos';

export function ChatTabs() {
  const { tabs: every, activeId, scope } = useChats();
  const tabs = every.filter((t) => projectOf(t) === scope); // the open project's chats only
  const front = useStore((s) => s.front);
  const title = useStore((s) => s.project?.projectTitle ?? s.front ?? '');
  const [history, setHistory] = useState<{ role: string; text: string; t: number }[]>([]);
  const scroller = useRef<HTMLDivElement>(null);

  // the reel in front's chat from the Mac app, if it has one
  useEffect(() => {
    setHistory([]);
    if (front) void getChatHistory(front).then(setHistory);
  }, [front]);
  // the open tab stays in view
  const activeLabel = chatLabel(tabs.find((t) => t.id === activeId) ?? tabs[0]);
  useEffect(() => {
    const sc = scroller.current, on = sc?.querySelector<HTMLElement>('.ct-tab.on');
    if (!sc || !on) return;
    if (on.offsetLeft < sc.scrollLeft) sc.scrollLeft = on.offsetLeft - 4;
    else if (on.offsetLeft + on.offsetWidth > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = on.offsetLeft + on.offsetWidth - sc.clientWidth + 4;
  }, [activeId, tabs.length, activeLabel]);

  return (
    <div className="chat-tabs" role="tablist" aria-label="Chats">
      <div className="ct-scroll" ref={scroller}>
        {tabs.map((t) => {
          const on = t.id === activeId;
          return (
            <div key={t.id} role="tab" aria-selected={on} className={'ct-tab' + (on ? ' on' : '')} title={chatLabel(t)} onClick={() => switchChat(t.id)}>
              <AgentLogo id="claude" size={12} />
              <span className="ct-label">{chatLabel(t)}</span>
              <button className="ct-close" title="Close this chat" onClick={(e) => { e.stopPropagation(); closeChat(t.id); }}><X size={10} weight="bold" /></button>
            </div>
          );
        })}
      </div>
      {front && history.length > 0 && (
        <button className="btn ghost icon sm ct-btn" title="Open this reel's chat from the Mac app" onClick={() => openMacChat(front, title, history)}><ClockCounterClockwise size={14} weight="bold" /></button>
      )}
      <button className="btn ghost icon sm ct-btn" title="New chat" onClick={newChat}><Plus size={14} weight="bold" /></button>
    </div>
  );
}
