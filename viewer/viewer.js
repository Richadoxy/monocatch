// The Isaac Lab observer recording is sampled at 60 Hz. All positions are metres,
// with +Z up. Frame 18 is the first stored pose, and the die is the last body.
import * as THREE from './three/three.module.min.js';
import { OrbitControls } from './three/OrbitControls.js';
import { RoomEnvironment } from './three/RoomEnvironment.js';

const FIRST = 18, LAST = 103, OBJECT = 29, BODIES = 30, STRIDE = 7;
const BACKGROUND = 0xeef3fa;
const surface = [
  // color, metalness, roughness
  [0xd8e2f1, .27, .3], [0xd3e0ed, .59, .28], [0x223047, .09, .53],
  [0x3e5371, .62, .32], [0x425068, .21, .49], [0x095ded, .40, .25],
  [0xffc321, .09, .32], [0x161722, .13, .43]
];

async function loadReplay(bodies) {
  const response = await fetch(new URL('./replay.bin', import.meta.url));
  if (!response.ok) throw new Error('Failed to load the catch recording');
  const buffer = await response.arrayBuffer();
  const count = new DataView(buffer).getUint32(0, true);
  const samples = new Float32Array(buffer, 4, (LAST - FIRST + 1) * BODIES * STRIDE);
  const materials = surface.map(([color, metalness, roughness]) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness }));
  let cursor = 4 + samples.byteLength;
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
    const mesh = new THREE.Mesh(geometry, materials[material]);
    mesh.castShadow = mesh.receiveShadow = true;
    bodies[body].add(mesh);
  }
  return samples;
}

// A dashed tube keeps the measured flight legible at oblique viewing angles.
// End just before contact so the dashes stay clear of the fingers.
function trajectory(samples) {
  const points = [];
  for (let frame = 21; frame <= 52; frame++) {
    const index = ((frame - FIRST) * BODIES + OBJECT) * STRIDE;
    points.push(new THREE.Vector3().fromArray(samples, index));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const dashed = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({color: 0x2974ed});
  const segments = Math.round(curve.getLength() / .041);
  for (let i = 0; i < segments; i++) {
    const from = curve.getPointAt(i / segments);
    const to = curve.getPointAt((i + .54) / segments);
    const dash = new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, .0028, 8, false);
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
    new THREE.ShadowMaterial({color: 0x637da1, opacity: .19}));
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
        gl_FragColor = vec4(.27, .44, .69, line * fade * .14 + shadow * .22);
      }`
  }));
  grid.position.z = .7995;
  scene.add(ground, grid);
  return () => {
    key.shadow.dispose();
    environment.dispose();
  };
}

export async function createViewer(canvas) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND);
  const bodies = Array.from({length: BODIES}, () => new THREE.Group());
  scene.add(...bodies);
  const samples = await loadReplay(bodies);
  const trail = trajectory(samples);
  scene.add(trail);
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
  const center = new THREE.Vector3(-.65, .32, 1.256);
  camera.position.copy(center).add(new THREE.Vector3(-1.52, -3.21, 1.61));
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
    if (!disposed) renderer.render(scene, camera);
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
    const half = Math.max(1.18, 1.9 / aspect) * .5;
    Object.assign(camera, {left:-half * aspect, right:half * aspect, top:half, bottom:-half});
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(width, height, ratio);
    draw();
  }

  const nextPos = new THREE.Vector3();
  const nextRot = new THREE.Quaternion();
  function applyPose(frame) {
    if (disposed || !Number.isFinite(frame)) return;
    const index = THREE.MathUtils.clamp(frame, FIRST, LAST) - FIRST;
    const left = Math.floor(index);
    const right = Math.min(left + 1, LAST - FIRST);
    const alpha = index - left;
    for (let i = 0; i < BODIES; i++) {
      const a = (left * BODIES + i) * STRIDE;
      const b = (right * BODIES + i) * STRIDE;
      bodies[i].position.fromArray(samples, a).lerp(nextPos.fromArray(samples, b), alpha);
      bodies[i].quaternion.fromArray(samples, a + 3).slerp(nextRot.fromArray(samples, b + 3), alpha);
    }
    // Keep the flight line from covering the die in zoomed views.
    for (const dash of trail.children) {
      dash.visible = dash.geometry.boundingSphere.center.distanceToSquared(bodies[OBJECT].position) > .0036;
    }
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener('change', draw);
  applyPose(46);
  resize();

  return {
    setFrame(frame) {
      applyPose(frame);
      draw();
    },
    setTrail(visible) {
      trail.visible = Boolean(visible);
      draw();
    },
    resetView() {
      if (!disposed) controls.reset();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      controls.removeEventListener('change', draw);
      controls.dispose();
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
