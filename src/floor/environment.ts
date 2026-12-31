import * as T from 'three'
import { texture } from './parts'
export function grid(scene: T.Scene, loft = false) {
  const ground = new T.Mesh(
    new T.PlaneGeometry(200, 200),
    new T.ShaderMaterial({
      vertexShader:
        'varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;void main(){
 vec2 pt=v/.93; vec2 s=abs(fract(pt-.5)-.5)/fwidth(pt);
 float line=1.-min(1.,min(s.x,s.y));
 float f=1.-smoothstep(3.,16.,length(v));
 vec3 c=vec3(.033,.035,.052)+f*vec3(.05,.05,.088);
 float sparkle=1.-smoothstep(.05,1.6,length(s));
 float glow=1.-smoothstep(.0,6.8,length(v*vec2(.8,1.1)));
 vec3 wash=mix(vec3(.07,.05,.155),vec3(.008,.11,.122),smoothstep(-4.,7.,v.x));
 gl_FragColor=vec4(${loft ? 'c + f * vec3(.086,.018,.008) + wash*glow' : 'c+wash*glow+(.011+.028*f)*line+sparkle*.095*f'},1.);
  }`,
    }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.79
  scene.add(ground)
  const shadow = new T.Mesh(ground.geometry, new T.ShadowMaterial({ opacity: 0.44 }))
  shadow.receiveShadow = true
  shadow.position.y = -0.78
  shadow.rotation.x = -Math.PI / 2
  scene.add(shadow)
}
export function setupLighting(scene: T.Scene, software = false, loft = false) {
  // Long rectangular strip lights produce readable gloss on curved black edges.
  // PMREM prefiltering is synchronous on a CPU renderer. Keep the same studio
  // rig at a smaller resolution there so input and transcript paint can proceed.
  const width = software ? 256 : 1024
  const studio = texture(width, width / 2, (c) => {
    c.scale(width / 1024, width / 1024)
    c.fillStyle = '#101420'
    c.fillRect(0, 0, 1024, 512)
    const wash = c.createLinearGradient(0, 0, 0, 512)
    wash.addColorStop(0, '#a0acbd')
    wash.addColorStop(0.24, '#1e2130')
    wash.addColorStop(0.48, '#0d111b')
    wash.addColorStop(0.61, '#392f2b')
    wash.addColorStop(0.81, '#090a0d')
    c.fillStyle = wash
    c.fillRect(0, 0, 1024, 512)
    for (const [x, y, w, h] of [
      [0, 73, 975, 35],
      [25, 134, 79, 168],
      [348, 118, 16, 188],
      [390, 130, 8, 171],
      [694, 117, 61, 114],
      [813, 157, 101, 15],
      [102, 235, 594, 6],
      [75, 382, 776, 13],
    ]) {
      c.shadowBlur = 18
      c.shadowColor = '#bed1ff88'
      c.fillStyle = x === 694 ? '#b8e7ff' : x === 25 ? '#ffdbac' : '#fffaff'
      c.fillRect(x, y, w, h)
    }
  })
  studio.mapping = T.EquirectangularReflectionMapping
  scene.environment = studio
  scene.environmentIntensity = 1.14

  scene.add(new T.HemisphereLight(0xd9e6ff, 0x4d3945, 0.48))
  const key = new T.DirectionalLight(loft ? 0xffcca3 : 0xffdeb1, loft ? 3.12 : 4.5)
  key.position.set(-6, 9, 5)
  key.castShadow = true
  const resolution = software ? 512 : 1024
  key.shadow.mapSize.set(resolution, resolution)
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 })
  key.shadow.normalBias = 0.019
  key.shadow.bias = -0.00015
  key.shadow.radius = 4
  scene.add(key)
  const rim = new T.DirectionalLight(loft ? 0xffcbba : 0xa5d6ff, loft ? 2.65 : 3.2)
  rim.position.set(4, 3, -6)
  scene.add(rim)
  const fill = new T.DirectionalLight(0xcfdfff, loft ? 1.3 : 0.82)
  fill.position.set(2, 1, 4)
  scene.add(fill)
}

// Small area lights are baked into transparent planes. They share a texture to keep lighting independent of frame updates.
export function lightingDetails(parent: T.Group) {
  const glow = texture(128, 128, (c) => {
    const radial = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    radial.addColorStop(0, '#fff')
    radial.addColorStop(0.24, '#ffffff75')
    radial.addColorStop(1, '#ffffff00')
    c.fillStyle = radial
    c.fillRect(0, 0, 128, 128)
  })
  function pool(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    vertical = false,
  ) {
    const mat = new T.MeshBasicMaterial({
      map: glow,
      transparent: true,
      color,
      opacity: 0.42,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
    const plane = new T.Mesh(new T.PlaneGeometry(w, d), mat)
    if (!vertical) plane.rotation.x = -Math.PI / 2
    plane.position.set(x, y, z)
    parent.add(plane)
  }
  for (const x of [-6.56, -1, 1.165, 6.56]) {
    pool(0xffad44, x, 0.032, 5, 1.45, 1.6)
    pool(0xffad44, x, 0.49, 5.09, 0.83, 1.05, true)
  }
  for (const x of [3.79, 4.903, 6.016]) {
    pool(0x5bceff, x, 0.035, -2.9, 1.5, 1.6)
    pool(0x64ffd4, x, 2, -2.99, 1.1, 0.39, true)
  }
  for (const x of [-1.23, 1.23]) pool(0x90a6fa, x, 2.42, -3.6, 2.75, 1.44, true)
  for (const x of [-1.45, 1.054, 5.08]) pool(0x6b8cff, x, 0.024, 2.12, 2.65, 1.06)
  pool(0x74c4ff, 3.92, 0.03, 4.04, 4, 2.4)
  pool(0x9c83ff, 0, 0.035, -2.06, 3.9, 1.95)
  pool(0x9c83ff, 0, 1.59, -1.62, 4.58, 1.1)
  pool(0xfbaa43, -5.23, 0.03, 2.9, 2.75, 1.7)
  for (const x of [-5.84, -4.46]) pool(0xffb952, x, 1.73, -1.953, 1.61, 0.75, true)
  for (const x of [-1.76, 1.76]) pool(0xffcc8a, x, 2.42, -2.053, 0.55, 1.51, true)
  pool(0x9980ff, 0, 3.08, -2.12, 5.21, 0.57, true)
  pool(0xf99c8c, -3.83, 1.07, 4.767, 1.73, 0.58, true)
  pool(0xffaf57, -5.24, 1.61, 2.78, 2.1, 1.27, true)
}
