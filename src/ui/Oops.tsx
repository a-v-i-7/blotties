import { Component } from 'react';
import type { ReactNode } from 'react';
import { game } from './game.ts';

/** If a screen ever fails to draw, offer a way back instead of going blank. A room hosted here keeps running. */
export class Oops extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="oops">
        <h1>Something went wrong</h1>
        <button className="btn primary big" onClick={() => this.setState({ failed: false })}>Try again</button>
        <button className="btn" onClick={() => { game.leave(); this.setState({ failed: false }); }}>Leave the room</button>
      </main>
    );
  }
}
