// node viewer/verify-throws.mjs from the repository root, Node with DecompressionStream
import {readFileSync as read} from 'node:fs'
import {strict as assert} from 'node:assert'
const moduleURL = 'data:text/javascript;base64,'+read('viewer/runs.js').toString('base64')
const {decodeThrow} = await import(moduleURL)
let count=0,frames=0
for (const item of JSON.parse(read('viewer/catalog.json'))) {
 const data=read('viewer/runs/'+item.id+'.bin')
 const truth = new Int16Array(data.buffer,data.byteOffset,data.byteLength/2)
 for(const [i,meta] of item.takes.entries()) {
   const binary=read('viewer/throws/'+item.id+'-'+i+'.mct')
   const arr=await decodeThrow(new Response(binary),item.takes,i)
   assert.equal(truth.length,arr.length)
   let n=0
   for(const [j,t] of item.takes.entries()) {
     if(i===j)assert.deepEqual(arr.subarray(n,n+t.frames*210),truth.subarray(n,n+t.frames*210))
     else for(let k=n+203;k<n+t.frames*210;k+=210) for(let c=0;c<3;c++)assert.equal(arr[k+c],truth[k+c])
     n+=210*t.frames
   }
   count++;frames+=meta.frames
 }
}
console.log(count,'captures,',frames,'frames and all path positions identical')
