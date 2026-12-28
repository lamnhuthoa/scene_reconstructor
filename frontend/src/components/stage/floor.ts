import * as THREE from 'three'
import { Foot, RING_REACH, shadowOf, Table } from '../../lib/framing'
import { LONG_MARK, SMALL_MARK } from '../../lib/turntable'

/** Red, green, blue and opacity from 0 to 1, as CSS writes them. */
export type Colour = [number, number, number, number]

export interface FloorColours {
  rim: Colour
  tick: Colour
  ink: Colour
  shade: Colour
}

const VERTEX = `
varying vec2 place;
void main() {
  place = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

/** Lines of an even width in pixels, however far away they lie. The colours are already in the
 * colour space of the screen, like those of the splats, so nothing converts them. */
const MARKS = `
uniform vec4 rim, tick, ink;
uniform float ratio;
varying vec2 place;

float line(float away, float width) {
  return clamp((width * ratio + 1.0) * 0.5 - away, 0.0, 1.0);
}

// Marks that point outwards from one radius to another, evenly around the ring.
float marks(float turn, float radius, vec2 dx, vec2 dy, float steps, float from, float to, float width) {
  float gap = 6.28318530718 / steps;
  float at = floor(turn / gap + 0.5) * gap;
  vec2 ahead = vec2(sin(at), cos(at));
  vec2 aside = vec2(ahead.y, -ahead.x);
  float across = length(vec2(dot(dx, aside), dot(dy, aside)));
  float outward = length(vec2(dot(dx, ahead), dot(dy, ahead)));
  float ends = clamp((radius - from) / outward + 0.5, 0.0, 1.0) * clamp((to - radius) / outward + 0.5, 0.0, 1.0);
  // Marks that would run into each other fade out.
  float room = smoothstep(1.5, 4.0, gap / across / ratio);
  return line(abs(dot(place, aside)) / across, width) * ends * room;
}

void main() {
  vec2 dx = dFdx(place), dy = dFdy(place);
  float radius = length(place);
  vec2 outward = place / radius;
  float turn = atan(place.x, place.y);
  float circle = line(abs(radius - 1.0) / length(vec2(dot(dx, outward), dot(dy, outward))), 1.0);
  float small = marks(turn, radius, dx, dy, 72.0, SMALL_FROM, SMALL_TO, 1.0);
  float large = marks(turn, radius, dx, dy, 12.0, LONG_FROM, LONG_TO, 1.8);
  vec4 colour = mix(mix(vec4(rim.rgb, rim.a * circle), vec4(tick.rgb, tick.a * small), step(circle, small)),
    vec4(ink.rgb, ink.a * large), step(max(circle, small), large));
  if (colour.a < 0.02) discard;
  gl_FragColor = colour;
  #ifdef UNDER_SPLATS
  // Splats behind a mark stay hidden, but the soft edge of a mark must not cut into them.
  gl_FragDepth = colour.a > 0.5 ? gl_FragCoord.z : 1.0;
  #endif
}`

const SHADOW = `
uniform vec4 shade;
uniform float dark;
varying vec2 place;
void main() {
  gl_FragColor = vec4(shade.rgb, shade.a * (1.0 - smoothstep(dark, 1.0, length(place))));
}`

const fixed = (value: number) => value.toFixed(4)

/** The marks of the turntable and the soft shadow on it, flat on the floor of a scene. */
export class Floor extends THREE.Group {
  private readonly marks: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>
  private readonly shadow: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>
  /** Shows the shadow that a model throws. Splats throw none. */
  private readonly thrown: THREE.Mesh<THREE.CircleGeometry, THREE.ShadowMaterial>

  constructor(underSplats: boolean) {
    super()
    const none = () => ({ value: new THREE.Vector4() })
    const common = { vertexShader: VERTEX, transparent: true, toneMapped: false }
    this.marks = new THREE.Mesh(
      new THREE.RingGeometry(0.97, RING_REACH + 0.03, 128),
      new THREE.ShaderMaterial({
        ...common,
        fragmentShader: MARKS,
        uniforms: { rim: none(), tick: none(), ink: none(), ratio: { value: 1 } },
        defines: {
          SMALL_FROM: fixed(SMALL_MARK[0]),
          SMALL_TO: fixed(SMALL_MARK[1]),
          LONG_FROM: fixed(LONG_MARK[0]),
          LONG_TO: fixed(LONG_MARK[1]),
          ...(underSplats && { UNDER_SPLATS: '' }),
        },
        side: THREE.DoubleSide,
        depthWrite: underSplats,
      }),
    )
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64),
      new THREE.ShaderMaterial({ ...common, fragmentShader: SHADOW, uniforms: { shade: none(), dark: { value: 0.5 } }, depthWrite: false }),
    )
    this.marks.renderOrder = 1
    this.thrown = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ toneMapped: false, depthWrite: false }))
    this.thrown.receiveShadow = true
    this.thrown.visible = !underSplats
    this.add(this.shadow, this.thrown, this.marks)
  }

  place({ center, right, front, up, radius }: Table, foot: Foot) {
    const { reach, dark } = shadowOf(foot)
    this.shadow.position.set(foot.x, foot.z, 0)
    this.shadow.scale.setScalar(reach)
    this.shadow.material.uniforms.dark.value = dark
    const [x, y, z] = [right, front, up].map((v) => new THREE.Vector3(...v))
    this.matrixAutoUpdate = false
    this.matrix
      .makeBasis(x, y, z)
      .scale(new THREE.Vector3(radius, radius, radius))
      .setPosition(...center)
    this.matrixWorldNeedsUpdate = true
  }

  /** Pixels of the screen for each pixel of the page. */
  sharpen(ratio: number) {
    this.marks.material.uniforms.ratio.value = ratio
  }

  colour({ rim, tick, ink, shade }: FloorColours) {
    const { uniforms } = this.marks.material
    uniforms.rim.value.fromArray(rim)
    uniforms.tick.value.fromArray(tick)
    uniforms.ink.value.fromArray(ink)
    this.shadow.material.uniforms.shade.value.fromArray(shade)
    this.thrown.material.color.setRGB(shade[0], shade[1], shade[2], THREE.SRGBColorSpace)
    this.thrown.material.opacity = shade[3]
  }

  dispose() {
    for (const mesh of [this.marks, this.shadow, this.thrown]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
}
