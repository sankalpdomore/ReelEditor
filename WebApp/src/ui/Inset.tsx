// The inset card: a title on a grey shell with a white card inside (Classic), or Framer's single white card.
import type { ReactNode } from 'react';

export function Inset({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="inset">
      <div className="inset-title">{icon}{title}</div>
      <div className="inset-body">{children}</div>
    </div>
  );
}
