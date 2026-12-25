// "Are you sure?", where the button was. One look for every such question of the desk.
import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * The question itself takes the focus, not its yes: whoever presses Enter twice, or double-clicks, has not answered it yet.
 * `warning`: what they may have overlooked. `children`: the buttons.
 */
export function Ask({ question, warning, children }: { question: string; warning?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} tabIndex={-1} className={'ask' + (warning ? '' : ' calm')} role="alertdialog" aria-labelledby={id} aria-describedby={warning ? id + 'w' : undefined}>
      <p id={id}>{question}</p>
      {warning && <p id={id + 'w'} className="ask-warning">{warning}</p>}
      {children}
    </div>
  );
}
