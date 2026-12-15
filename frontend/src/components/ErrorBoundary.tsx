import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State { error: Error | null }

/** Keeps one broken panel from blanking the whole studio. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="panel ticks ticks-heat max-w-md p-6">
          <div className="label text-fail">ERR / view fault</div>
          <div className="mt-2 font-mono text-sm text-steel-100">{this.state.error.message}</div>
          <button onClick={() => this.setState({ error: null })} className="mt-4 border border-steel-600 px-4 py-2 font-mono text-[12px] uppercase tracking-[0.16em] text-steel-200 hover:border-heat hover:text-heat">Retry view</button>
        </div>
      </div>
    );
  }
}
