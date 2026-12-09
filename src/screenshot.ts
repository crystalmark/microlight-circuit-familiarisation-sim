import * as THREE from 'three'
import type { ShotInfo } from './shots.ts'

// Taking a screenshot: a picture of what the pilot is looking at, sent to the machine the
// sim is served from, which keeps it in shots/ with a note of where it was taken.
//
// It is for showing what is wrong. "The trees float near the hill" is hard to find;
// a picture, with the place it was taken from, is not.
//
// The picture is drawn afresh, from between the pilot's eyes, into a picture of its own.
// In a headset the page's own canvas is not what is being looked at, and each eye's
// picture is warped for its lens, so neither can simply be copied.

const WIDE = 1600
const HIGH = 1200
/** How much is seen, top to bottom, in a picture taken in the headset: about what one eye sees. */
const HEADSET_FOV = 80

export class Screenshots {
  private target: THREE.WebGLRenderTarget | null = null
  private readonly view = new THREE.PerspectiveCamera(HEADSET_FOV, WIDE / HIGH, 0.12, 100000)
  private busy = false

  /**
   * Draw the scene as the pilot sees it and return it as a JPEG. Call it straight after the
   * frame has been drawn. `camera` is the page's camera. Null if one is still being made.
   */
  async take(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<{ picture: Blob; eye: THREE.Vector3; look: THREE.Vector3 } | null> {
    if (this.busy) return null
    this.busy = true
    try {
      const headset = renderer.xr.isPresenting
      // sRGB, so that what is read back is what a screen shows, with nothing to work out afterwards
      this.target ??= new THREE.WebGLRenderTarget(WIDE, HIGH, { samples: 4, colorSpace: THREE.SRGBColorSpace })
      // In the headset the head's place in the world is the one three.js worked out for the
      // frame just drawn. It must not be worked out again here: on its own the headset's
      // camera only knows where the head is in the room, not where the room is in the world,
      // and the picture comes out taken from under the middle of the map.
      const head = headset ? renderer.xr.getCamera() : camera
      if (!headset) head.updateWorldMatrix(true, false)
      const view = this.view
      head.matrixWorld.decompose(view.position, view.quaternion, view.scale)
      view.scale.setScalar(1)
      view.fov = headset ? HEADSET_FOV : camera.fov
      view.near = camera.near
      view.far = camera.far
      view.updateProjectionMatrix()

      // drawn as an ordinary picture, not as the headset's pair
      const xr = renderer.xr.enabled
      const before = renderer.getRenderTarget()
      renderer.xr.enabled = false
      renderer.setRenderTarget(this.target)
      renderer.render(scene, view)
      renderer.setRenderTarget(before)
      renderer.xr.enabled = xr

      const raw = new Uint8Array(WIDE * HIGH * 4)
      renderer.readRenderTargetPixels(this.target, 0, 0, WIDE, HIGH, raw)
      // it is read bottom row first
      const canvas = document.createElement('canvas')
      canvas.width = WIDE
      canvas.height = HIGH
      const c = canvas.getContext('2d')!
      const image = c.createImageData(WIDE, HIGH)
      for (let row = 0; row < HIGH; row++) image.data.set(raw.subarray((HIGH - 1 - row) * WIDE * 4, (HIGH - row) * WIDE * 4), row * WIDE * 4)
      for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255
      c.putImageData(image, 0, 0)
      const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
      if (!picture) throw new Error('the picture could not be made')
      return { picture, eye: view.position.clone(), look: view.getWorldDirection(new THREE.Vector3()) }
    } finally {
      this.busy = false
    }
  }
}

/** Send a picture to be kept. Returns how many are now kept. Throws with the reason if it was not. */
export async function keepShot(picture: Blob, info: ShotInfo): Promise<number> {
  const answer = await fetch('/api/shots', { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-shot': encodeURIComponent(JSON.stringify(info)) }, body: picture })
  if (!answer.ok) throw new Error((await answer.text()) || `the server said ${answer.status}`)
  return ((await answer.json()) as { kept: number }).kept
}
