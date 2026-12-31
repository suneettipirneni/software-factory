import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import foliage from './assets/potted_plant_04.glb?url'
import studio from './assets/studio.hdr?url'
import license from './assets/LICENSE-noise.txt?raw'
import noise from './assets/noise.glsl?raw'
import { contact, group } from './parts'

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

function plants(scene: T.Scene, asset: T.Group) {
  for (const [x, z] of [
    [-7.24, -3.38],
    [7.327, -1.55],
    [-2.72, 5.83],
    [0, -4.72],
  ]) {
    const planter = group(scene, x, 0.014, z, x * 1.74)
    const pot = asset.clone()
    pot.scale.setScalar(2.92)
    planter.add(pot)
    contact(planter, 0, 0, 0, 1.05, 1.02)
  }
}

// Load local files in parallel with procedural construction. Stage them off
// scene so a late decode can never attach to a replacement skin.
export function loadStudio() {
  const loader = new GLTFLoader()
  let phase: 'loading' | 'attached' | 'disposed' = 'loading'
  const stage = new T.Scene()
  const model = loader.loadAsync(foliage).then(({ scene }) => {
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
  const pending = Promise.allSettled([model, environment] as const)
  return {
    async attach(scene: T.Scene) {
      const loaded = await pending
      if (phase !== 'loading') return
      phase = 'attached'
      for (const result of loaded) {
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
          plants(scene, asset)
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
