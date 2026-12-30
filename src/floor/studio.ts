import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import crane from './assets/overhead_crane.glb?url'
import foliage from './assets/potted_plant_04.glb?url'
import trolley from './assets/hand_truck.glb?url'
import studio from './assets/studio.hdr?url'
import license from './assets/LICENSE-noise.txt?raw'
import noise from './assets/noise.glsl?raw'
import { box, contact, group } from './parts'
import { trim, steel } from './palette'

// GLB materials can share packed roughness/metalness and normal textures.
export function release(obj: T.Object3D) {
  const textures = new Set<T.Texture>()
  obj.traverse((o) => {
    if ('isMesh' in o || 'isSprite' in o || 'isLineSegments' in o) {
      const mesh = o as T.Mesh
      mesh.geometry.dispose()
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        for (const value of Object.values(material))
          if (value && typeof value === 'object' && 'isTexture' in value)
            textures.add(value as T.Texture)
        material.dispose()
      }
    }
    if (o instanceof T.DirectionalLight) o.shadow.dispose()
  })
  for (const texture of textures) {
    texture.dispose()
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap)
      texture.image.close()
  }
}

function gantry(scene: T.Scene, asset: T.Group) {
  const frame = group(scene, -5.18, 0, 1.08)
  asset.position.y = 3.32
  asset.scale.setScalar(0.248)
  asset.traverse((o) => {
    if ('isMesh' in o) {
      const material = (o as T.Mesh).material as T.MeshStandardMaterial
      material.color.set(material.name === 'overhead_crane_trim' ? 0x58627b : 0xffae34)
      material.roughness = 0.55
    }
  })
  frame.add(asset)
  for (const side of [-1, 1]) {
    for (const z of [-0.22, 0.73]) {
      const foot = group(frame, 1.52 * side, 0, z)
      box(foot, trim, 0, 1.57, 0, 0.113, 3.14, 0.12, 0.016)
      box(foot, steel, 0, 0.28, 0, 0.19, 0.56, 0.19, 0.02)
      box(foot, 0xffb323, 0, 0.51, 0, 0.2, 0.088, 0.2, 0.01)
    }
  }
}

function plants(scene: T.Scene, asset: T.Group) {
  const original = scene.getObjectByName('front-planters')
  if (original) {
    original.removeFromParent()
    release(original)
  }
  for (const x of [-6.33, -1.817, 0.402, 6.31]) {
    const planter = group(scene, x, 0.028, 4.494, x * 1.74)
    const pot = asset.clone()
    pot.scale.setScalar(3.38)
    planter.add(pot)
    contact(planter, 0, 0, 0, 1.05, 1.02)
  }
}

function transport(scene: T.Scene, asset: T.Group) {
  asset.position.set(-3.63, 0.025, 0.52)
  asset.rotation.y = -0.54
  asset.scale.setScalar(1.13)
  scene.add(asset)
  contact(scene, -3.77, 0.03, 1.54, 1.05, 1)
}

// Load local files in parallel with procedural construction. Stage them off
// scene so a late decode can never attach to a replacement skin.
export function loadStudio() {
  const loader = new GLTFLoader()
  let phase: 'loading' | 'attached' | 'disposed' = 'loading'
  const stage = new T.Scene()
  const jobs = [
    [crane, gantry],
    [foliage, plants],
    [trolley, transport],
  ] as const
  const models = jobs.map(async ([url]) => {
    const { scene } = await loader.loadAsync(url)
    if (phase !== 'loading') {
      release(scene)
      return
    }
    stage.add(scene)
    return scene
  })
  const environment = new HDRLoader().loadAsync(studio).then((texture) => {
    if (phase !== 'loading') {
      texture.dispose()
      return
    }
    stage.environment = texture
    return texture
  })
  const pending = Promise.allSettled([...models, environment] as const)
  return {
    async attach(scene: T.Scene) {
      const loaded = await pending
      if (phase !== 'loading') return
      phase = 'attached'
      for (const [index, result] of loaded.entries()) {
        if (result.status === 'rejected') {
          console.warn('Bundled studio asset unavailable', result.reason)
          continue
        }
        const asset = result.value
        if (asset && 'isTexture' in asset) {
          asset.mapping = T.EquirectangularReflectionMapping
          scene.environment?.dispose()
          scene.environment = asset
          scene.environmentIntensity = 0.39
          stage.environment = null
        } else if (asset) {
          asset.traverse((o) => {
            if ('isMesh' in o) o.castShadow = o.receiveShadow = true
          })
          jobs[index][1](scene, asset)
        }
      }
      stage.clear()
    },
    dispose() {
      if (phase === 'disposed') return
      phase = 'disposed'
      release(stage)
      stage.environment?.dispose()
    },
  }
}

// Break up the smooth sprite density without sampling a second texture.
export function steam(material: T.SpriteMaterial, seed: number) {
  const drift = { value: seed }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.drift = drift
    shader.fragmentShader =
      '/*' +
      license +
      '*/\n' +
      noise +
      '\nuniform float drift;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
    #include <map_fragment>
    vec2 p = vMapUv * 3.0 + vec2(drift * 0.23, -drift);
    float eddy = snoise(p) + 0.45 * snoise(2.3*p);
    diffuseColor.a *= smoothstep(-0.9,0.62,eddy) * 1.42;
   `,
      )
  }
  return drift
}
