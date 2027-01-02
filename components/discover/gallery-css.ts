import * as THREE from 'three'
import { CSS3DObject, CSS3DRenderer, CSS3DSprite } from 'three/addons/renderers/CSS3DRenderer.js'
import type { Visitor } from './visitors'
import type { GalleryRoom } from './collection'
import { tmdbImageUrl } from '@/lib/utils'

/** Render the same room in CSS perspective when the browser disables WebGL. */
export function createCssRoom(prints: THREE.Mesh<THREE.PlaneGeometry>[], visitors: Visitor[]) {
  const renderer = new CSS3DRenderer()
  const room = new THREE.Scene()
  const units = 120
  const wall = 'linear-gradient(#20160f,#9a8974 45%,#5e5348 88%,#ffdda1 89%,#211912 90%)'
  const slats = 'repeating-linear-gradient(90deg,#3a2318 0 9px,#140e0a 9px 13px)'
  function panel(w: number, h: number, x: number, y: number, z: number, background: string, angle = 0) {
    const el = document.createElement('div')
    Object.assign(el.style, {
      width: w * units + 'px', height: h * units + 'px', background, backfaceVisibility: 'hidden',
      pointerEvents: 'none',
    })
    const plane = new CSS3DObject(el)
    plane.position.set(x, y, z)
    plane.scale.setScalar(1 / units)
    plane.rotation.y = angle
    room.add(plane)
    return plane
  }
  for (const side of [-1, 1]) {
    panel(20, 5, side * 4.6, 2.5, -5, wall, -side * Math.PI / 2)
    for (let i = 0; i < 6; i++) {
      panel(0.5, 5, side * 4.53, 2.5, -14.6 + i * 3.45, slats, -side * Math.PI / 2)
    }
    panel(0.045, 20, side * 2.3, 4.84, -5, '#ffe2ac').rotation.x = Math.PI / 2
  }
  panel(9.2, 5, 0, 2.5, -15, wall)
  panel(9.2, 5, 0, 2.5, 5, slats, Math.PI)
  panel(9.2, 20, 0, 5, -5, slats).rotation.x = Math.PI / 2
  const tiles = 'repeating-linear-gradient(0deg,#120e0b66 0 1px,transparent 1px 180px)'
  panel(9.2, 20, 0, 0, -5,
    tiles + ', ' + tiles.replace('0deg', '90deg') + ', radial-gradient(#a18c76,#342d28)').rotation.x = -Math.PI / 2
  for (let z = -14; z < 5; z += 3) {
    panel(4.6, 0.055, 0, 4.83, z, '#fff1c4').rotation.x = Math.PI / 2
  }
  const title = panel(6, 0.73, 0, 4.1, -14.9, 'transparent').element
  Object.assign(title.style, { textAlign: 'center', font: '52px Georgia', color: '#fff1d1' })
  const frames = prints.map(print => {
    const { width, height } = print.geometry.parameters
    const p = print.getWorldPosition(new THREE.Vector3())
    const frame = panel(width, height, p.x, p.y, p.z, '#161513', print.parent!.rotation.y)
    frame.element.dataset.exhibit = String(prints.indexOf(print))
    frame.element.style.boxShadow = '0 0 0 5px #caa16b,0 0 0 12px #171411,0 15px 36px #000a,0 -85px 90px #ffde9255'
    return frame
  })

  // Draw the animated joints onto a camera-facing surface for each visitor.
  // Keeping these in the room lets the browser handle perspective and depth.
  const figures = visitors.map(({ body }) => {
    const sheet = document.createElement('canvas')
    sheet.width = 192
    sheet.height = 320
    const ctx = sheet.getContext('2d')!
    const sprite = new CSS3DSprite(sheet)
    sprite.scale.setScalar(1 / 150)
    sprite.element.style.pointerEvents = 'none'
    room.add(sprite)
    const pieces: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>[] = []
    body.traverse(child => {
      if (child instanceof THREE.Mesh && child.geometry instanceof THREE.SphereGeometry) pieces.push(child)
    })
    return { body, sprite, pieces, ctx }
  })
  const matrix = new THREE.Matrix4()
  const translation = new THREE.Matrix4()
  const inverse = new THREE.Quaternion()
  const local = new THREE.Matrix4()
  const center = new THREE.Vector3()
  const axis = new THREE.Vector3()

  function draw(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld()
    for (const { body, sprite, pieces, ctx } of figures) {
      sprite.visible = body.visible
      if (!sprite.visible) continue
      sprite.position.copy(body.position)
      sprite.position.y = 0.94
      matrix.makeRotationFromQuaternion(inverse.copy(camera.quaternion).invert())
      matrix.multiply(translation.makeTranslation(-sprite.position.x, -sprite.position.y, -sprite.position.z))
      const depth = (mesh: THREE.Mesh) => center.setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(matrix).z
      pieces.sort((a, b) => depth(a) - depth(b))
      ctx.clearRect(0, 0, 192, 320)
      for (const mesh of pieces) {
        local.multiplyMatrices(matrix, mesh.matrixWorld)
        center.setFromMatrixPosition(local)
        axis.setFromMatrixColumn(local, 1)
        const w = mesh.scale.x * body.scale.x * 75
        const h = Math.max(w, Math.hypot(axis.x, axis.y) * 75)
        ctx.beginPath()
        ctx.ellipse(96 + center.x * 150, 160 - center.y * 150, w, h, Math.atan2(axis.x, axis.y), 0, Math.PI * 2)
        ctx.fillStyle = mesh.material.color.getStyle()
        ctx.fill()
      }
    }
    renderer.render(room, camera)
  }
  function hang(exhibition: GalleryRoom) {
    title.textContent = exhibition.title
    frames.forEach((frame, i) => {
      const movie = exhibition.films[i]
      frame.visible = Boolean(movie)
      const el = frame.element
      el.replaceChildren()
      if (!movie) return
      const image = new Image()
      image.alt = movie.title
      image.style.cssText = 'display:block;width:100%;height:100%;object-fit:cover'
      const poster = tmdbImageUrl(movie.posterPath, 'w500')
      image.src = i === 0 && movie.backdrop ? tmdbImageUrl(movie.backdrop, 'w1280') : poster
      image.onerror = () => {
        if (image.src !== poster && movie.posterPath) image.src = poster
        else {
          el.textContent = movie.title
          Object.assign(el.style, { textAlign: 'center', font: '600 22px Georgia', paddingTop: '24px' })
        }
      }
      el.append(image)
    })
  }
  return { renderer, hang, draw }
}
