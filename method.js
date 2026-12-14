'use strict'
;(() => {
  const frame = $('#method-player')
  const video = $('#method-video')
  const play = $('#method-play')
  const full = $('#method-full')
  const timeline = $('#method-time')
  const status = $('#method-status')
  const chapters = $$('.chapters button')
  const starts = chapters.map(button => +button.dataset.start)
  const transcript = $('#method-text')
  const src = video.getAttribute('src')
  const duration = +timeline.max
  const stamp = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
  let pendingTime = null
  let requested = false
  let started = false
  let visible = false
  let sourceReady
  let resume = false

  function sync(time = video.currentTime) {
    const active = starts.findLastIndex(start => start <= time)
    timeline.value = time
    const clock = stamp(time) + ' / ' + stamp(duration)
    $('#method-clock').value = clock
    timeline.setAttribute('aria-valuetext', clock)
    chapters.forEach((button, i) => {
      if (active === i) button.setAttribute('aria-current','step')
      else button.removeAttribute('aria-current')
      const length = (starts[i + 1] ?? duration) - starts[i]
      button.style.setProperty('--progress', i === active ? (time - starts[i]) / length : 0)
    })
  }

  function showPlaybackState() {
    if (requested) changeButton(play,'pause','Pause method video')
    else if (video.ended) changeButton(play,'rotate','Replay method video')
    else changeButton(play,'play','Play method video')
  }

  function pause() {
    requested = false
    video.pause()
    status.textContent = ''
    showPlaybackState()
  }

  async function start() {
    started = requested = true
    showPlaybackState()
    if (video.readyState < 3) status.textContent = 'Loading video…'
    if (!sourceReady) {
      sourceReady = videoURL(src).then(url => {
        if (url !== src) video.src = url
      })
    }
    await sourceReady
    if (!requested) return
    if (video.error) video.load()
    if (video.ended && pendingTime === null) video.currentTime = 0
    try {
      await video.play()
    } catch (err) {
      if (err.name !== 'AbortError') {
        pause()
        status.textContent = video.error ? 'Video unavailable. Tap to retry.' : ''
      }
    }
  }

  function seek(time) {
    sync(time)
    if (video.readyState >= 1) video.currentTime = time
    else pendingTime = time
  }

  video.onloadedmetadata = () => {
    if (pendingTime !== null) {
      video.currentTime = pendingTime
      pendingTime = null
    }
  }
  video.ontimeupdate = () => sync(pendingTime ?? video.currentTime)
  video.onwaiting = () => { if (requested) status.textContent = 'Loading video…' }
  video.onplaying = () => { status.textContent = '' }
  video.onplay = video.onpause = () => {
    requested = !video.paused
    showPlaybackState()
  }
  video.onended = () => { resume = false; pause(); sync(duration) }
  video.onerror = () => { pause(); status.textContent = 'Video unavailable. Tap to retry.' }

  play.onclick = video.onclick = () => {
    resume = false
    requested ? pause() : start()
  }
  timeline.oninput = () => {
    seek(+timeline.value)
    if (!started) start()
  }
  chapters.forEach((button, i) => button.onclick = () => {
    seek(starts[i])
    start()
    if (frame.getBoundingClientRect().top < 72) {
      frame.scrollIntoView({block:'center',behavior:reduced.matches ? 'instant' : 'smooth'})
    }
  })
  $('#transcript').onclick = () => {
    pause()
    transcript.showModal()
    transcript.scrollTop = 0
  }

  if (document.fullscreenEnabled) {
    full.onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen()
      else frame.requestFullscreen().catch(() => { video.controls = true })
    }
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement === frame) changeButton(full,'exit','Exit fullscreen')
      else changeButton(full,'full','Enter fullscreen')
    })
  } else if (video.webkitEnterFullscreen) full.onclick = () => video.webkitEnterFullscreen()
  else full.hidden = true

  // Start once when the film comes into view. Preserve a deliberate pause.
  function autoPlayback() {
    if (!visible || document.hidden) {
      if (requested) { resume = true; pause() }
      return
    }
    if (reduced.matches || navigator.connection?.saveData || $('dialog[open]')) return
    if (!started || resume) {
      resume = false
      start()
    }
  }
  let dwell
  function checkPlayback() {
    clearTimeout(dwell)
    if (!visible) return autoPlayback()
    if (!scrolling && (!started || resume)) {
      dwell = setTimeout(() => {
        if (!scrolling && (!started || resume)) autoPlayback()
      },240)
    }
  }
  onRest.add(checkPlayback)
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= .35
    checkPlayback()
  }, {threshold:[0,.35]}).observe(video)
  document.addEventListener('visibilitychange', autoPlayback)
  reduced.addEventListener('change', () => { if (reduced.matches) pause() })
  video.controls = false
  $('.player-bar',frame).hidden = false
  sync(0)
})()
