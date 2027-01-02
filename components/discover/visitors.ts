import * as THREE from 'three'

/** Each visitor crosses between two exhibits, stopping to look at the artwork. */
const routes = [
  { from: [-2.9, -3], to: [-1.2, -10], speed: 0.86, offset: 1.1, coat: 0xa44b2f, skin: 0x9d6145, hair: 0x271612, scale: 0.98 },
  { from: [2.7, -11.9], to: [1.6, -4], speed: 0.95, offset: 5, coat: 0x355052, skin: 0xc78e66, hair: 0x39241c, scale: 1.04 },
  { from: [2.4, -13], to: [-2.75, -9.6], speed: 0.69, offset: 4, coat: 0xc5a477, skin: 0x804a31, hair: 0x191614, scale: 0.94 },
  { from: [-2.7, -12.8], to: [2.8, -10.6], speed: 0.76, offset: 9, coat: 0x34323a, skin: 0xe6b38e, hair: 0x664433, scale: 1.02 },
]

export type Visitor = ReturnType<typeof makeVisitor>

function makeVisitor(style: typeof routes[number], index: number) {
  const body = new THREE.Group()
  body.scale.setScalar(style.scale)
  const wool = new THREE.MeshStandardMaterial({ color: style.coat, roughness: 0.92 })
  const skin = new THREE.MeshStandardMaterial({ color: style.skin })
  const hair = new THREE.MeshStandardMaterial({ color: style.hair })
  const pants = new THREE.MeshStandardMaterial({ color: index % 2 ? 0x282627 : 0x252933 })
  const shoes = new THREE.MeshStandardMaterial({ color: 0x201813, roughness: 0.48 })

  const sphere = new THREE.SphereGeometry(0.5, 12, 10)

  // Local forward is +Z. Keep the same joint hierarchy for both renderers.
  function part(parent: THREE.Object3D, material: THREE.MeshStandardMaterial, x: number, y: number, z: number,
    w: number, h: number, d: number) {
    const mesh = new THREE.Mesh(sphere, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.castShadow = true
    parent.add(mesh)
  }
  function joint(parent: THREE.Object3D, x: number, y: number) {
    const group = new THREE.Group()
    group.position.set(x, y, 0)
    parent.add(group)
    return group
  }
  const torso = joint(body, 0, 0.92)
  part(torso, wool, 0, 0.24, 0, 0.45, 0.68, 0.31)
  part(torso, wool, 0, 0.02, 0, 0.41, 0.32, 0.31)
  part(torso, skin, 0, 0.57, 0, 0.13, 0.23, 0.14)
  const head = joint(torso, 0, 0.71)
  part(head, skin, 0, 0, 0.02, 0.205, 0.265, 0.218)
  part(head, skin, 0, -0.007, 0.126, 0.038, 0.055, 0.038)
  part(head, hair, 0, 0.066, -0.012, 0.232, 0.175, 0.25)
  part(head, hair, 0, 0.002, -0.066, 0.217, 0.202, 0.161)
  for (const side of [-1, 1]) {
    part(head, hair, side * 0.043, 0.009, 0.119, 0.022, 0.012, 0.014)
    part(head, skin, side * 0.102, -0.004, 0.02, 0.032, 0.053, 0.036)
  }
  if (index % 2 === 0) {
    part(head, hair, 0, 0.12, -0.09, 0.15, 0.14, 0.14)
    part(torso, wool, 0, -0.08, 0, 0.47, 0.41, 0.34)
  } else {
    part(torso, shoes, 0, 0.3, -0.17, 0.34, 0.47, 0.18)
  }
  const limbs = [-1, 1].map(side => {
    const hip = joint(torso, side * 0.104, 0)
    part(hip, pants, 0, -0.198, 0, 0.185, 0.55, 0.205)
    const knee = joint(hip, 0, -0.405)
    part(knee, pants, 0, -0.18, 0, 0.132, 0.49, 0.148)
    part(knee, shoes, 0, -0.399, 0.052, 0.146, 0.135, 0.28)
    const shoulder = joint(torso, side * 0.212, 0.456)
    part(shoulder, wool, 0, -0.117, 0, 0.146, 0.409, 0.158)
    const elbow = joint(shoulder, 0, -0.29)
    part(elbow, wool, 0, -0.102, 0, 0.126, 0.331, 0.13)
    part(elbow, skin, 0, -0.298, 0, 0.084, 0.146, 0.09)
    return { hip, knee, shoulder, elbow, side }
  })
  const start = new THREE.Vector3(style.from[0], 0, style.from[1])
  const end = new THREE.Vector3(style.to[0], 0, style.to[1])
  const duration = start.distanceTo(end) / style.speed
  const facing = Math.atan2(end.x - start.x, end.z - start.z)

  function update(time: number, camera: THREE.Camera) {
    const half = duration + 3.5
    const local = (time + style.offset) % (2 * half)
    const returning = local >= half
    const t = local % half
    const progress = Math.min(t / duration, 1)
    body.position.lerpVectors(start, end, returning ? 1 - progress : progress)
    // Ease through a pause at each end rather than reversing mid-stride.
    const stride = THREE.MathUtils.smoothstep(Math.min(t, duration - t), 0, 0.45)
    const pivot = THREE.MathUtils.smoothstep(t - duration, 0, 1.1)
    const depart = THREE.MathUtils.smoothstep(t - duration, 2.5, 3.5)
    const destination = returning ? start : end
    const direction = facing + (returning ? Math.PI : 0)
    const exhibit = destination.x < 0 ? -Math.PI / 2 : Math.PI / 2
    const angle = Math.atan2(Math.sin(exhibit - direction), Math.cos(exhibit - direction))
    body.rotation.y = direction + angle * pivot + (Math.sign(angle) * Math.PI - angle) * depart
    const phase = t * 5.5
    torso.position.y = 0.89 + stride * 0.027 * Math.abs(Math.cos(phase))
    torso.rotation.y = Math.sin(phase) * stride * 0.08
    head.rotation.y = 0.24 * Math.sin(time + index) * (1 - stride)
    for (const { hip, knee, shoulder, elbow, side } of limbs) {
      const swing = Math.sin(phase) * side * stride
      hip.rotation.x = swing * 0.43 - 0.09
      knee.rotation.x = 0.12 + Math.max(0, side * Math.cos(phase)) * stride * 0.62
      shoulder.rotation.x = -swing * 0.34
      elbow.rotation.x = -0.2 - 0.16 * Math.abs(swing)
    }
    body.visible = body.position.distanceTo(camera.position) > 1.05
  }
  return { body, update }
}

export function addVisitors(scene: THREE.Scene) {
  const visitors = routes.map(makeVisitor)
  for (const visitor of visitors) {
    scene.add(visitor.body)
    const shade = new THREE.Mesh(
      new THREE.CircleGeometry(0.44, 24),
      new THREE.MeshBasicMaterial({ color: 0x100b05, transparent: true, opacity: 0.32, depthWrite: false }),
    )
    shade.rotation.x = -Math.PI / 2
    shade.position.y = 0.01
    shade.scale.y = 0.56
    visitor.body.add(shade)
  }
  return visitors
}
