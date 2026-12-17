// Jota PDF: guarda o app no aparelho (funciona sem internet) e recebe arquivos compartilhados.
const CACHE = 'jota-pdf-1226-09';
const APP = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  './apple-touch-icon.png', './logo-96.png', './palavra.png', './palavra-escura.png', './lib/pdf.min.js', './lib/pdf.worker.min.js', './lib/pdf-lib.min.js', './lib/jszip.min.js', './lib/epub.min.js', './livros.js', './ferramentas.js', './seguranca.js', './ocr.js',
  './fonts/barlow-400.woff2', './fonts/barlow-500.woff2', './fonts/barlow-600.woff2', './fonts/barlow-700.woff2',
  './fonts/barlow-condensed-700.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(APP))); self.skipWaiting() });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE && x !== 'jota-compartilhado' && x !== 'jota-ocr').map(x => caches.delete(x)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // "Compartilhar com o Jota PDF": guarda os arquivos e abre o app
  if (e.request.method === 'POST' && u.pathname.endsWith('/compartilhar')) {
    e.respondWith((async () => {
      const dados = await e.request.formData(), c = await caches.open('jota-compartilhado');
      let k = 0;
      for (const f of dados.getAll('arquivos')) {
        if (!f || !f.size) continue;
        await c.put(new Request(`./recebido/${Date.now()}-${k++}`), new Response(f, {headers: {'Content-Type': f.type || 'application/pdf', 'X-Nome': encodeURIComponent(f.name || 'arquivo.pdf')}}));
      }
      return Response.redirect('./index.html?compartilhado=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/\.apk$/.test(u.pathname)) return;  // download do app Android: direto da internet, sem guardar
  // bibliotecas e fontes: do aparelho primeiro; a tela do app: da internet primeiro (pega atualizações)
  // reconhecimento de texto (9 MB): guardado à parte, para não baixar de novo a cada versão do app
  if (/\/ocr\//.test(u.pathname)) { e.respondWith(caches.open('jota-ocr').then(c => c.match(e.request).then(r => r || fetch(e.request).then(x => { if (x.ok) c.put(e.request, x.clone()); return x })))); return }
  const fixo = /\/(lib|fonts)\//.test(u.pathname) || /\.png$/.test(u.pathname);
  if (fixo) e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(x => { const c = x.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); return x })));
  // sem o atraso de cache do navegador (no GitHub chega a 10 min), para a versão nova chegar na hora
  else e.respondWith(fetch(u.href, {cache: 'no-cache', credentials: 'same-origin'}).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)) } return r }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
// Uma janela nova pediu: recarrega as outras janelas do app (versões antigas abertas em segundo plano)
self.addEventListener('message', e => {
  if (!e.data || e.data.tipo !== 'recarregar-outros') return;
  const origem = e.source && e.source.id;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(cs => Promise.all(cs.filter(c => c.id !== origem).map(c => c.navigate(c.url).catch(() => {})))));
});
