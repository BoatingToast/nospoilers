import * as THREE from 'three'
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js'
import type { GalleryRoom } from './collection'
import { tmdbImageUrl } from '@/lib/utils'

/** Render the same room in CSS perspective when the browser disables WebGL. */
export function createCssRoom(prints: THREE.Mesh<THREE.PlaneGeometry>[]) {
  const renderer = new CSS3DRenderer()
  const room = new THREE.Scene()
  const units = 120
  const wall = 'linear-gradient(#160f09d9,#6d533849 44%,#34251788 87%,#ffcf90 88%,#191009 89%),url(/museum/plaster-preview.webp) 0 0 / 240px'
  const slats = 'repeating-linear-gradient(90deg,#341b0988 0 9px,#120a05df 9px 13px),url(/museum/walnut-preview.webp) 0 0 / 210px'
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
  for (const end of [-15, 5]) {
    const angle = end === -15 ? 0 : Math.PI
    for (const side of [-1, 1]) {
      panel(3.44, 5, side * 2.88, 2.5, end, wall, angle)
      panel(0.055, 3.25, side * 1.13, 1.625, end + Math.cos(angle) * 0.08, '#ffe2ac', angle)
    }
    panel(2.36, 1.75, 0, 4.125, end, slats, angle)
    panel(2.3, 3.25, 0, 1.625, end - Math.cos(angle) * 0.67, '#23180d', angle)
  }
  panel(9.2, 20, 0, 5, -5, slats).rotation.x = Math.PI / 2
  panel(9.2, 20, 0, 0, -5,
    'radial-gradient(#b49a7944,#0e0905c2), url(/museum/stone-preview.webp) 0 0 / 276px').rotation.x = -Math.PI / 2
  for (let z = -14; z < 5; z += 3) {
    panel(4.6, 0.055, 0, 4.83, z, '#fff1c4').rotation.x = Math.PI / 2
  }
  const title = panel(6, 0.73, 0, 3.44, -14.72, 'transparent').element
  Object.assign(title.style, { textAlign: 'center', font: '37px Georgia', color: '#fff1d1' })
  const frames = prints.map(print => {
    const { width, height } = print.geometry.parameters
    const p = print.getWorldPosition(new THREE.Vector3())
    const frame = panel(width, height, p.x, p.y, p.z, '#161513', print.parent!.rotation.y)
    frame.element.dataset.exhibit = String(prints.indexOf(print))
    frame.element.style.boxShadow = '0 0 0 5px #caa16b,0 0 0 12px #171411,0 15px 36px #000a,0 -85px 90px #ffde9255'
    return frame
  })

  function draw(camera: THREE.PerspectiveCamera) {
    renderer.render(room, camera)
  }

  function hang(films: GalleryRoom['films'], sign: string) {
    title.textContent = sign
    const palette = ['#d79d60', '#739fba', '#bf754a', '#b79465', '#539487']
    renderer.domElement.style.backgroundColor = palette[films[0].id % palette.length]
    frames.forEach((frame, i) => {
      const movie = films[i]
      frame.visible = Boolean(movie)
      const el = frame.element
      const key = movie ? [movie.id, movie.posterPath, movie.backdrop, movie.title].join('|') : ''
      if (el.dataset.film === key) return
      el.dataset.film = key
      el.replaceChildren()
      el.style.paddingTop = ''
      if (!movie) return
      const image = new Image()
      image.alt = movie.title
      image.style.cssText = 'display:block;width:100%;height:100%;object-fit:cover'
      const poster = tmdbImageUrl(movie.posterPath, 'w500')
      image.src = i === prints.length - 1 && movie.backdrop ? tmdbImageUrl(movie.backdrop, 'w1280') : poster
      image.onerror = () => {
        if (image.parentElement !== el) return
        if (image.getAttribute('src') !== poster && movie.posterPath) image.src = poster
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
