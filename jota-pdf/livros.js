/* =========================================================================
   Jota PDF · Biblioteca e leitor de livros (EPUB e PDF)
   Usa as funções globais do app: $, $$, ic, esc, toast, carregando, abrirFolha,
   fecharFolha, confirmar, mostrarTela, lerArquivo, ehPdf, tamTxt, BD, AJ, salvarAj.
   ========================================================================= */
(() => {
  'use strict';
  const BL = {  // dados dos livros (capa, progresso, marcadores)
    put: o => BD.op('readwrite', s => s.put(o), 'livros'), get: id => BD.op('readonly', s => s.get(id), 'livros'),
    todos: () => BD.op('readonly', s => s.getAll(), 'livros'), del: id => BD.op('readwrite', s => s.delete(id), 'livros')
  };
  const BA = {  // arquivos dos livros (separados, para a lista abrir rápido)
    put: o => BD.op('readwrite', s => s.put(o), 'livarq'), get: id => BD.op('readonly', s => s.get(id), 'livarq'),
    del: id => BD.op('readwrite', s => s.delete(id), 'livarq')
  };
  const LEIT_PADRAO = {tema: 'claro', tam: 100, fonte: 'livro', esp: 'normal', marg: 'normal', alin: 'livro', fluxo: 'paginas', pdfAjuste: 'pagina', brilho: 100, colunas: 'uma', corDest: 'amarelo'};
  AJ.leitura = Object.assign({}, LEIT_PADRAO, AJ.leitura || {});
  const TEMAS = {
    claro: {bg: '#ffffff', fg: '#1b1b1b', link: '#0a5ad4', nome: 'Claro', pdf: 'none'},
    sepia: {bg: '#f4ecd8', fg: '#4a3a28', link: '#8a4b0f', nome: 'Sépia', pdf: 'sepia(.45) brightness(.97)'},
    escuro: {bg: '#1e2126', fg: '#d4d6da', link: '#79b0ff', nome: 'Escuro', pdf: 'invert(.88) hue-rotate(180deg)'},
    preto: {bg: '#000000', fg: '#bdbdbd', link: '#6aa6ff', nome: 'Preto', pdf: 'invert(1) hue-rotate(180deg) brightness(.85)'}
  };
  const FONTES_L = {livro: '', serifa: "Georgia,'Noto Serif','Times New Roman',serif", sem: "Roboto,'Segoe UI',Arial,sans-serif", arejada: "Verdana,Tahoma,'DejaVu Sans',sans-serif"};
  const CORES_D = {amarelo: '#ffd400', verde: '#5ad16a', azul: '#4aa8ff', rosa: '#ff6fb1'};
  const NOMES_COR = {amarelo: 'Amarelo', verde: 'Verde', azul: 'Azul', rosa: 'Rosa'};
  const norm = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();  // busca sem acento e sem maiúsculas
  const ESP = {compacto: 1.3, normal: 1.55, amplo: 1.85};
  const MARG = {estreita: 14, normal: 32, larga: 64};
  const SVG = {
    voltar: '<path d="M15 18l-6-6 6-6"/>', sumario: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    marca: '<path d="M6 3h12v18l-6-4-6 4z"/>', aa: '<path d="M3 19 8.5 5h1L15 19M5 14h8"/><path d="M16 19l3-8 3 8M17 16.5h4"/>',
    mais: '<path d="M12 5v14M5 12h14"/>', busca: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', pontos: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    ok: '<path d="M20 6 9 17l-5-5"/>', sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    lupa: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/><path d="M8 11h6M11 8v6"/>', livro: '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H19M9 7h6"/>'
  };
  const svg = (n, extra = '') => `<svg class="i" viewBox="0 0 24 24" ${extra}>${SVG[n]}</svg>`;
  const toAB = b => (b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const ehZip = b => !!(b && b.length > 30 && b[0] === 0x50 && b[1] === 0x4b);
  const ehEpub = (f, b) => ehZip(b) && (/\.epub$/i.test(f.name || '') || f.type === 'application/epub+zip' || new TextDecoder().decode(b.subarray(30, 58)) === 'mimetypeapplication/epub+zip');
  // nada pode deixar o app esperando para sempre (arquivo corrompido, livro malformado)
  const comPrazo = (p, ms, msg) => Promise.race([p, new Promise((_, erro) => setTimeout(() => erro(new Error(msg)), ms))]);
  const semExt = n => String(n || 'Sem título').replace(/\.(pdf|epub)$/i, '').replace(/[_]+/g, ' ').trim();

  // ---------------------------------------------------------------- epub.js sob demanda
  let epubPronto = null;
  function carregarEpub() {
    if (window.ePub) return Promise.resolve();
    return epubPronto || (epubPronto = new Promise((ok, erro) => {
      const um = src => new Promise((r, e) => { const s = document.createElement('script'); s.src = src; s.onload = r; s.onerror = () => e(new Error('não carregou ' + src)); document.head.append(s) });
      um('lib/jszip.min.js').then(() => um('lib/epub.min.js')).then(ok, e => { epubPronto = null; erro(e) });
    }));
  }

  // ---------------------------------------------------------------- capa e dados do arquivo
  function miniatura(fonte, w, h) {
    const W = 260, k = W / w, c = document.createElement('canvas'); c.width = W; c.height = Math.round(h * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(fonte, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .8);
  }
  async function metaPdf(b) {
    const d = await pdfjsLib.getDocument({data: b.slice(), isEvalSupported: false}).promise;
    try {
      let titulo = '', autor = '';
      try { const m = await d.getMetadata(); titulo = (m.info && m.info.Title || '').trim(); autor = (m.info && m.info.Author || '').trim() } catch (e) {}
      const pg = await d.getPage(1), v1 = pg.getViewport({scale: 1}), vp = pg.getViewport({scale: 300 / v1.width});
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      await pg.render({canvasContext: x, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE}).promise;
      return {titulo, autor, capa: miniatura(c, c.width, c.height), paginas: d.numPages};
    } finally { d.destroy() }
  }
  async function metaEpub(b) {
    await carregarEpub();
    if (!ehZip(b)) throw new Error('arquivo EPUB inválido');
    const book = ePub(toAB(b.slice()));
    try {
      await comPrazo(book.ready, 20000, 'o livro está corrompido ou é muito pesado');
      const md = book.packaging && book.packaging.metadata || {};
      let capa = null;
      try {
        const url = await comPrazo(book.coverUrl(), 8000, 'capa');
        if (url) {
          const img = await new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = url });
          capa = miniatura(img, img.naturalWidth, img.naturalHeight);
        }
      } catch (e) { console.warn('capa', e) }
      return {titulo: (md.title || '').trim(), autor: (md.creator || '').trim(), capa};
    } finally { try { book.destroy() } catch (e) {} }
  }

  async function adicionar(fs, {silencioso} = {}) {
    if (!fs.length) return null;
    carregando(true, fs.length > 1 ? `Adicionando ${fs.length} arquivos…` : 'Adicionando à biblioteca…');
    let ok = 0, rep = 0, ruim = 0, ultimo = null;
    const existentes = await BL.todos();
    for (const f of fs) {
      try {
        const b = f.bytes instanceof Uint8Array ? f.bytes : await lerArquivo(f);
        const tipo = ehEpub(f, b) ? 'epub' : (ehPdf(f, b) && new TextDecoder('latin1').decode(b.subarray(0, 1024)).includes('%PDF')) ? 'pdf' : null;
        if (!tipo) { ruim++; continue }
        const chave = (f.name || '') + ':' + b.length;
        const dup = existentes.find(x => x.chave === chave);
        if (dup) { rep++; ultimo = dup; continue }
        const meta = tipo === 'epub' ? await metaEpub(b) : await metaPdf(b);
        const id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const rec = {id, tipo, chave, nome: f.name || (tipo === 'epub' ? 'livro.epub' : 'documento.pdf'), titulo: meta.titulo || semExt(f.name), autor: meta.autor || '',
          capa: meta.capa || null, paginas: meta.paginas || 0, tam: b.length, adicionado: Date.now(), aberto: 0, progresso: 0, pos: null, marcadores: [], concluido: false};
        await BA.put({id, bytes: b}); await BL.put(rec);
        existentes.push(rec); ok++; ultimo = rec;
      } catch (e) { console.warn('adicionar', e); ruim++ }
    }
    carregando(false);
    if (!silencioso || ruim) {
      const partes = [];
      if (ok) partes.push(ok === 1 ? '1 item adicionado' : ok + ' itens adicionados');
      if (rep) partes.push(rep === 1 ? '1 já estava na biblioteca' : rep + ' já estavam na biblioteca');
      if (ruim) partes.push(ruim === 1 ? '1 arquivo não pôde ser lido' : ruim + ' arquivos não puderam ser lidos');
      if (partes.length) toast(partes.join(' · '), 3200);
    }
    if ($('#vBib') && !$('#vBib').hidden) montarBiblioteca();
    return ultimo;
  }
  function escolherLivros() {
    return new Promise(ok => {
      let inp = $('#arqLivros');
      if (!inp) { inp = document.createElement('input'); inp.type = 'file'; inp.id = 'arqLivros'; inp.multiple = true; inp.hidden = true; inp.accept = '.epub,application/epub+zip,application/pdf'; document.body.append(inp) }
      inp.value = ''; inp.onchange = () => ok([...inp.files]); inp.oncancel = () => ok([]); inp.click();
    });
  }

  // ---------------------------------------------------------------- abas do início
  let aba = 'docs', filtro = 'todos', ordem = 'recentes', termo = '';
  function prepararInicio() {
    const wrap = $('#t-inicio .wrap'), rod = wrap.querySelector('.rodape');
    const docs = document.createElement('div'); docs.id = 'vDocs';
    [...wrap.children].forEach(el => { if (el !== rod) docs.append(el) });
    const bib = document.createElement('div'); bib.id = 'vBib'; bib.hidden = true;
    const abas = document.createElement('div'); abas.className = 'abas-ini'; abas.setAttribute('role', 'tablist');
    abas.innerHTML = `<button role="tab" data-v="docs" aria-selected="true">${ic('pagina')}Documentos</button><button role="tab" data-v="bib" aria-selected="false">${svg('livro')}Biblioteca</button>`;
    wrap.prepend(abas, docs, bib); wrap.append(rod);
    abas.querySelectorAll('button').forEach(b => b.onclick = () => trocarAba(b.dataset.v));
    bib.innerHTML = `
      <div class="bib-topo"><label class="bib-busca">${svg('busca')}<input id="bibBusca" type="search" placeholder="Buscar livros" enterkeyhint="search"></label>
        <button class="btn pri" id="bibAdd">${svg('mais')}Adicionar</button></div>
      <div class="bib-filtros" id="bibFiltros"></div>
      <div id="bibContinuar"></div>
      <div class="secao"><span id="bibConta">Biblioteca</span><select id="bibOrdem" aria-label="Ordenar"><option value="recentes">Lidos recentemente</option><option value="adicionados">Adicionados recentemente</option><option value="titulo">Título (A–Z)</option><option value="autor">Autor (A–Z)</option><option value="progresso">Progresso</option></select></div>
      <div class="bib-grade" id="bibGrade"></div>`;
    $('#bibAdd').onclick = async () => { const fs = await escolherLivros(); if (fs.length) await adicionar(fs) };
    $('#bibBusca').oninput = e => { termo = e.target.value.trim().toLowerCase(); montarBiblioteca() };
    $('#bibOrdem').onchange = e => { ordem = e.target.value; montarBiblioteca() };
    const _mi = window.montarInicio;
    window.montarInicio = async function () { await _mi.apply(this, arguments); if (aba === 'bib') montarBiblioteca() };
  }
  function trocarAba(v) {
    aba = v;
    $$('.abas-ini button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === v)));
    $('#vDocs').hidden = v !== 'docs'; $('#vBib').hidden = v !== 'bib';
    $('#tSub').textContent = v === 'bib' ? 'Biblioteca' : 'Leitor e editor de PDF';
    if (v === 'bib') montarBiblioteca();
  }

  // ---------------------------------------------------------------- biblioteca
  const CORES_CAPA = ['#0b3a6e', '#0a5ad4', '#155e75', '#334155', '#1e3a8a', '#0f766e', '#4338ca', '#7c2d12'];
  function capaHtml(r) {
    if (r.capa) return `<img src="${r.capa}" alt="" loading="lazy">`;
    let h = 0; for (const ch of r.titulo || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `<span class="gerada" style="background:${CORES_CAPA[h % CORES_CAPA.length]}"><b>${esc(r.titulo)}</b>${r.autor ? `<small>${esc(r.autor)}</small>` : ''}</span>`;
  }
  const pctTxt = r => r.concluido ? 'Concluído' : r.progresso > 0 ? Math.max(1, Math.round(r.progresso * 100)) + '%' : 'Não iniciado';
  async function montarBiblioteca() {
    let ls = []; try { ls = await BL.todos() } catch (e) {}
    const F = [['todos', 'Todos'], ['lendo', 'Lendo'], ['concluidos', 'Concluídos'], ['epub', 'Livros'], ['pdf', 'PDFs']];
    const conta = k => ls.filter(r => passa(r, k)).length;
    $('#bibFiltros').innerHTML = F.map(([k, t]) => `<button class="pill ${filtro === k ? 'on' : ''}" data-f="${k}">${t}<span class="n">${conta(k)}</span></button>`).join('');
    $$('#bibFiltros .pill').forEach(b => b.onclick = () => { filtro = b.dataset.f; montarBiblioteca() });
    $('#bibOrdem').value = ordem;
    // continuar lendo
    const cont = ls.filter(r => r.aberto && !r.concluido).sort((a, b) => b.aberto - a.aberto)[0];
    $('#bibContinuar').innerHTML = cont && !termo ? `<button class="continuar" data-id="${cont.id}"><span class="capa">${capaHtml(cont)}</span><span class="tx"><small>Continuar lendo</small><b>${esc(cont.titulo)}</b>${cont.autor ? `<span class="aut">${esc(cont.autor)}</span>` : ''}<span class="barra"><i style="width:${Math.round(cont.progresso * 100)}%"></i></span><span class="aut">${pctTxt(cont)}</span></span>${svg('voltar', 'style="transform:rotate(180deg)"')}</button>` : '';
    const c = $('#bibContinuar .continuar'); if (c) c.onclick = () => abrir(c.dataset.id);
    // grade
    let vis = ls.filter(r => passa(r, filtro));
    if (termo) vis = vis.filter(r => (r.titulo + ' ' + r.autor + ' ' + r.nome).toLowerCase().includes(termo));
    const cmp = {recentes: (a, b) => (b.aberto || b.adicionado) - (a.aberto || a.adicionado), adicionados: (a, b) => b.adicionado - a.adicionado,
      titulo: (a, b) => a.titulo.localeCompare(b.titulo, 'pt'), autor: (a, b) => (a.autor || '~').localeCompare(b.autor || '~', 'pt') || a.titulo.localeCompare(b.titulo, 'pt'),
      progresso: (a, b) => (b.concluido ? 2 : b.progresso) - (a.concluido ? 2 : a.progresso)}[ordem];
    vis.sort(cmp);
    $('#bibConta').textContent = ls.length ? (vis.length === 1 ? '1 item' : vis.length + ' itens') : 'Biblioteca';
    const G = $('#bibGrade');
    if (!ls.length) {
      G.innerHTML = `<div class="vazio bib-vazio">${svg('livro')}<b>Sua biblioteca está vazia</b><span>Adicione livros EPUB e arquivos PDF para ler com páginas viradas, temas de leitura e marcadores. O progresso fica salvo neste aparelho.</span><button class="btn pri" id="bibAdd2">${svg('mais')}Adicionar livros ou PDFs</button></div>`;
      $('#bibAdd2').onclick = () => $('#bibAdd').click(); return;
    }
    G.innerHTML = vis.length ? vis.map(r => `<div class="livro" data-id="${r.id}" role="button" tabindex="0">
        <span class="capa">${capaHtml(r)}<span class="tipo">${r.tipo === 'epub' ? 'EPUB' : 'PDF'}</span>${r.concluido ? `<span class="feito">${svg('ok')}</span>` : ''}
          <button class="mais" data-m="${r.id}" aria-label="Opções">${svg('pontos')}</button></span>
        ${r.progresso > 0 && !r.concluido ? `<span class="barra"><i style="width:${Math.round(r.progresso * 100)}%"></i></span>` : ''}
        <b>${esc(r.titulo)}</b><small>${esc(r.autor || (r.tipo === 'pdf' && r.paginas ? r.paginas + ' páginas' : ''))}</small></div>`).join('')
      : '<div class="vazio" style="grid-column:1/-1">Nada encontrado.</div>';
    G.querySelectorAll('.livro').forEach(el => {
      el.onclick = e => { if (e.target.closest('[data-m]')) return; abrir(el.dataset.id) };
      el.oncontextmenu = e => { e.preventDefault(); menuLivro(el.dataset.id) };
    });
    G.querySelectorAll('[data-m]').forEach(b => b.onclick = e => { e.stopPropagation(); menuLivro(b.dataset.m) });
  }
  function passa(r, k) {
    return k === 'todos' || (k === 'lendo' && r.progresso > 0 && !r.concluido) || (k === 'concluidos' && r.concluido) || (k === 'epub' && r.tipo === 'epub') || (k === 'pdf' && r.tipo === 'pdf');
  }
  async function menuLivro(id) {
    const r = await BL.get(id); if (!r) return;
    const it = (k, i, t, s = '') => `<button class="menu-it" data-k="${k}"><span class="bolha">${i}</span><span>${t}${s ? `<small>${s}</small>` : ''}</span></button>`;
    const d = document.createElement('div');
    d.innerHTML = it('ler', svg('livro'), r.progresso > 0 && !r.concluido ? 'Continuar lendo' : 'Ler', pctTxt(r)) +
      it('info', ic('info'), 'Detalhes') +
      it('feito', svg('ok'), r.concluido ? 'Marcar como não lido' : 'Marcar como concluído') +
      (r.tipo === 'pdf' ? it('editor', ic('caneta'), 'Abrir no editor', 'Marcar, assinar e editar este PDF') : '') +
      it('comp', ic('compart'), 'Compartilhar arquivo') +
      it('del', ic('lixo'), 'Remover da biblioteca');
    d.querySelectorAll('.menu-it').forEach(b => b.onclick = () => fecharFolha(b.dataset.k));
    const k = await abrirFolha(r.titulo, r.autor || (r.tipo === 'epub' ? 'Livro EPUB' : 'PDF'), d, [['Fechar', null]]);
    if (k === 'ler') abrir(id);
    else if (k === 'info') {
      await abrirFolha('Detalhes', '', `<div class="det">
        <p><span>Título</span><b>${esc(r.titulo)}</b></p>${r.autor ? `<p><span>Autor</span><b>${esc(r.autor)}</b></p>` : ''}
        <p><span>Tipo</span><b>${r.tipo === 'epub' ? 'Livro EPUB' : 'PDF'}${r.paginas ? ' · ' + r.paginas + ' páginas' : ''}</b></p>
        <p><span>Arquivo</span><b>${esc(r.nome)} · ${tamTxt(r.tam)}</b></p>
        <p><span>Progresso</span><b>${pctTxt(r)}</b></p><p><span>Marcadores</span><b>${(r.marcadores || []).length}</b></p>
        <p><span>Adicionado em</span><b>${new Date(r.adicionado).toLocaleDateString('pt-BR')}</b></p>
        ${r.aberto ? `<p><span>Última leitura</span><b>${new Date(r.aberto).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'})}</b></p>` : ''}</div>`, [['Fechar', null, 'pri']]);
    } else if (k === 'feito') { r.concluido = !r.concluido; if (!r.concluido && r.progresso >= .995) r.progresso = 0; await BL.put(r); montarBiblioteca() }
    else if (k === 'editor') { const a = await BA.get(id); if (a) { carregando(true, 'Abrindo…'); try { await abrirBytes(new Uint8Array(a.bytes), r.nome.replace(/\.pdf$/i, '') + '.pdf', {novo: true}) } finally { carregando(false) } } }
    else if (k === 'comp') {
      const a = await BA.get(id); if (!a) return;
      const f = new File([a.bytes], r.nome, {type: r.tipo === 'epub' ? 'application/epub+zip' : 'application/pdf'});
      if (navigator.canShare && navigator.canShare({files: [f]})) { try { await navigator.share({files: [f]}) } catch (e) { if (e.name !== 'AbortError') toast('Toque em Compartilhar de novo.') } }
      else { const u = URL.createObjectURL(f); const l = document.createElement('a'); l.href = u; l.download = r.nome; l.click(); setTimeout(() => URL.revokeObjectURL(u), 8000); toast('Salvo em Downloads') }
    } else if (k === 'del') {
      if (!await confirmar('Remover da biblioteca?', `"${r.titulo}", o progresso e os marcadores saem deste aparelho. O arquivo original não é apagado.`, 'Remover', 'perigo')) return;
      await BL.del(id); await BA.del(id); montarBiblioteca(); toast('Removido da biblioteca');
    }
  }

  // ---------------------------------------------------------------- leitor
  const LV = {rec: null, book: null, rend: null, pdf: null, pag: 0, total: 0, cfi: null, pct: 0, locs: false, toc: [], capAtual: '', barras: true, tBarras: 0, tSalvar: 0, render: 0, cache: new Map(), swipe: null, ignoraClique: false};
  function montarLeitor() {
    const t = document.createElement('section'); t.className = 'tela'; t.id = 't-livro';
    t.innerHTML = `
      <div id="lvArea"><div id="lvEpub"></div><div id="lvPdf"><div id="lvFolha"></div></div></div>
      <div class="lv-barra lv-topo" id="lvTopo"><button class="ib" id="lvVoltar" aria-label="Voltar">${svg('voltar')}</button>
        <span class="lv-tit"><b id="lvTitulo"></b><small id="lvCap"></small></span>
        <button class="ib" id="lvSum" aria-label="Sumário e marcadores">${svg('sumario')}</button>
        <button class="ib" id="lvMarca" aria-label="Marcador">${svg('marca')}</button>
        <button class="ib" id="lvAa" aria-label="Aparência">${svg('aa')}</button>
        <button class="ib" id="lvMais" aria-label="Mais opções">${svg('pontos')}</button></div>
      <div id="lvBrilho"></div>
      <div id="lvSel" hidden>${Object.entries(CORES_D).map(([k, c]) => `<button class="lv-cor" data-s="${k}" style="background:${c}" aria-label="Destacar em ${NOMES_COR[k]}"></button>`).join('')}
        <span class="lv-sep"></span><button data-s="nota">${ic('nota')}<small>Nota</small></button><button data-s="copiar">${ic('copiar')}<small>Copiar</small></button><button data-s="pesquisar">${svg('busca')}<small>Pesquisar</small></button></div>
      <div class="lv-barra lv-base" id="lvBase"><div class="lv-info"><span id="lvLocal"></span><span id="lvPct"></span></div>
        <input type="range" id="lvBarra" min="0" max="1000" value="0" aria-label="Posição no livro">
        <div class="lv-caps" id="lvCaps"><button class="btn" id="lvCapAnt">${svg('voltar')}Capítulo anterior</button><button class="btn" id="lvCapProx">Próximo capítulo${svg('voltar', 'style="transform:rotate(180deg)"')}</button></div></div>`;
    $('main').append(t);
    $('#lvVoltar').onclick = fechar;
    $('#lvCapAnt').onclick = () => LV.rend && LV.rend.prev();
    $('#lvCapProx').onclick = () => LV.rend && LV.rend.next();
    $('#lvAa').onclick = aparencia;
    $('#lvMais').onclick = menuLeitor;
    $$('#lvSel [data-s]').forEach(b => b.addEventListener('pointerdown', e => e.preventDefault()));  // não desfaz a seleção
    $$('#lvSel [data-s]').forEach(b => b.onclick = () => acaoSel(b.dataset.s));
    $('#lvSum').onclick = () => sumario();
    $('#lvMarca').onclick = alternarMarcador;
    const br = $('#lvBarra');
    br.oninput = () => previaBarra(+br.value / 1000);
    br.onchange = () => irPara(+br.value / 1000);
    // PDF: toques e deslizar
    const P = $('#lvPdf');
    P.addEventListener('click', e => toque(e.clientX, e.clientY));
    P.addEventListener('touchstart', e => { const t = e.changedTouches[0]; LV.swipe = {x: t.clientX, y: t.clientY, t: Date.now()} }, {passive: true});
    P.addEventListener('touchend', e => fimSwipe(e.changedTouches[0].clientX, e.changedTouches[0].clientY), {passive: true});
    // zoom com dois dedos: a página aumenta na hora (CSS) e a versão nítida entra por cima, sem piscar
    let g = null; const Fo = $('#lvFolha');
    const dist2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    P.addEventListener('touchstart', e => {
      if (e.touches.length !== 2 || !LV.pdf) return;
      e.preventDefault(); LV.swipe = null;
      const c = Fo.querySelector('canvas'); if (!c) return;
      const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const rc = c.getBoundingClientRect(), rf = Fo.getBoundingClientRect();
      g = {d0: dist2(e.touches), s: 1, mx, my, fx: (mx - rc.left) / rc.width, fy: (my - rc.top) / rc.height};
      Fo.style.transformOrigin = `${mx - rf.left}px ${my - rf.top}px`; Fo.style.willChange = 'transform';
    }, {passive: false});
    P.addEventListener('touchmove', e => {
      if (!g || e.touches.length < 2) return; e.preventDefault();
      g.s = Math.max(1 / LV.zoom, Math.min(4 / LV.zoom, dist2(e.touches) / g.d0)); Fo.style.transform = `scale(${g.s})`;
    }, {passive: false});
    const fimPinca = () => { if (!g) return; const x = g; g = null; Fo.style.transform = ''; Fo.style.transformOrigin = ''; Fo.style.willChange = ''; zoomPdf(LV.zoom * x.s, x.mx, x.my, x.fx, x.fy) };
    P.addEventListener('touchend', e => { if (e.touches.length < 2) fimPinca() });
    P.addEventListener('touchcancel', fimPinca);
    P.addEventListener('wheel', e => { if (e.ctrlKey && LV.pdf) { e.preventDefault(); zoomPdf(LV.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY) } }, {passive: false});
    document.addEventListener('keydown', e => {
      if (!$('#t-livro.on') || $('#folha.on')) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); proxima() }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); anterior() }
      else if (e.key === 'Escape') fechar();
    });
    let tRes = 0; addEventListener('resize', () => { clearTimeout(tRes); tRes = setTimeout(() => { if ($('#t-livro.on') && LV.pdf) { LV.cache.clear(); desenharPdf() } }, 200) });
  }
  function fimSwipe(x, y) {
    const s = LV.swipe; LV.swipe = null; if (!s) return;
    const dx = x - s.x, dy = y - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - s.t < 700) {
      if (LV.rec && LV.rec.tipo === 'pdf' && LV.zoom > 1.01) {  // com zoom: arrastar mexe na página; só vira na borda
        const P = $('#lvPdf');
        if (dx < 0 && P.scrollLeft + P.clientWidth < P.scrollWidth - 2) return;
        if (dx > 0 && P.scrollLeft > 1) return;
      }
      LV.ignoraClique = true; setTimeout(() => LV.ignoraClique = false, 400);
      if (dx < 0) proxima(); else anterior();
    }
  }
  function toque(x, y) {
    if (LV.ignoraClique) return;
    if ($('#lvSel') && !$('#lvSel').hidden) { mostrarSel(false); return }
    const W = innerWidth;
    const pdf = LV.rec && LV.rec.tipo === 'pdf';
    const rol = LV.rec && ((LV.rec.tipo === 'epub' && AJ.leitura.fluxo === 'rolagem') || (pdf && (AJ.leitura.pdfAjuste === 'largura' || LV.zoom > 1.01)));
    // dois toques no meio da página do PDF: amplia / volta ao normal
    if (pdf && y != null && x > W * .28 && x < W * .72) {
      const a = LV.ultToque, agora = Date.now(); LV.ultToque = {x, y, t: agora};
      if (a && agora - a.t < 350 && Math.hypot(x - a.x, y - a.y) < 40) { LV.ultToque = null; mostrarBarras(!LV.barras); zoomPdf(LV.zoom > 1.05 ? 1 : 2.5, x, y); return }
    }
    if (!rol && x < W * .28) { anterior(); mostrarBarras(false) }
    else if (!rol && x > W * .72) { proxima(); mostrarBarras(false) }
    else mostrarBarras(!LV.barras);
  }
  function mostrarBarras(v) { LV.barras = v; $('#t-livro').classList.toggle('barras', v) }
  function aplicarTema() {
    const T = TEMAS[AJ.leitura.tema] || TEMAS.claro, t = $('#t-livro');
    $('#lvBrilho').style.opacity = String(Math.max(0, Math.min(.8, (100 - (AJ.leitura.brilho || 100)) / 100)));
    t.style.setProperty('--lv-bg', T.bg); t.style.setProperty('--lv-fg', T.fg);
    t.classList.toggle('lv-escuro', ['escuro', 'preto'].includes(AJ.leitura.tema));
    $('#lvFolha').style.filter = T.pdf;
  }

  async function abrir(id) {
    const rec = await BL.get(id), arq = await BA.get(id);
    if (!rec || !arq) { toast('Este item não está mais na biblioteca.'); montarBiblioteca(); return }
    if (!$('#t-livro')) montarLeitor();
    await fecharMotor();
    LV.rec = rec; LV.cfi = null; LV.pct = rec.progresso || 0; LV.toc = []; LV.capAtual = ''; LV.locs = false; LV.zoom = 1; LV.restCap = null; mostrarSel(false);
    $('#lvPdf').classList.remove('zoom');
    rec.aberto = Date.now(); await BL.put(rec);
    $('#lvTitulo').textContent = rec.titulo; $('#lvCap').textContent = ''; $('#lvLocal').textContent = 'Abrindo…'; $('#lvPct').textContent = '';
    $('#t-livro').classList.toggle('rolagem', rec.tipo === 'epub' && AJ.leitura.fluxo === 'rolagem');
    $('#t-livro').classList.toggle('pdf', rec.tipo === 'pdf'); $('#t-livro').classList.toggle('epub', rec.tipo === 'epub');
    aplicarTema(); mostrarTela('livro'); mostrarBarras(true);
    clearTimeout(LV.tBarras); LV.tBarras = setTimeout(() => mostrarBarras(false), 2600);
    try {
      if (rec.tipo === 'epub') await abrirEpub(arq.bytes); else await abrirPdf(arq.bytes);
      atualizarMarcadorBtn();
    } catch (e) { console.error(e); toast('Não foi possível abrir: ' + (e.message || e), 4500); fechar() }
  }
  async function fecharMotor() {
    clearTimeout(LV.tSalvar);
    if (LV.rec) await salvar();
    if (LV.rend) { try { LV.rend.destroy() } catch (e) {} LV.rend = null }
    if (LV.book) { try { LV.book.destroy() } catch (e) {} LV.book = null }
    if (LV.pdf) { try { LV.pdf.destroy() } catch (e) {} LV.pdf = null }
    LV.cache.clear(); if ($('#lvEpub')) { $('#lvEpub').innerHTML = ''; $('#lvFolha').innerHTML = '' }
  }
  async function fechar() {
    await fecharMotor(); LV.rec = null;
    mostrarTela('inicio'); trocarAba('bib');
  }
  function agendarSalvar() { clearTimeout(LV.tSalvar); LV.tSalvar = setTimeout(salvar, 700) }
  async function salvar() {
    const r = LV.rec; if (!r) return;
    try {
      const atual = await BL.get(r.id); if (!atual) return;  // removido enquanto lia
      atual.pos = r.tipo === 'epub' ? LV.cfi || atual.pos : LV.pag;
      atual.progresso = LV.pct; atual.aberto = Date.now(); atual.marcadores = r.marcadores || []; atual.destaques = r.destaques || [];
      if (r.locsJson) atual.locsJson = r.locsJson;
      if (LV.pct >= .995 && !atual.concluido && (r.tipo === 'epub' || LV.total > 1)) atual.concluido = true;
      if (r.concluido && !atual.concluido) atual.concluido = true;  // fim confirmado (tocou em avançar na última página)
      r.concluido = atual.concluido;
      await BL.put(atual);
    } catch (e) { console.warn('salvar leitura', e) }
  }
  function mostrarProgresso() {
    const pct = LV.pct || 0;
    $('#lvBarra').value = Math.round(pct * 1000);
    if (LV.rec.tipo === 'pdf') { $('#lvLocal').textContent = `Página ${LV.pag + 1} de ${LV.total}`; $('#lvPct').textContent = Math.round(pct * 100) + '%' }
    else {
      $('#lvLocal').textContent = LV.capAtual || '';
      const resto = LV.restCap == null ? '' : LV.restCap > 0 ? `${LV.restCap} pág. no capítulo · ` : 'fim do capítulo · ';
      $('#lvPct').textContent = resto + (LV.locs ? Math.round(pct * 100) + '%' : 'calculando…');
    }
    $('#lvCap').textContent = LV.rec.tipo === 'pdf' ? `Página ${LV.pag + 1} de ${LV.total}` : LV.capAtual;
    $('#lvBarra').disabled = LV.rec.tipo === 'epub' && !LV.locs;
  }
  function previaBarra(p) {
    if (LV.rec.tipo === 'pdf') $('#lvLocal').textContent = `Página ${Math.min(LV.total, Math.floor(p * LV.total) + 1)} de ${LV.total}`;
    $('#lvPct').textContent = Math.round(p * 100) + '%';
  }
  async function irPara(p) {
    if (LV.rec.tipo === 'pdf') { LV.pag = Math.max(0, Math.min(LV.total - 1, Math.floor(p * LV.total))); await desenharPdf() }
    else if (LV.locs) { const cfi = LV.book.locations.cfiFromPercentage(Math.min(.9999, p)); if (cfi) await LV.rend.display(cfi) }
  }
  function proxima() { if (LV.rec?.tipo === 'pdf') { if (LV.pag < LV.total - 1) { LV.pag++; desenharPdf() } else fimDoLivro() } else if (LV.rend) LV.rend.next() }
  function anterior() { if (LV.rec?.tipo === 'pdf') { if (LV.pag > 0) { LV.pag--; desenharPdf() } } else if (LV.rend) LV.rend.prev() }
  function fimDoLivro() { toast('Fim do documento. Ele aparece em Concluídos na Biblioteca.', 3000); LV.pct = 1; LV.rec.concluido = true; agendarSalvar() }

  // ------------------------------- PDF em páginas
  async function abrirPdf(bytes) {
    LV.pdf = await comPrazo(pdfjsLib.getDocument({data: new Uint8Array(bytes).slice(), isEvalSupported: false}).promise, 30000, 'o PDF está corrompido ou é muito pesado');
    LV.total = LV.pdf.numPages; LV.pag = Math.max(0, Math.min(LV.total - 1, +LV.rec.pos || 0));
    $('#lvPdf').classList.toggle('largura', AJ.leitura.pdfAjuste === 'largura');
    await desenharPdf();
    LV.pdf.getOutline().then(o => { LV.toc = o || [] }).catch(() => {});
  }
  async function paginaCanvas(n) {
    const box = $('#lvPdf'), W = box.clientWidth, H = box.clientHeight, larg = AJ.leitura.pdfAjuste === 'largura';
    const z = LV.zoom || 1, chave = `${n}:${W}x${H}:${larg}:${z.toFixed(2)}`;
    if (LV.cache.has(chave)) return LV.cache.get(chave);
    const prom = (async () => {
      const pg = await LV.pdf.getPage(n + 1), v1 = pg.getViewport({scale: 1});
      const fit = (larg ? (W - 12) / v1.width : Math.min((W - 12) / v1.width, (H - 12) / v1.height)) * z;
      let s = fit * Math.min(2.5, devicePixelRatio || 1);
      if (v1.width * s * v1.height * s > 9e6) s = Math.sqrt(9e6 / (v1.width * v1.height));  // limite de memória do celular
      const vp = pg.getViewport({scale: s});
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      c._cw = Math.round(v1.width * fit); c._ch = Math.round(v1.height * fit);
      c.style.width = c._cw + 'px'; c.style.height = c._ch + 'px';
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      await pg.render({canvasContext: x, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE}).promise;
      return c;
    })();
    LV.cache.set(chave, prom);
    while (LV.cache.size > (z > 1.01 ? 2 : 5)) LV.cache.delete(LV.cache.keys().next().value);
    return prom;
  }
  async function desenharPdf(manter) {
    const n = LV.pag, tok = ++LV.render;
    LV.pct = LV.total ? (n + 1) / LV.total : 0; mostrarProgresso(); atualizarMarcadorBtn(); agendarSalvar();
    const c = await paginaCanvas(n);
    if (tok !== LV.render || !LV.pdf) return;
    c.style.width = c._cw + 'px'; c.style.height = c._ch + 'px';
    const f = $('#lvFolha'), P = $('#lvPdf'); if (f.firstChild !== c) { f.innerHTML = ''; f.append(c) }
    if (!manter) { P.scrollTop = 0; P.scrollLeft = 0 }
    if ((LV.zoom || 1) > 1.01) return;  // com zoom, não prepara vizinhas (economiza memória)
    if (n + 1 < LV.total) paginaCanvas(n + 1).catch(() => {});  // já prepara a próxima
    if (n > 0) paginaCanvas(n - 1).catch(() => {});
  }
  async function zoomPdf(z, cx, cy, fx, fy) {
    z = Math.max(1, Math.min(4, z)); if (!LV.pdf || Math.abs(z - LV.zoom) < .03) return;
    if (z < 1.05) z = 1;
    const P = $('#lvPdf'), c = $('#lvFolha canvas'); if (!c) return;
    const k = z / LV.zoom, w0 = c.getBoundingClientRect().width, h0 = c.getBoundingClientRect().height;
    if (cx == null) { const r = P.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2 }
    if (fx == null) { const rc = c.getBoundingClientRect(); fx = (cx - rc.left) / rc.width; fy = (cy - rc.top) / rc.height }
    LV.zoom = z; P.classList.toggle('zoom', z > 1.01);
    // aumenta a imagem que já está na tela e acerta a rolagem; a nítida entra depois, no mesmo lugar
    c.style.width = w0 * k + 'px'; c.style.height = h0 * k + 'px';
    const rc = c.getBoundingClientRect();
    P.scrollLeft += rc.left + fx * rc.width - cx; P.scrollTop += rc.top + fy * rc.height - cy;
    LV.ignoraClique = true; setTimeout(() => LV.ignoraClique = false, 400);
    const v = $('#lvZoomV'); if (v) v.textContent = Math.round(z * 100) + '%';
    await desenharPdf(true);
  }

  // ------------------------------- EPUB
  function cssEpub() {
    const L = AJ.leitura, T = TEMAS[L.tema] || TEMAS.claro;
    let c = `html,body{background:${T.bg}!important;color:${T.fg}!important}a,a:visited{color:${T.link}!important}img,svg,video{max-width:100%!important;height:auto}`;
    if (FONTES_L[L.fonte]) c += `body,p,div,span,li,blockquote,td{font-family:${FONTES_L[L.fonte]}!important}`;
    if (L.fonte === 'arejada') c += `body{letter-spacing:.015em;word-spacing:.06em}`;
    if (L.esp !== 'normal') c += `body,p,div,li,blockquote{line-height:${ESP[L.esp]}!important}`; else c += `body{line-height:${ESP.normal}}`;
    if (L.alin === 'justificado') c += `p,div,li{text-align:justify!important;hyphens:auto;-webkit-hyphens:auto}`;
    else if (L.alin === 'esquerda') c += `p,div,li{text-align:left!important}`;
    if (L.fluxo === 'rolagem') c += `body{padding:8px ${MARG[L.marg]}px!important;box-sizing:border-box}`;
    if (['escuro', 'preto'].includes(L.tema)) c += `*{color:inherit!important;background-color:transparent!important}html,body{background:${T.bg}!important}`;
    return c;
  }
  function injetarCss(contents) {
    const d = contents.document; let st = d.getElementById('jota-leitura');
    if (!st) { st = d.createElement('style'); st.id = 'jota-leitura'; d.head.append(st) }
    st.textContent = cssEpub();
    if (!d._jotaSel) {  // some a barra de destacar quando a seleção é desfeita
      d._jotaSel = true;
      d.addEventListener('selectionchange', () => { try { if (contents.window.getSelection().isCollapsed) setTimeout(() => { try { if (contents.window.getSelection().isCollapsed) mostrarSel(false) } catch (e) {} }, 250) } catch (e) {} });
    }
  }
  async function abrirEpub(bytes) {
    await carregarEpub();
    const book = ePub(toAB(new Uint8Array(bytes).slice())); LV.book = book;
    const L = AJ.leitura;
    const rol = L.fluxo === 'rolagem';
    const rend = book.renderTo('lvEpub', rol ? {width: '100%', height: '100%', spread: 'none', flow: 'scrolled-doc', allowScriptedContent: false}
      : {width: '100%', height: '100%', spread: L.colunas === 'duas' ? 'auto' : 'none', minSpreadWidth: 700, flow: 'paginated', gap: MARG[L.marg] * 2, allowScriptedContent: false});
    LV.rend = rend;
    rend.hooks.content.register(injetarCss);
    rend.themes.fontSize(L.tam + '%');
    rend.on('relocated', loc => {
      LV.cfi = loc.start.cfi;
      if (LV.locs) LV.pct = (loc.atEnd && AJ.leitura.fluxo !== 'rolagem') ? 1 : (book.locations.percentageFromCfi(loc.start.cfi) || 0);
      LV.capAtual = rotuloCap(loc.start.href);
      const dp = loc.start.displayed; LV.restCap = AJ.leitura.fluxo !== 'rolagem' && dp && dp.total ? Math.max(0, dp.total - (loc.end && loc.end.displayed ? loc.end.displayed.page : dp.page)) : null;
      mostrarSel(false);
      mostrarProgresso(); atualizarMarcadorBtn(); agendarSalvar();
    });
    rend.on('click', e => { const fr = e.view && e.view.frameElement; const x = (fr ? fr.getBoundingClientRect().left : 0) + e.clientX; toque(x) });
    rend.on('touchstart', e => { const t = e.changedTouches[0]; LV.swipe = {x: t.screenX, y: t.screenY, t: Date.now()} });
    rend.on('touchend', e => { const t = e.changedTouches[0]; fimSwipe(t.screenX, t.screenY) });
    rend.on('selected', (cfi, contents) => { LV.sel = {cfi, contents}; mostrarSel(true) });
    rend.on('keyup', e => { if (e.key === 'ArrowRight') proxima(); else if (e.key === 'ArrowLeft') anterior() });
    await comPrazo(book.ready, 25000, 'o livro está corrompido ou é muito pesado');
    try { LV.toc = (await comPrazo(book.loaded.navigation, 8000, 'sumário')).toc || [] } catch (e) { LV.toc = [] }
    let inicio = LV.rec.pos || undefined;
    try { await comPrazo(rend.display(inicio), 20000, 'posição') } catch (e) { console.warn('posição salva inválida', e); await comPrazo(rend.display(), 20000, 'não foi possível mostrar o livro') }
    (LV.rec.destaques || []).forEach(marcarDestaque);
    // posições do livro (para porcentagem e barra): usa as guardadas ou calcula uma vez
    const json = LV.rec.locsJson;
    const pronto = () => { LV.locs = true; if (LV.cfi) LV.pct = book.locations.percentageFromCfi(LV.cfi) || 0; mostrarProgresso() };
    if (json) { try { book.locations.load(json); pronto() } catch (e) { LV.rec.locsJson = null } }
    if (!LV.locs) book.locations.generate(1300).then(() => { if (LV.book !== book) return; LV.rec.locsJson = book.locations.save(); pronto(); agendarSalvar() }).catch(e => console.warn('locations', e));
  }
  function achatar(itens, nivel = 0, out = []) { for (const i of itens || []) { out.push({rot: (i.label || i.title || '').trim(), href: i.href, dest: i.dest, nivel}); achatar(i.subitems || i.items, nivel + 1, out) } return out }
  function rotuloCap(href) {
    if (!href) return '';
    const base = h => (h || '').split('#')[0].split('/').pop();
    const lista = achatar(LV.toc), b = base(href);
    const it = lista.find(i => base(i.href) === b);
    return it ? it.rot : '';
  }

  // ------------------------------- sumário e marcadores
  async function sumario(abaInicial) {
    const d = document.createElement('div'), r = LV.rec;
    const toc = achatar(LV.toc);
    const marcas = (r.marcadores || []).slice().sort((a, b) => a.pct - b.pct);
    const dests = (r.destaques || []).slice().sort((a, b) => (a.pct || 0) - (b.pct || 0));
    d.innerHTML = `<div class="seg" style="margin-bottom:10px"><button class="on" data-t="s">Sumário</button><button data-t="m">Marcadores (${marcas.length})</button>${r.tipo === 'epub' ? `<button data-t="d">Destaques (${dests.length})</button>` : ''}</div>
      <div id="lvListaS" class="lv-lista">${toc.length ? toc.map((i, k) => `<button data-k="${k}" style="padding-left:${12 + i.nivel * 16}px">${esc(i.rot || 'Sem título')}</button>`).join('') : '<div class="vazio">Este arquivo não tem sumário.</div>'}</div>
      <div id="lvListaM" class="lv-lista" hidden>${marcas.length ? marcas.map((m, k) => `<div class="lv-mk"><button data-m="${k}"><b>${esc(m.rotulo || 'Marcador')}</b><small>${Math.round(m.pct * 100)}% · ${new Date(m.criado).toLocaleDateString('pt-BR')}</small></button><button class="ib" data-x="${k}" aria-label="Apagar">${ic('lixo')}</button></div>`).join('') : '<div class="vazio">Nenhum marcador. Toque no ícone de marcador no topo para guardar a página atual.</div>'}</div>`;
    if (r.tipo === 'epub') d.insertAdjacentHTML('beforeend', `<div id="lvListaD" class="lv-lista" hidden>${dests.length ? `<button class="btn" id="lvExpD" style="margin:4px 0 8px">Compartilhar destaques e notas</button>` + dests.map((h, k) => `<button class="lv-dst" data-d="${k}" style="border-left-color:${CORES_D[h.cor] || CORES_D.amarelo}"><span>${esc((h.texto || '').slice(0, 220))}</span>${h.nota ? `<em>${esc(h.nota)}</em>` : ''}<small>${esc(h.cap || '')}${h.cap ? ' · ' : ''}${Math.round((h.pct || 0) * 100)}%</small></button>`).join('') : '<div class="vazio">Nenhum destaque ainda.<br>Segure o dedo sobre uma palavra e arraste para escolher o trecho.</div>'}</div>`);
    d.querySelectorAll('.seg button').forEach(b => b.onclick = () => { d.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b)); for (const [t, id] of [['s', 'S'], ['m', 'M'], ['d', 'D']]) { const l = d.querySelector('#lvLista' + id); if (l) l.hidden = b.dataset.t !== t } });
    d.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { fecharFolha(); const h = dests[+b.dataset.d]; try { await LV.rend.display(h.cfi) } catch (e) { toast('Não deu para abrir esse trecho.') } });
    const ex = d.querySelector('#lvExpD'); if (ex) ex.onclick = () => compartilharDestaques(dests);
    d.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => { fecharFolha(); const i = toc[+b.dataset.k]; await irItem(i) });
    d.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => { fecharFolha(); const m = marcas[+b.dataset.m]; if (r.tipo === 'pdf') { LV.pag = +m.pos; desenharPdf() } else await LV.rend.display(m.pos) });
    d.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { const m = marcas[+b.dataset.x]; r.marcadores = r.marcadores.filter(x => x !== m); agendarSalvar(); atualizarMarcadorBtn(); b.closest('.lv-mk').remove() });
    if (abaInicial) { const b = d.querySelector(`.seg button[data-t="${abaInicial}"]`); if (b) b.onclick() }
    await abrirFolha(r.titulo, r.autor || '', d, [['Fechar', null]]);
  }
  async function irItem(i) {
    if (!i) return;
    if (LV.rec.tipo === 'epub') { try { await LV.rend.display(i.href) } catch (e) { toast('Não deu para abrir esse capítulo.') } return }
    try {
      let dest = i.dest; if (typeof dest === 'string') dest = await LV.pdf.getDestination(dest);
      if (!dest) return;
      const n = typeof dest[0] === 'number' ? dest[0] : await LV.pdf.getPageIndex(dest[0]);
      LV.pag = n; desenharPdf();
    } catch (e) { toast('Não deu para abrir esse item.') }
  }
  function posAtual() { return LV.rec.tipo === 'pdf' ? LV.pag : LV.cfi }
  function marcadorAtual() { const p = posAtual(); return (LV.rec.marcadores || []).find(m => m.pos === p) }
  function atualizarMarcadorBtn() { const b = $('#lvMarca'); if (!b || !LV.rec) return; const on = !!marcadorAtual(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)) }
  function alternarMarcador() {
    const r = LV.rec; if (!r) return; r.marcadores = r.marcadores || [];
    const m = marcadorAtual();
    if (m) { r.marcadores = r.marcadores.filter(x => x !== m); toast('Marcador removido') }
    else {
      const p = posAtual(); if (p == null) return;
      r.marcadores.push({pos: p, pct: LV.pct || 0, rotulo: r.tipo === 'pdf' ? `Página ${LV.pag + 1}` : (LV.capAtual || 'Marcador'), criado: Date.now()});
      toast('Página marcada');
    }
    atualizarMarcadorBtn(); agendarSalvar();
  }

  // ------------------------------- aparência
  async function aparencia() {
    const L = AJ.leitura, epub = LV.rec.tipo === 'epub';
    const seg = (k, ops) => `<div class="seg" data-k="${k}">${ops.map(([v, t]) => `<button data-v="${v}" class="${String(L[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const lin = (t, h) => `<div class="lv-op"><span>${t}</span>${h}</div>`;
    const d = document.createElement('div');
    d.innerHTML = `<div class="lv-temas">${Object.entries(TEMAS).map(([k, T]) => `<button data-tema="${k}" class="${L.tema === k ? 'on' : ''}" style="background:${T.bg};color:${T.fg}">Aa<small>${T.nome}</small></button>`).join('')}</div>` +
      lin('Brilho', `<div class="lv-bri">${svg('sol', 'style="width:16px;height:16px"')}<input type="range" id="lvBri" min="20" max="100" step="5" value="${L.brilho || 100}" aria-label="Brilho">${svg('sol')}</div>`) +
      (epub ? lin('Tamanho da letra', `<div class="lv-tam"><button class="btn" data-tam="-10">A−</button><b id="lvTamV">${L.tam}%</b><button class="btn" data-tam="10">A+</button></div>`) +
        lin('Fonte', seg('fonte', [['livro', 'Do livro'], ['serifa', 'Serifa'], ['sem', 'Sem serifa'], ['arejada', 'Arejada']])) +
        lin('Espaçamento entre linhas', seg('esp', [['compacto', 'Compacto'], ['normal', 'Normal'], ['amplo', 'Amplo']])) +
        lin('Margens', seg('marg', [['estreita', 'Estreitas'], ['normal', 'Normais'], ['larga', 'Largas']])) +
        lin('Alinhamento', seg('alin', [['livro', 'Do livro'], ['justificado', 'Justificado'], ['esquerda', 'À esquerda']])) +
        lin('Leitura', seg('fluxo', [['paginas', 'Páginas'], ['rolagem', 'Rolagem']])) +
        lin('Com o celular deitado', seg('colunas', [['uma', 'Uma página'], ['duas', 'Duas páginas']]))
        : lin('Tamanho da página', seg('pdfAjuste', [['pagina', 'Página inteira'], ['largura', 'Largura da tela']])) +
        lin('Zoom', `<div class="lv-tam"><button class="btn" data-z="-0.5">−</button><b id="lvZoomV">${Math.round((LV.zoom || 1) * 100)}%</b><button class="btn" data-z="0.5">+</button></div>`) +
        `<p class="lv-nota">Dica: afaste dois dedos na página para aproximar, ou toque duas vezes no meio dela.</p>`);
    const bri = d.querySelector('#lvBri'); bri.oninput = () => { L.brilho = +bri.value; aplicarTema() }; bri.onchange = () => salvarAj();
    d.querySelectorAll('[data-z]').forEach(b => b.onclick = () => zoomPdf((LV.zoom || 1) + +b.dataset.z));
    let refazer = false;
    d.querySelectorAll('[data-tema]').forEach(b => b.onclick = () => { L.tema = b.dataset.tema; d.querySelectorAll('[data-tema]').forEach(x => x.classList.toggle('on', x === b)); salvarAj(); aplicarTema(); estiloEpub() });
    d.querySelectorAll('[data-tam]').forEach(b => b.onclick = () => { L.tam = Math.max(60, Math.min(220, L.tam + +b.dataset.tam)); d.querySelector('#lvTamV').textContent = L.tam + '%'; salvarAj(); if (LV.rend) LV.rend.themes.fontSize(L.tam + '%') });
    d.querySelectorAll('.seg').forEach(sg => sg.querySelectorAll('button').forEach(b => b.onclick = () => {
      const k = sg.dataset.k; L[k] = b.dataset.v; salvarAj(); sg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (k === 'marg' || k === 'fluxo' || k === 'colunas') refazer = true;
      else if (k === 'pdfAjuste') { $('#lvPdf').classList.toggle('largura', L.pdfAjuste === 'largura'); LV.cache.clear(); desenharPdf() }
      else estiloEpub();
    }));
    await abrirFolha('Aparência da leitura', '', d, [['Pronto', null, 'pri']]);
    if (refazer && LV.rec && LV.rec.tipo === 'epub') {  // margens e modo de leitura exigem remontar a página
      const cfi = LV.cfi, id = LV.rec.id; LV.rec.pos = cfi; await salvar();
      const arq = await BA.get(id); if (LV.rend) { LV.rend.destroy(); LV.rend = null } if (LV.book) { LV.book.destroy(); LV.book = null }
      $('#lvEpub').innerHTML = ''; LV.locs = false; $('#t-livro').classList.toggle('rolagem', AJ.leitura.fluxo === 'rolagem'); await abrirEpub(arq.bytes);
    }
  }
  function estiloEpub() {
    if (!LV.rend) return;
    try { LV.rend.getContents().forEach(injetarCss) } catch (e) {}
    const cfi = LV.cfi; if (cfi) setTimeout(() => LV.rend && LV.rend.display(cfi).catch(() => {}), 60);
  }

  // ------------------------------- destaques e notas (EPUB)
  function mostrarSel(v) { const b = $('#lvSel'); if (!b) return; b.hidden = !v; if (!v) LV.sel = null; else mostrarBarras(false) }
  function marcarDestaque(h) {
    if (!LV.rend) return;
    try { LV.rend.annotations.remove(h.cfi, 'highlight') } catch (e) {}
    try { LV.rend.annotations.highlight(h.cfi, {id: h.id}, () => editarDestaque(h), 'lv-dest', {fill: CORES_D[h.cor] || CORES_D.amarelo, 'fill-opacity': '0.38', 'mix-blend-mode': 'multiply'}) } catch (e) { console.warn('destaque', e) }
  }
  async function acaoSel(k) {
    const s = LV.sel; if (!s || !LV.rec) return; mostrarSel(false);
    let texto = '';
    try { texto = s.contents.window.getSelection().toString() } catch (e) {}
    if (!texto.trim()) try { texto = (await LV.book.getRange(s.cfi)).toString() } catch (e) {}
    texto = texto.replace(/\s+/g, ' ').trim();
    try { s.contents.window.getSelection().removeAllRanges() } catch (e) {}
    if (k === 'copiar') { try { await navigator.clipboard.writeText(texto); toast('Trecho copiado') } catch (e) { toast('Não deu para copiar.') } return }
    if (k === 'pesquisar') { const q = texto.split(' ').length === 1 ? 'significado de ' + texto : texto.slice(0, 200); window.open('https://www.google.com/search?q=' + encodeURIComponent(q), '_blank'); return }
    const h = {id: 'd' + Date.now().toString(36), cfi: s.cfi, cor: k === 'nota' ? (AJ.leitura.corDest || 'amarelo') : k, texto, nota: '', cap: LV.capAtual || '', pct: LV.pct || 0, criado: Date.now()};
    if (k === 'nota') { const n = await pedirTexto('Nota', texto.slice(0, 140), '', {rotulo: 'Sua nota sobre o trecho', ok: 'Salvar'}); if (n == null) return; h.nota = String(n).trim() }
    else { AJ.leitura.corDest = k; salvarAj() }
    LV.rec.destaques = LV.rec.destaques || []; LV.rec.destaques.push(h);
    marcarDestaque(h); agendarSalvar(); toast(h.nota ? 'Nota salva' : 'Trecho destacado');
  }
  async function editarDestaque(h) {
    if (!LV.rec) return;
    const d = document.createElement('div'); let cor = h.cor;
    d.innerHTML = `<blockquote class="lv-cit" style="border-left-color:${CORES_D[h.cor]}">${esc((h.texto || '').slice(0, 500))}</blockquote>
      <div class="lv-cores">${Object.entries(CORES_D).map(([k, c]) => `<button data-c="${k}" class="${h.cor === k ? 'on' : ''}" style="background:${c}" aria-label="${NOMES_COR[k]}"></button>`).join('')}</div>
      <label class="f-campo"><span>Nota</span><textarea id="lvNota" placeholder="Escreva uma nota (opcional)">${esc(h.nota || '')}</textarea></label>`;
    d.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cor = b.dataset.c; d.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); d.querySelector('.lv-cit').style.borderLeftColor = CORES_D[cor] });
    const r = await abrirFolha('Destaque', h.cap || '', d, [['Remover', 'del', 'perigo'], ['Salvar', 'ok', 'pri']]);
    if (r === 'del') { try { LV.rend.annotations.remove(h.cfi, 'highlight') } catch (e) {} LV.rec.destaques = (LV.rec.destaques || []).filter(x => x.id !== h.id); agendarSalvar(); toast('Destaque removido') }
    else if (r === 'ok') { h.nota = d.querySelector('#lvNota').value.trim(); if (cor !== h.cor) { h.cor = cor; marcarDestaque(h) } agendarSalvar(); toast('Destaque salvo') }
  }
  async function compartilharDestaques(lista) {
    const r = LV.rec; if (!r || !lista.length) return;
    const t = `${r.titulo}${r.autor ? ' — ' + r.autor : ''}\nDestaques e notas (${lista.length})\n\n` + lista.map(h => `• "${h.texto}"${h.cap ? `\n  (${h.cap})` : ''}${h.nota ? `\n  Nota: ${h.nota}` : ''}`).join('\n\n') + '\n\nJota PDF';
    try { if (navigator.share) { await navigator.share({title: 'Destaques: ' + r.titulo, text: t}); return } } catch (e) { if (e.name === 'AbortError') return }
    try { await navigator.clipboard.writeText(t); toast('Destaques copiados. Cole onde quiser.') } catch (e) { toast('Não deu para compartilhar.') }
  }

  // ------------------------------- menu ⋮ do leitor
  async function menuLeitor() {
    const r = LV.rec; if (!r) return;
    const epub = r.tipo === 'epub';
    const it = (k, icn, t, sub) => `<button class="menu-it" data-k="${k}"><span class="bolha">${icn}</span><span>${t}${sub ? `<small>${sub}</small>` : ''}</span></button>`;
    const d = document.createElement('div');
    d.innerHTML = it('busca', svg('busca'), epub ? 'Buscar no livro' : 'Buscar no documento', 'Encontre palavras e frases') +
      it('ir', ic('pagina'), epub ? 'Ir para uma porcentagem' : 'Ir para a página', epub ? `Você está em ${Math.round((LV.pct || 0) * 100)}%` : `Página ${LV.pag + 1} de ${LV.total}`) +
      it('voz', ic('voz'), 'Ler em voz alta', epub ? 'A partir desta página' : `A partir da página ${LV.pag + 1}`) +
      (epub ? it('dest', ic('marcatexto'), 'Destaques e notas', `${(r.destaques || []).length} neste livro · segure o dedo no texto para destacar`)
        : it('editor', ic('caneta'), 'Abrir no editor', 'Para marcar, assinar e anotar este PDF')) +
      it('tela', svg('sol'), AJ.telaLigada ? 'Deixar a tela apagar sozinha' : 'Manter a tela ligada', AJ.telaLigada ? 'Agora a tela fica ligada enquanto lê' : 'A tela não apaga enquanto lê') +
      it('info', ic('info'), epub ? 'Sobre este livro' : 'Sobre este documento');
    d.querySelectorAll('.menu-it').forEach(b => b.onclick = () => fecharFolha(b.dataset.k));
    const k = await abrirFolha(r.titulo, r.autor || '', d, [['Fechar', null]]);
    if (k === 'busca') buscar();
    else if (k === 'ir') {
      const v = await pedirTexto(epub ? 'Ir para' : 'Ir para a página', epub ? 'Digite a porcentagem do livro (0 a 100).' : `O documento tem ${LV.total} páginas.`, epub ? String(Math.round((LV.pct || 0) * 100)) : String(LV.pag + 1), {rotulo: epub ? 'Porcentagem' : 'Número da página', linha: true, ok: 'Ir'});
      const n = parseFloat(String(v || '').replace(',', '.'));
      if (isNaN(n)) return;
      if (epub) { if (!LV.locs) return toast('Aguarde: o livro ainda está sendo preparado.'); await irPara(Math.max(0, Math.min(100, n)) / 100) }
      else if (n >= 1 && n <= LV.total) { LV.pag = Math.round(n) - 1; desenharPdf() }
    }
    else if (k === 'voz') lerVoz();
    else if (k === 'dest') sumario('d');
    else if (k === 'editor') { const a = await BA.get(r.id); if (a) { carregando(true, 'Abrindo…'); try { await abrirBytes(new Uint8Array(a.bytes), r.nome.replace(/\.pdf$/i, '') + '.pdf', {novo: true}) } finally { carregando(false) } } }
    else if (k === 'tela') { AJ.telaLigada = !AJ.telaLigada; salvarAj(); if (typeof manterTela === 'function') manterTela(); toast(AJ.telaLigada ? 'A tela fica ligada enquanto você lê' : 'A tela volta a apagar sozinha') }
    else if (k === 'info') {
      const n = (r.destaques || []).length;
      abrirFolha('Sobre', '', `<div class="det"><p><span>Título</span><b>${esc(r.titulo)}</b></p>${r.autor ? `<p><span>Autor</span><b>${esc(r.autor)}</b></p>` : ''}
        <p><span>Tipo</span><b>${epub ? 'Livro EPUB' : 'PDF · ' + LV.total + ' páginas'}</b></p><p><span>Arquivo</span><b>${esc(r.nome)} · ${tamTxt(r.tam)}</b></p>
        <p><span>Lido</span><b>${Math.round((LV.pct || 0) * 100)}%</b></p><p><span>Marcadores</span><b>${(r.marcadores || []).length}</b></p>${epub ? `<p><span>Destaques</span><b>${n}</b></p>` : ''}</div>`, [['Fechar', null, 'pri']]);
    }
  }

  // ------------------------------- buscar no livro / documento
  function realce(trecho, termo) {
    const t = String(trecho || ''), n = norm(t), q = norm(termo), p = n.indexOf(q);
    if (p < 0 || n.length !== t.length) return esc(t);
    return esc(t.slice(0, p)) + '<mark>' + esc(t.slice(p, p + q.length)) + '</mark>' + esc(t.slice(p + q.length));
  }
  async function buscar() {
    const r = LV.rec; if (!r) return; const epub = r.tipo === 'epub';
    const d = document.createElement('div');
    d.innerHTML = `<div class="lv-busca"><input type="search" id="lvQ" placeholder="Palavra ou frase" enterkeyhint="search" autocomplete="off" value="${esc(LV.ultBusca || '')}"><button class="btn pri" id="lvQir">Buscar</button></div><div id="lvRes" class="lv-lista lv-res"></div>`;
    const P = abrirFolha('Buscar', r.titulo, d, [['Fechar', null]]);
    const q = d.querySelector('#lvQ'), res = d.querySelector('#lvRes');
    let tok = 0;
    const ir = async () => {
      const termo = q.value.trim();
      if (termo.length < 2) { res.innerHTML = '<div class="vazio">Digite ao menos 2 letras.</div>'; return }
      LV.ultBusca = termo; q.blur();
      const t = ++tok, achados = [], Q = norm(termo);
      const mostrar = fim => {
        if (t !== tok) return;
        res.innerHTML = (achados.length ? `<div class="lv-qtd">${achados.length}${achados.length >= 300 ? '+' : ''} resultado${achados.length === 1 ? '' : 's'}</div>` + achados.map((a, k) => `<button data-r="${k}"><small>${esc(a.onde)}</small>${realce(a.trecho, termo)}</button>`).join('') : (fim ? '<div class="vazio">Nada encontrado.</div>' : '')) + (fim ? '' : '<div class="vazio">Procurando…</div>');
        res.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { fecharFolha(); irAchado(achados[+b.dataset.r]) });
      };
      mostrar(false);
      try {
        if (epub) {
          const book = LV.book;
          for (const item of book.spine.spineItems) {
            if (t !== tok || LV.book !== book) return;
            try {
              await item.load(book.load.bind(book));
              const corpo = item.document && item.document.body;
              if (corpo) {  // procura sem acento; a posição exata vem do epub.js
                const tx = corpo.textContent.replace(/\s+/g, ' '), nt = norm(tx);
                if (nt.length === tx.length && nt.includes(Q)) {
                  let rs = []; try { rs = item.find(termo) || [] } catch (e) {}
                  if (!rs.length) { const idx = nt.indexOf(Q); rs = [{cfi: null, excerpt: '…' + tx.slice(Math.max(0, idx - 40), idx + Q.length + 60) + '…', href: item.href}] }
                  const cap = rotuloCap(item.href) || 'Capítulo ' + (item.index + 1);
                  rs.forEach(x => achados.push({cfi: x.cfi, href: item.href, trecho: x.excerpt, onde: cap, termo}));
                }
              }
              item.unload();
            } catch (e) {}
            if (achados.length >= 300) break;
            mostrar(false);
          }
        } else {
          const pdf = LV.pdf;
          for (let i = 1; i <= LV.total; i++) {
            if (t !== tok || LV.pdf !== pdf) return;
            const tx = (await (await pdf.getPage(i)).getTextContent()).items.map(x => x.str).join(' ').replace(/\s+/g, ' ');
            const nt = norm(tx); if (nt.length !== tx.length) continue;
            let p = nt.indexOf(Q);
            while (p >= 0 && achados.length < 300) { achados.push({pag: i - 1, trecho: (p > 40 ? '…' : '') + tx.slice(Math.max(0, p - 40), p + Q.length + 60) + '…', onde: 'Página ' + i}); p = nt.indexOf(Q, p + Q.length) }
            if (i % 8 === 0) mostrar(false);
            if (achados.length >= 300) break;
          }
        }
      } catch (e) { console.warn('busca', e) }
      mostrar(true);
    };
    d.querySelector('#lvQir').onclick = ir;
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ir() } });
    if (q.value) ir(); else setTimeout(() => q.focus(), 300);
    await P; tok++;
  }
  async function irAchado(a) {
    if (!a || !LV.rec) return;
    if (LV.rec.tipo === 'pdf') { LV.pag = a.pag; await desenharPdf(); toast(a.onde); return }
    try {
      await LV.rend.display(a.cfi || a.href);
      if (a.cfi) {  // pisca o trecho encontrado
        LV.rend.annotations.highlight(a.cfi, {}, null, 'lv-achado', {fill: '#ff9d00', 'fill-opacity': '0.45'});
        setTimeout(() => { try { if (!(LV.rec.destaques || []).some(h => h.cfi === a.cfi)) LV.rend.annotations.remove(a.cfi, 'highlight') } catch (e) {} }, 3500);
      }
    } catch (e) { toast('Não deu para abrir esse trecho.') }
  }

  // ------------------------------- ler em voz alta
  function lerVoz() {
    const F = window.FERRAMENTAS, r = LV.rec;
    if (!F || !F.iniciarVoz) return toast('Este recurso não carregou. Feche e abra o app de novo.', 4000);
    if (r.tipo === 'pdf') {
      let i = LV.pag - 1; const pdf = LV.pdf, total = LV.total;
      F.iniciarVoz(async () => {
        while (++i < total) {
          if (LV.pdf !== pdf) return null;
          const tx = (await (await pdf.getPage(i + 1)).getTextContent()).items.map(x => x.str).join(' ').replace(/\s+/g, ' ').trim();
          if (tx) { if (LV.pag !== i) { LV.pag = i; desenharPdf() } return {texto: tx, rotulo: `Lendo página ${i + 1} de ${total}`} }
        }
        return null;
      });
      return;
    }
    const book = LV.book; let idx = null, primeiro = true;
    F.iniciarVoz(async () => {
      if (LV.book !== book || !LV.rend) return null;
      if (primeiro) {
        primeiro = false;
        const loc = LV.rend.currentLocation(); idx = loc && loc.start ? loc.start.index : 0;
        let tx = '';
        try {
          const cs = LV.rend.getContents(), c = cs.find(x => x.sectionIndex === idx) || cs[0];
          const ini = c.range(loc.start.cfi), doc = c.document, rg = doc.createRange();
          rg.setStart(ini.startContainer, ini.startOffset); rg.setEnd(doc.body, doc.body.childNodes.length);
          tx = rg.toString();
        } catch (e) { console.warn('voz início', e) }
        tx = tx.replace(/\s+/g, ' ').trim();
        if (tx) return {texto: tx, rotulo: LV.capAtual || 'Lendo o livro'};
      }
      while (true) {
        idx++; const sec = book.spine.get(idx); if (!sec) return null;
        let tx = '';
        try { await sec.load(book.load.bind(book)); tx = (sec.document && sec.document.body ? sec.document.body.textContent : '').replace(/\s+/g, ' ').trim(); sec.unload() } catch (e) {}
        if (tx) { LV.rend.display(sec.href).catch(() => {}); return {texto: tx, rotulo: rotuloCap(sec.href) || 'Lendo o livro'} }
      }
    });
  }

  // ---------------------------------------------------------------- integração com o resto do app
  async function lerDocumentoAtual() {
    if (!E.doc) return;
    const f = new File([E.bytes], E.nome || 'documento.pdf', {type: 'application/pdf'});
    const r = await adicionar([f], {silencioso: true});
    if (r) { await gravarProjeto(); abrir(r.id) }
  }
  async function receber(fs) {  // arquivos vindos de outros apps; devolve true se tratou aqui
    const lidos = [];
    for (const f of fs) { f.bytes = await lerArquivo(f); lidos.push(f) }
    const epubs = lidos.filter(f => ehEpub(f, f.bytes));
    const pdfsLeitor = AJ.pdfRecebido === 'leitor' ? lidos.filter(f => !ehEpub(f, f.bytes) && ehPdf(f, f.bytes)) : [];
    const daqui = [...epubs, ...pdfsLeitor];
    if (!daqui.length) return false;
    const r = await adicionar(daqui, {silencioso: daqui.length === 1});
    if (daqui.length === 1 && r) abrir(r.id); else { mostrarTela('inicio'); trocarAba('bib') }
    const resto = lidos.filter(f => !daqui.includes(f));
    if (resto.length) setTimeout(() => toast('Alguns arquivos não são livros nem PDFs e ficaram de fora.'), 3500);
    return true;
  }

  window.LIVROS = {adicionar, abrir, receber, lerDocumentoAtual, montarBiblioteca, trocarAba, ehEpub, estado: () => ({pct: LV.pct, cfi: LV.cfi, locs: LV.locs, concluido: LV.rec && LV.rec.concluido})};
  prepararInicio();
  if (AJ.inicio === 'bib') trocarAba('bib');
  dispatchEvent(new Event('livros-pronto'));
})();
