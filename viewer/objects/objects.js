// CatchObjects50 visual meshes, in the same Z-up metre coordinates as the original OBJ files.
// MCO1 header, packed position/normal/UV tuples, linear RGB bytes, then triangle indices.
export async function createObject(THREE, id) {
  if (!/^[ACPRS](?:0[1-9]|10)$/.test(id)) throw new Error('Unknown object ' + id);
  const response = await fetch(new URL(id + '.bin', import.meta.url));
  if (!response.ok) throw new Error('Could not load ' + id);
  const data = await response.arrayBuffer();
  const view = new DataView(data);
  if (data.byteLength < 22 || view.getUint32(0) !== 0x4d434f31) throw new Error('Invalid mesh ' + id);
  const count = view.getUint16(4, true);
  const roughness = view.getFloat32(6, true);
  const surface = new TextDecoder().decode(new Uint8Array(data, 10, 12)).replace(/\0+$/, '');
  const offset = 22 + 19 * count + count % 2;
  if (!/^[a-z_]+$/.test(surface) || offset >= data.byteLength || (data.byteLength - offset) % 6) {
    throw new Error('Invalid mesh data ' + id);
  }

  const packed = new Int16Array(data, 22, count * 8);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++) {
      positions[3*i+j] = packed[8*i+j] / 750000;
      normals[3*i+j] = packed[8*i+j+3] / 32767;
    }
    uvs[2*i] = packed[8*i+6] / 16384;
    uvs[2*i+1] = packed[8*i+7] / 16384;
  }

  const mapURL = new URL('textures/' + surface + '_albedo.png', import.meta.url);
  const map = await new THREE.TextureLoader().loadAsync(mapURL.href);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(data, 22 + count * 16, count * 3), 3, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(data, offset), 1));
  const material = new THREE.MeshStandardMaterial({ map, roughness, vertexColors: true });
  const object = new THREE.Mesh(geometry, material);
  object.castShadow = object.receiveShadow = true;
  object.name = id;
  return object;
}

// Each call to createObject owns its resources. Dispose unused async results too.
export function disposeObject(object) {
  if (!object) return;
  object.removeFromParent();
  object.geometry.dispose();
  object.material.map?.dispose();
  object.material.dispose();
}
