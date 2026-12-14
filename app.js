'use strict'
const $ = (s, root = document) => root.querySelector(s)
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s))
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const setPressed = (buttons, current) => buttons.forEach(b => b.setAttribute('aria-pressed', b === current))
function changeButton(button, symbol, label) {
  button.setAttribute('aria-label', label)
  $('use',button).setAttribute('href','#i-' + symbol)
}

// Real robot counts per ten hand throws, Table III of the manuscript.
const trials = [
  ['duck', 'Toy duck', 6, 5], ['red', 'Red sandbag', 9, 9], ['pink', 'Pink ball', 6, 5],
  ['die', 'PLA die', 8, 7], ['green', 'Green knob', 6, 5], ['eggplant', 'Eggplant sandbag', 9, 9],
  ['head', 'Toy figure head', 7, 6], ['wood', 'Wooden block', 8, 6], ['yellow', 'Yellow block', 7, 7],
  ['gray', 'Gray cylinder', 7, 5], ['brown', 'Brown sandbag', 8, 8], ['nut', 'Nut and bolt', 7, 6]
]
const mediaPath = 'media/trials/'
const nav = $('#nav')
const menu = $('.hamburger')
const links = $$('nav a')
const sections = links.map(el => $(el.hash))
function openMenu(on) {
  nav.classList.toggle('open', on)
  menu.setAttribute('aria-expanded', on)
  changeButton(menu, on ? 'close' : 'menu', on ? 'Close navigation' : 'Open navigation')
}
menu.onclick = () => openMenu(!nav.classList.contains('open'))
document.addEventListener('click', e => {
  if (!menu.contains(e.target) && nav.classList.contains('open')) openMenu(false)
})
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && nav.classList.contains('open')) {
    openMenu(false)
    menu.focus()
  }
})
function highlightSection() {
  $('#header').classList.toggle('scrolled', scrollY > 24)
  const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2
  const active = atEnd ? links.length - 1 : sections.findLastIndex(s => s.getBoundingClientRect().top <= innerHeight * .36)
  links.forEach((link,i) => {
    if (active === i) link.setAttribute('aria-current','location')
    else link.removeAttribute('aria-current')
  })
}
addEventListener('scroll',highlightSection,{passive:true})
addEventListener('resize',highlightSection)
highlightSection()

const gallery = $('#gallery')
const sandbags = new Set(['red','eggplant','brown'])
gallery.innerHTML = trials.map(([id,name],i) =>
  '<button class="clip" data-clip="' + i + '" aria-label="Play ' + name + '" aria-haspopup="dialog">' +
    '<img alt="" src="' + mediaPath + id + '.webp" loading="lazy" width="960" height="720">' +
    '<video muted loop playsinline preload="none" aria-hidden="true" data-src="media/preview/' + id + '.mp4"></video>' +
    '<span class="clip-name">' + name + '</span><span class="video-btn">' + icon('play') + '</span></button>'
).join('')
const filters = $$('#filters button')
filters.forEach(filter => filter.onclick = () => {
  setPressed(filters,filter)
  const category = filter.dataset.filter
  Array.from(gallery.children).forEach((clip,i) => {
    const group = sandbags.has(trials[i][0]) ? 'sandbags' : 'rigid'
    clip.hidden = category !== 'all' && category !== group
  })
  refreshPreviews()
})

for (const dialog of $$('dialog')) {
  $('.close',dialog).onclick = () => dialog.close()
  dialog.addEventListener('click', e => {
    const bounds = dialog.getBoundingClientRect()
    if (e.target === dialog && (e.clientX < bounds.left || e.clientX > bounds.right ||
        e.clientY < bounds.top || e.clientY > bounds.bottom)) dialog.close()
  })
}
$('#read').onclick = () => {
  $('#abstract').showModal()
  $('#abstract').scrollTop = 0
}

// The two camera cuts are matched in time. The external stream sets the clock.
const player = $('#player')
const feed = $('#feeds')
const camera = $('#external')
const tracking = $('#tracking')
const slider = $('#seek')
const streams = [camera,tracking]
let current = 0, continuous = false, rate = 1, wantsPlay = false
const statusText = $('#playback-status')
// GitHub Pages serves byte ranges. For simple local servers without range
// support a blob URL preserves frame seeking.
const clips = new Map()
function videoURL(path) {
  if (location.protocol === 'file:' || location.hostname.endsWith('.github.io')) return Promise.resolve(path)
  if (!clips.has(path)) {
    clips.set(path, fetch(path).then(response => {
      if (!response.ok) throw new Error('Unable to load ' + path)
      return response.blob()
    }).then(blob => URL.createObjectURL(blob)).catch(() => {
      clips.delete(path)
      return path
    }))
  }
  return clips.get(path)
}
// Load the short slow-motion crops only while the grid is in view.
const previewButton = $('#pause-previews')
const previews = $$('.clip video')
const visible = new Set()
let paused = reduced.matches || !!navigator.connection?.saveData
function refreshPreviews() {
  changeButton(previewButton, paused ? 'play' : 'pause', paused ? 'Play previews' : 'Pause previews')
  for (const video of previews) {
    if (paused || !visible.has(video) || video.parentElement.hidden || player.open || document.hidden) {
      video.pause()
    } else if (video.paused) {
      if (!video.src) {
        video.muted = true
        video.onplaying = () => video.classList.add('ready')
        video.src = video.dataset.src
      }
      video.play().catch(() => {})
    }
  }
}
const previewObserver = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (e.isIntersecting) visible.add(e.target)
    else visible.delete(e.target)
  }
  refreshPreviews()
})
previews.forEach(video => previewObserver.observe(video))
previewButton.onclick = () => { paused = !paused; refreshPreviews() }
document.addEventListener('visibilitychange', refreshPreviews)
reduced.addEventListener('change', e => { paused = e.matches; refreshPreviews() })
refreshPreviews()

// Let the browser stream byte ranges. Only request the second video if it is shown.
function releaseStream(video) {
  delete video.dataset.path
  video.removeAttribute('src')
  video.load()
}
async function loadStream(video, path) {
  video.preload = 'auto'
  video.dataset.path = path
  const src = await videoURL(path)
  if (player.open && video.dataset.path === path) video.src = src
}
function activeStreams() {
  return feed.dataset.view === 'external' ? [camera] : streams
}
function updatePlayback() {
  if (!player.open) return
  const active = activeStreams()
  if (active.some(v => v.error)) {
    pauseClip()
    statusText.textContent = 'Video unavailable. Tap to retry.'
    return
  }
  if (active.some(v => v.readyState < 3 && !v.ended)) {
    if (wantsPlay && active.length > 1) streams.forEach(v => v.pause())
    statusText.textContent = 'Loading video…'
    return
  }
  statusText.textContent = ''
  if (!wantsPlay) return
  active.forEach(v => {
    v.playbackRate = rate
    if (v.paused) v.play().catch(err => {
      if (err.name !== 'AbortError') pauseClip()
    })
  })
}
function selectView() {
  if (feed.dataset.view === 'external') tracking.pause()
  else if (!tracking.dataset.path) {
    loadStream(tracking, mediaPath + trials[current][0] + '-track.mp4')
  } else if (tracking.readyState && Math.abs(tracking.currentTime - camera.currentTime) > .035) {
    tracking.currentTime = camera.currentTime
  }
  updatePlayback()
}
tracking.onloadedmetadata = () => { tracking.currentTime = camera.currentTime }
streams.forEach(video => {
  video.oncanplay = video.onwaiting = video.onerror = video.onseeked = updatePlayback
})
function showTime() {
  if (slider.disabled) return
  const t = camera.currentTime
  slider.value = t
  $('#elapsed').value = t.toFixed(2) + ' s'
  if (feed.dataset.view !== 'external' && Math.abs(tracking.currentTime - t) > .09 &&
      tracking.readyState >= 2 && !tracking.seeking) tracking.currentTime = t
}
function pauseClip() {
  wantsPlay = false
  streams.forEach(v => v.pause())
  changeButton($('#play-pause'),'play','Play')
}
function playClip() {
  wantsPlay = true
  changeButton($('#play-pause'),'pause','Pause')
  updatePlayback()
}
function cueClip(i) {
  pauseClip()
  current = (i + trials.length) % trials.length
  const [id,name,caught,tossed] = trials[current]
  $('#clip-name').textContent = name
  $('#clip-result').textContent = '10 throws · ' + caught + ' catches · ' + tossed + ' successful tosses'
  $('#position').textContent = (current+1) + ' / ' + trials.length
  camera.poster = mediaPath + id + '.webp'
  slider.disabled = true
  slider.value = 0
  $('#elapsed').value = '0.00 s'
  streams.forEach(releaseStream)
  loadStream(camera, mediaPath + id + '.mp4')
  selectView()
  playClip()
}
function openClip(i,all=false) {
  continuous = all
  feed.dataset.view = all ? 'external' : 'both'
  setPressed($$('#views button'),$('#views [data-view="'+feed.dataset.view+'"]'))
  rate = 1
  $('#rate').textContent = '1×'
  player.showModal()
  refreshPreviews()
  player.scrollTop = 0
  cueClip(i)
}
$('#watch').onclick = () => openClip(0,true)
document.addEventListener('click',e => {
  const button = e.target.closest('[data-clip]')
  if (button) openClip(Number(button.dataset.clip))
})
$('#clip-prev').onclick = () => cueClip(current-1)
$('#clip-next').onclick = () => cueClip(current+1)
camera.onloadedmetadata = () => {
  slider.max = camera.duration
  slider.disabled = false
  updatePlayback()
}
camera.ontimeupdate = showTime
camera.onended = () => {
  if (!player.open || !wantsPlay) return
  if (continuous) cueClip(current+1)
  else {
    activeStreams().forEach(v => v.currentTime = 0)
    playClip()
  }
}
slider.oninput = () => {
  const pos = Number(slider.value)
  activeStreams().forEach(v => v.currentTime = pos)
  $('#elapsed').value = pos.toFixed(2) + ' s'
}
$('#play-pause').onclick = feed.onclick = () => {
  if (activeStreams().some(v => v.error)) cueClip(current)
  else wantsPlay ? pauseClip() : playClip()
}
$('#rate').onclick = () => {
  rate = rate === 1 ? .5 : rate === .5 ? .25 : 1
  streams.forEach(v => v.playbackRate = rate)
  $('#rate').textContent = rate + '×'
}
$$('#views button').forEach(button => button.onclick = () => {
  feed.dataset.view = button.dataset.view
  setPressed($$('#views button'),button)
  selectView()
})
player.onkeydown = e => {
  if (e.target === slider) return
  if (e.key === 'ArrowLeft') cueClip(current-1)
  if (e.key === 'ArrowRight') cueClip(current+1)
}
player.onclose = () => {
  pauseClip()
  streams.forEach(releaseStream)
  refreshPreviews()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && player.open) pauseClip()
})

const methodVideo = $('#method-video')
const steps = $$('.step button')
const methodClips = [
  ['trials/die-track','tracker','Monocular tracking · Robot camera',.5],
  ['catch','catch','Single-die simulation · Wide view and close-up',1],
  ['trials/duck','trials/duck','Catch and toss · External camera',.5]
]
let inView = false, methodLoaded = false
async function setStep(i) {
  methodLoaded = true
  steps.forEach((button,j) => {
    button.setAttribute('aria-expanded',i===j)
    document.getElementById(button.getAttribute('aria-controls')).hidden = i!==j
  })
  const [video,poster,label,speed] = methodClips[i]
  methodVideo.poster = 'media/'+poster+'.webp'
  methodVideo.pause()
  methodVideo.removeAttribute('src')
  methodVideo.load()
  $('#method-caption').textContent = label + ' · ' + (speed===1?'⅓':'½') + ' speed'
  methodVideo.setAttribute('aria-label', label)
  const url = await videoURL('media/'+video+'.mp4')
  if (steps[i].getAttribute('aria-expanded') !== 'true') return
  methodVideo.src = url
  methodVideo.defaultPlaybackRate = speed
  methodVideo.playbackRate = speed
  if (inView && !reduced.matches) methodVideo.play().catch(()=>{})
}
steps.forEach((button,index) => button.onclick = () => {
  if (button.getAttribute('aria-expanded') === 'true') {
    button.setAttribute('aria-expanded','false')
    document.getElementById(button.getAttribute('aria-controls')).hidden = true
  } else setStep(index)
})
new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting
  if (inView && !methodLoaded) return setStep(0)
  if (inView && !reduced.matches && !player.open) methodVideo.play().catch(()=>{})
  else methodVideo.pause()
},{threshold:.25}).observe(methodVideo)
$('#failures').ontoggle = e => {
  if (!e.target.open) $$('#failures video').forEach(video => video.pause())
}

// Table I. Each pair contains the mean and sample SD in percentage points.
const simulated = {
  unseen:[
    ['MonoCatch',[79.55,.57],[66.42,.83]],
    ['Without intercept prediction',[62.52,1.08],[54.45,.84]],
    ['No arm action input to hand',[70.38,.44],[46.60,1.02]],
    ['Pixel2Catch-style',[57.26,.54],[44.05,.70]],
    ['Catch It!-style (3D)',[46.38,1.42],[15.91,.65]]
  ],
  seen:[
    ['MonoCatch',[79.10,1.48],[67.07,1.52]],
    ['Without intercept prediction',[59.94,1.22],[52.57,1.38]],
    ['No arm action input to hand',[69.06,.69],[46.66,1.19]],
    ['Pixel2Catch-style',[56.05,.67],[44.34,.84]],
    ['Catch It!-style (3D)',[45.73,.81],[14.91,.41]]
  ]
}
function bar(value, real) {
  const percent = real ? value*10 : value[0]
  const label = real ? value+' / 10' : value[0].toFixed(2)+'% <small>± '+value[1].toFixed(2)+'</small>'
  return '<span class="scores" role="cell"><i style="--value:'+percent+'%" aria-hidden="true"></i><span>'+label+'</span></span>'
}
function results(group) {
  const real = group === 'real'
  const rows = real ? trials.map(([,name,c,t],i) => [
    '<button data-clip="'+i+'" aria-label="Replay '+name+'">'+name+icon('play')+'</button>',c,t
  ]) : simulated[group]
  const score = real ? [1,2].map(i => rows.reduce((n,row) => n + row[i],0)+' / 120') :
    rows[0].slice(1).map(value => value[0].toFixed(2)+'%')
  const intro = {
    real:'The simulation-trained policies ran on a Flexiv Rizon 4 arm and a BrainCo Revo 3 hand without further tuning. The robot caught 26 of 30 sandbag throws and landed all 26 in the basket.',
    unseen:'In simulation, every policy touched more than 98% of the incoming objects. Removing intercept prediction reduced the catch rate by 17.03 percentage points on 10 held-out objects.',
    seen:'The policies trained on 40 objects spanning five shape families. Sparse ray tracing modeled occlusion in 25,000 parallel environments on a single GPU.'
  }
  const objects = {real:[12,'Objects tested'], unseen:[10,'Held-out objects'], seen:[40,'Training objects']}
  const metrics = [objects[group], [score[0],real?'Catches':'Catch rate'], [score[1],real?'Successful tosses':'Catch and toss rate']]
  $('#findings').innerHTML = '<div class="scores-overview">' +
    metrics.map(([number,label]) => '<div class="score"><strong>'+number+'</strong>'+label+'</div>').join('') +
    '</div><p class="lede">'+intro[group]+'</p>'
  $('#chart').innerHTML = '<div class="row" role="row"><span role="columnheader">'+(real?'Object':'Policy')+'</span><span role="columnheader">Catch</span><span role="columnheader">Catch + toss</span></div>' +
    rows.map(([label,c,t]) => '<div class="row" role="row"><div role="rowheader">'+label+'</div>'+bar(c,real)+bar(t,real)+'</div>').join('')
  $('#chart-caption').textContent = real
    ? 'Each object was thrown ten times. Both counts use all ten attempts. Select an object to replay a successful trial.'
    : 'Simulated success rates, shown as mean ± sample standard deviation over five evaluation seeds. Each policy was trained once. Both object sets cover the same five shape families.'
  $('#failures').hidden = !real
  $('#failures').open = false
}
const choices = $$('#results-switch button')
choices.forEach(button => button.onclick = () => {
  setPressed(choices,button)
  results(button.dataset.group)
})
results('real')

const copy = $('#copy')
let resetLabel
copy.onclick = async () => {
  const code = $('#bibtex')
  const label = $('span',copy)
  try {
    await navigator.clipboard.writeText(code.textContent)
    label.textContent = 'Copied'
  } catch {
    const selection = window.getSelection()
    selection.selectAllChildren(code)
    if (document.execCommand('copy')) {
      selection.removeAllRanges()
      label.textContent = 'Copied'
    } else {
      label.textContent = 'Text selected'
    }
  }
  clearTimeout(resetLabel)
  resetLabel = setTimeout(() => {label.textContent = 'Copy BibTeX'}, 2200)
}
