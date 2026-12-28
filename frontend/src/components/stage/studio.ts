import * as THREE from 'three'
import { Table } from '../../lib/framing'

/** The walls and lamps around a model, which shiny things reflect: x, y, z, width, height and brightness. */
const LAMPS = [
  [0, 4.9, 0.5, 4, 2.6, 5.5], // a large soft box above
  [4.9, 1.6, 1.5, 1.2, 4, 13], // a tall strip on the right
  [-4.9, 1.2, 0, 2.6, 3.4, 3.5], // a wide one on the left
  [1.5, 2, 4.9, 1, 1, 14], // two windows in front
  [-1.5, 2.6, 4.9, 0.8, 1.4, 9],
  [0, 1.5, -4.9, 5, 1, 6], // a rim from behind
]

function room(): THREE.Scene {
  const scene = new THREE.Scene()
  const box = new THREE.BoxGeometry(10, 10, 10)
  scene.add(new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(0.24), side: THREE.BackSide })))
  for (const [x, y, z, width, height, brightness] of LAMPS) {
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(brightness), side: THREE.DoubleSide })
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
    lamp.position.set(x, y, z)
    lamp.lookAt(0, 0, 0)
    scene.add(lamp)
  }
  return scene
}

/** The light of a photo studio for models: soft boxes to reflect, and one lamp that throws a shadow. */
export class Studio {
  private readonly reflections: THREE.WebGLRenderTarget
  private readonly key = new THREE.DirectionalLight(0xffffff, 1.35)

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    model: THREE.Object3D,
  ) {
    const generator = new THREE.PMREMGenerator(renderer)
    const around = room()
    this.reflections = generator.fromScene(around, 0.025)
    generator.dispose()
    around.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      part.geometry.dispose()
      part.material.dispose()
    })
    scene.environment = this.reflections.texture
    // Keeps the colours of a material, also in the bright places.
    renderer.toneMapping = THREE.NeutralToneMapping

    model.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      part.castShadow = true
      part.receiveShadow = true
      for (const material of [part.material].flat()) {
        // Colours from photos contain their light already and stay as they are.
        if (material instanceof THREE.MeshBasicMaterial) material.toneMapped = false
        // Thin and open shapes throw a shadow too.
        material.shadowSide = THREE.DoubleSide
      }
    })
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    // Neither the lamp nor the model moves, so one shadow is enough.
    renderer.shadowMap.autoUpdate = false
    this.key.castShadow = true
    this.key.shadow.mapSize.setScalar(1024)
    this.key.shadow.radius = 7
    scene.add(this.key, this.key.target)
  }

  /** Turns the studio with the scene. `size` is the radius of what stands in it. */
  turn({ center, up, right, front }: Table, middle: THREE.Vector3, size: number) {
    const [x, y, z] = [right, up, front].map((axis) => new THREE.Vector3(...axis))
    this.scene.environmentRotation.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
    const { target, position, shadow } = this.key
    target.position.copy(middle)
    position
      .copy(middle)
      .addScaledVector(y, size * 2.6)
      .addScaledVector(x, size * 1.7)
      .addScaledVector(z, size * 1.5)
    const { camera } = shadow
    camera.left = camera.bottom = -size * 1.05
    camera.right = camera.top = size * 1.05
    camera.near = size * 0.5
    camera.far = size * 9 + middle.distanceTo(new THREE.Vector3(...center))
    camera.updateProjectionMatrix()
    shadow.normalBias = size * 0.004
    shadow.bias = -0.0004
    this.renderer.shadowMap.needsUpdate = true
  }

  dispose() {
    this.reflections.dispose()
    this.key.dispose()
  }
}
