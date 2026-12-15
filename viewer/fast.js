// First-pass WebGL renderer. The small meshes use the same Z-up frame,
// link poses and orthographic projection as the full Three.js scene.
const vertex = `#version 300 es
layout(location=0) in vec4 p;
layout(location=1) in vec3 n;
layout(location=2) in vec4 c;
uniform vec3 pose[30], eye, origin, right, up;
uniform vec4 q[30];
uniform bool shadow;
out vec3 world, normal;
out vec4 tint;
flat out float kind;
vec3 rotate(vec4 r, vec3 v) {
  return v+2.*cross(r.xyz,cross(r.xyz,v)+r.w*v);
}
void main(){
  kind=p.w;
  tint=c;
  world=p.xyz;
  normal=n;
  if(kind>=0.){
    int i=int(p.w);
    world=rotate(q[i],p.xyz)+pose[i];
    normal=rotate(q[i],n);
    if(shadow){
      kind=-4.;
      world.xy+=vec2(.466,.591)*(world.z-.799);
      world.z=.799;
    }
  }else if(kind < -1.){
    vec3 side=cross(n,eye);
    world+=side*(c.x/max(.00001,length(side)));
  }
  vec3 d=world-origin;
  gl_Position=vec4(dot(d,right),dot(d,up),-dot(d,eye)*.17,1.);
  if(kind == -2.)gl_Position.z=.99;
}`
const fragment = `#version 300 es
precision highp float;
uniform vec3 eye, pose[30];
in vec3 world, normal;
in vec4 tint;
flat in float kind;
out vec4 result;
void main(){
  vec3 bg=vec3(233.,236.,241.)/255.;
  if(kind == -1.||kind == -4.){
    vec2 p=world.xy*6.66667;
    vec2 w=abs(fract(p+.5)-.5)/max(fwidth(p),vec2(.001));
    float g=1.-smoothstep(.12,.9,min(w.x,w.y));
    float fade=1.-smoothstep(.4,1.9,length(world.xy+vec2(.56,-.28)));
    float s=.22*exp(-68.*dot(world.xy,world.xy));
    if(kind == -4.)s+=.19;
    result=vec4(mix(bg,vec3(.41,.46,.54),g*fade*.14+s),1.);
  }else if(kind < -1.){
    if(kind == -3. && (fract(tint.y*24.4)>.54||distance(world,pose[29])<.06))discard;
    result=vec4(kind == -3. ? vec3(.294,.412,.537) : vec3(.628,.661,.714),1.);
  }else{
    vec3 N=normalize(normal), R=reflect(-eye,N);
    float a=max(0.,dot(N,vec3(-.37,-.47,.798)));
    float b=max(0.,dot(N,vec3(.961,.27,.056)));
    float m=tint.a;
    vec3 light=vec3(.73,.73,.739)+a*vec3(.41,.408,.393)+b*vec3(.26,.27,.30);
    float strips=pow(abs(dot(R,vec3(-.79,.27,.55))),12.)+.75*pow(abs(dot(R,vec3(.24,-.81,.535))),16.);
    float highlight=pow(max(0.,dot(R,vec3(-.37,-.47,.798))),28.);
    vec3 studio=vec3(.63,.655,.70)+(.24*R.z+.15*a)+strips*.57;
    vec3 color=tint.rgb*mix(light,studio,m)+(.05+.35*m)*highlight;
    color+=pow(1.-clamp(dot(N,eye),0.,1.),4.)*vec3(.11,.14,.17);
    result=vec4(color,1.);
  }
}`

const palette=[0xe4e6ea,0xadb3b9,0x707781,0xafb5bc,0x707781,0x6f7a85,0xfc9d12,0x161722,
               0xc1c6cc,0xb1b6bc,0xd4d9df,0xc3c7cf]
const center=[-.93,.38,1.345], offset=[-1.25,-3.21,1.42]
const radius=Math.hypot(...offset)
const clamp=(x,min,max)=>Math.max(min,Math.min(x,max))
const add=(a,b,s=1)=>a.map((x,i)=>x+b[i]*s)

export function createViewer(canvas,buffer,loadAsset) {
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:false})
  const program=gl.createProgram()
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader=gl.createShader(type)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) {
    const message=gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(message)
  }
  gl.useProgram(program)
  gl.clearColor(233/255,236/255,241/255,1)
  gl.enable(gl.DEPTH_TEST)
  const loc=name=>gl.getUniformLocation(program,name)
  const pos=loc('pose[0]'), rot=loc('q[0]'), X=loc('right'), Y=loc('up'), Z=loc('eye'), O=loc('origin'), shadow=loc('shadow')
  const poses=new Float32Array(90), quats=new Float32Array(120)
  const list=[], indices=[]
  function mesh() {
    const vao=gl.createVertexArray()
    gl.bindVertexArray(vao)
    function upload(type,array) {
      const handle=gl.createBuffer()
      gl.bindBuffer(type,handle)
      gl.bufferData(type,array,gl.STATIC_DRAW)
      return handle
    }
    const verts=upload(gl.ARRAY_BUFFER,new Float32Array(list))
    const faces=upload(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(indices))
    const count=indices.length
    for(let i=0;i<3;i++){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,i===1?3:4,gl.FLOAT,false,44,[0,16,28][i])
    }
    gl.bindVertexArray(null)
    list.length=indices.length=0
    return {
      draw(){
        gl.bindVertexArray(vao)
        gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0)
      },
      dispose(){
        gl.deleteVertexArray(vao)
        gl.deleteBuffer(verts)
        gl.deleteBuffer(faces)
      }
    }
  }

  // Merge all material groups into a single indexed draw. Position.w
  // stores the body id. Negative values are reserved for grid and paths.
  let cursor=4
  const count=new DataView(buffer).getUint32(0,true)
  let arm, die, object
  for(let i=0;i<count;i++){
    const [body,material,n,k]=new Uint32Array(buffer,cursor,4)
    if(body===29 && !arm)arm=mesh()
    const base=list.length/11
    cursor+=16
    const p=new Int16Array(buffer,cursor,3*n)
    const normal=new Int8Array(buffer,cursor+6*n,3*n)
    cursor=(cursor+9*n+1)&~1
    const tri=new Uint16Array(buffer,cursor,k)
    cursor=(cursor+2*k+3)&~3
    const id=body<7?10:material!==1?material:body===7?9:body>=23?11:body<=12||body===14?8:1
    const rgb=palette[id], metal=[.09,.813,.018,.76,.018,.752,.186,.13,.84,.83,.117,.845][id]
    for(let j=0;j<3*n;j+=3) {
      list.push(p[j]*1e-5,p[j+1]*1e-5,p[j+2]*1e-5,body,
        normal[j],normal[j+1],normal[j+2],(rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255,metal)
    }
    for(const index of tri)indices.push(base+index)
  }
  if(!arm)arm=mesh()
  die=mesh()
  for(const x of [-4,4])for(const y of [-4,4])list.push(x,y,.799,-1,0,0,0,0,0,0,0)
  indices.push(0,1,2,1,2,3)
  const ground=mesh()

  function model(data) {
    const view=new DataView(data)
    if(view.getUint32(0)!==0x4d434f31)throw new Error('Invalid object')
    const n=view.getUint16(4,true), p=new Int16Array(data,22,n*8)
    const colors=new Uint8Array(data,22+16*n,3*n)
    const tri=new Uint16Array(data,22+19*n+n%2)
    const channel=i=>Math.pow(colors[i]/255,.455)
    for(let i=0;i<n;i++){
      const j=i*8
      list.push(p[j]/750000,p[j+1]/750000,p[j+2]/750000,29,p[j+3],p[j+4],p[j+5],
        channel(i*3),channel(i*3+1),channel(i*3+2),.045)
    }
    for(const index of tri)indices.push(index)
    return mesh()
  }
  function path({samples,contact},active) {
    const width=active ? .0036 : .0025
    let prev, distance=0
    for(let f=3;f<contact;f++){
      const i=f*210+203
      const p=samples.subarray(i,i+3)
      const tangent=add(samples.subarray(i+210,i+213),samples.subarray(i-210,i-207),-1)
      if(prev) {
        distance+=Math.hypot(...add(p,prev,-1))
        const j=list.length/11
        indices.push(j-2,j-1,j,j-1,j+1,j)
      }
      for(const sign of [-1,1])list.push(...p,active?-3:-2,...tangent,width*sign,distance,0,0)
      prev=p
    }
  }
  let take, selected, others, trail=true, compare=false, disposed=false
  let target, yaw, pitch, zoom, following, eye, right, up, width, height, unit
  function basis(){
    const a=Math.cos(yaw), b=Math.sin(yaw), c=Math.cos(pitch), d=Math.sin(pitch)
    right=[-b,a,0]
    up=[-a*d,-b*d,c]
    eye=[a*c,b*c,d]
  }
  function resetView(){
    target=center.slice()
    yaw=Math.atan2(offset[1],offset[0])
    pitch=Math.asin(offset[2]/radius)
    zoom=1
    following=false
    basis()
    draw()
  }
  function draw(){
    if(disposed || !take)return
    if(following)target=Array.from(poses.subarray(87))
    gl.uniform3fv(X,right.map(v=>v*2*zoom/(width*unit)))
    gl.uniform3fv(Y,up.map(v=>v*2*zoom/(height*unit)))
    gl.uniform3fv(Z,eye)
    gl.uniform3fv(O,target)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    gl.depthMask(false)
    ground.draw()
    gl.uniform1i(shadow,1)
    arm.draw()
    gl.uniform1i(shadow,0)
    gl.depthMask(true)
    if(trail){
      if(compare)others.draw()
      selected.draw()
    }
    arm.draw()
    const model=object||die
    model.draw()
  }
  function resize(){
    if(disposed)return
    width=Math.max(1,canvas.clientWidth)
    height=Math.max(1,canvas.clientHeight)
    unit=Math.max(1.38/height,2.36/width)
    const d=Math.min(devicePixelRatio||1,2,Math.sqrt(2e6/(width*height)))
    canvas.width=Math.round(width*d)
    canvas.height=Math.round(height*d)
    gl.viewport(0,0,canvas.width,canvas.height)
    draw()
  }
  function setFrame(f){
    if(!take || disposed)return
    const {frames,samples:s}=take
    f=clamp(f,0,frames-1)
    const left=Math.floor(f)*210,right=Math.min(left+210,(frames-1)*210),a=f%1
    for(let b=0;b<30;b++){
      const i=left+b*7,j=right+b*7,k=4*b
      let dot=0
      for(let h=3;h<7;h++)dot+=s[i+h]*s[j+h]
      for(let h=0;h<3;h++)poses[3*b+h]=s[i+h]*(1-a)+s[j+h]*a
      // Adjacent 60 Hz samples have small angular separations. Normalize
      // the interpolated quaternions after choosing the shorter arc.
      for(let h=0;h<4;h++)quats[k+h]=s[i+h+3]*(1-a)+s[j+h+3]*(dot<0?-a:a)
      const norm=Math.hypot(quats[k],quats[k+1],quats[k+2],quats[k+3])||1
      for(let h=0;h<4;h++)quats[k+h]/=norm
    }
    gl.uniform3fv(pos,poses)
    gl.uniform4fv(rot,quats)
    draw()
  }

  const pointers=new Map()
  const events=new AbortController()
  canvas.style.touchAction='none'
  function on(name,fn){
    canvas.addEventListener(name,fn,{signal:events.signal,passive:false})
  }
  function dolly(factor,x,y){
    const old=zoom
    zoom=clamp(zoom*factor,.55,10)
    if(!following){
      const r=canvas.getBoundingClientRect(), t=(1/old-1/zoom)*unit
      target=add(add(target,right,(x-r.left-width/2)*t),up,(r.top+height/2-y)*t)
    }
  }
  on('contextmenu',e=>e.preventDefault())
  on('wheel',e=>{
    e.preventDefault()
    dolly(Math.exp(-e.deltaY*(e.deltaMode? .017:.001)),e.clientX,e.clientY)
    draw()
  })
  on('pointerdown',e=>{
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,e)
  })
  on('lostpointercapture',e=>pointers.delete(e.pointerId))
  on('pointermove',e=>{
    const prev=pointers.get(e.pointerId)
    if(!prev)return
    const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY
    pointers.set(e.pointerId,e)
    const other=[...pointers.values()].find(p=>p!==e)
    if(other){
      const dist=p=>Math.max(1,Math.hypot(other.clientX-p.clientX,other.clientY-p.clientY))
      dolly(dist(e)/dist(prev),(e.clientX+other.clientX)/2,(e.clientY+other.clientY)/2)
    }else if(e.buttons===2||e.shiftKey){
      if(!following)target=add(add(target,right,-dx*unit/zoom),up,dy*unit/zoom)
    }else{
      const scale=2*Math.PI/height
      yaw-=dx*scale
      pitch=clamp(pitch+dy*scale,.01*Math.PI,Math.PI/2-.00001)
      basis()
    }
    draw()
  })
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  resetView()
  return {
    async loadObject(id) {
      if(id==='D00')return null
      const {data}=await loadAsset(id)
      if(disposed)return null
      return model(data)
    },
    discard:asset=>asset?.dispose(),
    setObject(asset){object?.dispose();object=asset},
    setTake(takes,index){
      take=takes[index]
      selected?.dispose()
      others?.dispose()
      path(take,true)
      selected=mesh()
      takes.forEach((item,i)=>{if(i!==index)path(item,false)})
      others=mesh()
      setFrame(0)
    },
    setCompare(on){compare=on;draw()},
    setTrail(on){trail=on;draw()},
    setFollow(on){
      if(!on)return resetView()
      following=true
      zoom=3.8
      draw()
    },
    setFrame,resetView,
    getView(){return {position:add(target,eye,radius),target:target.slice(),zoom,following,dragging:!!pointers.size}},
    dispose(){
      if(disposed)return
      disposed=true
      observer.disconnect()
      events.abort()
      for(const item of [arm,die,ground,object,selected,others])item?.dispose()
      gl.deleteProgram(program)
    }
  }
}
