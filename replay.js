'use strict'
;(() => {
  const player = $('#replay'), movie = $('#sim-video'), hint = $('#hint')
  const slider = $('#sim-time'), button = $('#sim-play'), moments = $$('.moments button')
  const plot = createHeightPlot($('#height-plot'), slider)
  const picker = $('#object-picker'), library = $('#object-library'), filters = $$('#families button')
  const auto = $('#auto-shuffle'), compare = $('#compare'), status = $('#sim-status')
  const speeds = [1/3, .1, .5, 1], labels = ['⅓×','0.1×','0.5×','1×']
  const favorites = ['A01','S03','C01','R06','P03','D00']
  const families = {A:'Animal',S:'Ball',C:'Cube',R:'Rod',P:'Plate',D:'Die'}
  const enabled = el => el.getAttribute('aria-pressed') === 'true'
  const toggle = el => {
    const on = !enabled(el)
    el.setAttribute('aria-pressed',on)
    return on
  }
  const seconds = f => (f/60).toFixed(2) + ' s'
  const thumbnail = id => 'viewer/objects/' + id + '.webp'
  const size = obj => new Set(obj.size).size === 1 ? obj.size[0] : obj.size.join(' × ')
  const random = items => items[Math.floor(Math.random() * items.length)]
  let canvas = $('#sim-canvas'), viewer, catalog, current, takes, take, index, frame = 0
  let request = 0, speed = 0, playing = false, handle, previousTime, canPlay = false

  function draw(next) {
    frame = Math.max(0,Math.min(next,take.frames - 1))
    plot.setFrame(frame)
    if (viewer) viewer.setFrame(frame)
    else if (movie.readyState && !playing) movie.currentTime = frame / 20
    const time = seconds(frame)
    $('#sim-clock').value = time
    slider.value = Math.round(frame)
    slider.setAttribute('aria-valuetext',time)
    setPressed(moments,moments[frame < take.contact ? 0 : frame < take.stable ? 1 : 2])
  }
  function stop() {
    cancelAnimationFrame(handle)
    playing = false
    movie.pause()
    changeButton(button,'play','Play simulation')
  }
  function tick(now) {
    if (!playing) return
    const next = viewer ? frame + (now - previousTime)/1000 * 60 * speeds[speed] : movie.currentTime * 20
    previousTime = now
    draw(next)
    if (frame < take.frames - 1) handle = requestAnimationFrame(tick)
    else {
      stop()
      if (enabled(auto) && viewer) shuffle()
    }
  }
  function start() {
    if (!take || !canPlay || picker.open || document.hidden) return
    if (frame >= take.frames - 1.01) draw(0)
    previousTime = performance.now()
    playing = true
    changeButton(button,'pause','Pause simulation')
    if (!viewer) movie.play().catch(stop)
    else primeShuffle()
    handle = requestAnimationFrame(tick)
  }
  button.onclick = () => playing ? stop() : start()
  slider.oninput = () => { if (take) { stop(); draw(Number(slider.value)) } }
  moments.forEach(moment => moment.onclick = () => {
    if (take) { stop(); draw(Number(moment.dataset.frame)) }
  })
  $('#trail').onclick = e => viewer.setTrail(toggle(e.currentTarget))
  $('#follow').onclick = e => viewer.setFollow(toggle(e.currentTarget))
  $('#reset').onclick = () => {
    $('#follow').setAttribute('aria-pressed',false)
    viewer.resetView()
  }
  $('#sim-rate').onclick = e => {
    speed = (speed + 1) % speeds.length
    e.currentTarget.textContent = labels[speed]
    e.currentTarget.setAttribute('aria-label','Playback speed ' + labels[speed])
    movie.playbackRate = speeds[speed]*3
  }
  compare.onclick = () => {
    const on = toggle(compare)
    if (on && !enabled($('#trail'))) $('#trail').click()
    viewer.setCompare(on)
    plot.setTake(takes,index,on)
  }
  auto.onclick = () => {
    if (!toggle(auto)) return
    if (playing) primeShuffle()
    else start()
  }

  // Per object, the five arrays contain XYZ in 0.1 mm units and normalized XYZW
  // for each of the 29 robot links plus the object.
  const packed = typeof DecompressionStream !== 'undefined'
  async function getSamples(id,priority) {
    if (packed) {
      try {
        const response = await fetch('viewer/packed/'+id+'.mcr',{priority})
        if (response.ok) return await decodeRuns(response)
      } catch { /* Use the uncompressed recording if decoding fails. */ }
    }
    const response = await fetch('viewer/runs/'+id+'.bin',{priority})
    if (!response.ok) throw new Error('Recording unavailable')
    return new Int16Array(await response.arrayBuffer())
  }
  async function loadTakes(obj,priority = 'high') {
    const data = await getSamples(obj.id,priority)
    const stride = 30 * 7
    if (data.length !== obj.takes.reduce((sum,t)=>sum+t.frames*stride,0)) throw new Error('Invalid recording')
    let offset = 0
    return obj.takes.map(meta => {
      const samples = new Float32Array(meta.frames * stride)
      for (let i = 0; i < samples.length; i += 7) {
        for (let k = 0; k < 3; k++) samples[i+k] = data[offset+i+k] / 10000
        const q = offset + i + 3
        const length = Math.hypot(data[q],data[q+1],data[q+2],data[q+3])
        for (let k = 0; k < 4; k++) samples[i+3+k] = data[q+k] / length
      }
      offset += samples.length
      const height = Array.from({length:meta.frames},(_,i)=>samples[(i+1)*stride-5])
      return {...meta, samples, height}
    })
  }
  function showObject(obj) {
    current = obj
    $('#current-image').src = thumbnail(obj.id)
    $('#current-image').hidden = false
    $('#current-name').textContent = obj.name
    $('#current-spec').textContent = size(obj) + ' mm · ' + obj.mass + ' g · ' + obj.split
    const family = obj.id[0]
    const item = $('#favorites [data-family="'+family+'"]')
    if (item) {
      item.dataset.id = obj.id
      item.title = obj.name
      $('img',item).src = thumbnail(obj.id)
      if (family === 'A') $('span',item).textContent = obj.name.length > 6 ? 'Animal' : obj.name
      setPressed($$('#favorites button'),item)
    }
    setPressed($$('button',library),$('[data-id="'+obj.id+'"]',library))
  }
  function setupPicker() {
    const quick = $('#favorites')
    quick.innerHTML = favorites.map(id => {
      const obj = catalog.find(row=>row.id === id)
      return `<button data-id="${id}" data-family="${id[0]}" title="${obj.name}"><img fetchpriority="low" width="38" height="38" alt="" src="${thumbnail(id)}"><span>${id[0]==='A' ? obj.name : families[id[0]]}</span></button>`
    }).join('')
    quick.onclick = e => {
      const item = e.target.closest('button')
      if (item) choose(item.dataset.id)
    }
    const order = favorites.map(id=>id[0])
    catalog.sort((a,b)=>order.indexOf(a.id[0]) - order.indexOf(b.id[0]))
    library.innerHTML = catalog.map(o=>`<button data-id="${o.id}">
      <img loading="lazy" src="${thumbnail(o.id)}" alt="" width="90" height="90">
      <strong>${o.name}</strong><small>${o.id} · ${o.size[0]} mm</small>
    </button>`).join('')
    library.onclick = e => {
      const item = e.target.closest('button')
      if (item) {
        picker.close()
        choose(item.dataset.id)
      }
    }
    filters.forEach(filter => filter.onclick = () => {
      const key = filter.dataset.family
      setPressed(filters,filter)
      Array.from(library.children).forEach((item,i) => {
        const obj = catalog[i]
        item.hidden = !(key === 'all' || obj.id[0] === key ||
          (key === 'C' && obj.id === 'D00') || (key === 'unseen' && obj.split === 'Unseen'))
      })
      library.scrollTop = 0
    })
    $('#browse').onclick = () => {
      stop()
      picker.showModal()
      filters[0].click()
      $('[aria-pressed=true]',library)?.scrollIntoView({block:'nearest'})
    }
    $('#shuffle').onclick = shuffle
    $('#takes').innerHTML = Array.from({length:5},(_,i)=>
      `<button aria-label="Throw ${i+1}"><svg viewBox="0 0 36 24" aria-hidden="true"><path/></svg>${i+1}</button>`).join('')
    $$('#takes button').forEach((b,i)=>b.onclick = () => choose(current.id,i))
  }

  function showTake(next, play, initialFrame) {
    stop()
    index = next
    take = takes[index]
    slider.max = take.frames - 1
    const inFlight = take.contact - 7
    const times = [inFlight,take.contact,take.stable]
    moments.forEach((m,i) => {
      m.dataset.frame = times[i]
      $('time',m).textContent = seconds(times[i])
    })
    if (viewer) {
      viewer.setTake(takes,index)
      const buttons = $$('#takes button')
      setPressed(buttons,buttons[index])
      buttons.forEach((b,i) => {
        const t = takes[i]
        const arc = t.height.slice(3,t.contact+1).map((h,f) =>
          (2+32*f/(t.contact-3)).toFixed(1)+','+(23-(h-1)*25).toFixed(1))
        $('path',b).setAttribute('d','M'+arc.join(' '))
        b.title = 'Throw ' + (i+1) + ' · Peak ' + Math.max(...t.height).toFixed(2) + ' m'
      })
      canvas.setAttribute('aria-label',current.name + ', simulated throw ' + (index+1))
    }
    plot.setTake(takes,index,enabled(compare))
    player.setAttribute('aria-busy',false)
    slider.disabled = button.disabled = false
    draw(initialFrame ?? (play ? 0 : inFlight))
    if (play) start()
  }
  // During continuous playback, prepare just one next throw. A paused or
  // data-saving visitor never starts speculative downloads.
  let queued
  const randomObject = () => random(catalog.filter(obj => obj !== current))
  function primeShuffle() {
    if (!enabled(auto) || queued || navigator.connection?.saveData) return
    const obj = randomObject()
    const poses = loadTakes(obj,'low')
    queued = {obj,poses}
    poses.catch(() => { if (queued?.poses === poses) queued = null })
    const icon = new Image()
    icon.fetchPriority = 'low'
    icon.src = thumbnail(obj.id)
    if (obj.id !== 'D00' && !canvas.classList.contains('flat')) loadAsset(obj.id)
  }
  function shuffle() {
    const obj = queued?.obj || randomObject()
    const number = random(obj.takes.map((_,i)=>i).filter(i=>i!==index))
    choose(obj.id,number,!reduced.matches || enabled(auto))
  }
  async function choose(id, number, play = !reduced.matches) {
    stop()
    const token = ++request
    const obj = catalog.find(row=>row.id === id)
    const owner = viewer
    if (number == null && obj === current) number = random(obj.takes.map((_,i)=>i).filter(i=>i!==index))
    status.textContent = ''
    if (obj !== current) {
      player.setAttribute('aria-busy',true)
      status.textContent = 'Loading ' + obj.name + '…'
      // Settle both requests so a late mesh can be freed even if its poses failed.
      const recordings = obj === queued?.obj ? queued.poses : loadTakes(obj)
      if (obj === queued?.obj) queued = null
      const [poses,mesh] = await Promise.allSettled([recordings,owner.loadObject(id)])
      if (token !== request || poses.status === 'rejected' || mesh.status === 'rejected') {
        owner.discard?.(mesh.value)
        if (token !== request) return
        if (!current) throw new Error('Initial recording unavailable')
        player.setAttribute('aria-busy',false)
        status.textContent = 'Could not load this throw. Please try again.'
        enable3D()
        return
      }
      status.textContent = ''
      owner.setObject(mesh.value)
      takes = poses.value
      showObject(obj)
    }
    showTake(number ?? (id === 'D00' ? 0 : Math.floor(Math.random() * takes.length)),play)
    enable3D()
  }

  // The original 20 fps MP4 also works when opening index.html via file://.
  async function movieOnly() {
    stop()
    request++
    viewer?.dispose()
    viewer = null
    canvas.hidden = true
    movie.poster = 'media/wide.webp?v=5'
    movie.hidden = false
    for (const el of [$('.view-tools'),$('.throw-controls'),$('#take-picker'),auto]) el.hidden = true
    status.textContent = ''
    hint.textContent = 'Recorded simulation'
    $('#explore-lede').textContent = 'Drag along the height chart to follow the die from flight to first contact and stable grasp.'
    $('#sim-note').textContent = 'Showing the single-die recording from Figure 2. Open the online project page for the interactive object library.'
    const height = [1519,1518,1519,1518,1552,1583,1611,1637,1660,1680,1697,1712,1724,1733,1740,1744,1745,1743,1739,1732,1722,1709,1694,1676,1655,1632,1606,1577,1545,1511,1474,1434,1391,1346,1298,1267,1249,1246,1247,1246,1248,1251,1255,1259,1262,1264,1262,1259,1256,1252,1250,1247,1244,1245,1243,1242,1240,1238,1236,1236,1235,1235,1234,1234,1234,1235,1235,1235,1235,1235,1235,1236,1236,1236,1236,1236,1236,1236,1236,1236,1237,1237,1237,1237,1238,1238].map(mm=>mm/1000)
    takes = [{frames:height.length, contact:36, stable:79, height}]
    showObject({id:'D00',name:'Yellow die',size:[58,58,58],mass:80.8,split:'Single-die policy'})
    movie.onloadedmetadata = () => {movie.currentTime = frame/20}
    movie.src = await videoURL('media/wide.mp4?v=5')
    movie.playbackRate = speeds[speed]*3
    movie.preload = 'auto'
    movie.load()
    showTake(0,false)
  }
  // Make the selector and plot usable as soon as the first poses arrive.
  // A separate canvas lets the 3D renderer take over without restarting a throw.
  let pending3D, switching = false
  function useProjection() {
    viewer?.dispose()
    const fresh = document.createElement('canvas')
    fresh.id = 'sim-canvas'
    fresh.className = 'flat'
    canvas.replaceWith(fresh)
    canvas = fresh
    viewer = createProjection(canvas)
    viewer.setCompare(enabled(compare))
    viewer.setTrail(enabled($('#trail')))
    $('#follow').hidden = $('#reset').hidden = true
    $('#follow').setAttribute('aria-pressed',false)
    hint.textContent = '2D projection'
  }
  async function restoreProjection() {
    stop()
    const token = ++request
    useProjection()
    const image = await viewer.loadObject(current.id)
    if (token !== request) return
    viewer.setObject(image)
    status.textContent = ''
    showTake(index,false,frame)
  }
  async function enable3D() {
    if (!pending3D || switching || !current || player.getAttribute('aria-busy') === 'true') return
    const {scene,stage} = pending3D
    const obj = current
    switching = true
    try {
      const mesh = await scene.loadObject(obj.id)
      // Keep the most recent selection if it changed during the mesh download.
      if (obj !== current || player.getAttribute('aria-busy') === 'true') {
        scene.discard(mesh)
        return
      }
      scene.setObject(mesh)
      scene.setTake(takes,index)
      scene.setCompare(enabled(compare))
      scene.setTrail(enabled($('#trail')))
      scene.setFrame(frame)
      stage.setAttribute('aria-label',canvas.getAttribute('aria-label'))
      stage.addEventListener('webglcontextlost',()=>restoreProjection().catch(movieOnly),{once:true})
      viewer.dispose()
      canvas.replaceWith(stage)
      viewer = scene
      canvas = stage
      canvas.id = 'sim-canvas'
      canvas.style.visibility = ''
      $('#follow').hidden = $('#reset').hidden = false
      hint.textContent = 'Drag to rotate · Scroll or pinch to zoom'
      pending3D = null
    } catch {
      scene.dispose()
      stage.remove()
      pending3D = null
      hint.textContent = '2D projection'
    } finally {
      switching = false
      if (pending3D) enable3D()
    }
  }
  // Fetch the selected mesh and texture together. Keep only the most recent
  // asset in memory, including while the renderer is starting up.
  let asset
  function loadAsset(id) {
    if (id === asset?.id) return asset.promise
    const {texture} = catalog.find(o => o.id === id)
    const image = new Image()
    image.src = 'viewer/objects/textures/'+texture+'_albedo.png'
    const promise = Promise.all([
      fetch('viewer/objects/'+id+'.bin').then(r => {
        if (!r.ok) throw new Error('Mesh unavailable')
        return r.arrayBuffer()
      }),
      image.decode()
    ]).then(([data])=>({id,data,image}))
    asset = {id,promise}
    promise.catch(() => { if (asset?.promise === promise) asset = null })
    return promise
  }
  async function robotMesh() {
    if (packed) return decodeReplay(await fetch('viewer/preview.pack'))
    const r = await fetch('viewer/replay.bin')
    if (!r.ok) throw new Error('Robot mesh unavailable')
    // Older browsers use the original file, including the old 86-frame clip.
    const raw = await r.arrayBuffer()
    return new Blob([raw.slice(0,4),raw.slice(4+86*210*4)]).arrayBuffer()
  }
  async function prepare3D(stage) {
    try {
      const [module,buffer] = await Promise.all([
        import('./viewer/scene.min.js'), robotMesh()
      ])
      stage.style.visibility = 'hidden'
      canvas.before(stage)
      const details = packed ? () => fetch('viewer/meshes.pack').then(decodeReplay) : null
      pending3D = {stage, scene:module.createViewer(stage,buffer,loadAsset,details)}
      enable3D()
    } catch {
      stage.remove()
      hint.textContent = '2D projection'
    }
  }
  async function init() {
    if (location.protocol === 'file:') return movieOnly()
    try {
      catalog = replayCatalog
      setupPicker()
      useProjection()
      await choose('A01',3,false)
      movie.hidden = true
      for (const el of [$('.view-tools'),$('.throw-controls'),$('#take-picker'),auto]) el.hidden = false
      const stage = document.createElement('canvas')
      if (window.WebGL2RenderingContext && stage.getContext('webgl2',{antialias:true,alpha:false})) {
        hint.textContent = '2D preview · Loading 3D…'
        prepare3D(stage)
        loadAsset('A01')
      }
    } catch { movieOnly() }
  }
  let nearReplay = false
  function startWhenNear() {
    if (!nearReplay || (scrolling && location.hash !== '#simulation')) return
    observer.disconnect()
    onRest.delete(startWhenNear)
    init()
  }
  const observer = new IntersectionObserver(([entry]) => {
    nearReplay = entry.isIntersecting
    startWhenNear()
  },{rootMargin:'120px 0px 220px'})
  onRest.add(startWhenNear)
  observer.observe(player)
  new IntersectionObserver(([entry]) => {
    canPlay = entry.isIntersecting
    if (!canPlay) stop()
  }).observe(player)
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
})()
