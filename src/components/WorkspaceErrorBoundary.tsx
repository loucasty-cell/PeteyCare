import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { PeteyLogo } from './PeteyLogo';

interface WorkspaceErrorBoundaryProps {
  sectionLabel: string;
  children: React.ReactNode;
  fallbackActionLabel?: string;
  onFallbackAction?: () => void;
}

interface WorkspaceErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates runtime or WebGL rendering errors inside individual hubs and 3D viewports
 * so a single corrupted record or GPU context drop never crashes the laboratory workspace.
 */
export class WorkspaceErrorBoundary extends React.Component<
  WorkspaceErrorBoundaryProps,
  WorkspaceErrorBoundaryState
> {
  constructor(props: WorkspaceErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): WorkspaceErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering failure in this panel.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error(`[PeteyCare Boundary: ${this.props.sectionLabel}]`, error);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="mac-panel p-6 bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E] space-y-3"
      >
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-[9px] bg-[#FCFBF8] border border-[#E4B4AB] grid place-items-center shrink-0">
            <PeteyLogo size={26} />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#162019] inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-[#8F241E] shrink-0" aria-hidden="true" />
              <span>{this.props.sectionLabel} encountered a rendering issue</span>
            </h3>
            <p className="mt-1 text-sm text-[#334138] leading-relaxed">
              The rest of PeteyCare Lab remains safe and operational. Error details:{' '}
              <span className="font-mono text-xs text-[#8F241E]">{this.state.errorMessage}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={this.handleReset}
            className="mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reload panel</span>
          </button>
          {this.props.fallbackActionLabel && this.props.onFallbackAction && (
            <button
              type="button"
              onClick={() => {
                this.handleReset();
                this.props.onFallbackAction?.();
              }}
              className="mac-button-secondary px-3.5 py-2 rounded-lg text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {this.props.fallbackActionLabel}
            </button>
          )}
        </div>
      </div>
    );
  }
}
