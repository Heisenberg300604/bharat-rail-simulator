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
    const world = this.props.scope === 'world';
    const message = this.state.error?.message ?? String(this.state.error);
    return (
      <div role="alert" style={wrap}>
        <div style={{ maxWidth: 520, lineHeight: 1.5 }}>
          <h2 style={{ marginTop: 0 }}>{world ? 'The 3D view stopped working' : 'Something went wrong'}</h2>
          <p>The problem has been logged. You can try again or go back to the title screen.</p>
          <p style={{ opacity: 0.7, fontSize: 13, wordBreak: 'break-word' }}>{message}</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {world ? (
              <button type="button" className="btn btn--primary" onClick={this.retry}>
                Reload world
              </button>
            ) : (
              <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
                Reload game
              </button>
            )}
            <button type="button" className="btn" onClick={this.toTitle}>
              Return to title
            </button>
          </div>
        </div>
      </div>
    );
  }
}
