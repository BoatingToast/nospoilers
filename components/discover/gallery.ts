import * as THREE from 'three'
import { loadArchitecture } from './architecture'
import { tmdbImageUrl } from '@/lib/utils'
import type { GalleryRoom } from './collection'

import { createCssRoom } from './gallery-css'
import { loadVisitors } from './visitors'

export interface GalleryControls {
  changeRoom: (index: number) => void
  updateRooms: (rooms: GalleryRoom[]) => void
  press: (key: string, down: boolean) => void
  step: (key: string) => void
  toggleAudio: () => boolean
  dispose: () => void
}

const clamp = THREE.MathUtils.clamp
const damp = THREE.MathUtils.damp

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
  host: HTMLElement, rooms: GalleryRoom[], select: (index: number) => void, fallback: () => void, software = false, entered: (index: number) => void = () => {},
): GalleryControls {
  // Get the context explicitly. Some browsers block WebGL or reject the
  // high-performance GPU even when they support perspective transforms.
  const drawingSurface = document.createElement('canvas')
  const context = software ? null : drawingSurface.getContext('webgl2', { antialias: true })
  const renderer = context ? new THREE.WebGLRenderer({ canvas: drawingSurface, context }) : null
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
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
  const bronze = new THREE.MeshStandardMaterial({ color: 0xc5965e, metalness: 0.68, roughness: 0.29 })
  const charcoal = new THREE.MeshStandardMaterial({ color: 0x201f1e, roughness: 0.8 })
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
  const bounce = new THREE.HemisphereLight(0xffecd5, 0xc3aea0, 0.44)
  scene.add(bounce)
  // The static shell, fixtures, open portals and lighting atlas live in wing.glb.
  const loader = new THREE.TextureLoader()
  const prints: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>[] = []
  const lights: THREE.PointLight[] = []
  let active = 0
  let dirty = true
  let closed = false
  const architecture = renderer ? loadArchitecture(scene, renderer, () => {
    if (closed) return
    renderer.shadowMap.needsUpdate = true
    dirty = true
  }) : null

  let label: ReturnType<typeof lettering>
  const back = new THREE.Vector3(0, 3.46, front + 0.34)
  function frame(x: number, z: number, angle: number, w: number, h: number) {
    const group = new THREE.Group()
    group.position.set(x, 1.94, z)
    group.rotation.y = angle
    scene.add(group)
    box(group, charcoal, 0, 0, 0, w + 0.17, h + 0.17, 0.16).castShadow = true
    box(group, bronze, 0, 0, 0.088, w + 0.075, h + 0.075, 0.035)
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w,h), new THREE.MeshStandardMaterial({
      color: 0x161413, roughness: 0.45, metalness: 0.01, emissive: 0xffffff, emissiveIntensity: 0.83,
    }))
    art.position.z = 0.11
    group.add(art)
    prints.push(art)
    const reflected = new THREE.PointLight(0xffbb80, 0.7, 4.2)
    reflected.position.set(0, -1.25, 0.68)
    group.add(reflected)
    lights.push(reflected)
    // Anti-reflective glazing sits just in front of the replaceable print.
    const cover = new THREE.Mesh(art.geometry, new THREE.MeshPhysicalMaterial({
      color: 0xd6efff, transparent: true, opacity: 0.055, roughness: 0.23,
      depthWrite: false, ior: 1.5, specularIntensity: 0.45,
    }))
    cover.position.z = 0.125
    group.add(cover)
  }
  // Ten positions correspond to all ten titles on a full Discover shelf.
  frame(-2.78, front + 0.18, 0, 1.94, 2.91)
  for (let i = 0; i < 4; i++) {
    const z = -2.5 - i * 3.45
    frame(-4.48, z, Math.PI / 2, 1.88, 2.82)
    frame(4.48, z, -Math.PI / 2, 1.88, 2.82)
  }
  frame(2.78, front + 0.18, 0, 1.94, 2.91)
  // The entrance projection mirrors the focused exhibit, including live updates.
  frame(0, front + 0.28, 0, 2.16, 1.14)
  const screen = prints.length - 1
  prints[screen].parent!.position.y = 4.28
  const key = new THREE.SpotLight(0xffeaca, 62, 15, 0.94, 0.62)
  key.position.set(0.65, 4.6, -4.3)
  key.target.position.set(0, 0, -5.5)
  scene.add(key.target)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = 0.018
  key.shadow.radius = 3
  key.shadow.bias = -0.0005
  scene.add(key)

  // Stream textures into fixed frames, releasing art as soon as a room is replaced.
  const visitors = renderer ? loadVisitors(scene, () => { dirty = true }) : null
  const css = renderer ? null : createCssRoom(prints)
  const canvas = renderer?.domElement ?? css!.renderer.domElement
  canvas.dataset.renderer = renderer ? 'webgl' : 'css'
  canvas.setAttribute('aria-hidden', 'true')

  let roomIndex = 0
  const tickets = prints.map(() => 0)
  const artwork = prints.map(() => '')
  // Each wing has a distinct white balance and a numbered wayfinding sign.
  const tones = [0xffdbad, 0xc1ddff, 0xffaa78, 0xffdfad, 0xb0ddd8]
  const pathLights = new THREE.MeshBasicMaterial({ color: 0xffd292 })
  for (const wall of [front, 5]) {
    for (const side of [-1,1]) {
      box(scene, pathLights, 1.02 * side, 1.55, wall + (wall === front ? 0.31 : -0.31), 0.024, 3.1, 0.045)
    }
  }
  let currentSign = ''
  function hang(index: number) {
    roomIndex = index
    const room = rooms[index]
    // Room lighting changes without replacing geometry or the shared HDR.
    const warmth = tones[index % tones.length]
    pathLights.color.set(warmth).multiplyScalar(2.2)
    bounce.color.set(warmth)
    key.color.set(warmth)
    const next = rooms[(index + 1) % rooms.length]
    const sign = rooms.length > 1 ? 'Next  ·  ' + next.title + '  ↑' : room.title
    const exhibits = [...room.films]
    exhibits[screen] = room.films[active] ?? room.films[0]
    prints.forEach((print, i) => { print.parent!.visible = Boolean(exhibits[i]) })
    dirty = true
    if (css) {
      css.hang(exhibits, sign)
      return
    }
    if (currentSign !== sign) {
      currentSign = sign
      if (label) {
        scene.remove(label)
        label.material.map?.dispose()
        label.material.dispose()
        label.geometry.dispose()
      }
      label = lettering(sign, 3.75)
      label.position.copy(back)
      scene.add(label)
    }
    prints.forEach((print, i) => {
      const item = exhibits[i]
      const signature = item ? [item.id, item.posterPath, i === screen ? item.backdrop : '', item.title].join('|') : ''
      if (artwork[i] === signature) return
      artwork[i] = signature
      const ticket = ++tickets[i]
      const mat = print.material
      mat.map?.dispose()
      mat.map = mat.emissiveMap = null
      mat.color.set(0x181410)
      mat.emissive.set(0x000000)
      mat.needsUpdate = true
      lights[i].color.set(0xffba84)
      if (!item) return
      const poster = tmdbImageUrl(item.posterPath, 'w500')
      const image = i === screen && item.backdrop ? tmdbImageUrl(item.backdrop, 'w1280') : poster
      function show(texture: THREE.Texture) {
        if (closed || ticket !== tickets[i]) return texture.dispose()
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = 4
        if (i === screen && texture.image instanceof HTMLImageElement) {
          // Center-crop portrait-only artwork to the projector's aspect ratio.
          const aspect = texture.image.naturalWidth / texture.image.naturalHeight
          const target = print.geometry.parameters.width / print.geometry.parameters.height
          texture.repeat.set(Math.min(target / aspect, 1), Math.min(aspect / target, 1))
          texture.offset.set((1 - texture.repeat.x) / 2, (1 - texture.repeat.y) / 2)
        }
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
      // exhibition still has titles, walls and working controls.
      function titleCard() {
        if (closed || ticket !== tickets[i]) return
        const card = document.createElement('canvas')
        card.width = i === screen ? 800 : 400
        card.height = i === screen ? 400 : 600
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
        if (closed || ticket !== tickets[i]) return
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
    const z = position.z - Math.cos(yaw) * distance
    for (const x of [-2, 2]) {
      const dx = position.x - x
      const dz = z + 5.5
      const radius = Math.hypot(dx, dz)
      if (radius < 0.79 && radius > 0.001) {
        position.x = x + dx / radius * 0.79
        position.z = -5.5 + dz / radius * 0.79
        dirty = true
        return
      }
    }
    const portal = rooms.length > 1 && Math.abs(position.x) < 1.04
    if (portal && (z <= front + 0.65 || z >= 4.5)) {
      const forward = z < 0
      const index = (roomIndex + (forward ? 1 : -1) + rooms.length) % rooms.length
      position.z = forward ? 3.5 : front + 1.65
      active = 0
      select(0)
      hang(index)
      entered(index)
    } else {
      position.z = clamp(z, front + 1, 4.1)
    }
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
    const switchingView = event.target instanceof Element && event.target.closest('[aria-label="Discover view"]')
    if (!switchingView && event.target !== document.body && !host.parentElement?.contains(event.target as Node)) return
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
    if (!found) return -1
    const index = prints.indexOf(found.object as typeof prints[number])
    return index === screen ? active : index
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
    if (rooms.length > 1) {
      ray.setFromCamera(point, camera)
      const direction = ray.ray.direction
      const toFront = (front - position.z) / direction.z
      const toRear = (5 - position.z) / direction.z
      const distance = Math.max(toFront, toRear)
      const x = position.x + direction.x * distance
      const y = position.y + direction.y * distance
      if (distance > 0 && Math.abs(x) < 1.1 && y > 0 && y < 3.1) {
        const destination = (roomIndex + (toFront > 0 ? 1 : -1) + rooms.length) % rooms.length
        rest()
        active = yaw = tilt = 0
        position.set(0, eye, 3)
        camera.rotation.set(0, 0, 0)
        select(0)
        entered(destination)
        hang(destination)
        return
      }
    }
    const index = hit()
    if (index < 0) return
    active = index
    select(index)
    hang(roomIndex)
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
  let samples = 0
  let averageMs = 16
  let previous = performance.now()
  let frameId = 0
  function draw(now: number) {
    frameId = requestAnimationFrame(draw)
    const frameTime = now - previous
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
    if (renderer && frameTime < 120 && !paused() && (held.size || pointer)) {
      // Sample moving frames only. Paused tabs and the idle limiter aren't GPU work.
      averageMs = averageMs * 0.92 + frameTime * 0.08
      if (++samples >= 50) {
        const ratio = renderer.getPixelRatio()
        const ceiling = Math.min(window.devicePixelRatio, 1.5)
        const desired = clamp(ratio + (averageMs > 28 ? -0.25 : averageMs < 19 ? 0.125 : 0), 0.75, ceiling)
        if (Math.abs(desired - ratio) > 0.01) {
          renderer.setPixelRatio(desired)
          dirty = true
        }
        samples = 0
      }
    }
    const animate = Boolean(visitors?.ready) && !paused()
    // Limit idle animation to 24 fps. Camera movement still draws every frame.
    if (!dirty && (!animate || now - lastAnimation < 1000 / 24)) return
    if (animate) elapsed += Math.min((now - lastAnimation) / 1000, 0.1)
    lastAnimation = now
    if (animate && renderer) {
      visitors?.update(elapsed, camera)
      renderer.shadowMap.needsUpdate = true
    }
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
    point.set(0, 0)
    const index = hit()
    if (index >= 0 && index !== active) {
      active = index
      select(index)
      hang(roomIndex)
    }
  }
  host.append(canvas)
  frameId = requestAnimationFrame(draw)

  return {
    press, step, toggleAudio,
    updateRooms(updated) {
      const previous = rooms[roomIndex]
      const newRoom = updated.findIndex(room => room.title === previous.title)
      rooms = updated
      roomIndex = Math.max(0, newRoom)
      // The physical slot stays in focus when the shelf is re-ranked.
      if (newRoom < 0 || active >= rooms[roomIndex].films.length) active = 0
      entered(roomIndex)
      select(active)
      hang(roomIndex)
    },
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
      architecture?.()
      visitors?.dispose()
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
      key.shadow.dispose()

      renderer?.dispose()
      canvas.remove()
    },
  }
}
