// The browser reverses four nibble planes, ZigZag and two temporal deltas.
// Int16 writes deliberately wrap modulo 65536 to recover the original bits.
export async function decodeRuns(response) {
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  if (!bytes.length || bytes.length % 420) throw new Error('Invalid recording')
  const data = new Int16Array(bytes.length / 2), plane = data.length / 2
  let i = 0
  for (let axis = 0; axis < 7; axis++) {
    for (let body = 0; body < 30; body++) {
      const parent = body < 13 ? 7 : body === 28 ? 24 : body - 5
      const offset = body >= 8 && body <= 28 ? (body - parent) * 7 : 0
      let velocity = 0, value = 0
      for (let j = body * 7 + axis; j < data.length; j += 210, i++) {
        let code = 0
        for (let k = 0; k < 4; k++) {
          const pair = bytes[(i >> 1) + plane * k]
          code |= ((pair >> (i % 2 * 4)) & 15) << (k * 4)
        }
        velocity += (code >> 1) ^ -(code & 1)
        value += velocity
        data[j] = value + (offset ? data[j - offset] : 0)
      }
    }
  }
  return data
}
