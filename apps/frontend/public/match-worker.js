const matchIds = ['demo','coast-cup','five-over','ind-nz-test']
const scoreKey = id => id==='demo'?'/saved-score':'/saved-score/'+id
const cacheName = 'krikbuzz-score-v1'
let saving = Promise.resolve()
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName)
  const files = ['/offline-score.html','/offline-score.js','/match-icon.svg','/manifest.webmanifest']
  await cache.addAll(files.map(path => new Request(path, {cache:'reload'})))
  await self.skipWaiting()
})()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('message', event => {
  if (event.data?.type !== 'save-score') return
  const ball = event.data.ball
  if (!matchIds.includes(ball?.matchId) || !Number.isSafeInteger(ball?.seq) || !ball.state) return
  saving = saving.catch(() => {}).then(async () => {
    const cache = await caches.open(cacheName)
    const prior = await cache.match(scoreKey(ball.matchId))
    if (prior) {
      const saved = await prior.json()
      if (saved.at > ball.at || (saved.at === ball.at && saved.seq > ball.seq)) return
    }
    await cache.put(scoreKey(ball.matchId), new Response(JSON.stringify(ball), {headers:{'Content-Type':'application/json'}}))
  })
  event.waitUntil(saving)
})
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return
  const path = url.pathname.replace(/\/$/, '')
  if ((path==='/matches'||matchIds.some(id=>path==='/matches/'+id)) && event.request.mode === 'navigate') {
    // Get the current HTML entry point on every launch. Keep the saved score across releases.
    event.respondWith(fetch(event.request,{cache:'no-store'}).catch(() => caches.match('/offline-score.html')))
  } else if (matchIds.some(id=>url.pathname===scoreKey(id))) {
    event.respondWith(caches.match(url.pathname).then(hit => hit || new Response(null,{status:404})))
  } else if (['/offline-score.js','/match-icon.svg','/manifest.webmanifest'].includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname).then(hit => hit || fetch(event.request)))
  }
})
self.addEventListener('push', event => {
  if (!event.data) return
  const wicket = event.data.json()
  event.waitUntil(self.registration.showNotification(wicket.title, {body:wicket.body,data:wicket.matchId,tag:'wicket-'+wicket.matchId+'-'+wicket.seq,icon:'/match-icon.svg'}))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/matches/'+(matchIds.includes(event.notification.data)?event.notification.data:'demo')))
})
