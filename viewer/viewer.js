// 60 Hz recordings in metres with +Z up. The last body carries the object.
import { createObject, disposeObject } from './objects/objects.js';
import * as THREE from './three/three.module.min.js';
import { OrbitControls } from './three/OrbitControls.js';
import { RoomEnvironment } from './three/RoomEnvironment.js';

const OBJECT = 29, BODIES = 30, STRIDE = 7;
const BACKGROUND = 0xE9ECF1;
const surface = [
  // color, metalness, roughness
  [0xd8e2f1, .27, .3], [0xd3e0ed, .59, .28], [0x223047, .09, .53],
  [0x3e5371, .62, .32], [0x425068, .21, .49], [0x095ded, .40, .25],
  [0xffc321, .09, .32], [0x161722, .13, .43]
];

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
    if (existing) {
      meshes[n].geometry.dispose();
      meshes[n].geometry = geometry;
    } else {
      const mesh = new THREE.Mesh(geometry, materials[material]);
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
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .025, .1, 100, {size: 128});
  scene.environment = environment.texture;
  scene.environmentIntensity = .62;
  room.dispose();
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xfffaf6, 2.05);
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
  const rim = new THREE.DirectionalLight(0xe8f4ff, 2.25);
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

export function createViewer(canvas, buffer, loadAsset, loadDetails) {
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
        resources.add(node.material);
      });
      resources.forEach(resource => resource.dispose());
      disposeStudio();
      renderer.dispose();
    }
  };
}
