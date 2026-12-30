import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'

const asset = (file: string) =>
  readFileSync(new URL('../src/floor/assets/' + file, import.meta.url))

test('factory props ship with their geometry and maps inside the local GLB', () => {
  for (const name of ['overhead_crane', 'hand_truck', 'potted_plant_04']) {
    const bytes = asset(name + '.glb')
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
    assert.equal(bytes.readUInt32LE(4), 2)
    assert.equal(bytes.readUInt32LE(8), bytes.length)
    const document = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
    assert.ok(document.meshes.length && document.images.length)
    for (const buffer of document.buffers) assert.equal(buffer.uri, undefined)
    for (const image of document.images) {
      assert.equal(image.uri, undefined)
      assert.ok(document.bufferViews[image.bufferView])
    }
  }
})

test('studio lighting decodes with the renderer HDR loader', () => {
  const { width, height, data } = new HDRLoader().parse(Uint8Array.from(asset('studio.hdr')).buffer)
  assert.equal(width, 256)
  assert.equal(height, 128)
  assert.equal(data?.length, width * height * 4)
})
