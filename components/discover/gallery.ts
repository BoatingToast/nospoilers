import * as THREE from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { tmdbImageUrl } from '@/lib/utils'
import type { GalleryRoom } from './collection'

import { createCssRoom } from './gallery-css'
import { addVisitors } from './visitors'

export interface GalleryControls {
  changeRoom: (index: number) => void
  press: (key: string, down: boolean) => void
  step: (key: string) => void
  toggleAudio: () => boolean
  dispose: () => void
}

const clamp = THREE.MathUtils.clamp
const damp = THREE.MathUtils.damp

/** A seamless aggregate grain used for roughness and small variations in the stone. */
function concrete() {
  const surface = document.createElement('canvas')
  surface.width = surface.height = 1024
  const ctx = surface.getContext('2d')!
  const pixels = ctx.createImageData(surface.width, surface.height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = 160 + Math.random() * 64 - (Math.random() < 0.02 ? 70 : 0)
    pixels.data.set([grain, grain, grain, 255], i)
  }
  ctx.putImageData(pixels, 0, 0)
  for (let i = 0; i < 320; i++) {
    const radius = Math.random() * 110
    const x = Math.random() * 1024
    const y = Math.random() * 1024
    const patch = ctx.createRadialGradient(x, y, 0, x, y, radius)
    patch.addColorStop(0, '#20190429')
    patch.addColorStop(1, '#20190400')
    ctx.fillStyle = patch
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  const map = new THREE.CanvasTexture(surface)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.anisotropy = 4
  return map
}

function lettering(title: string, width: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 192
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffe6bd'
  ctx.textAlign = 'center'
  ctx.font = '500 90px Georgia, serif'
  ctx.fillText(title, 768, 125, 1460)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 8),
    new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }))
  return sign
}

export function createGallery(
  host: HTMLElement, rooms: GalleryRoom[], select: (index: number) => void, fallback: () => void, software = false,
): GalleryControls {
  // Get the context explicitly. Some browsers block WebGL or reject the
  // high-performance GPU even when they support perspective transforms.
  const drawingSurface = document.createElement('canvas')
  const context = software ? null : drawingSurface.getContext('webgl2', { antialias: true })
  const renderer = context ? new THREE.WebGLRenderer({ canvas: drawingSurface, context }) : null
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
  }
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x191410)
  scene.fog = new THREE.FogExp2(0x33261b, 0.022)
  const camera = new THREE.PerspectiveCamera(66, 1, 0.06, 75)
  camera.rotation.order = 'YXZ'
  const eye = 1.65
  camera.position.set(0, eye, 3)
  const stone = concrete()
  const limestone = new THREE.MeshStandardMaterial({
    color: 0x92877a, map: stone, bumpMap: stone, bumpScale: 0.035, roughnessMap: stone,
  })
  const walnut = new THREE.MeshStandardMaterial({ color: 0x492b1b, roughness: 0.55 })
  const bronze = new THREE.MeshStandardMaterial({ color: 0xc5965e, metalness: 0.68, roughness: 0.29 })
  const charcoal = new THREE.MeshStandardMaterial({ color: 0x201f1e, roughness: 0.8 })
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.6, 1.4) })
  const cube = new THREE.BoxGeometry()
  function box(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new THREE.Mesh(cube, mat)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  const front = -15
  const width = 4.6
  const ceiling = 5
  scene.add(new THREE.HemisphereLight(0xffecd5, 0xc3aea0, 0.92))
  box(scene, charcoal, 0, ceiling, -5, 9.6, 0.2, 22)
  box(scene, charcoal, 0, 2.5, 5, 9.6, 5, 0.2)
  box(scene, limestone, 0, 2.5, front - 0.1, 9.6, 5, 0.2)

  // A recessed skylight, brass reveals, walnut fins and grazing light along both walls.
  for (let z = -14; z <= 4; z += 3) {
    box(scene, walnut, 0, 4.85, z, 9.2, 0.19, 0.14)
    box(scene, strip, 0, 4.75, z, 4.6, 0.018, 0.035)
  }
  for (const side of [-1, 1]) {
    const x = side * width
    box(scene, limestone, x + side * 0.1, 2.5, -5, 0.2, 5, 20)
    box(scene, bronze, x - side * 0.06, 0.12, -5, 0.12, 0.22, 20)
    box(scene, strip, x - side * 0.09, 0.24, -5, 0.04, 0.018, 20)
    box(scene, strip, side * 2.29, 4.73, -5, 0.045, 0.03, 19.8)
    for (let i = 0; i < 12; i++) {
      box(scene, walnut, side * (2.45 + i * 0.18), 4.8, -5, 0.085, 0.19, 20)
    }
    for (let z = -14.6; z <= 4; z += 3.45) {
      for (let i = -2; i <= 2; i++) box(scene, walnut, side * 4.51, 2.5, z + i * 0.115, 0.2, 5, 0.072)
    }
    for (let i = 0; i < 10; i++) box(scene, walnut, side * (3.5 + i * 0.11), 2.5, front + 0.04, 0.06, 5, 0.17)
    box(scene, strip, side * 3.43, 2.5, front + 0.04, 0.025, 5, 0.04)
  }

  // Project the live reflected room through a slightly rough stone surface.
  const floor = new Reflector(new THREE.PlaneGeometry(9.6, 21), {
    color: 0x555555, textureWidth: 768, textureHeight: 512, clipBias: 0.002,
  })
  floor.rotation.x = -Math.PI / 2
  floor.position.z = -5
  const surface = floor.material as THREE.ShaderMaterial
  surface.uniforms.stone = { value: stone }
  surface.fragmentShader = surface.fragmentShader.replace('void main()', 'uniform sampler2D stone;\nvoid main()')
    .replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );', `
      vec2 slab = vUv.xy / vUv.w;
      float grain = texture2D(stone, slab * 4.).r;
      vec2 offset = vec2(.0008, .0025) * (grain + .4);
      vec3 reflection = base.rgb * .4;
      reflection += texture2D(tDiffuse, slab + offset).rgb * .3;
      reflection += texture2D(tDiffuse, slab - offset).rgb * .3;
      gl_FragColor = vec4(vec3(.058,.05,.043) * grain + reflection * (.12 + .13 * grain), 1.);
    `)
  scene.add(floor)
  for (const x of [-3, -1.5, 0, 1.5, 3]) box(scene, charcoal, x, 0.002, -5, 0.007, 0.003, 20)
  for (let z = -14; z < 5; z += 1.5) box(scene, charcoal, 0, 0.002, z, 9.2, 0.003, 0.007)

  const loader = new THREE.TextureLoader()
  const prints: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>[] = []
  const lights: THREE.PointLight[] = []
  let active = 0
  let dirty = true
  let closed = false
  let label: ReturnType<typeof lettering>
  const back = new THREE.Vector3(0, 4.12, front + 0.12)
  function frame(x: number, z: number, angle: number, w: number, h: number) {
    const group = new THREE.Group()
    group.position.set(x, 1.94, z)
    group.rotation.y = angle
    scene.add(group)
    box(group, charcoal, 0, 0, 0, w + 0.17, h + 0.17, 0.16).castShadow = true
    box(group, bronze, 0, 0, 0.088, w + 0.075, h + 0.075, 0.035)
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w,h), new THREE.MeshStandardMaterial({
      color: 0x161413, roughness: 0.22, metalness: 0.04, emissive: 0xffffff, emissiveIntensity: 0.58,
    }))
    art.position.z = 0.11
    group.add(art)
    prints.push(art)
    const reflected = new THREE.PointLight(0xffbb80, 2, 5)
    reflected.position.set(0, -1.25, 0.85)
    group.add(reflected)
    lights.push(reflected)
    const spot = new THREE.SpotLight(0xffe0b8, 34, 7, 0.51, 0.85)
    spot.position.set(0, 2.74, 1.68)
    spot.target = art
    group.add(spot)
    box(group, charcoal, 0, 2.79, 1.68, 0.19, 0.23, 0.2)
    box(group, strip, 0, 2.66, 1.68, 0.14, 0.02, 0.15)
  }
  frame(0, front + 0.1, 0, 5.7, 2.9)
  for (let i = 0; i < 4; i++) {
    const z = -2.5 - i * 3.45
    frame(-4.48, z, Math.PI / 2, 1.88, 2.82)
    frame(4.48, z, -Math.PI / 2, 1.88, 2.82)
    const lamp = new THREE.PointLight(0xffdcac, 12, 8)
    lamp.position.set(0, 4.2, z)
    scene.add(lamp)
  }
  const key = new THREE.SpotLight(0xffeaca, 90, 15, 0.94, 0.62)
  key.position.set(0, 4.65, -10)
  key.target = prints[0]
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.bias = -0.0005
  scene.add(key)

  // Stream textures into fixed frames, releasing art as soon as a room is replaced.
  const visitors = addVisitors(scene)
  const css = renderer ? null : createCssRoom(prints, visitors)
  const canvas = renderer?.domElement ?? css!.renderer.domElement
  canvas.dataset.renderer = renderer ? 'webgl' : 'css'
  canvas.setAttribute('aria-hidden', 'true')

  let generation = 0
  function hang(index: number) {
    const room = rooms[index]
    const ticket = ++generation
    prints.forEach((print, i) => {
      print.parent!.visible = Boolean(room.films[i])
    })
    dirty = true
    if (css) {
      css.hang(room)
      return
    }
    if (label) {
      scene.remove(label)
      label.material.map?.dispose()
      label.material.dispose()
      label.geometry.dispose()
    }
    label = lettering(room.title, 6)
    label.position.copy(back)
    scene.add(label)
    prints.forEach((print, i) => {
      const item = room.films[i]
      const mat = print.material
      mat.map?.dispose()
      mat.map = mat.emissiveMap = null
      mat.color.set(0x181410)
      mat.emissive.set(0x000000)
      mat.needsUpdate = true
      lights[i].color.set(0xffba84)
      if (!item) return
      const poster = tmdbImageUrl(item.posterPath, 'w500')
      const image = i === 0 && item.backdrop ? tmdbImageUrl(item.backdrop, 'w1280') : poster
      function show(texture: THREE.Texture) {
        if (closed || ticket !== generation) return texture.dispose()
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 4
        mat.map = mat.emissiveMap = texture
        mat.color.set(0x777777)
        mat.emissive.set(0xffffff)
        mat.needsUpdate = true
        dirty = true
        if (!(texture.image instanceof HTMLImageElement)) return
        const swatch = document.createElement('canvas').getContext('2d')
        if (swatch) {
          swatch.drawImage(texture.image, 0, 0, 1, 1)
          const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data
          lights[i].color.setRGB(r / 255, g / 255, b / 255)
        }
      }
      // Artwork failures are local to one frame. Even a completely offline
      // exhibition still has titles, walls, visitors and working controls.
      function titleCard() {
        if (closed || ticket !== generation) return
        const card = document.createElement('canvas')
        card.width = i ? 400 : 800
        card.height = i ? 600 : 400
        const ctx = card.getContext('2d')!
        ctx.fillStyle = '#24201c'
        ctx.fillRect(0, 0, card.width, card.height)
        ctx.textAlign = 'center'
        ctx.font = '38px Georgia'
        ctx.fillStyle = '#ffe0ad'
        ctx.fillText(item.title, card.width / 2, card.height / 2, card.width - 36)
        show(new THREE.CanvasTexture(card))
      }
      loader.load(image, show, undefined, () => {
        if (closed || ticket !== generation) return
        if (image !== poster && item.posterPath) loader.load(poster, show, undefined, titleCard)
        else titleCard()
      })
    })
    if (renderer) renderer.shadowMap.needsUpdate = true
    dirty = true
  }
  hang(0)

  const held = new Set<string>()
  const aliases: Record<string, string> = {
    KeyW: 'ArrowUp', KeyS: 'ArrowDown', KeyA: 'ArrowLeft', KeyD: 'ArrowRight',
  }
  let yaw = 0
  let tilt = 0
  let velocity = 0
  let turn = 0
  let audio: AudioContext | undefined
  let listener: THREE.AudioListener | undefined
  const sources: THREE.PositionalAudio[] = []
  function toggleAudio() {
    // Only create a sound context in response to an explicit gesture.
    if (!listener) {
      listener = new THREE.AudioListener()
      camera.add(listener)
      audio = listener.context
      const buffer = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate)
      const samples = buffer.getChannelData(0)
      let last = 0
      for (let i = 0; i < samples.length; i++) {
        last = (last + (Math.random() - 0.5) * 0.05) * 0.99
        samples[i] = last * Math.min(1, i / 500, (samples.length - i) / 500)
      }
      for (const index of [0, 1, 6]) {
        const source = new THREE.PositionalAudio(listener)
        source.setBuffer(buffer)
        source.setLoop(true)
        source.setVolume(0.24)
        source.setRefDistance(2)
        source.offset = index * 0.4
        const filter = audio.createBiquadFilter()
        filter.frequency.value = 430 + index * 55
        source.setFilter(filter)
        lights[index].add(source)
        sources.push(source)
      }
      dirty = true
    }
    const enable = !sources[0].isPlaying
    if (enable) void audio?.resume()
    for (const source of sources) {
      if (enable) source.play()
      else source.stop()
    }
    return enable
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const position = camera.position
  function walk(distance: number) {
    position.x = clamp(position.x - Math.sin(yaw) * distance, -3.45, 3.45)
    position.z = clamp(position.z - Math.cos(yaw) * distance, front + 2.4, 3.9)
    dirty = true
  }
  function step(key: string) {
    if (key === 'ArrowLeft') yaw += Math.PI / 8
    if (key === 'ArrowRight') yaw -= Math.PI / 8
    if (key === 'ArrowUp') walk(0.8)
    if (key === 'ArrowDown') walk(-0.8)
    dirty = true
  }
  function press(key: string, down: boolean) {
    if (!down) {
      held.delete(key)
      return
    }
    // Always respond on press. Focus changes, cancelled captures and slow
    // frames must never swallow the first step of a click or key stroke.
    if (reduced.matches || !held.has(key)) step(key)
    if (!reduced.matches) held.add(key)
  }
  function rest() {
    held.clear()
    velocity = turn = 0
  }
  function down(event: KeyboardEvent) {
    const key = aliases[event.code] ?? event.key
    if (!key.startsWith('Arrow') || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    // The room picker retains focus after native menus close. Keep the
    // arrows available to native form controls until the user enters the hall.
    if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true], [role=textbox]')) return
    if (event.target !== document.body && !host.parentElement?.contains(event.target as Node)) return
    if (host.getBoundingClientRect().bottom < window.innerHeight / 2 || document.querySelector('dialog[open],[aria-modal="true"]')) return
    event.preventDefault()
    if (!event.repeat || reduced.matches) press(key, true)
  }
  function up(event: KeyboardEvent) { press(aliases[event.code] ?? event.key, false) }

  const ray = new THREE.Raycaster()
  const point = new THREE.Vector2()
  function hit() {
    ray.setFromCamera(point, camera)
    const found = ray.intersectObjects(prints.filter(print => print.parent!.visible), false)[0]
    return found ? prints.indexOf(found.object as typeof prints[number]) : -1
  }
  let pointer: { x: number; y: number; id: number; moved: number } | null = null
  function grab(event: PointerEvent) {
    host.focus({ preventScroll: true })
    canvas.setPointerCapture(event.pointerId)
    pointer = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: 0 }
  }
  function look(event: PointerEvent) {
    if (!pointer || event.pointerId !== pointer.id) return
    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y
    pointer.moved += Math.hypot(dx, dy)
    pointer.x = event.clientX
    pointer.y = event.clientY
    yaw -= dx * 0.0045
    tilt = clamp(tilt - dy * 0.003, -0.54, 0.57)
    dirty = true
  }
  function release(event: PointerEvent) {
    if (!pointer || event.pointerId !== pointer.id) return
    const tap = pointer.moved < 6 && event.type === 'pointerup'
    pointer = null
    if (!tap) return
    const rect = canvas.getBoundingClientRect()
    point.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2)
    const index = hit()
    if (index < 0) return
    active = index
    select(index)
    const target = prints[index].getWorldPosition(new THREE.Vector3()).sub(position)
    const angle = Math.atan2(-target.x, -target.z) - yaw
    yaw += Math.atan2(Math.sin(angle), Math.cos(angle))
    tilt = Math.atan2(target.y, Math.hypot(target.x, target.z))
    dirty = true
  }
  const resize = new ResizeObserver(() => {
    const w = host.clientWidth
    const h = host.clientHeight
    if (!w || !h) return
    if (renderer) renderer.setSize(w, h, false)
    else css!.renderer.setSize(w, h)
    camera.aspect = w / h
    camera.fov = clamp(90 / camera.aspect, 60, 86)
    camera.updateProjectionMatrix()
    dirty = true
  })
  resize.observe(host)
  let visible = false
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (!visible) rest()
    if (listener) listener.setMasterVolume(visible ? 1 : 0)
  })
  observer.observe(host)
  const abort = new AbortController()
  const events = { signal: abort.signal }
  window.addEventListener('keydown', down, events)
  window.addEventListener('keyup', up, events)
  window.addEventListener('blur', rest, events)
  host.parentElement?.addEventListener('focusout', event => {
    if (!host.parentElement?.contains(event.relatedTarget as Node | null)) rest()
  }, events)
  canvas.addEventListener('pointerdown', grab, events)
  canvas.addEventListener('pointermove', look, events)
  canvas.addEventListener('pointerup', release, events)
  canvas.addEventListener('pointercancel', release, events)
  canvas.addEventListener('webglcontextlost', fallback, events)
  let elapsed = 0
  let lastAnimation = 0
  const paused = () => reduced.matches || document.documentElement.hasAttribute('data-motion-paused')
  let previous = performance.now()
  let frameId = 0
  function draw(now: number) {
    frameId = requestAnimationFrame(draw)
    const dt = Math.min((now - previous) / 1000, 0.06)
    previous = now
    if (!visible || closed || document.hidden) return
    const axis = (a: string, b: string) => Number(held.has(a)) - Number(held.has(b))
    velocity = damp(velocity, axis('ArrowUp','ArrowDown') * 3.6, 10, dt)
    turn = damp(turn, axis('ArrowLeft','ArrowRight') * 1.65, 13, dt)
    if (Math.abs(turn) > 0.001 || Math.abs(velocity) > 0.001) {
      yaw += turn * dt
      walk(velocity * dt)
    }
    const animate = !paused()
    // Limit idle animation to 24 fps. Camera movement still draws every frame.
    if (!dirty && (!animate || now - lastAnimation < 1000 / 24)) return
    if (animate) elapsed += Math.min((now - lastAnimation) / 1000, 0.1)
    lastAnimation = now
    for (const visitor of visitors) visitor.update(elapsed, camera)
    const smooth = reduced.matches ? 1 : 1 - Math.exp(-18 * dt)
    camera.rotation.y += (yaw - camera.rotation.y) * smooth
    camera.rotation.x += (tilt - camera.rotation.x) * smooth
    dirty = Math.abs(yaw - camera.rotation.y) + Math.abs(tilt - camera.rotation.x) > 0.0002
    scene.updateMatrixWorld()
    try {
      if (renderer) renderer.render(scene, camera)
      else css!.draw(camera)
    } catch (error) {
      console.error('Film museum rendering failed', error)
      fallback()
      return
    }
    point.set(0,0)
    const index = hit()
    if (index >= 0 && index !== active) {
      active = index
      select(index)
    }
  }
  host.append(canvas)
  frameId = requestAnimationFrame(draw)

  return {
    press, step, toggleAudio,
    changeRoom(index) {
      rest()
      active = yaw = tilt = 0
      position.set(0, eye, 3)
      camera.rotation.set(0, 0, 0)
      hang(index)
    },
    dispose() {
      closed = true
      cancelAnimationFrame(frameId)
      abort.abort()
      resize.disconnect()
      observer.disconnect()
      for (const source of sources) {
        if (source.isPlaying) source.stop()
        source.disconnect()
      }
      listener?.removeFromParent()
      const materials = new Set<THREE.Material>()
      const geometries = new Set<THREE.BufferGeometry>()
      scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          geometries.add(object.geometry)
          materials.add(object.material)
        }
      })
      for (const material of materials) {
        if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose()
        material.dispose()
      }
      geometries.forEach(geometry => geometry.dispose())
      stone.dispose()
      key.shadow.dispose()
      floor.dispose()
      renderer?.dispose()
      canvas.remove()
    },
  }
}
