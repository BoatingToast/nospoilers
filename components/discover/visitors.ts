import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

type Route = {
  src: string
  from: [number, number]
  to: [number, number]
  speed: number
  offset: number
}

// Only web-redistributable scans belong here. Each GLB must be in metres, +Z
// forward, with its origin between the feet, and have in-place Walk and Idle clips.
const paths: Omit<Route, 'src'>[] = [
  { from: [-3.45, 1], to: [-3.45, -10], speed: 1.22, offset: 3 },
  { from: [3.55, -11], to: [3.55, 2], speed: 1.08, offset: 6 },
  { from: [-3, -8.8], to: [3, -8.8], speed: 1.14, offset: 1 },
]
const scans = process.env.NEXT_PUBLIC_MUSEUM_VISITORS?.split(',').map(name => name.trim()) ?? []
const routes: Route[] = paths.flatMap((path, index) => {
  const name = scans[index]
  if (!name || !/^[a-zA-Z0-9_-]+\.glb$/.test(name)) return []
  return [{ ...path, src: '/museum/' + name }]
})

export function loadVisitors(scene: THREE.Scene, redraw: () => void) {
  if (!routes.length) return null
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const mixers: THREE.AnimationMixer[] = []
  const people: ((time: number, camera: THREE.Camera) => void)[] = []
  let disposed = false
  for (const route of routes) {
    loader.load(route.src, ({ scene: person, animations }) => {
      const gait = THREE.AnimationClip.findByName(animations, 'Walk')
      const pause = THREE.AnimationClip.findByName(animations, 'Idle')
      if (disposed || !gait || !pause || !person.getObjectByProperty('isSkinnedMesh', true)) {
        person.traverse(child => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose()
            for (const material of [child.material].flat()) {
              for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose()
              material.dispose()
            }
          }
        })
        return
      }
      const mixer = new THREE.AnimationMixer(person)
      const walk = mixer.clipAction(gait).play()
      const idle = mixer.clipAction(pause).play()
      mixers.push(mixer)
      person.traverse(node => {
        if (node instanceof THREE.Mesh) node.castShadow = node.receiveShadow = true
      })
      const a = new THREE.Vector3(route.from[0], 0, route.from[1])
      const b = new THREE.Vector3(route.to[0], 0, route.to[1])
      const duration = a.distanceTo(b) / route.speed
      const direction = Math.atan2(b.x - a.x, b.z - a.z)
      const smooth = THREE.MathUtils.smoothstep
      scene.add(person)
      people.push((time, camera) => {
        const half = duration + 4
        const cycle = (time + route.offset) % (2 * half)
        const returning = cycle >= half
        const t = cycle % half
        const amount = smooth(Math.min(t, duration - t), 0, 0.38)
        const progress = Math.min(t / duration, 1)
        person.position.lerpVectors(a, b, returning ? 1 - progress : progress)
        person.rotation.y = direction + (returning ? Math.PI : 0) + Math.PI * smooth(t - duration, 1, 3.9)
        person.visible = person.position.distanceTo(camera.position) > 0.9
        walk.setEffectiveWeight(amount)
        idle.setEffectiveWeight(1 - amount)
        mixer.setTime(time + route.offset)
      })
      redraw()
    })
  }
  return {
    get ready() { return people.length > 0 },
    update(time: number, camera: THREE.Camera) {
      people.forEach(person => person(time, camera))
    },
    dispose() {
      disposed = true
      for (const mixer of mixers) {
        mixer.stopAllAction()
        mixer.uncacheRoot(mixer.getRoot())
      }
    },
  }
}
