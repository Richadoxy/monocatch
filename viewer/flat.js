// Orthographic fallback. All coordinates use metres in the local Z-up frame.
const project = (x,y,z) => [.916*x-.4*y, -.16*x-.366*y-.917*z, -.367*x-.84*y+.4*z]
const mix = (a,b,t) => a.map((v,i) => v+(b[i]-v)*t)
// Lightweight projected finishes during startup or when WebGL is unavailable.
const enamel = ['#a3adb9','#f9fbfc','#c4cbd4']
const aluminium = ['#6d7682','#cbd1d7','#fafbfc','#abb4be','#78828f']
const graphite = ['#3a434e','#84909c','#404957']
const silicone = ['#646d78','#929aa5','#525b66']
const fingers = [[8,13,18,23],[9,14,19,24,28],[10,15,20,25],[11,16,21,26],[12,17,22,27]]
function point(take, i, body = 29) {
  const p = take.samples, j = 210*i+body*7
  return project(p[j],p[j+1],p[j+2])
}

export function createViewer(canvas, thumbnail) {
  const ctx = canvas.getContext('2d')
  let take, image, frame = 0, paths = [], selected = 0, trail = true, compare = false
  let center, size, disposed = false

  function fit(takes) {
    let left = 0, right = 0, top = -1.4, bottom = -.72
    function include([x,y]) {
      left = Math.min(left,x); right = Math.max(right,x)
      top = Math.min(top,y); bottom = Math.max(bottom,y)
    }
    paths = takes.map(t => {
      for (let f=0; f<t.frames; f++) {
        include(point(t,f))
        if (!t.pathOnly && f%6===0) for (let b=0;b<29;b++) include(point(t,f,b))
      }
      return Array.from({length:Math.min(t.frames,t.contact+1)},(_,f)=>point(t,f))
    })
    center = [(left+right)/2,(top+bottom)/2]
    size = [right-left+.32,bottom-top+.26]
  }
  function stroke(points,color,width,dashes=[]) {
    ctx.beginPath()
    for (const [x,y] of points) ctx.lineTo(x,y)
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dashes); ctx.stroke()
  }
  function shadow(p,rx,ry,opacity) {
    ctx.save(); ctx.translate(p[0],p[1]); ctx.scale(rx,ry)
    const shade = ctx.createRadialGradient(0,0,0,0,0,1)
    shade.addColorStop(0,'rgba(54,77,117,'+opacity+')'); shade.addColorStop(1,'rgba(54,77,117,0)')
    ctx.fillStyle = shade; ctx.fillRect(-1,-1,2,2); ctx.restore()
  }
  function draw() {
    if (disposed || !take || !canvas.clientWidth || !canvas.clientHeight) return
    const ratio = Math.min(2,window.devicePixelRatio||1)
    const w = Math.round(canvas.clientWidth*ratio), h = Math.round(canvas.clientHeight*ratio)
    if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h }
    const scale = Math.min(w/size[0],h/size[1]), px = ratio/scale
    ctx.setTransform(1,0,0,1,0,0); ctx.fillStyle='#E9ECF1'; ctx.fillRect(0,0,w,h)
    ctx.setTransform(scale,0,0,scale,w/2-scale*center[0],h/2-scale*center[1])
    ctx.lineCap = ctx.lineJoin = 'round'
    const grid = ctx.createLinearGradient(0,-1.33,0,-.5)
    grid.addColorStop(0,'#69758A00'); grid.addColorStop(1,'#69758A48')
    for (let k=-20;k<=20;k++) {
      const a = k*.15
      stroke([project(a,-3,.8),project(a,3,.8)],grid,.85*px)
      stroke([project(-3,a,.8),project(3,a,.8)],grid,.85*px)
    }
    if (trail) {
      if (compare) paths.forEach((path,i) => {
        if (i!==selected) stroke(path,'#64718690',Math.max(1.5*px,.004),[.016,.014])
      })
      stroke(paths[selected],'#4B6989',Math.max(2*px,.006),[.022,.018])
    }
    const f = Math.min(take.frames-1,Math.max(0,frame)), a = Math.floor(f), b = Math.ceil(f)
    const pts = Array.from({length:30},(_,i)=>mix(point(take,a,i),point(take,b,i),f-a))
    const items = [], wrist = pts[7], palm = mix(wrist,pts[8],.78)
    shadow(pts[0],.26,.098,.28)
    for (let i=2;i<=7;i++) shadow([pts[i][0],pts[0][1]-.08*i/7],.24,.09,.055)
    function link(p,q,width,colors=enamel) {
      items.push({z:(p[2]+q[2])/2, paint() {
        const x=(p[0]+q[0])/2, y=(p[1]+q[1])/2
        const angle = Math.atan2(q[1]-p[1],q[0]-p[0])
        let dx = -Math.sin(angle)*width/2, dy = Math.cos(angle)*width/2
        if (dx+dy<0) {dx=-dx;dy=-dy}
        const g = ctx.createLinearGradient(x-dx,y-dy,x+dx,y+dy)
        colors.forEach((c,i) => g.addColorStop(i/(colors.length-1),c))
        stroke([p,q],'#737e89',width+1.7*px)
        stroke([p,q],g,width)
      }})
    }
    for (let i=0; i<7; i++) link(pts[i],pts[i+1],.118-i*.006)
    for (const i of [2,4,6]) link(pts[i],pts[i],.107-i*.005)
    link(wrist,palm,.078,aluminium)
    link(mix(wrist,palm,.7),palm,.089,graphite)
    link(palm,pts[8],.073)
    for (const chain of fingers) {
      link(palm,pts[chain[0]],.028,aluminium)
      chain.slice(1).forEach((id,i)=>link(pts[chain[i]],pts[id],i===0?.021:.016,aluminium))
      const tip = pts[chain.at(-1)]
      link(tip,mix(pts[chain.at(-2)],tip,1.42),.018,silicone)
    }
    const [x,y,z] = pts[29], s = Math.max(.091, 17*px)
    if (image) items.push({z,paint:()=>ctx.drawImage(image,x-s/2,y-s/2,s,s)})
    items.sort((u,v)=>u.z-v.z).forEach(item=>item.paint())
  }
  const resize = new ResizeObserver(draw)
  resize.observe(canvas)
  return {
    async loadObject(id) {
      const icon = new Image()
      icon.src = thumbnail(id)
      await icon.decode()
      return icon
    },
    setObject(icon) { image=icon; draw() },
    setTake(takes,index) { fit(takes); selected=index; take=takes[index]; frame=0; draw() },
    setFrame(n) { frame=n; draw() },
    setTrail(visible) { trail=visible; draw() },
    setCompare(visible) { compare=visible; draw() },
    dispose() { disposed=true; resize.disconnect(); paths=[]; take=image=null }
  }
}
