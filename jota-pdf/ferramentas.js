/* =========================================================================
   Jota PDF · Ferramentas: formulários, escanear, reduzir tamanho, ler em voz alta, diagnóstico
   Usa as funções globais do app (E, $, $$, ic, esc, toast, carregando, abrirFolha, fecharFolha,
   confirmar, mostrarTela, abrirBytes, pdfFinal, entregar, nomeSeguro, base, textoDaPagina, irPara,
   tamTxt, DIAG, VERSAO, AJ).
   ========================================================================= */
(() => {
  'use strict';
  const PL = window.PDFLib;
  const comPrazo = (p, ms, msg) => Promise.race([p, new Promise((_, erro) => setTimeout(() => erro(new Error(msg)), ms))]);

  // ---------------------------------------------------------------- formulários (AcroForm)
  const cacheCampos = {bytes: null, n: 0};
  async function contarCampos() {
    if (!E.doc || !E.bytes) return 0;
    if (cacheCampos.bytes === E.bytes) return cacheCampos.n;
    let n = 0;
    try {
      const objs = await comPrazo(E.doc.getFieldObjects(), 4000, 'campos');
      if (objs) for (const k in objs) if (objs[k].some(o => ['text', 'checkbox', 'radiobutton', 'combobox', 'listbox'].includes(o.type) && !o.readOnly)) n++;
    } catch (e) { n = 0 }
    cacheCampos.bytes = E.bytes; cacheCampos.n = n;
    return n;
  }
  function rotuloCampo(f) {
    try { const tu = f.acroField.dict.get(PL.PDFName.of('TU')); if (tu) { const t = tu.decodeText ? tu.decodeText() : String(tu); if (t && t.trim()) return t.trim() } } catch (e) {}
    const n = f.getName().split('.').pop().replace(/\[\d+\]/g, '').replace(/[_]+/g, ' ').trim();
    return n || 'Campo';
  }
  async function preencherFormulario() {
    if (!E.doc) return;
    carregando(true, 'Lendo o formulário…');
    let doc, form, campos = [], paginas = {};
    try {
      doc = await PL.PDFDocument.load(E.bytes);
      form = doc.getForm();
      try { const objs = await E.doc.getFieldObjects(); for (const k in objs || {}) paginas[k] = objs[k][0] && objs[k][0].page }
      catch (e) {}
      for (const f of form.getFields()) {
        if (f.isReadOnly && f.isReadOnly()) continue;
        let tipo = null;
        if (f instanceof PL.PDFTextField) tipo = 'texto'; else if (f instanceof PL.PDFCheckBox) tipo = 'caixa';
        else if (f instanceof PL.PDFRadioGroup) tipo = 'opcao'; else if (f instanceof PL.PDFDropdown || f instanceof PL.PDFOptionList) tipo = 'lista';
        if (!tipo) continue;
        campos.push({f, tipo, nome: f.getName(), rot: rotuloCampo(f), pg: paginas[f.getName()] ?? 999});
      }
    } catch (e) {
      carregando(false); console.warn(e);
      return toast('Não foi possível ler o formulário deste PDF. Ele pode estar protegido.', 4500);
    }
    carregando(false);
    if (!campos.length) return toast('Este PDF não tem campos para preencher.');
    campos.sort((a, b) => a.pg - b.pg);
    const d = document.createElement('div'); let html = '', pgAtual = null;
    campos.forEach((c, k) => {
      if (c.pg !== pgAtual) { pgAtual = c.pg; html += `<div class="f-pg">${c.pg === 999 ? 'Outros campos' : 'Página ' + (c.pg + 1)}</div>` }
      const f = c.f;
      if (c.tipo === 'texto') {
        const v = f.getText() || '', ml = f.isMultiline && f.isMultiline(), max = f.getMaxLength && f.getMaxLength();
        html += `<label class="f-campo"><span>${esc(c.rot)}</span>${ml ? `<textarea data-k="${k}"${max ? ` maxlength="${max}"` : ''}>${esc(v)}</textarea>` : `<input type="text" data-k="${k}" value="${esc(v)}"${max ? ` maxlength="${max}"` : ''}>`}</label>`;
      } else if (c.tipo === 'caixa') {
        html += `<div class="f-ck"><button class="sw" role="switch" data-k="${k}" aria-checked="${f.isChecked()}" aria-label="${esc(c.rot)}"></button><span>${esc(c.rot)}</span></div>`;
      } else {
        const ops = f.getOptions(), sel = c.tipo === 'opcao' ? f.getSelected() : (f.getSelected()[0] || '');
        html += `<label class="f-campo"><span>${esc(c.rot)}</span><select data-k="${k}"><option value="">—</option>${ops.map(o => `<option${o === sel ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      }
    });
    d.innerHTML = html;
    d.querySelectorAll('.sw').forEach(b => b.onclick = () => b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')));
    const r = await abrirFolha('Preencher formulário', `${campos.length} ${campos.length === 1 ? 'campo' : 'campos'} · os campos continuam editáveis em outros leitores`, d, [['Cancelar', null], ['Aplicar', 'ok', 'pri']]);
    if (r !== 'ok') return;
    carregando(true, 'Preenchendo…');
    try {
      let erros = 0;
      d.querySelectorAll('[data-k]').forEach(el => {
        const c = campos[+el.dataset.k], f = c.f;
        try {
          if (c.tipo === 'texto') f.setText(el.value || undefined);
          else if (c.tipo === 'caixa') el.getAttribute('aria-checked') === 'true' ? f.check() : f.uncheck();
          else if (c.tipo === 'opcao') { if (el.value) f.select(el.value); else f.clear() }
          else { if (el.value) f.select(el.value); else f.clear() }
        } catch (e) { erros++; console.warn('campo', c.nome, e) }
      });
      try { form.updateFieldAppearances() } catch (e) { console.warn('aparência', e) }
      const bytes = await doc.save();
      const pag = E.atual, zoom = E.zoom, anots = E.anots, id = E.id;
      carregando(false);
      await abrirBytes(bytes, E.nome, {id, anots, pagina: pag, zoom});
      toast(erros ? `Preenchido. ${erros} ${erros === 1 ? 'campo não aceitou' : 'campos não aceitaram'} o valor.` : 'Formulário preenchido', 3000);
    } catch (e) { carregando(false); console.error(e); toast('Não foi possível preencher: ' + (e.message || e), 4500) }
  }
  // avisa quando um PDF com campos é aberto
  let avisado = null;
  async function avisarFormulario() {
    if (!E.doc || avisado === E.nome) return;
    avisado = E.nome;
    const n = await contarCampos();
    if (n) toast(`Este PDF tem ${n} ${n === 1 ? 'campo' : 'campos'} para preencher. Menu ⋮ > Preencher formulário.`, 4200);
  }

  // ---------------------------------------------------------------- reduzir tamanho
  async function comprimir() {
    if (!E.doc) return;
    const NIV = [
      ['leve', 'Leve', 'Mantém o texto selecionável. Reduz pouco.'],
      ['media', 'Média', 'Páginas viram imagem nítida (150 dpi). Bom para WhatsApp.'],
      ['forte', 'Forte', 'Páginas viram imagem (100 dpi). Arquivo bem menor.']
    ];
    const d = document.createElement('div'); let nivel = 'media';
    d.innerHTML = NIV.map(([k, t, s]) => `<button class="comp-op ${k === nivel ? 'on' : ''}" data-k="${k}"><span><b>${t}</b><small>${s}</small></span></button>`).join('') +
      `<p style="margin:4px 0 0;color:var(--soft);font-size:12.5px">Tamanho atual: ${tamTxt(E.bytes.length)}. O original não é alterado: o arquivo reduzido sai como uma cópia.</p>`;
    d.querySelectorAll('.comp-op').forEach(b => b.onclick = () => { nivel = b.dataset.k; d.querySelectorAll('.comp-op').forEach(x => x.classList.toggle('on', x === b)) });
    if (await abrirFolha('Reduzir tamanho', E.nome, d, [['Cancelar', null], ['Reduzir', 'ok', 'pri']]) !== 'ok') return;
    carregando(true, 'Reduzindo…');
    try {
      const orig = await pdfFinal();
      let out;
      if (nivel === 'leve') {
        const doc = await PL.PDFDocument.load(orig, {ignoreEncryption: true});
        doc.setProducer('Jota PDF'); out = await doc.save({useObjectStreams: true});
      } else {
        const dpi = nivel === 'media' ? 150 : 100, q = nivel === 'media' ? .72 : .6;
        const src = await pdfjsLib.getDocument({data: orig.slice(), isEvalSupported: false}).promise;
        const doc = await PL.PDFDocument.create();
        try {
          for (let i = 1; i <= src.numPages; i++) {
            $('#carTxt').textContent = `Reduzindo… página ${i} de ${src.numPages}`;
            const pg = await src.getPage(i), v1 = pg.getViewport({scale: 1}), vp = pg.getViewport({scale: dpi / 72});
            const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
            const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
            await pg.render({canvasContext: x, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE}).promise;
            const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
            const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
            doc.addPage([v1.width, v1.height]).drawImage(img, {x: 0, y: 0, width: v1.width, height: v1.height});
            c.width = c.height = 0;
          }
        } finally { src.destroy() }
        out = await doc.save({useObjectStreams: true});
      }
      carregando(false);
      const nome = nomeSeguro(base() + '_reduzido');
      const ganho = Math.round((1 - out.length / orig.length) * 100);
      if (out.length >= orig.length * .97) {
        return abrirFolha('Já está leve', '', `<p style="margin:0">Este PDF tem só <b>${tamTxt(orig.length)}</b> e já está otimizado. ${nivel === 'leve' ? 'Experimente o nível <b>Média</b> ou <b>Forte</b> se ele tiver fotos.' : 'Reduzir mais deixaria o arquivo maior, então mantenha o original.'}</p>`, [['Entendi', null, 'pri']]);
      }
      await entregar(out, nome, `${tamTxt(orig.length)} → <b>${tamTxt(out.length)}</b>${ganho > 0 ? ` (${ganho}% menor)` : ''}`);
    } catch (e) { carregando(false); console.error(e); toast('Não foi possível reduzir: ' + (e.message || e), 4500) }
  }

  // ---------------------------------------------------------------- ler em voz alta
  const VOZ = {ativo: false, fila: [], fonte: null, pausado: false};
  function vozDisponivel() { return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window }
  function vozPt() { const vs = speechSynthesis.getVoices(); return vs.find(v => /pt[-_]BR/i.test(v.lang)) || vs.find(v => /^pt/i.test(v.lang)) || null }
  function frases(t) {  // pedaços curtos: o Android corta falas muito longas
    const out = []; t = t.replace(/\s+/g, ' ').trim();
    for (const s of t.split(/(?<=[.!?;:])\s+/)) { if (s.length <= 220) { if (s) out.push(s) } else for (let i = 0; i < s.length; i += 200) out.push(s.slice(i, i + 200)) }
    return out;
  }
  function barraVoz(txt) {
    let b = $('#vozBar');
    if (!b) {
      b = document.createElement('div'); b.id = 'vozBar';
      b.innerHTML = `<span id="vozTxt"></span><button class="ib" id="vozPausa" aria-label="Pausar">${svgP('pausa')}</button><button class="ib" id="vozProx" aria-label="Próxima página">${svgP('prox')}</button><button class="ib" id="vozParar" aria-label="Parar">${svgP('parar')}</button>`;
      document.body.append(b);
      $('#vozPausa').onclick = () => { if (VOZ.pausado) { speechSynthesis.resume(); VOZ.pausado = false } else { speechSynthesis.pause(); VOZ.pausado = true } $('#vozPausa').innerHTML = svgP(VOZ.pausado ? 'tocar' : 'pausa') };
      $('#vozProx').onclick = () => { speechSynthesis.cancel(); VOZ.fila = []; proximoTrecho(true) };
      $('#vozParar').onclick = pararVoz;
    }
    b.hidden = false; $('#vozTxt').textContent = txt;
  }
  function svgP(n) {
    const p = {pausa: '<path d="M8 5v14M16 5v14"/>', tocar: '<path d="M7 4l13 8-13 8z"/>', prox: '<path d="M5 4l10 8-10 8zM19 5v14"/>', parar: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>'}[n];
    return `<svg class="i" viewBox="0 0 24 24">${p}</svg>`;
  }
  function pararVoz() { VOZ.ativo = false; VOZ.fila = []; VOZ.fonte = null; try { speechSynthesis.cancel() } catch (e) {} const b = $('#vozBar'); if (b) b.hidden = true }
  function falar(txt) {
    return new Promise(ok => {
      const u = new SpeechSynthesisUtterance(txt); const v = vozPt(); if (v) u.voice = v; u.lang = v ? v.lang : 'pt-BR'; u.rate = 1;
      u.onend = u.onerror = () => ok(); speechSynthesis.speak(u);
    });
  }
  async function tocarFila() {
    while (VOZ.ativo && VOZ.fila.length) { const f = VOZ.fila.shift(); await falar(f) }
    if (VOZ.ativo) proximoTrecho(false);
  }
  async function proximoTrecho(pular) {  // pega o texto do próximo trecho (página do PDF ou capítulo)
    if (!VOZ.ativo || !VOZ.fonte) return;
    const t = await VOZ.fonte(pular);
    if (!t) { const algo = VOZ.lidoAlgo; pararVoz(); if (algo) toast('Leitura em voz alta concluída.'); return }
    VOZ.lidoAlgo = true;
    VOZ.fila = frases(t.texto); barraVoz(t.rotulo); tocarFila();
  }
  function iniciarVoz(fonte) {
    if (!vozDisponivel()) return toast('Este aparelho não tem leitura em voz alta disponível.', 4000);
    pararVoz(); VOZ.ativo = true; VOZ.pausado = false; VOZ.fonte = fonte; VOZ.lidoAlgo = false; VOZ.tela = document.body.dataset.tela;
    if (!speechSynthesis.getVoices().length) speechSynthesis.onvoiceschanged = () => {};
    proximoTrecho(false);
  }
  function lerEmVozAlta(pagina) {  // editor: lê a partir da página
    let i = pagina - 1, lidas = 0;
    iniciarVoz(async () => {
      while (++i < E.pags.length) {
        const it = await textoDaPagina(i); const t = it.map(x => x.s).join(' ').replace(/\s+/g, ' ').trim();
        if (t) { lidas++; irPara(i); return {texto: t, rotulo: `Lendo página ${i + 1} de ${E.pags.length}`} }
      }
      if (!lidas) toast('Este PDF não tem texto para ler (as páginas podem ser fotos).', 4000);
      return null;
    });
  }
  document.addEventListener('visibilitychange', () => { /* o Android pausa a voz em segundo plano; mantemos a fila */ });

  // ---------------------------------------------------------------- escanear documentos
  let SC = [];  // páginas: {img (HTMLImageElement original), giro, filtro, url}
  function montarScanner() {
    const t = document.createElement('section'); t.className = 'tela tela-sub'; t.id = 't-scanner';
    t.innerHTML = `<div class="subtopo"><button class="ib" id="scVoltar">${ic('esq')}</button><h3>Escanear documento</h3></div>
      <div class="subcorpo"><div class="wrap">
        <p style="margin:0 0 12px;color:var(--soft);font-size:14px">Fotografe cada página com o documento bem iluminado, sobre uma mesa escura. Ajuste o realce de cada página antes de criar o PDF.</p>
        <div class="sc-grade" id="scGrade"></div></div></div>
      <div class="subacoes"><button class="btn pri" id="scFoto">${ic('scanner')}Fotografar</button><button class="btn" id="scGal">Da galeria</button><button class="btn ok" id="scPdf">Criar PDF</button></div>`;
    $('main').append(t);
    let cam = document.createElement('input'); cam.type = 'file'; cam.accept = 'image/*'; cam.setAttribute('capture', 'environment'); cam.hidden = true; document.body.append(cam);
    let gal = document.createElement('input'); gal.type = 'file'; gal.accept = 'image/*'; gal.multiple = true; gal.hidden = true; document.body.append(gal);
    const add = async fs => { for (const f of fs) { try { const img = await carregarImg(f); SC.push({img, giro: 0, filtro: 'doc', url: null}) } catch (e) { toast('Não foi possível ler uma das fotos.') } } desenharScanner() };
    cam.onchange = () => add([...cam.files]).then(() => { cam.value = '' });
    gal.onchange = () => add([...gal.files]).then(() => { gal.value = '' });
    $('#scFoto').onclick = () => cam.click();
    $('#scGal').onclick = () => gal.click();
    $('#scVoltar').onclick = async () => { if (SC.length && !await confirmar('Sair do scanner?', 'As páginas fotografadas serão descartadas.', 'Sair')) return; SC = []; mostrarTela('inicio') };
    $('#scPdf').onclick = criarPdfScanner;
  }
  function carregarImg(f) {
    return new Promise((ok, erro) => { const u = URL.createObjectURL(f); const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = u });
  }
  const FILTROS = {original: 'Original', doc: 'Documento', pb: 'Preto e branco', cor: 'Cor realçada'};
  function processar(p, maxLado) {  // gira, reduz e aplica o realce
    const i = p.img, k = Math.min(1, maxLado / Math.max(i.naturalWidth, i.naturalHeight));
    let w = Math.round(i.naturalWidth * k), h = Math.round(i.naturalHeight * k);
    const c = document.createElement('canvas'), gira = p.giro % 180 !== 0;
    c.width = gira ? h : w; c.height = gira ? w : h;
    const x = c.getContext('2d', {willReadFrequently: true});
    x.translate(c.width / 2, c.height / 2); x.rotate(p.giro * Math.PI / 180); x.drawImage(i, -w / 2, -h / 2, w, h); x.setTransform(1, 0, 0, 1, 0, 0);
    if (p.filtro !== 'original') {
      const d = x.getImageData(0, 0, c.width, c.height), a = d.data, n = a.length / 4;
      if (p.filtro === 'cor') {
        for (let j = 0; j < a.length; j += 4) for (let q = 0; q < 3; q++) a[j + q] = Math.max(0, Math.min(255, (a[j + q] - 128) * 1.25 + 140));
      } else {
        const g = new Uint8ClampedArray(n);
        for (let j = 0, q = 0; q < n; j += 4, q++) g[q] = (a[j] * 77 + a[j + 1] * 150 + a[j + 2] * 29) >> 8;
        // fundo: média local larga (imagem integral) para tirar sombras e deixar o papel branco
        const W = c.width, H = c.height, S = new Float64Array((W + 1) * (H + 1));
        for (let y = 1; y <= H; y++) { let lin = 0; for (let xx = 1; xx <= W; xx++) { lin += g[(y - 1) * W + xx - 1]; S[y * (W + 1) + xx] = S[(y - 1) * (W + 1) + xx] + lin } }
        const r = Math.max(8, Math.round(Math.max(W, H) / 32));
        for (let y = 0; y < H; y++) {
          const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
          for (let xx = 0; xx < W; xx++) {
            const x0 = Math.max(0, xx - r), x1 = Math.min(W, xx + r + 1);
            const soma = S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0];
            const media = soma / ((x1 - x0) * (y1 - y0)), v = g[y * W + xx];
            let o;
            if (p.filtro === 'pb') o = v < media * .86 ? 0 : 255;
            else { const rel = Math.min(1.15, v / Math.max(1, media)); o = rel > .93 ? 255 : Math.max(0, Math.round(255 * Math.pow(rel / .93, 2.2))) }
            const j = (y * W + xx) * 4; a[j] = a[j + 1] = a[j + 2] = o;
          }
        }
      }
      x.putImageData(d, 0, 0);
    }
    return c;
  }
  function desenharScanner() {
    const G = $('#scGrade');
    if (!SC.length) { G.innerHTML = `<div class="vazio" style="grid-column:1/-1">Nenhuma página ainda.<br>Toque em <b>Fotografar</b>.</div>`; $('#scPdf').disabled = true; return }
    $('#scPdf').disabled = false;
    G.innerHTML = SC.map((p, k) => `<div class="sc-pg"><img data-k="${k}" alt="Página ${k + 1}"><small>Página ${k + 1}</small>
      <select data-f="${k}" aria-label="Realce">${Object.entries(FILTROS).map(([v, t]) => `<option value="${v}"${p.filtro === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <div class="ac"><button class="ib" data-g="${k}" aria-label="Girar">${ic('girar')}</button><button class="ib" data-e="${k}" ${k ? '' : 'disabled'} aria-label="Mover para trás">${ic('esq')}</button><button class="ib" data-d="${k}" ${k < SC.length - 1 ? '' : 'disabled'} aria-label="Mover para frente">${ic('dir')}</button><button class="ib" data-x="${k}" aria-label="Tirar">${ic('lixo')}</button></div></div>`).join('');
    SC.forEach((p, k) => { requestAnimationFrame(() => { const c = processar(p, 700); const im = G.querySelector(`img[data-k="${k}"]`); if (im) im.src = c.toDataURL('image/jpeg', .8) }) });
    G.querySelectorAll('[data-f]').forEach(s => s.onchange = () => { SC[+s.dataset.f].filtro = s.value; desenharScanner() });
    G.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { const p = SC[+b.dataset.g]; p.giro = (p.giro + 90) % 360; desenharScanner() });
    G.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { SC.splice(+b.dataset.x, 1); desenharScanner() });
    G.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const k = +b.dataset.e; [SC[k - 1], SC[k]] = [SC[k], SC[k - 1]]; desenharScanner() });
    G.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const k = +b.dataset.d; [SC[k + 1], SC[k]] = [SC[k], SC[k + 1]]; desenharScanner() });
  }
  async function criarPdfScanner() {
    if (!SC.length) return;
    carregando(true, 'Criando o PDF…');
    try {
      const doc = await PL.PDFDocument.create();
      for (let k = 0; k < SC.length; k++) {
        $('#carTxt').textContent = `Criando o PDF… página ${k + 1} de ${SC.length}`;
        await new Promise(r => setTimeout(r, 10));
        const p = SC[k], c = processar(p, 2200);
        const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', p.filtro === 'original' || p.filtro === 'cor' ? .85 : .8));
        const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const ret = c.width > c.height, PW = ret ? 842 : 595, PH = ret ? 595 : 842, M = 18;
        const s = Math.min((PW - 2 * M) / c.width, (PH - 2 * M) / c.height);
        doc.addPage([PW, PH]).drawImage(img, {x: (PW - c.width * s) / 2, y: (PH - c.height * s) / 2, width: c.width * s, height: c.height * s});
        c.width = c.height = 0;
      }
      doc.setProducer('Jota PDF'); doc.setTitle('Documento escaneado');
      const bytes = await doc.save(); carregando(false);
      const nome = `Escaneado ${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')} ${new Date().toTimeString().slice(0, 5).replace(':', 'h')}.pdf`;
      SC = []; await abrirBytes(bytes, nome, {novo: true});
      entregar(bytes, nome, 'O documento escaneado já está aberto aqui. Salve ou envie:');
    } catch (e) { carregando(false); console.error(e); toast('Não foi possível criar o PDF: ' + (e.message || e), 4500) }
  }
  function abrirScanner() {
    if (!$('#t-scanner')) montarScanner();
    SC = []; mostrarTela('scanner'); desenharScanner();
  }

  // ---------------------------------------------------------------- diagnóstico
  function textoDiag() {
    const l = DIAG.lista();
    const tw = document.referrer.startsWith('android-app://') || sessionStorage.getItem('jota-twa') === '1';
    const cab = `Jota PDF ${VERSAO}${tw ? ' (app Android)' : ''}\n${navigator.userAgent}\nTela ${screen.width}×${screen.height} · ${new Date().toLocaleString('pt-BR')}\n`;
    return cab + '\n' + (l.length ? l.map(e => `[${new Date(e.t).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'medium'})}] v${e.v} ${e.tela ? '(' + e.tela + ') ' : ''}${e.tipo === 'aviso' ? 'aviso: ' : ''}${e.m}`).join('\n') : 'Nenhum erro registrado.');
  }
  async function diagnostico() {
    const t = textoDiag();
    const r = await abrirFolha('Registro de erros', 'Envie isto para quem cuida do app', `<div class="diag">${esc(t)}</div>`, [['Limpar', 'limpar'], ['Copiar', 'copiar'], ['Enviar', 'enviar', 'pri']]);
    if (r === 'limpar') { DIAG.limpar(); toast('Registro apagado') }
    else if (r === 'copiar') { try { await navigator.clipboard.writeText(t); toast('Copiado') } catch (e) { toast('Não deu para copiar. Toque e segure no texto para selecionar.') } }
    else if (r === 'enviar') {
      try { if (navigator.share) await navigator.share({title: 'Jota PDF - registro de erros', text: t}); else { await navigator.clipboard.writeText(t); toast('Copiado. Cole na conversa.') } }
      catch (e) { if (e.name !== 'AbortError') { try { await navigator.clipboard.writeText(t); toast('Copiado. Cole na conversa.') } catch (e2) {} } }
    }
  }
  if (document.referrer.startsWith('android-app://')) { try { sessionStorage.setItem('jota-twa', '1') } catch (e) {} }

  // ---------------------------------------------------------------- ligações com o app
  const at = $('#aScanner'); if (at) at.onclick = abrirScanner;
  // ao abrir um PDF, avisa se tem formulário
  const _ab = window.abrirBytes;
  if (typeof _ab === 'function') window.abrirBytes = async function () { const r = await _ab.apply(this, arguments); setTimeout(avisarFormulario, 900); return r };
  // para a voz ao sair do documento
  const _mt = window.mostrarTela;
  if (typeof _mt === 'function') window.mostrarTela = function (t) { if (VOZ.ativo && t !== VOZ.tela) pararVoz(); return _mt.apply(this, arguments) };
  window.FERRAMENTAS = {contarCampos, preencherFormulario, comprimir, lerEmVozAlta, iniciarVoz, pararVoz, abrirScanner, diagnostico};
})();
