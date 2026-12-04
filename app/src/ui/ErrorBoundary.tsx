import { Component, type ErrorInfo, type ReactNode } from 'react';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';

export const SOMETHING_WRONG = 'Something went wrong';
export const RELOAD_LINE = 'Reload the page to try again. Your saved sessions are kept.';

/**
 * Catches an unexpected rendering error anywhere below it and shows a plain way out instead of a
 * blank page. Nothing is erased: saved sessions and settings stay in storage.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; onReload?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('The app hit an unexpected error.', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const reload = this.props.onReload ?? (() => window.location.reload());
    return (
      <section
        className="mx-auto max-w-xl px-4 py-12"
        style={{ fontFamily: 'var(--font-ui)', background: 'var(--sheet)', color: 'var(--ink)' }}
      >
        <FocusHeading className="mb-3 text-2xl">{SOMETHING_WRONG}</FocusHeading>
        <p className="mb-4">{RELOAD_LINE}</p>
        <button
          type="button"
          onClick={reload}
          className={`rounded px-4 py-2 ${FOCUS}`}
          style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
        >
          Reload
        </button>
      </section>
    );
  }
}
