import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const root = '/museum/'
const surfaces = {
  Stone: { asset: 'slab', meters: 2.3, tint: 0xddd7cb, roughness: 0.86, relief: 0.37 },
  Walnut: { asset: 'wood', meters: 1, tint: 0xbd8867, roughness: 0.78, relief: 0.43 },
  Plaster: { asset: 'wall', meters: 2.1, tint: 0x998a79, roughness: 0.92, relief: 0.08 },
  Bronze: { asset: 'bronze', meters: 1, tint: 0xce9357, roughness: 0.72, relief: 0.34 },
}
type Surface = keyof typeof surfaces

/** The GLB uses meter-scaled primary UVs, with a separate Cycles lighting atlas on UV1. */
export function loadArchitecture(scene: THREE.Scene, renderer: THREE.WebGLRenderer, redraw: () => void) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const basis = new KTX2Loader().setTranscoderPath(root).setWorkerLimit(2).detectSupport(renderer)
  const textures = new Set<THREE.Texture>()
  const group = new THREE.Group()
  scene.add(group)
  let closed = false
  const compact = window.innerWidth < 720 || navigator.hardwareConcurrency < 5
  const baked = new THREE.TextureLoader().load(root + 'bounce.webp', redraw)
  baked.channel = 1
  baked.flipY = false
  textures.add(baked)

  const finishes = new Map<Surface, THREE.MeshStandardMaterial>()
  function finish(name: Surface) {
    const found = finishes.get(name)
    if (found) return found
    const { asset, meters, tint, roughness, relief } = surfaces[name]
    const material = new THREE.MeshStandardMaterial({
      color: tint, roughness, lightMap: baked, lightMapIntensity: 1.55,
      metalness: name === 'Bronze' ? 0.87 : 0,
      normalScale: new THREE.Vector2(relief, relief),
    })
    finishes.set(name, material)
    for (const map of ['Diffuse','nor_gl','arm'] as const) {
      basis.load(root + asset + '-' + map + '.ktx2', texture => {
        if (closed) return texture.dispose()
        textures.add(texture)
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping
        texture.repeat.setScalar(1 / meters)
        texture.anisotropy = Math.min(6, renderer.capabilities.getMaxAnisotropy())
        if (map === 'Diffuse') {
          texture.colorSpace = THREE.SRGBColorSpace
          // The scanned plaster has strong mottling. Keep its surface variation
          // while reducing the albedo contrast for an indoor gallery finish.
          if (name === 'Plaster') {
            material.onBeforeCompile = shader => {
              shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
                vec4 paint = texture2D(map, vMapUv);
                diffuseColor.rgb *= mix(vec3(0.47), paint.rgb, 0.22);
              `)
            }
          }
          material.map = texture
        } else if (map === 'nor_gl') {
          material.normalMap = texture
        } else {
          material.roughnessMap = material.aoMap = texture
        }
        material.needsUpdate = true
        redraw()
      }, undefined, () => console.warn('Material map unavailable', asset, map))
    }
    return material
  }

  // An HDR photograph supplies view-dependent, roughness-filtered reflections.
  const pmrem = new THREE.PMREMGenerator(renderer)
  let environment: THREE.WebGLRenderTarget | undefined
  new HDRLoader().load(root + 'cinema-lobby.hdr', hdr => {
    if (!closed) {
      environment = pmrem.fromEquirectangular(hdr)
      scene.environment = environment.texture
      scene.environmentIntensity = 0.32
      redraw()
    }
    hdr.dispose()
  }, undefined, () => console.warn('Museum environment unavailable'))

  function release(object: THREE.Object3D) {
    const maps = new Set<THREE.Texture>()
    object.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return
      node.geometry.dispose()
      for (const material of [node.material].flat()) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) maps.add(value)
        }
        material.dispose()
      }
    })
    for (const map of maps) map.dispose()
  }

  loader.load(root + 'wing.glb', ({ scene: wing }) => {
    if (closed) return release(wing)
    wing.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return
      const name: string = node.material.name
      node.receiveShadow = true
      if (Object.hasOwn(surfaces, name)) {
        node.material.dispose()
        node.material = finish(name as Surface)
      }
    })
    group.add(wing)
    // Provide an architectural backdrop behind each threshold, hiding the
    // edge of the streamed room until the viewer crosses it.
    for (const end of [-15, 5]) {
      const face = end < 0 ? 1 : -1
      for (const side of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 3.3), finish('Walnut'))
        jamb.rotation.y = -side * Math.PI / 2
        jamb.position.set(side * 1.1, 1.65, end - face * 0.7)
        group.add(jamb)
      }
      const door = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.4), finish('Bronze'))
      door.position.set(0, 1.7, end - face * 1.35)
      door.rotation.y = end < 0 ? 0 : Math.PI
      group.add(door)
    }
    redraw()
  }, undefined, error => console.error('Could not load museum architecture', error))

  // Stream the smaller mesh first. Distant seats keep their low-resolution upholstery.
  async function furniture() {
    const arrangement = new THREE.LOD()
    arrangement.position.set(0, 0, -5.5)
    group.add(arrangement)
    for (const detail of compact ? ['small'] : ['small', 'full']) {
      const model = await loader.loadAsync(root + (detail === 'small' ? 'lounge-small' : 'lounge') + '.glb')
      if (closed) return release(model.scene)
      const pair = new THREE.Group()
      const bounds = new THREE.Box3().setFromObject(model.scene)
      const center = bounds.getCenter(new THREE.Vector3())
      const size = bounds.getSize(new THREE.Vector3())
      const scale = 0.93 / Math.max(size.x, size.z)
      model.scene.scale.multiplyScalar(scale)
      model.scene.position.set(-center.x, -bounds.min.y, -center.z).multiplyScalar(scale)
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group()
        pivot.position.set(side * 2, 0, 0)
        pivot.rotation.y = -side * 0.65
        pivot.add(model.scene.clone())
        pair.add(pivot)
      }
      pair.traverse(child => {
        if (child instanceof THREE.Mesh) child.castShadow = child.receiveShadow = true
      })
      arrangement.addLevel(pair, detail === 'small' ? 6.5 : 0)
      redraw()
    }
  }
  void furniture().catch(() => console.warn('Museum seating unavailable'))

  return () => {
    closed = true
    group.removeFromParent()
    release(group)
    textures.forEach(texture => texture.dispose())
    scene.environment = null
    environment?.dispose()
    pmrem.dispose()
    basis.dispose()
  }
}
