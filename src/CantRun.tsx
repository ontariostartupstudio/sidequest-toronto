import { Component, type ReactNode } from 'react'

/** Whether this browser can make a WebGL context at all (switched off, blocklisted GPU, very old browser). */
export function hasWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl')
    // hand the test context back at once: browsers allow only a few live ones
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  } catch {
    return false
  }
}

/**
 * Without this, a browser that can't draw the 3D street (or any crash while starting) unmounts the whole game and
 * leaves a blank, sky-coloured page with no word of what went wrong.
 */
type Failed = { failed: 'webgl' | 'crash' | null }

export class CantRun extends Component<{ children: ReactNode }, Failed> {
  state: Failed = { failed: hasWebGL() ? null : 'webgl' }

  static getDerivedStateFromError(): Failed {
    return { failed: hasWebGL() ? 'crash' : 'webgl' }
  }

  componentDidCatch(error: unknown) {
    console.error('Sidequest Toronto stopped:', error)
  }

  render() {
    const { failed } = this.state
    if (!failed) return this.props.children
    return (
      <div className="cant-run" role="alert" data-testid="cant-run" data-reason={failed}>
        <main>
          {failed === 'webgl' ? (
            <>
              <h1>This browser can't draw the 3D street.</h1>
              <p>
                Sidequest Toronto needs WebGL. Try turning on hardware acceleration (or graphics acceleration) in your
                browser's settings, updating the browser, or opening the game in Chrome, Safari, Firefox or Edge.
              </p>
            </>
          ) : (
            <>
              <h1>The game stopped.</h1>
              <p>Something went wrong while it was running. Reloading usually fixes it; your Thanks are kept.</p>
            </>
          )}
          <button className="primary" type="button" onClick={() => location.reload()}>
            Reload
          </button>
          <p className="small">
            <a href="../">About the game</a> · <a href="./privacy.html">Privacy</a>
          </p>
        </main>
      </div>
    )
  }
}
