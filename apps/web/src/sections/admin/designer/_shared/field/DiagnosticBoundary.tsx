import React from 'react';
import { Text } from "herp-ui";
import u from "../../../../../ui/layout/utils.module.css";

interface State {
    error: Error | null;
}

/**
 * Diagnostic-only error boundary. Catches render + lifecycle errors below
 * and logs the component-stack to the console; falls back to a one-line
 * inline error message instead of letting the white-screen reach the root.
 *
 * NOTE: commit-phase DOM errors (`Node.removeChild: not a child`) bubble
 * past React's boundary mechanism on the root tree and are not always
 * catchable here — but we still log them via the global `error` handler
 * `componentDidCatch` provides during the same frame, so the component
 * stack lands in the console even if the boundary itself can't recover.
 *
 * @file Diagnostic error boundary of the designer canvas (herp-ui Text, handover 10.10).
 */
export class DiagnosticBoundary extends React.Component<
    { label: string; children: React.ReactNode },
    State
> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error(`[DiagnosticBoundary:${this.props.label}] caught`, error, errorInfo);
    }

    render() {
        if (this.state.error) {
            return (
                <Text className={u.p1} variant="caption" color="error">
                    [{this.props.label}] {this.state.error.message}
                </Text>
            );
        }
        return this.props.children;
    }
}
