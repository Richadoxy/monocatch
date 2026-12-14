'use strict'
;(() => {
  const first = 18, contact = 54, stable = 97, last = 103, fps = 60
  const canvas = $('#sim-canvas')
  const movie = $('#sim-video')
  const slider = $('#sim-time')
  const button = $('#sim-play')
  const moments = $$('.moments button')
  const speeds = [1/3,.1,.5,1]
  const labels = ['⅓×','0.1×','0.5×','1×']
  let viewer, handle, speed = 0, frame = 47, playing = false, previousTime = 0
  function draw(next) {
    frame = Math.max(first,Math.min(next,last))
    window.setCatchFrame?.(frame)
    if (viewer) viewer.setFrame(frame)
    else if (movie.readyState && !playing) movie.currentTime = (frame - first) / 20
    const time = ((frame-first)/fps).toFixed(2) + ' s'
    $('#sim-clock').value = time
    slider.value = Math.round(frame)
    slider.setAttribute('aria-valuetext',time)
    setPressed(moments, moments[frame < contact ? 0 : frame < stable ? 1 : 2])
  }
  function stop() {
    cancelAnimationFrame(handle)
    playing = false
    movie.pause()
    changeButton(button,'play','Play simulation')
  }
  function tick(now) {
    if (!playing) return
    const next = viewer ? frame + (now - previousTime)/1000 * fps * speeds[speed] : first + movie.currentTime * 20
    previousTime = now
    draw(next)
    if (frame >= last) stop()
    else handle = requestAnimationFrame(tick)
  }
  function start() {
    if (frame >= last - .01) draw(first)
    previousTime = performance.now()
    playing = true
    changeButton(button,'pause','Pause simulation')
    if (!viewer) movie.play().catch(stop)
    handle = requestAnimationFrame(tick)
  }
  button.onclick = () => playing ? stop() : start()
  slider.oninput = () => {stop(); draw(Number(slider.value))}
  moments.forEach(moment => moment.onclick = () => {stop(); draw(Number(moment.dataset.frame))})
  $('#trail').onclick = e => {
    const visible = e.currentTarget.getAttribute('aria-pressed') !== 'true'
    viewer.setTrail(visible)
    e.currentTarget.setAttribute('aria-pressed',visible)
  }
  $('#reset').onclick = () => viewer.resetView()
  $('#sim-rate').onclick = e => {
    speed = (speed + 1) % speeds.length
    e.currentTarget.textContent = labels[speed]
    e.currentTarget.setAttribute('aria-label','Playback speed ' + labels[speed])
    movie.playbackRate = speeds[speed]*3
  }

  // The wide-angle MP4 contains the same poses at 20 fps instead of 60.
  async function fallback() {
    stop()
    viewer?.dispose()
    viewer = null
    canvas.hidden = true
    movie.hidden = false
    $('.view-tools').hidden = true
    $('#hint').textContent = 'Recorded simulation'
    movie.onloadedmetadata = () => {movie.currentTime = (frame-first)/20}
    movie.src = await videoURL('media/wide.mp4')
    movie.playbackRate = speeds[speed]*3
    movie.preload = 'auto'
    movie.load()
  }
  async function init() {
    if (location.protocol === 'file:' || !window.WebGL2RenderingContext) return fallback()
    try {
      const {createViewer} = await import('./viewer/viewer.js?v=2')
      if (!canvas.getContext('webgl2',{antialias:true,alpha:false})) return fallback()
      canvas.hidden = false
      viewer = await createViewer(canvas)
      movie.hidden = true
      $('.view-tools').hidden = false
      $('#hint').textContent = 'Drag to rotate · Scroll or pinch to zoom'
      canvas.addEventListener('webglcontextlost',fallback,{once:true})
      draw(frame)
    } catch {
      fallback()
    }
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return
    observer.disconnect()
    init()
  },{rootMargin:'420px'})
  draw(frame)
  observer.observe($('#replay'))
  new IntersectionObserver(([entry]) => { if (!entry.isIntersecting && playing) stop() }).observe($('#replay'))
  document.addEventListener('visibilitychange', () => {if (document.hidden && playing) stop()})
})()
