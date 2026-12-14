'use strict'
;(() => {
  const host = document.getElementById('height-plot')
  const range = document.getElementById('sim-time')
  if (!host || !range) return

  // Die center, world Z in mm, from replay.bin at 60 Hz starting on frame 18.
  const z = [1519,1518,1519,1518,1552,1583,1611,1637,1660,1680,1697,1712,1724,1733,1740,1744,1745,1743,1739,1732,1722,1709,1694,1676,1655,1632,1606,1577,1545,1511,1474,1434,1391,1346,1298,1267,1249,1246,1247,1246,1248,1251,1255,1259,1262,1264,1262,1259,1256,1252,1250,1247,1244,1245,1243,1242,1240,1238,1236,1236,1235,1235,1234,1234,1234,1235,1235,1235,1235,1235,1235,1236,1236,1236,1236,1236,1236,1236,1236,1236,1237,1237,1237,1237,1238,1238]
  const navy = '#0e437c', orange = '#e85f3a'
  const y = mm => 164 - (mm - 1200) * .21
  let frame = +range.value, width, point, value
  const x = i => 32 + i * (width - 46) / 85
  host.setAttribute('role','slider')
  host.setAttribute('aria-label','Replay time and object height')
  host.setAttribute('aria-valuemin',18)
  host.setAttribute('aria-valuemax',103)
  host.tabIndex = 0
  host.style.cssText += ';cursor:ew-resize;touch-action:pan-y;user-select:none'

  window.setCatchFrame = next => {
    frame = Math.max(18,Math.min(103,next))
    const t = frame - 18, i = Math.floor(t)
    const h = z[i] + ((z[i+1] ?? z[i]) - z[i]) * (t-i)
    point.setAttribute('transform',`translate(${x(t)} ${y(h)})`)
    value.textContent = (h/1000).toFixed(3) + ' m'
    host.setAttribute('aria-valuenow',frame.toFixed(2))
    host.setAttribute('aria-valuetext',`${(t/60).toFixed(2)} seconds, ${value.textContent}`)
  }

  function plot() {
    width = Math.max(240,host.clientWidth)
    const line = `M${z.map((h,i)=>x(i).toFixed(2)+','+y(h)).join(' ')}`
    const contact = x(36)
    host.innerHTML = `<svg viewBox="0 0 ${width} 210" width="100%" aria-hidden="true" style="display:block;font-variant-numeric:tabular-nums" fill="#5a6074" font-size="13">
      <text y="17" font-weight="550" fill="${navy}">Object height (m)</text>
      <text x="${width-1}" y="17" text-anchor="end" fill="${navy}" font-weight="650" font-size="16"></text>
      ${[1200,1400,1600,1800].map(h=>`<path d="M32 ${y(h)}H${width-14}" stroke="#d9dee7"/><text y="${y(h)+4}">${h/1000}</text>`).join('')}
      ${[0,12,24,36,48,60,72,84].filter((_,i)=> width>300||i%2===0).map(i=>`<text x="${x(i)}" y="182" text-anchor="middle">${(i/60).toFixed(1)}</text>`).join('')}
      <text x="${width/2+9}" y="204" text-anchor="middle">Time (s)</text>
      <path d="${line}V164H32Z" fill="${navy}" opacity=".055"/>
      <path d="${line}" fill="none" stroke="${navy}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M${contact} 38V164" stroke="${orange}" stroke-dasharray="4 4"/>
      <text x="${contact+7}" y="55" fill="#ad4224">First contact</text>
      <circle cx="${contact}" cy="${y(z[36])}" r="4" fill="white" stroke-width="2" stroke="${orange}"/>
      <g><circle r="11" fill="${orange}" opacity=".18"/><circle r="6" fill="${orange}" stroke="white" stroke-width="2"/></g>
    </svg>`
    value = host.querySelectorAll('text')[1]
    point = host.querySelector('g')
    window.setCatchFrame(frame)
  }
  plot()
  new ResizeObserver(plot).observe(host)
  function seek(f) {
    range.value = Math.round(f)
    range.dispatchEvent(new Event('input',{bubbles:true}))
  }
  function drag(e) {
    const rect = host.firstChild.getBoundingClientRect()
    seek(18 + ((e.clientX - rect.left) * width / rect.width - 32) * 85 / (width - 46))
  }
  host.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    host.setPointerCapture(e.pointerId)
    drag(e)
  }
  host.onpointermove = e => { if (host.hasPointerCapture(e.pointerId)) drag(e) }
  host.onkeydown = e => {
    const jump = {ArrowLeft:-1, ArrowDown:-1, ArrowRight:1, ArrowUp:1, PageUp:6, PageDown:-6, Home:-85, End:85}[e.key]
    if (jump) { e.preventDefault(); seek(frame + jump) }
  }
})()
