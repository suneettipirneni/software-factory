# Factory floor assets

The renderer serves these assets locally. The factory crew, workstations and
scene layout are original geometry. The following props and lighting come from
[Poly Haven under CC0](https://polyhaven.com/license).

| File                | Source                                                     | Artist           |
| ------------------- | ---------------------------------------------------------- | ---------------- |
| overhead_crane.glb  | [Overhead Crane](https://polyhaven.com/a/overhead_crane)   | Timothy3D        |
| hand_truck.glb      | [Hand Truck](https://polyhaven.com/a/hand_truck)           | Mutanzom3D       |
| potted_plant_04.glb | [Potted Plant 04](https://polyhaven.com/a/potted_plant_04) | James Ray Cock   |
| studio.hdr          | [Studio Small 08](https://polyhaven.com/a/studio_small_08) | Sergej Majboroda |

The 1K glTF downloads were simplified with gltfpack (`-si 0.32 -sp -kn`)
and packed with embedded 384px JPEG maps. The 1K studio panorama was
downsampled in linear light to 256 × 128 and encoded as Radiance RGBE.

The steam shader uses [2D simplex noise](https://github.com/stegu/webgl-noise/blob/master/src/noise2D.glsl)
by Ian McEwan and Ashima Arts, maintained by Stefan Gustavson. The
[MIT notice](LICENSE-noise.txt) is included in the shader source at runtime.
