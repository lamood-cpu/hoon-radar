// Keeps the files of the app on the phone, so that it opens at once and without the internet.
// Every version has a folder of its own. Prices are never kept here.
const BUILD = '28ab241f01';
const FILES = [];
const PACK = 'app.json'; // the one file that holds all of them, on a website of few files
const BOX = `hoon-radar-${BUILD}`;
const NOW = 'hoon-radar-now'; // says which version a start uses: the newest that is here as a whole
const HOME = new URL('./', self.location).href;

const PAGES = { '': 'start.html', 'index.html': 'start.html', 'check.html': 'check.html' };
const LONG = 4000; // ms; what the phone does not find until then, the website is asked for
const LAST = 20000; // ms; the same when the website cannot be reached
const LOAD = 60000; // ms for all files in one

const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const soon = (work, ms = LONG) => Promise.race([work.catch(() => {}), pause(ms)]);
const kept = (id, file, ms) => soon(caches.match(`b/${id}/${file}`, { cacheName: `hoon-radar-${id}` }), ms);
const newest = (ms) => soon(caches.match('now', { cacheName: NOW }).then((r) => r?.text()), ms);

const bytes = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
let job = null;
/** This version comes onto the phone. It is only used when all of it is there. */
const load = () => (job ??= (async () => {
  // Pages may be waiting for this. A phone that does not answer is not to hold them up for ever.
  const box = await soon(caches.open(BOX));
  if (!box) throw new Error('the phone gives it no folder');
  if (PACK) {
    const { id, files } = await (await fetch(PACK, { cache: 'no-cache' })).json();
    if (id !== BUILD) throw new Error(`${PACK} holds another version`);
    await Promise.all(files.map(([name, type, text, raw]) => box.put(name, new Response(raw ? bytes(text) : text, { headers: { 'content-type': type } }))));
  } else await box.addAll(FILES);
  if (!await caches.has(BOX)) throw new Error('its folder has been thrown away meanwhile');
  await (await caches.open(NOW)).put('now', new Response(BUILD));
})().finally(() => { job = null; }));
/** What older versions have left on the phone goes, but nothing of one that is just coming in. */
async function tidy() {
  const all = await caches.keys();
  const now = await newest();
  const { installing, waiting } = self.registration;
  if (!now || installing || waiting) return;
  const use = [BOX, NOW, `hoon-radar-${now}`];
  await Promise.all(all.filter((k) => k.startsWith('hoon-radar-') && !use.includes(k)).map((k) => caches.delete(k)));
}
self.addEventListener('install', (e) => e.waitUntil(load()));
self.addEventListener('activate', (e) => e.waitUntil(soon(tidy())));
// Safari may put a new keeper to work at a start without a word to it. So the first page asks as well,
// once it has come up.
let tidied = null;
// The keeper of a version before this one stays until the app is closed: it knows the newest files
// as well, and one that is sent away just when a page opens can leave that page waiting for ever.

async function answer(request, name) {
  const [, id, file] = /^b\/(\w+)\/(.+)$/.exec(name) ?? [];
  const page = PAGES[name];
  const look = async (ms) => {
    if (id) return kept(id, file, ms);
    const [now, own] = await Promise.all([newest(ms), kept(BUILD, page, ms)]);
    return (now && now !== BUILD && await kept(now, page, ms)) || own;
  };
  let mine = await look();
  // The phone has thrown them away, and the website does not have them one by one.
  if (!mine && PACK) mine = await soon(load().then(() => look()), LOAD);
  return mine ?? fetch(request).catch(async (e) => await look(LAST) ?? Promise.reject(e));
}
self.addEventListener('fetch', (e) => {
  const { method, mode, url } = e.request;
  if (method !== 'GET' || !url.startsWith(HOME)) return;
  const name = url.slice(HOME.length).split(/[?#]/)[0];
  const page = mode === 'navigate' && Object.hasOwn(PAGES, name);
  if (page || name.startsWith('b/')) e.respondWith(answer(e.request, name));
  if (page) e.waitUntil(tidied ??= pause(LONG).then(tidy).catch(() => {}));
});
