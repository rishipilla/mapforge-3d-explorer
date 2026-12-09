import { Component, type ErrorInfo, type ReactNode } from "react";

type SceneErrorBoundaryProps = { children: ReactNode };
type SceneErrorBoundaryState = { error: Error | null };

export default class SceneErrorBoundary extends Component<
  SceneErrorBoundaryProps,
  SceneErrorBoundaryState
> {
  state: SceneErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): SceneErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("The 3D city scene failed to render.", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          style={{
            display: "grid",
            placeContent: "center",
            justifyItems: "center",
            gap: "0.75rem",
            width: "100%",
            height: "100%",
            padding: "2rem",
            boxSizing: "border-box",
            color: "#f8fafc",
            background: "#172437",
            textAlign: "center",
          }}
        >
          <strong>The 3D city scene could not be rendered.</strong>
          <span>{this.state.error.message}</span>
          <button type="button" onClick={() => this.setState({ error: null })}>
            Retry 3D scene
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
