import React from 'react';

// Keep the game session and controls alive if WebGL is evicted. Let Three
// restore its own context first, then replace only the failed view once.
export class SceneRecovery extends React.Component<{ children: React.ReactNode }> {
  state = { lost: false, failed: false, generation: 0 };
  private root = React.createRef<HTMLDivElement>();
  private timeout?: number;

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error) {
    console.error('3D view stopped', error);
    this.schedule();
  }

  private schedule() {
    window.clearTimeout(this.timeout);
    if (this.state.generation === 0) this.timeout = window.setTimeout(this.retry, 1500);
  }

  private retry = () => {
    window.clearTimeout(this.timeout);
    this.setState({ lost: false, failed: false, generation: this.state.generation + 1 });
  };

  private lost = (event: Event) => {
    event.preventDefault();
    this.setState({ lost: true });
    this.schedule();
  };

  private restored = () => {
    window.clearTimeout(this.timeout);
    this.setState({ lost: false });
  };

  componentDidMount() {
    this.root.current?.addEventListener('webglcontextlost', this.lost, true);
    this.root.current?.addEventListener('webglcontextrestored', this.restored, true);
  }

  componentWillUnmount() {
    window.clearTimeout(this.timeout);
    this.root.current?.removeEventListener('webglcontextlost', this.lost, true);
    this.root.current?.removeEventListener('webglcontextrestored', this.restored, true);
  }

  render() {
    const { lost, failed, generation } = this.state;
    return <div ref={this.root} className="h-full w-full" data-view-generation={generation}>
      {!failed && <React.Fragment key={generation}>{this.props.children}</React.Fragment>}
      {(lost || failed) && <div role="status" className="absolute inset-0 z-[110] grid place-items-center bg-slatefloor text-sm font-bold text-signal">
        {generation === 0 ? 'Restoring view…' :
          <button type="button" className="border border-signal p-4" onClick={this.retry}>Tap to restore view</button>}
      </div>}
    </div>;
  }
}
