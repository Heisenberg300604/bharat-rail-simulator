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

const MAX_AUTO_RETRIES = 3;
const RETRY_WINDOW_MS = 15000;
const RETRY_DELAY_MS = 250;

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, exhausted: false };
    this.retryTimes = [];
    this.retryTimer = null;
    this.retry = this.retry.bind(this);
    this.toTitle = this.toTitle.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[brs] render error', error, info?.componentStack);
    const now = Date.now();
    this.retryTimes = this.retryTimes.filter((t) => now - t < RETRY_WINDOW_MS);
    if (this.retryTimes.length >= MAX_AUTO_RETRIES) {
      // Stop tight remount loops so WebGL contexts are not exhausted.
      this.setState({ exhausted: true });
      return;
    }
    this.retryTimes.push(now);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (this.props.onTitle) this.toTitle();
      else this.retry();
    }, RETRY_DELAY_MS * this.retryTimes.length);
  }

  componentWillUnmount() {
    clearTimeout(this.retryTimer);
  }

  retry() {
    clearTimeout(this.retryTimer);
    this.setState({ error: null, exhausted: false });
  }

  toTitle() {
    clearTimeout(this.retryTimer);
    Promise.resolve()
      .then(() => this.props.onTitle?.())
      .catch((err) => console.error('[brs] return to title failed', err))
      .finally(() => this.retry());
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (!this.state.exhausted) return null;
    return (
      <div style={wrap} role="alert">
        <div style={{ maxWidth: 460, textAlign: 'center', lineHeight: 1.5 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>3D view hit a repeated error</h2>
          <p style={{ margin: '0 0 16px', opacity: 0.78, fontSize: 14 }}>
            {this.state.error?.message || 'Unknown render error'}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button type="button" onClick={this.retry}>
              Reload 3D view
            </button>
            {this.props.onTitle && (
              <button type="button" onClick={this.toTitle}>
                Return to title
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
