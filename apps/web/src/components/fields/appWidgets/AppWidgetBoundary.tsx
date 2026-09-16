import React from "react";

interface Props {
    /** A change resets a caught error, e.g. when the widget's source changes. */
    resetKey: string;
    fallback: React.ReactNode;
    children: React.ReactNode;
}

interface State {
    error: Error | null;
}

/**
 * Keeps a crashing app widget inside its own field: the error is logged, the fallback (a notice
 * plus the field's default widget) takes its place, and the rest of the form stays usable.
 */
export class AppWidgetBoundary extends React.Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        console.error("[AppWidget] widget failed while rendering", error, errorInfo);
    }

    componentDidUpdate(previous: Props) {
        if (previous.resetKey !== this.props.resetKey && this.state.error) {
            this.setState({ error: null });
        }
    }

    render() {
        return this.state.error ? this.props.fallback : this.props.children;
    }
}
