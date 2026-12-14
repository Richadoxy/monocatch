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
  const active = sections.findLastIndex(s => s.getBoundingClientRect().top < innerHeight * .33 + 54)
  links.forEach((link,i) => {
    if (active === i) link.setAttribute('aria-current','location')
    else link.removeAttribute('aria-current')
  })
}
addEventListener('scroll',highlightSection,{passive:true})
addEventListener('resize',highlightSection)
highlightSection()

const gallery = $('#gallery')
gallery.innerHTML = trials.map(([id,name],i) =>
  '<button class="clip" data-clip="' + i + '" aria-label="Play ' + name + '" aria-haspopup="dialog">' +
    '<img alt="" src="' + mediaPath + id + '.webp" loading="' + (i<3?'eager':'lazy') + '" width="960" height="720">' +
    '<span class="clip-name">' + name + '</span><span class="video-btn">' + icon('play') + '</span></button>'
).join('')
function shiftGallery(dir) {
  const step = gallery.children[1].offsetLeft - gallery.children[0].offsetLeft
  const page = Math.max(1,Math.round(gallery.clientWidth / step))
  const start = Math.round(gallery.scrollLeft / step)
  const last = trials.length - page
  const target = dir > 0 ? (start >= last ? 0 : start + page) : (start <= 0 ? last : start - page)
  gallery.scrollTo({left:target * step,behavior:reduced.matches?'instant':'smooth'})
}
$('#prev').onclick = () => shiftGallery(-1)
$('#next').onclick = () => shiftGallery(1)
$('#all').onclick = () => {
  const expand = gallery.classList.toggle('expanded')
  $('#all').setAttribute('aria-expanded', expand)
  $('#all span').textContent = expand ? 'Show fewer' : 'View all 12'
  $('.directions').hidden = expand
  gallery.scrollLeft = 0
}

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
let cueId = 0
// Each cut is under 1 MB. Blob URLs also allow frame seeking on static
// hosts that respond to a range request with the entire MP4.
const clips = new Map()
function videoURL(path) {
  if (location.protocol === 'file:') return Promise.resolve(path)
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
// On a pointer hover, preview the approach and closure in the same crop
// as the poster. The full player always includes the basket.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  $$('.clip').forEach((clip,i) => {
    let timer, preview
    const clear = () => {
      clearTimeout(timer)
      preview?.pause()
      preview?.remove()
      preview = null
    }
    clip.addEventListener('pointerenter', () => {
      if (reduced.matches) return
      timer = setTimeout(async () => {
        const url = await videoURL(mediaPath + trials[i][0] + '.mp4')
        if (!clip.matches(':hover') || player.open || preview) return
        const cut = preview = document.createElement('video')
        cut.muted = cut.playsInline = true
        cut.setAttribute('aria-hidden','true')
        cut.src = url
        cut.currentTime = .51
        cut.playbackRate = .55
        cut.onplaying = () => cut.classList.add('ready')
        cut.ontimeupdate = () => { if (cut.currentTime >= 1.73) cut.pause() }
        clip.append(cut)
        cut.play().catch(() => cut.remove())
      },220)
    })
    clip.addEventListener('pointerleave',clear)
    clip.addEventListener('click',clear)
  })
}
function showTime() {
  if (slider.disabled) return
  const t = camera.currentTime
  slider.value = t
  $('#elapsed').value = t.toFixed(2) + ' s'
  if (Math.abs(tracking.currentTime - t) > .09 && tracking.readyState >= 2 && !tracking.seeking) tracking.currentTime = t
}
function pauseClip() {
  wantsPlay = false
  streams.forEach(v => v.pause())
  changeButton($('#play-pause'),'play','Play')
}
function playClip() {
  wantsPlay = true
  streams.forEach(v => {
    v.playbackRate = rate
    v.play().catch(err => { if (err.name !== 'AbortError') pauseClip() })
  })
  changeButton($('#play-pause'),'pause','Pause')
}
async function cueClip(i) {
  pauseClip()
  const cue = ++cueId
  current = (i + trials.length) % trials.length
  const [id,name,caught,tossed] = trials[current]
  $('#clip-name').textContent = name
  $('#clip-result').textContent = '10 throws · ' + caught + ' catches · ' + tossed + ' successful tosses'
  $('#position').textContent = (current+1) + ' / ' + trials.length
  camera.poster = mediaPath + id + '.webp'
  feed.classList.add('loading')
  slider.disabled = true
  $('#play-pause').disabled = true
  slider.value = 0
  $('#elapsed').value = '0.00 s'
  const urls = await Promise.all([videoURL(mediaPath + id + '.mp4'),videoURL(mediaPath + id + '-track.mp4')])
  if (cue !== cueId || !player.open) return
  streams.forEach((v,index) => v.src = urls[index])
  $('#play-pause').disabled = false
  playClip()
}
function openClip(i,all=false) {
  continuous = all
  feed.dataset.view = 'external'
  setPressed($$('#views button'),$('#views button'))
  rate = 1
  $('#rate').textContent = '1×'
  player.showModal()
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
  feed.classList.remove('loading')
}
camera.ontimeupdate = showTime
camera.onended = () => {
  if (!player.open || !wantsPlay) return
  if (continuous) cueClip(current+1)
  else {
    streams.forEach(v => v.currentTime = 0)
    playClip()
  }
}
slider.oninput = () => {
  const pos = Number(slider.value)
  streams.forEach(v => v.currentTime = pos)
  $('#elapsed').value = pos.toFixed(2) + ' s'
}
$('#play-pause').onclick = feed.onclick = () => {
  if (!$('#play-pause').disabled) wantsPlay ? pauseClip() : playClip()
}
$('#rate').onclick = () => {
  rate = rate === 1 ? .5 : rate === .5 ? .25 : 1
  streams.forEach(v => v.playbackRate = rate)
  $('#rate').textContent = rate + '×'
}
$$('#views button').forEach(button => button.onclick = () => {
  feed.dataset.view = button.dataset.view
  setPressed($$('#views button'),button)
  if (tracking.readyState && Math.abs(tracking.currentTime - camera.currentTime) > .035) tracking.currentTime = camera.currentTime
  if (wantsPlay) playClip()
})
player.onkeydown = e => {
  if (e.target === slider) return
  if (e.key === 'ArrowLeft') cueClip(current-1)
  if (e.key === 'ArrowRight') cueClip(current+1)
}
player.onclose = () => { cueId++; pauseClip() }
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
  $('#findings').innerHTML = '<div class="score"><strong>'+score[0]+'</strong>Catch</div><div class="score"><strong>'+score[1]+'</strong>Catch + toss</div><p>'+intro[group]+'</p>'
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
