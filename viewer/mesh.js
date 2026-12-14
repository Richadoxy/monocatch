// Lossless inverse of pack.py. The output is the original little-endian mesh layout.
export async function decodeReplay(response) {
  if (!response.ok) throw new Error('Unable to load replay geometry');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const raw = await new Response(stream).arrayBuffer();
  const [size, prefix, vertices, indices, count] = new Uint32Array(raw, 0, 5);
  const planes = 16 + prefix + count * 16;
  if ((prefix !== 4 && prefix !== 72244) || planes + vertices * 9 + indices * 2 !== raw.byteLength ||
      size < raw.byteLength - 16 || size > raw.byteLength - 16 + count * 3) {
    throw new Error('Invalid replay geometry');
  }
  const out = new ArrayBuffer(size);
  const bytes = new Uint8Array(raw);
  const dst = new Uint8Array(out);
  dst.set(bytes.subarray(16, 16 + prefix));
  let p = prefix, v = planes, t = planes + 9 * vertices;
  for (let b = 0; b < count; ++b) {
    const h = 16 + prefix + 16 * b;
    const [, , nv, ni] = new Uint32Array(raw, h, 4);
    dst.set(bytes.subarray(h, h + 16), p);
    p += 16;
    const xyz = new Int16Array(out, p, nv * 3);
    p += nv * 6;
    const normals = new Int8Array(out, p, nv * 3);
    p = (p + nv * 3 + 1) & ~1;
    // Six position planes (low and high bytes by axis), then three normal planes.
    for (let axis = 0; axis < 3; axis++) {
      let x = 0, n = 0, a = v + 2 * axis * vertices, c = v + (6 + axis) * vertices;
      for (let i = axis; i < xyz.length; i += 3, a++, c++) {
        const u = bytes[a] | (bytes[a + vertices] << 8);
        xyz[i] = x += (u >>> 1) ^ -(u & 1);
        normals[i] = n += bytes[c];
      }
    }
    v += nv;
    // Indices encode distance from the next unused vertex.
    const triangles = new Uint16Array(out, p, ni);
    let next = 0;
    for (let i = 0; i < ni; i++, t++) {
      const distance = bytes[t] | (bytes[t + indices] << 8);
      triangles[i] = next - distance;
      if (!distance) ++next;
    }
    p = (p + ni * 2 + 3) & ~3;
  }
  if (p !== size || v !== planes + vertices || t + indices !== bytes.length) {
    throw new Error('Inconsistent replay counts');
  }
  return out;
}
