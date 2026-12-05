import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Global Study Visa UI Boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8F9FB] text-[#0D1628] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white rounded-xl border border-[#E2E7F0] p-7 space-y-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0" />
              <div>
                <h1 className="font-display text-xl font-bold text-[#0D1628]">
                  Session Interrupted
                </h1>
                <p className="text-xs text-[#54637D] mt-0.5">
                  A data or permission check prevented this view from loading cleanly.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#F8F9FB] border border-[#E2E7F0] text-xs font-mono text-[#334155] break-all max-h-40 overflow-y-auto">
              {this.state.errorMessage}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  window.location.assign('/');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E40AF] hover:bg-[#17328B] rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Return to Portal
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
