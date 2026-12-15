// 60 Hz recordings in metres with +Z up. The last body carries the object.
import { createObject, disposeObject } from './objects/objects.js';
import * as THREE from './three/three.module.min.js';
import { OrbitControls } from './three/OrbitControls.js';
import { RoomEnvironment } from './three/RoomEnvironment.js';

const OBJECT = 29, BODIES = 30, STRIDE = 7;
const BACKGROUND = 0xE9ECF1;
// Base colors are in sRGB. Keep thrown object finishes independent of the hand.
const surface = [
  [0xe4e6ea,.09,.265], [0xadb3b9,.813,.295], [0x707781,.018,.535],
  [0xafb5bc,.76,.305], [0x707781,.018,.535], [0x6f7a85,.752,.312],
  [0xfc9d12,.186,.32], [0x161722,.13,.43],
  [0xc1c6cc,.84,.231], [0xb1b6bc,.83,.318], [0xd4d9df,.117,.284], [0xc3c7cf,.845,.222]
];

// The small white mark is the original Revo3 screen alpha mask (72 x 52, one bit per texel).
// The surrounding glass tapers to dark blue at the round bezel.
function screenMaterial() {
  const logo = atob('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+AAAAAAAAAAH/gAAAAAAAAAP/wD8AAAAAYAf/wH+AAAAA/Af/4H+AAAAB/A//4P+AAAAD/g//4P+AAAAD/gf/4H+AAAAD/g//4H+AAAAD/gf/4D8AAAAB/Af/4AAAAAAA+AP/4AAfAAAAAAP/4AA/wAAAAAP/4cB/4AAAAAf/w8D/4AAAAAwfwcD/4AA4APwH4ID/8AD8A/wB4AD/8AD+B/gB8AH/4AD/D/gA/AH/4AD///wA/gH/wAD/H/gA/4P/gAB8D/gA//f+AAAQD/gA//4AAAAAB/gA//wAABgAA+AA//wAADwAAAAA//wAADwAAAAA//4CABgAAAAB//4fgAAeAAAA//4fwAA/AAAA//4/gAA/AAAA//wfwAA/AAAA//wfgAA/AAAAf/gPgAAeAAAAP/AAAAAAAAAAD+AAAAAAAAAAAAAAAAAAAAAAAAwAAAAAAAAAAB+AAAAAAAAAAB/AAAAAAAAAAB+AAAAAAAAAAB+AAAAAAAAAAA+AAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  const width = 154;
  const rgba = new Uint8Array(width * width * 4);
  for (let y = 0; y < width; ++y) {
    for (let x = 0; x < width; ++x) {
      const pixel = (x - 40) + (y - 52) * 72;
      const lit = x >= 40 && x < 112 && y >= 52 && y < 104 &&
        (logo.charCodeAt(pixel >> 3) & (128 >> (pixel & 7)));
      const d = Math.hypot(x - 81, y - 81) / 76;
      const blue = Math.max(0, 1 - d) ** 1.7;
      const i = 4 * ((width - 1 - y) * width + x);
      rgba[i] = lit ? 228 : blue * 11;
      rgba[i+1] = lit ? 246 : 1 + blue * 42;
      rgba[i+2] = lit ? 255 : 4 + blue * 155;
      rgba[i+3] = 255;
    }
  }
  const glow = new THREE.DataTexture(rgba, width, width);
  glow.generateMipmaps = true;
  glow.minFilter = THREE.LinearMipmapLinearFilter;
  glow.magFilter = THREE.LinearFilter;
  glow.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    color:0x040813, metalness:.14, roughness:.174,
    emissive:0xffffff, emissiveMap:glow, emissiveIntensity:1.35
  });
}

// The two shipped resolutions join the round display and wrist mount in one block.
// The LED triangles are first. Project the original LED UVs in link7 coordinates.
function separateDisplay(geometry, positions, indices) {
  const displayCount = indices.length === 37848 ? 450*3 : 80*3;
  const uv = new Float32Array(positions.length / 3 * 2);
  for (let i = 0; i < displayCount; ++i) {
    const j = indices[i], x = positions[3*j], y = positions[3*j+1];
    uv[j*2] = -6.515621*x + 36.952037*y + .49990055;
    uv[j*2+1] = 36.926653*x + 6.511168*y + .40814772;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.addGroup(0, displayCount, 0);
  geometry.addGroup(displayCount, indices.length - displayCount, 1);
}

function loadMeshes(bodies, die, buffer, existing) {
  const count = new DataView(buffer).getUint32(0, true);
  const meshes = existing || [];
  if (existing && meshes.length !== count) throw new Error('Inconsistent robot meshes');
  const materials = !existing && surface.map(([color, metalness, roughness]) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness }));
  let cursor = 4;
  // Little-endian mesh blocks store local XYZ in 10 µm units, signed normals
  // and triangle indices. Each material group is padded to a 4-byte boundary.
  for (let n = 0; n < count; n++) {
    const [body, material, vertexCount, indexCount] = new Uint32Array(buffer, cursor, 4);
    cursor += 16;
    const vertices = new Int16Array(buffer, cursor, 3 * vertexCount);
    cursor += vertices.byteLength;
    const normals = new Int8Array(buffer, cursor, vertices.length);
    cursor = (cursor + normals.byteLength + 1) & ~1;
    const indices = new Uint16Array(buffer, cursor, indexCount);
    cursor = (cursor + indices.byteLength + 3) & ~3;
    const geometry = new THREE.BufferGeometry();
    const positions = Float32Array.from(vertices, value => value * 1e-5);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3, true));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const display = material === 5;
    if (display) separateDisplay(geometry, positions, indices);
    if (existing) {
      meshes[n].geometry.dispose();
      meshes[n].geometry = geometry;
    } else {
      const joint = material === 1 && ((body >= 8 && body <= 12) || body === 14);
      let finish = materials[material];
      if (body < 7) finish = materials[10];
      if (body === 7 && material === 1) finish = materials[9];
      if (joint) finish = materials[8];
      if (material === 1 && body >= 23) finish = materials[11];
      const mesh = new THREE.Mesh(geometry, display ? [screenMaterial(), finish] : finish);
      mesh.castShadow = mesh.receiveShadow = true;
      (body === OBJECT ? die : bodies[body]).add(mesh);
      meshes.push(mesh);
    }
  }
  return meshes;
}

// Draw the other four flights as slim, continuous curves behind the selected one.
function trajectory({samples, contact}, active) {
  const points = [];
  for (let frame = 3; frame < contact; frame++) {
    const index = (frame * BODIES + OBJECT) * STRIDE;
    points.push(new THREE.Vector3().fromArray(samples, index));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  if (!active) {
    const tube = new THREE.TubeGeometry(curve, 64, .0025, 6, false);
    // Preserve the projected coordinates, but never paint reference paths
    // over the hand or object, especially when following a catch up close.
    const material = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      vertexShader: `
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position.z = .99 * gl_Position.w;
        }`,
      fragmentShader: `
        void main() {
          gl_FragColor = vec4(0.3922, 0.4431, 0.5255, .55);
        }`
    });
    return new THREE.Mesh(tube, material);
  }
  const dashed = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({color: 0x4B6989});
  const segments = Math.round(curve.getLength() / .041);
  for (let i = 0; i < segments; i++) {
    const from = curve.getPointAt(i / segments);
    const to = curve.getPointAt((i + .54) / segments);
    const dash = new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, .0036, 8, false);
    dash.computeBoundingSphere();
    dashed.add(new THREE.Mesh(dash, material));
  }
  return dashed;
}

function studio(scene, renderer) {
  const room = new RoomEnvironment();
  room.rotation.x = Math.PI / 2;
  // Bake two opposing strip-light reflections into the environment once.
  const panel = new THREE.PlaneGeometry();
  function strip(x, y, z, width, height, color, power) {
    const card = new THREE.Mesh(panel, new THREE.MeshBasicMaterial({
      color:new THREE.Color(color).multiplyScalar(power), side:THREE.DoubleSide
    }));
    card.position.set(x, y, z);
    card.scale.set(width, height, 1);
    card.lookAt(0, 0, 0);
    room.add(card);
  }
  strip(-6.8, 2.4, 4.6, 2.15, 8.3, 0xfff8ee, 6.0);
  strip(7.1, 1.2, -3.8, 1.6, 8.1, 0xd9ebff, 7.5);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .025, .1, 100, {size: 128});
  scene.environment = environment.texture;
  scene.environmentIntensity = .57;
  room.dispose();
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xfffaf6, 1.75);
  key.position.set(-2.5, -2.3, 5.5);
  key.target.position.set(-.45, .3, 1.1);
  key.castShadow = true;
  const shadowResolution = renderer.domElement.clientWidth < 680 ? 512 : 1024;
  key.shadow.mapSize.set(shadowResolution, shadowResolution);
  key.shadow.radius = shadowResolution / 256;
  key.shadow.blurSamples = 6;
  key.shadow.normalBias = .0019;
  key.shadow.bias = -.0002;
  Object.assign(key.shadow.camera, {left:-1.2, right:1.2, bottom:-1.25, top:1.25, near:2, far:8});
  key.shadow.camera.updateProjectionMatrix();
  const rim = new THREE.DirectionalLight(0xe8f4ff, 1.9);
  rim.position.set(1.4, 1.1, 1.5);
  scene.add(key, key.target, rim);

  // A faint grid at the base plane gives depth cues while orbiting.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8),
    new THREE.ShadowMaterial({color: 0x637da1, opacity: .19, depthWrite: false}));
  ground.position.z = .799;
  ground.receiveShadow = true;
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 coord;
      void main(){
        coord = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 coord;
      void main(){
        vec2 p = coord * 6.66667;
        vec2 delta = abs(fract(p + .5) - .5) / max(fwidth(p), vec2(.001));
        float line = 1. - smoothstep(.12, .9, min(delta.x, delta.y));
        float fade = 1. - smoothstep(.4, 1.9, length(coord + vec2(.56, -.28)));
        float shadow = exp(-dot(coord, coord) * 68.);
        gl_FragColor = vec4(0.4118, 0.4588, 0.5412, line * fade * .14 + shadow * .22);
      }`
  }));
  grid.position.z = .7995;
  scene.add(ground, grid);
  return () => {
    key.shadow.dispose();
    environment.dispose();
  };
}

export function createViewer(canvas, buffer, loadAsset, loadDetails, loadOriginal) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND);
  const bodies = Array.from({length: BODIES}, () => new THREE.Group());
  scene.add(...bodies);
  const die = new THREE.Group();
  bodies[OBJECT].add(die);
  const meshes = loadMeshes(bodies, die, buffer);
  const trail = new THREE.Group();
  const others = new THREE.Group();
  trail.add(others);
  scene.add(trail);
  let model, active, take, following = false;
  function clearPath(path) {
    if (!path) return;
    path.removeFromParent();
    const materials = new Set();
    path.traverse(node => {
      if (!node.isMesh) return;
      node.geometry.dispose();
      materials.add(node.material);
    });
    materials.forEach(material => material.dispose());
  }
  const renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:false});
  if (!renderer.extensions.has('EXT_color_buffer_float') &&
      !renderer.extensions.has('EXT_color_buffer_half_float')) {
    renderer.dispose();
    throw new Error('Floating-point lighting buffers are unavailable');
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = .97;
  const disposeStudio = studio(scene, renderer);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 20);
  camera.up.set(0,0,1);
  const center = new THREE.Vector3(-.93, .38, 1.345);
  camera.position.copy(center).add(new THREE.Vector3(-1.25, -3.21, 1.42));
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(center);
  controls.minZoom = .55;
  controls.maxZoom = 10;
  controls.maxPolarAngle = Math.PI * .49;
  controls.zoomToCursor = true;
  controls.update();
  controls.saveState();
  let disposed = false;
  function draw() {
    if (disposed || !take) return;
    renderer.render(scene, camera);
    if (camera.zoom > 1.25) refine(model);
    // At the overview scale use the light mesh. Refine it on the first close-up.
    if (loadDetails && camera.zoom > 1.5) {
      const upgrade = loadDetails;
      loadDetails = null;
      upgrade().then(data => {
        if (disposed) return;
        loadMeshes(bodies, die, data, meshes);
        draw();
      }).catch(() => { /* The overview mesh remains usable offline. */ });
    }
  }
  // Refine the selected object on demand without delaying a switch.
  // Abandon stale responses if another throw was selected in the meantime.
  function refine(object) {
    if (!loadOriginal || !object || object.userData.requested) return;
    object.userData.requested = true;
    loadOriginal(object.name,'low').then(asset => {
      if (disposed || object !== model) return;
      const detail = createObject(asset);
      detail.userData.requested = true;
      disposeObject(object);
      model = detail;
      bodies[OBJECT].add(detail);
      draw();
    }).catch(() => { /* Keep the lightweight material and geometry. */ });
  }

  let cachedWidth, cachedHeight, cachedRatio;
  function resize() {
    if (disposed) return;
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    // Keep high-density displays within a two-megapixel render budget.
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2e6 / (width * height)));
    if (width === cachedWidth && height === cachedHeight && ratio === cachedRatio) return;
    cachedWidth = width;
    cachedHeight = height;
    cachedRatio = ratio;
    const aspect = width / height;
    const half = Math.max(1.38, 2.36 / aspect) * .5;
    Object.assign(camera, {left:-half * aspect, right:half * aspect, top:half, bottom:-half});
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(width, height, ratio);
    draw();
  }

  const nextPos = new THREE.Vector3();
  const nextRot = new THREE.Quaternion();
  function applyPose(frame) {
    if (disposed || !Number.isFinite(frame)) return;
    const {samples, frames} = take;
    const index = THREE.MathUtils.clamp(frame, 0, frames - 1);
    const left = Math.floor(index);
    const right = Math.min(left + 1, frames - 1);
    const alpha = index - left;
    for (let i = 0; i < BODIES; i++) {
      const a = (left * BODIES + i) * STRIDE;
      const b = (right * BODIES + i) * STRIDE;
      bodies[i].position.fromArray(samples, a).lerp(nextPos.fromArray(samples, b), alpha);
      bodies[i].quaternion.fromArray(samples, a + 3).slerp(nextRot.fromArray(samples, b + 3), alpha);
    }
    if (following) trackObject();
    for (const dash of active.children) {
      dash.visible = dash.geometry.boundingSphere.center.distanceToSquared(bodies[OBJECT].position) > .0036;
    }
  }
  function trackObject() {
    camera.position.sub(controls.target).add(bodies[OBJECT].position);
    controls.target.copy(bodies[OBJECT].position);
  }
  function resetView() {
    following = false;
    controls.zoomToCursor = controls.enablePan = true;
    controls.reset();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener('change', draw);
  resize();

  return {
    async loadObject(id) {
      return id === 'D00' ? null : createObject(await loadAsset(id));
    },
    discard: disposeObject,
    setObject(object) {
      disposeObject(model);
      model = object;
      die.visible = !object;
      if (model) bodies[OBJECT].add(model);
    },
    setTake(takes, index) {
      clearPath(active);
      [...others.children].forEach(clearPath);
      take = takes[index];
      active = trajectory(take, true);
      trail.add(active);
      for (const other of takes) {
        if (other !== take) others.add(trajectory(other, false));
      }
    },
    setCompare(visible) {
      others.visible = visible;
      draw();
    },
    setFollow(enabled) {
      if (!enabled) return resetView();
      following = true;
      controls.zoomToCursor = controls.enablePan = false;
      trackObject();
      camera.zoom = 3.8;
      camera.updateProjectionMatrix();
      controls.update();
      draw();
    },
    restoreView({target, position, following:follow, zoom}) {
      following = follow;
      controls.zoomToCursor = controls.enablePan = !following;
      controls.target.fromArray(target);
      camera.position.fromArray(position);
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      controls.update();
    },
    setFrame(frame) {
      applyPose(frame);
      draw();
    },
    setTrail(visible) {
      trail.visible = Boolean(visible);
      draw();
    },
    resetView,
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      controls.removeEventListener('change', draw);
      controls.dispose();
      disposeObject(model);
      const resources = new Set();
      scene.traverse(node => {
        if (!node.isMesh) return;
        resources.add(node.geometry);
        const list = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of list) {
          resources.add(material);
          if (material.emissiveMap) resources.add(material.emissiveMap);
        }
      });
      resources.forEach(resource => resource.dispose());
      disposeStudio();
      renderer.dispose();
    }
  };
}
