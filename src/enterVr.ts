// The Enter VR button.
//
// three.js has one of its own, and the sim used it. But that one also offers the session to
// the headset browser's own "enter VR" control as soon as the page has loaded, and takes up
// a session the browser grants by itself after moving from one page to another. Either way
// in went round the wait for the ground (see vrGate.ts): the button here was greyed out and
// said LOADING GROUND 40% while the browser's own would have let you in.
//
// This one makes no offer, and takes up none, until it has been told the ground is there.

import type * as THREE from 'three'

type Offering = XRSystem & { offerSession?: (mode: XRSessionMode, init?: XRSessionInit) => Promise<XRSession> }

/** As three.js's own button asks: the floor where the headset knows it, and layers for a sharper picture. */
const WANTED: XRSessionInit = { optionalFeatures: ['local-floor', 'bounded-floor', 'layers'] }

export class EnterVr {
  readonly button = document.createElement('button')
  /** Whether this browser has VR at all: not known until it has answered. */
  private able: boolean | null = null
  private session: XRSession | null = null
  private open = false
  private waiting = 'LOADING'
  private offered = false
  private starting = false
  /** The browser has said a session may start without a press (it does after moving between pages in VR). */
  private granted = false

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const b = this.button
    b.id = 'VRButton'
    Object.assign(b.style, {
      position: 'absolute',
      bottom: '20px',
      padding: '12px 6px',
      border: '1px solid #fff',
      borderRadius: '4px',
      background: 'rgba(0,0,0,0.1)',
      color: '#fff',
      font: 'normal 13px sans-serif',
      textAlign: 'center',
      opacity: '0.5',
      outline: 'none',
      zIndex: '999',
    })
    b.onmouseenter = () => (b.style.opacity = '1.0')
    b.onmouseleave = () => (b.style.opacity = '0.5')
    b.onclick = () => this.press()
    const xr = navigator.xr
    if (!xr) {
      this.able = false
      this.say(window.isSecureContext === false ? 'VR NEEDS HTTPS' : 'VR NOT AVAILABLE', false)
      return
    }
    this.say('', false)
    xr.addEventListener('sessiongranted', () => {
      this.granted = true
      this.show()
    })
    xr.isSessionSupported('immersive-vr').then(
      (supported) => {
        this.able = supported
        this.show()
      },
      () => {
        this.able = false
        this.say('VR NOT ALLOWED', false)
      },
    )
  }

  /** True while in the headset. */
  get presenting() {
    return this.session !== null
  }

  /** Say whether the headset may be entered yet, and what to show while it may not. Call as often as that changes. */
  allow(open: boolean, waiting: string) {
    if (open === this.open && waiting === this.waiting) return
    this.open = open
    this.waiting = waiting
    this.show()
  }

  private show() {
    if (this.able === null) return
    if (!this.able) return this.say('VR NOT SUPPORTED', false)
    if (this.session) return this.say('EXIT VR', true)
    if (!this.open) return this.say(this.waiting || 'LOADING', false)
    this.say('ENTER VR', true)
    if (this.granted) {
      this.granted = false
      void this.enter()
      return
    }
    // now, and not before, the browser's own control may be used as well
    const xr = navigator.xr as Offering | undefined
    if (!this.offered && xr?.offerSession) {
      this.offered = true
      xr.offerSession('immersive-vr', WANTED).then(
        (session) => this.begin(session),
        () => (this.offered = false),
      )
    }
  }

  private say(text: string, pressable: boolean) {
    const b = this.button
    b.textContent = text
    b.disabled = !pressable
    b.style.display = text ? '' : 'none'
    // room for the longer wording, kept in the middle
    const wide = text.length > 10 ? 190 : 100
    b.style.width = `${wide}px`
    b.style.left = `calc(50% - ${wide / 2}px)`
    b.style.cursor = pressable ? 'pointer' : this.able && !this.session ? 'progress' : 'auto'
  }

  private press() {
    if (this.session) void this.session.end()
    else if (window.isSecureContext === false) location.href = location.href.replace(/^http:/, 'https:')
    else if (this.able && this.open) void this.enter()
  }

  private async enter() {
    if (this.session || this.starting || !navigator.xr) return
    this.starting = true
    try {
      await this.begin(await navigator.xr.requestSession('immersive-vr', WANTED))
    } catch (err) {
      console.warn('The headset view could not be started', err)
    } finally {
      this.starting = false
    }
  }

  private async begin(session: XRSession) {
    if (this.session) return
    this.session = session
    this.offered = false
    session.addEventListener('end', () => {
      this.session = null
      this.show()
    })
    await this.renderer.xr.setSession(session)
    this.show()
  }
}
