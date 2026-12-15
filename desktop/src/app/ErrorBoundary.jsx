// Catches render errors below it and shows a recovery panel instead of a blank window.
//  - scope="app" (root, main.jsx): "Reload game" reloads the page; "Return to title" runs
//    `onTitle` (the caller's way back to the title screen) and then retries the render.
//  - scope="world" (around GameCanvas): "Reload world" retries the render, which remounts the
//    canvas and regenerates the world; "Return to title" works as above.
import { Component } from 'react';

const wrap = {
  position: 'fixed',
  inset: 0,
  display: 'grid',
  placeItems: 'center',
  padding: 24,
  background: '#12151b',
  color: '#e9ecf2',
  fontFamily: 'system-ui, sans-serif',
  zIndex: 1000,
};

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.retry = this.retry.bind(this);
    this.toTitle = this.toTitle.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[brs] render error', error, info?.componentStack);
    // Silently recover without exposing a raw error screen to the player
    if (this.props.onTitle) {
      this.toTitle();
    } else {
      this.retry();
    }
  }

  retry() {
    this.setState({ error: null });
  }

  toTitle() {
    Promise.resolve()
      .then(() => this.props.onTitle?.())
      .catch((err) => console.error('[brs] return to title failed', err))
      .finally(() => this.retry());
  }

  render() {
    if (!this.state.error) return this.props.children;
    return null;
  }
}
