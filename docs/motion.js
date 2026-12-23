(() => {
  const root = document.documentElement
  const one = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const motion = one('#motion')
  const system = matchMedia('(prefers-reduced-motion: reduce)')
  const art = one('.art')
  const story = one('.story')
  const screen = one('#screen')
  const movie = one('#demo')
  const cover = one('#cover')
  const chapters = all('[data-at]')
  const manual = one('#redraw')
  const fine = matchMedia('(pointer:fine)')
  let enabled = false
  let custom = false

  function motionMode(on) {
    enabled = on
    root.classList.toggle('moving', enabled)
    root.classList.toggle('still', !enabled)
    motion.title = on ? 'Pause animations' : 'Enable animations'
    motion.setAttribute('aria-label', motion.title)
    art.style.transform = ''
    if (!enabled) story.classList.remove('drawing')
  }
  for (const selector of ['.intro > *', '.brandmark path', '.traces path', '.notes path', '.notation text', '.explain p']) {
    all(selector).forEach((item,i) => item.style.setProperty('--i',i))
  }
  for (let i=0; i<126; i++) {
    const bar = document.createElement('i')
    const wave = Math.abs(Math.sin(.113*i)*Math.cos(i*.35))
    bar.style.height = (3+wave*28+9*Math.sin(i*.95)**2)+'%'
    bar.style.setProperty('--speed', (1.5+Math.sin(i*.56)*.55)+'s')
    bar.style.setProperty('--delay', (-i*.08)+'s')
    one('.spectrum').append(bar)
  }
  let start = !system.matches
  try {
    const preference = localStorage.getItem('deckdrop.motion')
    if (preference !== null) { custom = true; start = preference === 'yes' }
  } catch {}
  motionMode(start)
  system.addEventListener('change', () => { if (!custom) motionMode(!system.matches) })
  function change(on) {
    custom = true
    motionMode(on)
    try { localStorage.setItem('deckdrop.motion', on ? 'yes' : 'no') } catch {}
  }
  motion.onclick = () => change(!enabled)
  const hero = one('.hero')
  hero.onpointermove = event => {
    if (!enabled || !fine.matches) return
    const rect = hero.getBoundingClientRect()
    const x = (event.clientX-rect.left)/rect.width-.5
    const y = (event.clientY-rect.top)/rect.height-.5
    art.style.transform = 'perspective(1100px) rotateX('+(-y*9)+'deg) rotateY('+(x*12)+'deg) translate('+(x*12)+'px,'+(y*10)+'px)'
  }
  hero.onpointerleave = () => { art.style.transform = '' }

  function draw() {
    if (!enabled) return
    story.classList.remove('drawing')
    void story.offsetWidth
    story.classList.add('drawing')
  }
  manual.onclick = () => {
    if (!enabled) change(true)
    if (one('.blueprint').getBoundingClientRect().top < -20) one('.blueprint').scrollIntoView({block:'center',behavior:'instant'})
    draw()
  }
  if ('IntersectionObserver' in window) {
    const near = new IntersectionObserver(entries => {
      for (const item of entries) {
        if (!item.isIntersecting) continue
        near.unobserve(item.target)
        if (item.target === one('.blueprint')) draw()
        else item.target.classList.remove('waiting')
      }
    }, {threshold:.08})
    near.observe(one('.blueprint'))
    all('.reveal, .workflow > *, .faq > *, .end').forEach(el => {
      el.classList.add('reveal','waiting')
      el.addEventListener('focusin',()=>el.classList.remove('waiting'))
      near.observe(el)
    })
  }
  one('.version').onclick = () => { one('#updates').open = true }

  function progress() {
    const t = movie.currentTime
    chapters.forEach((button,i) => {
      const start = Number(button.dataset.at)
      const end = Number(chapters[i+1]?.dataset.at || movie.duration || 20)
      if (t >= start && (t < end || i === chapters.length-1)) {
        button.setAttribute('aria-current','step')
        button.style.setProperty('--percent',Math.min(100,(t-start)/(end-start)*100)+'%')
      } else button.removeAttribute('aria-current')
    })
  }
  function play(at) {
    cover.hidden = true
    movie.controls = true
    if (at !== undefined) movie.currentTime = at
    movie.play().catch(() => { movie.controls = true })
  }
  if (movie.canPlayType('video/mp4')) {
    movie.controls = false
    cover.hidden = false
    cover.onclick = () => { play(0); movie.focus({preventScroll:true}) }
    one('#watch').onclick = event => {
      event.preventDefault()
      screen.scrollIntoView({block:'center'})
      play(0)
      movie.focus({preventScroll:true})
    }
    chapters.forEach(button => button.onclick = () => {
      const rect = screen.getBoundingClientRect()
      if (rect.top < 0 || rect.bottom > innerHeight) screen.scrollIntoView({block:'center'})
      play(Number(button.dataset.at))
    })
    movie.onended = () => {
      cover.setAttribute('aria-label','Replay the Deckdrop demo')
      movie.controls = false
      cover.hidden = false
    }
    movie.onerror = () => { cover.hidden = true; movie.controls = true }
    movie.ontimeupdate = progress
    movie.onseeked = progress
    progress()
  }
})()
