// "Are you sure?", where the button was. One look for every such question of the desk.
import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * The question itself takes the focus, not its yes: whoever presses Enter twice, or double-clicks, has not answered it yet.
 * `warning`: what they may have overlooked. `children`: the buttons. `no`: what the one that changes nothing does; Escape does it too.
 */
export function Ask({ question, warning, no, children }: { question: string; warning?: string; no: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const around = box.current?.parentElement;
    box.current?.focus();
    // Answered, the question is gone and the focus with it. It returns to the form it came from, not to the top of the page.
    return () =>
      void window.setTimeout(() => {
        if (document.activeElement === document.body) around?.querySelector<HTMLElement>('button:enabled, select:enabled')?.focus();
      });
  }, []);
  // On the window: after a click somewhere else on the page the question no longer has the focus, and it is still open.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) no();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [no]);
  return (
    <div
      ref={box}
      tabIndex={-1}
      className={'ask' + (warning ? '' : ' calm')}
      role="alertdialog"
      aria-labelledby={id}
      aria-describedby={warning ? id + 'w' : undefined}
    >
      <p id={id}>{question}</p>
      {warning && (
        <p id={id + 'w'} className="ask-warning">
          {warning}
        </p>
      )}
      {children}
    </div>
  );
}
