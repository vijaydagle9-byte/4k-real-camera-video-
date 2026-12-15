import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected studio error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Aperture Pro ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050505] text-zinc-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111113] border border-white/10 rounded-2xl p-6 space-y-4">
            <h1 className="text-lg font-semibold text-zinc-100">Studio Pipeline Interrupted</h1>
            <p className="text-sm text-zinc-400 leading-relaxed break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-4 py-2.5 text-sm font-medium rounded-lg bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors"
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
