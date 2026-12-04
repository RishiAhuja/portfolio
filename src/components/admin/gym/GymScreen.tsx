import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

export default function GymScreen({ title, back, backLabel, busy, toolbar, children }: {
  title: string;
  back: () => void;
  backLabel: string;
  busy?: boolean;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <section className="gym-subscreen" aria-labelledby={titleId}>
      <header className="gym-screen-header">
        <div className="gym-screen-title">
          <button type="button" onClick={back} disabled={busy} className="gym-icon gym-back" aria-label={backLabel}>
            <ArrowLeft size={21} aria-hidden="true" />
          </button>
          <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
        </div>
        {toolbar}
      </header>
      <div className="gym-screen-content">{children}</div>
    </section>
  );
}
