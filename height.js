'use strict'
// Height in metres, sampled from the same object poses as the 3D replay.
function createHeightPlot(host, range) {
  const y = h => 133 - (h - 1) * 110
  const x = i => 32 + (width - 48) * i / duration
  let z, frame = 0, width, point, value, duration, takes, active, compare
  host.setAttribute('role','slider')
  host.setAttribute('aria-label','Replay time and object height')
  host.setAttribute('aria-valuemin',0)
  host.tabIndex = 0

  function setFrame(next) {
    frame = Math.max(0, Math.min(z.length - 1, next))
    const i = Math.floor(frame)
    const h = z[i] + ((z[i+1] ?? z[i]) - z[i]) * (frame - i)
    point.setAttribute('transform',`translate(${x(frame)} ${y(h)})`)
    value.textContent = h.toFixed(3) + ' m'
    host.setAttribute('aria-valuenow',frame.toFixed(2))
    host.setAttribute('aria-valuetext',`${(frame/60).toFixed(2)} seconds, ${value.textContent}`)
  }

  function plot() {
    if (!takes) return
    width = Math.max(220,host.clientWidth)
    const path = heights => 'M'+heights.map((h,i)=>x(i).toFixed(2)+','+y(h).toFixed(2)).join(' ')
    const {contact} = takes[active]
    const other = compare ? takes.filter((_,i)=>i!==active) : []
    const tick = width < 335 ? 36 : 24
    const times = Array.from({length:1+Math.floor(duration/tick)},(_,i)=>tick*i)
    host.innerHTML = `<svg viewBox="0 0 ${width} 178" width="100%" aria-hidden="true" fill="var(--muted)" font-size="12">
      <text y="16" font-weight="550" font-size="14" fill="var(--ink)">Object height (m)</text>
      <text x="${width-1}" y="16" text-anchor="end" fill="var(--primary)" font-weight="620" font-size="16"></text>
      ${[1,1.2,1.4,1.6,1.8].map(h=>`<path d="M32 ${y(h)}H${width-16}" stroke="var(--grid)"/><text y="${y(h)+4}">${h.toFixed(1)}</text>`).join('')}
      ${times.map(i=>`<text x="${x(i)}" y="150" text-anchor="middle">${(i/60).toFixed(1)}</text>`).join('')}
      <text x="${width/2+7}" y="173" text-anchor="middle">Time (s)</text>
      <path d="${path(z)}V133H32Z" fill="var(--accent)" opacity=".048"/>
      ${other.map(t=>`<path d="${path(t.height)}" stroke="var(--comparison)" opacity=".53" stroke-width="1.45" fill="none"/>`).join('')}
      <path d="${path(z)}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M${x(contact)} 39V133" stroke="var(--primary)" stroke-dasharray="3 4"/>
      <text x="${x(contact)+6}" y="50" fill="var(--primary)">First contact</text>
      <circle cx="${x(contact)}" cy="${y(z[contact])}" r="3.5" fill="var(--card)" stroke-width="2" stroke="var(--primary)"/>
      <g><circle r="10" fill="var(--accent)" opacity=".2"/><circle r="6" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/></g>
    </svg>`
    value = host.querySelectorAll('text')[1]
    point = host.querySelector('g')
    setFrame(frame)
  }
  new ResizeObserver(plot).observe(host)
  function seek(f) {
    range.value = Math.round(f)
    range.dispatchEvent(new Event('input',{bubbles:true}))
  }
  function drag(e) {
    const rect = host.firstChild.getBoundingClientRect()
    seek(((e.clientX - rect.left) * width / rect.width - 32) * duration / (width - 48))
  }
  host.onpointerdown = e => {
    if (!z || !e.isPrimary || e.button !== 0) return
    host.setPointerCapture(e.pointerId)
    drag(e)
  }
  host.onpointermove = e => { if (host.hasPointerCapture(e.pointerId)) drag(e) }
  host.onkeydown = e => {
    if (!z) return
    const jump = {ArrowLeft:-1, ArrowDown:-1, ArrowRight:1, ArrowUp:1, PageUp:6, PageDown:-6, Home:-duration, End:duration}[e.key]
    if (jump) { e.preventDefault(); seek(frame + jump) }
  }
  return {
    setFrame,
    setTake(recordings, index, showOthers) {
      takes = recordings
      active = index
      compare = showOthers
      z = takes[active].height
      // Keep a common time axis when switching between throws of the same object.
      duration = Math.max(...takes.map(t => t.frames - 1))
      host.setAttribute('aria-valuemax',z.length - 1)
      plot()
    }
  }
}
