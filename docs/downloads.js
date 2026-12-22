(() => {
  const counter = document.getElementById('downloads')
  const total = document.getElementById('total')
  const label = document.getElementById('count-label')
  const cacheKey = 'deckdrop.downloads.v1'
  const interval = 120000
  let busy = false
  let lastCheck = 0
  let saved

  function show(data, live) {
    if (!data) {
      label.textContent = 'Download count unavailable'
      return
    }
    const { count, time } = data
    total.textContent = count.toLocaleString()
    label.textContent = (count === 1 ? 'total download' : 'total downloads') + (live ? '' : ' · last known')
    counter.classList.toggle('live', live)
    counter.title = 'GitHub release downloads, including repeats. Checked ' + new Date(time).toLocaleString()
  }

  try {
    const data = JSON.parse(localStorage.getItem(cacheKey))
    if (Number.isSafeInteger(data?.count) && data.count >= 0 && Number.isFinite(data.time)) {
      saved = data
      show(saved, false)
    }
  } catch { /* Storage may be disabled. */ }

  async function update() {
    if (document.hidden || busy || Date.now() - lastCheck < interval - 1000) return
    busy = true
    lastCheck = Date.now()
    try {
      let count = 0
      for (let page = 1; ; page++) {
        const response = await fetch(
          'https://api.github.com/repos/SpaceSpider05/Deckdrop/releases?per_page=100&page=' + page,
          { cache: 'no-cache', signal: AbortSignal.timeout(12000) }
        )
        if (!response.ok) throw new Error('Release data unavailable')
        const releases = await response.json()
        for (const release of releases) {
          for (const asset of release.assets) {
            if (!/^Deckdrop(?:-Windows(?:-[\w.-]+)?)?\.(exe|zip)$/i.test(asset.name)) continue
            if (!Number.isSafeInteger(asset.download_count)) throw new Error('Missing count')
            count += asset.download_count
          }
        }
        if (releases.length < 100) break
      }
      saved = { count, time: Date.now() }
      show(saved, true)
      try { localStorage.setItem(cacheKey, JSON.stringify(saved)) } catch {}
    } catch {
      show(saved, false)
    } finally {
      busy = false
    }
  }
  update()
  setInterval(update, interval)
  document.addEventListener('visibilitychange', update)
})()
