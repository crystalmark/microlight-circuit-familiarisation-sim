import * as THREE from 'three'

/** The pictures an ordinary material can carry. */
const MAPS = ['map', 'alphaMap', 'normalMap', 'bumpMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'specularMap'] as const

/** What is asked of the renderer: to send one picture to the graphics chip now. */
export interface Sender {
  initTexture(texture: THREE.Texture): void
}

/**
 * Sends every picture the coming frame will need to the graphics chip before the frame is begun.
 *
 * Left alone, three.js sends a picture when the first thing that wears it is drawn, part-way
 * through the frame. In the headset that spoils the frame. The Quest smooths edges by keeping
 * four samples of every dot until the frame is finished; a picture sent in the middle of the
 * frame makes it finish early, and the samples of everything drawn so far are thrown away.
 * Whatever is drawn afterwards no longer fits round those edges: for that one frame, the
 * outline of everything drawn before the interruption sparkles against everything drawn after.
 *
 * The moving map redraws its lettering ten times a second, and its turn to be drawn came after
 * the sim's trees and buildings and before Google's ground. So ten times a second the outlines
 * of the trees and buildings flashed against the ground behind them. A piece of Google's ground
 * shown for the first time did the same, whenever it happened.
 */
export class EarlyTextures {
  /** The version of each picture as it was last sent. */
  private readonly sent = new WeakMap<THREE.Texture, number>()

  /** Send what has been redrawn, or is new, among the pictures worn by what is showing. Returns how many were sent. */
  send(renderer: Sender, root: THREE.Object3D): number {
    let count = 0
    const look = (value: unknown) => {
      const texture = value as THREE.Texture | null | undefined
      if (!texture || texture.isTexture !== true || texture.isRenderTargetTexture) return
      // version 0 is a picture with nothing in it yet
      if (texture.version === 0 || this.sent.get(texture) === texture.version) return
      this.sent.set(texture, texture.version)
      renderer.initTexture(texture)
      count++
    }
    const wears = (material: THREE.Material) => {
      const plain = material as unknown as Record<string, unknown>
      for (const name of MAPS) look(plain[name])
      const uniforms = (material as THREE.ShaderMaterial).uniforms
      if (uniforms) for (const name in uniforms) look(uniforms[name]?.value)
    }
    const visit = (object: THREE.Object3D) => {
      if (!object.visible) return
      const material = (object as THREE.Mesh).material
      if (Array.isArray(material)) material.forEach(wears)
      else if (material) wears(material)
      for (const child of object.children) visit(child)
    }
    visit(root)
    return count
  }
}
