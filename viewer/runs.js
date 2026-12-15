// The browser reverses four nibble planes, ZigZag and two temporal deltas.
// Int16 writes deliberately wrap modulo 65536 to recover the original bits.
export async function decodeRuns(response) {
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return unpack(new Uint8Array(await new Response(stream).arrayBuffer()))
}

function unpack(bytes) {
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

// One complete take and only the other four objects' positions. The suffix
// contains the three delta-coded axes, in 0.1 mm units, in catalog order.
export async function decodeThrow(response, metadata, selected) {
  if (!response.ok) throw new Error('Throw unavailable')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const buffer = await new Response(stream).arrayBuffer()
  const bytes = metadata[selected].frames * 420
  const count = metadata.reduce((sum,t,i)=>sum+(i===selected ? 0 : t.frames),0)
  if (buffer.byteLength !== bytes + count * 6) throw new Error('Invalid throw')
  const poses = unpack(new Uint8Array(buffer,0,bytes))
  const paths = new Int16Array(buffer,bytes)
  for (let axis=0; axis<3; axis++) {
    for (let i=axis*count+1; i<(axis+1)*count; i++) paths[i]+=paths[i-1]
  }
  const tracks = new Int16Array((count+metadata[selected].frames)*210)
  let pos=0, offset=0
  metadata.forEach(({frames},i)=>{
    if (i===selected) tracks.set(poses,offset)
    else for (let f=0; f<frames; f++,pos++) {
      const j=offset+f*210+203
      for (let k=0; k<3; k++) tracks[j+k]=paths[k*count+pos]
    }
    offset+=frames*210
  })
  return tracks
}
