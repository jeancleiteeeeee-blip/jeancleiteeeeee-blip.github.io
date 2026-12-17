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
      await abrirBytes(bytes, E.nome, {id, anots, pagina: pag, zoom, tinhaSenha: E.tinhaSenha});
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

  // ---------------------------------------------------------------- entregar arquivos que não são PDF (Word, imagens, texto, vários PDFs)
  function baixarArq(a) {
    const url = URL.createObjectURL(new Blob([a.bytes], {type: a.tipo}));
    const el = document.createElement('a'); el.href = url; el.download = a.nome; document.body.append(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function zipar(arqs, nome) {
    await carregarLib('lib/jszip.min.js', () => window.JSZip);
    const z = new JSZip(); arqs.forEach(a => z.file(a.nome, a.bytes));
    return {bytes: await z.generateAsync({type: 'uint8array'}), nome, tipo: 'application/zip'};
  }
  function carregarLib(src, pronto) {
    if (pronto()) return Promise.resolve();
    return new Promise((ok, erro) => { const s = document.createElement('script'); s.src = src; s.onload = () => pronto() ? ok() : erro(new Error('não carregou ' + src)); s.onerror = () => erro(new Error('sem internet para carregar ' + src)); document.head.append(s) });
  }
  async function entregarArquivos(arqs, titulo, msg, nomeZip) {
    const total = arqs.reduce((s, a) => s + a.bytes.length, 0);
    const sub = arqs.length === 1 ? `${arqs[0].nome} · ${tamTxt(total)}` : `${arqs.length} arquivos · ${tamTxt(total)}`;
    for (let t = 0; t < 3; t++) {
      const r = await abrirFolha(titulo, sub, msg || t ? `<p style="margin:0;color:var(--soft)">${t ? 'Toque em Compartilhar mais uma vez para abrir o menu do Android.' : msg}</p>` : null, [['Salvar no aparelho', 'salvar'], ['Compartilhar', 'comp', 'pri']]);
      if (r === 'salvar') {
        if (arqs.length > 3 && nomeZip) { baixarArq(await zipar(arqs, nomeZip)); toast('Salvo em Downloads: ' + nomeZip, 3500) }
        else { for (const a of arqs) { baixarArq(a); await new Promise(ok => setTimeout(ok, 350)) } toast(arqs.length === 1 ? 'Salvo em Downloads: ' + arqs[0].nome : `${arqs.length} arquivos salvos em Downloads`, 3500) }
        return;
      }
      if (r !== 'comp') return;
      const fs = arqs.map(a => new File([a.bytes], a.nome, {type: a.tipo}));
      if (!(navigator.share && navigator.canShare && navigator.canShare({files: fs}))) {
        if (arqs.length > 3 && nomeZip) baixarArq(await zipar(arqs, nomeZip)); else arqs.forEach(baixarArq);
        toast('O Android não deixa compartilhar este tipo de arquivo direto daqui. Ele foi salvo em Downloads: envie pelo app de Arquivos ou anexe no WhatsApp.', 6000);
        return;
      }
      try { await navigator.share({files: fs}); return }
      catch (e) { if (e.name === 'AbortError') return; if (e.name !== 'NotAllowedError') { toast('Não deu para compartilhar: ' + (e.message || e), 4000); return } }
    }
  }

  // ---------------------------------------------------------------- proteger com senha
  async function pedirSenhaNova(senhaPadrao, comPermissoes = true) {
    const d = document.createElement('div');
    d.innerHTML = `<label class="f-campo"><span>Senha para abrir</span><input type="password" id="sn1" autocomplete="new-password" value="${esc(senhaPadrao || '')}"></label>
      <label class="f-campo"><span>Repita a senha</span><input type="password" id="sn2" autocomplete="new-password" value="${esc(senhaPadrao || '')}"></label>
      <div class="f-ck"><button class="sw" role="switch" id="snVer" aria-checked="false" aria-label="Mostrar a senha"></button><span>Mostrar a senha</span></div>
      ${comPermissoes ? `<div class="f-pg">Quem abrir com a senha pode</div>
      <div class="f-ck"><button class="sw" role="switch" data-p="imprimir" aria-checked="true" aria-label="Imprimir"></button><span>Imprimir</span></div>
      <div class="f-ck"><button class="sw" role="switch" data-p="copiar" aria-checked="true" aria-label="Copiar o texto"></button><span>Copiar o texto</span></div>
      <div class="f-ck"><button class="sw" role="switch" data-p="editar" aria-checked="true" aria-label="Alterar o documento"></button><span>Alterar o documento</span></div>` : ''}
      <p style="margin:10px 0 0;color:var(--soft);font-size:12.5px">Proteção AES-256, a mesma usada por bancos. <b>Guarde a senha:</b> sem ela ninguém abre o arquivo, nem o Jota PDF.</p>`;
    d.querySelectorAll('.sw').forEach(b => b.onclick = () => b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')));
    d.querySelector('#snVer').addEventListener('click', () => { const v = d.querySelector('#snVer').getAttribute('aria-checked') === 'true'; d.querySelectorAll('input').forEach(i => i.type = v ? 'text' : 'password') });
    for (;;) {
      setTimeout(() => { const i = d.querySelector('#sn1'); if (i && !i.value) i.focus() }, 300);
      const r = await abrirFolha('Proteger com senha', E.nome || '', d, [['Cancelar', null], ['Proteger', 'ok', 'pri']]);
      if (r !== 'ok') return null;
      const s1 = d.querySelector('#sn1').value, s2 = d.querySelector('#sn2').value;
      if (s1.length < 4) { toast('Use uma senha com pelo menos 4 caracteres.', 3500); continue }
      if (s1 !== s2) { toast('As duas senhas não são iguais. Digite de novo.', 3500); d.querySelector('#sn2').value = ''; continue }
      const p = k => { const b = d.querySelector(`[data-p="${k}"]`); return !b || b.getAttribute('aria-checked') === 'true' };
      return {senha: s1, imprimir: p('imprimir'), copiar: p('copiar'), editar: p('editar')};
    }
  }
  async function protegerBytes(bytes, nome, senhaPadrao) {
    if (!window.SEGURANCA) { toast('A proteção não carregou. Feche e abra o app de novo.', 4000); return null }
    const o = await pedirSenhaNova(senhaPadrao);
    if (!o) return null;
    carregando(true, 'Protegendo…');
    try { return await SEGURANCA.proteger(bytes, o.senha, o) }
    catch (e) { console.error(e); toast('Não foi possível proteger: ' + (e.message || e), 4500); return null }
    finally { carregando(false) }
  }
  async function protegerComSenha() {
    if (!E.doc) return;
    carregando(true, 'Preparando…'); let bytes;
    try { bytes = await pdfFinal() } catch (e) { carregando(false); return toast('Erro ao gerar: ' + (e.message || e), 4000) }
    carregando(false);
    const out = await protegerBytes(bytes, E.nome, E.tinhaSenha ? E.senhaAberta : '');
    if (out) await entregar(out, nomeSeguro(base() + ' (protegido)'), 'Protegido com senha. Para abrir, a pessoa vai precisar digitar a senha.');
  }
  async function salvarSemSenha() {
    carregando(true, 'Tirando a senha…'); let bytes;
    try { bytes = await pdfFinal() } catch (e) { carregando(false); return toast('Erro ao gerar: ' + (e.message || e), 4000) }
    carregando(false);
    await entregar(bytes, nomeSeguro(base() + ' (sem senha)'), 'Cópia sem senha: qualquer pessoa consegue abrir.');
  }

  // ---------------------------------------------------------------- texto organizado em parágrafos (para leitura adaptada, Word e .txt)
  async function blocosDaPagina(doc, n) {
    const pg = await doc.getPage(n), tc = await pg.getTextContent();
    const its = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const [a, b, c, d, e, f] = it.transform, tam = Math.hypot(c, d) || Math.hypot(a, b) || 10;
      if (Math.abs(b) > Math.abs(a) * .3) continue;  // ignora texto em pé (de lado)
      its.push({s: it.str, x: e, y: f, w: it.width || it.str.length * tam * .5, tam});
    }
    if (!its.length) return [];
    its.sort((p, q) => Math.abs(q.y - p.y) > Math.min(p.tam, q.tam) * .45 ? q.y - p.y : p.x - q.x);
    const linhas = [];
    for (const it of its) {
      const L = linhas[linhas.length - 1];
      if (L && Math.abs(L.y - it.y) < Math.min(L.tam, it.tam) * .45) {
        const vao = it.x - L.fim;
        if (vao > L.tam * 3) L.t += '   '; else if (vao > L.tam * .12 && !/\s$/.test(L.t) && !/^\s/.test(it.s)) L.t += ' ';
        L.t += it.s; L.fim = Math.max(L.fim, it.x + it.w); L.tam = Math.max(L.tam, it.tam);
      } else linhas.push({t: it.s, y: it.y, x: it.x, fim: it.x + it.w, tam: it.tam});
    }
    linhas.forEach(l => l.t = l.t.replace(/\s+/g, ' ').trim());
    const ls = linhas.filter(l => l.t);
    if (!ls.length) return [];
    const tams = ls.map(l => l.tam).sort((a, b) => a - b), corpo = tams[Math.floor(tams.length / 2)];
    const larg = Math.max(...ls.map(l => l.fim - l.x));
    const blocos = [];
    let atual = null;
    ls.forEach((l, k) => {
      const titulo = l.tam > corpo * 1.18 && l.t.length < 140;
      const ant = ls[k - 1];
      let novo = !atual || titulo || atual.tipo === 'h';
      if (!novo && ant) {
        const passo = ant.y - l.y;
        if (passo > ant.tam * 1.85 || passo < 0) novo = true;                                   // espaço grande ou mudou de coluna
        else if (Math.abs(l.tam - ant.tam) > corpo * .15) novo = true;                         // mudou o tamanho da letra
        else if (/^([•●▪◦\-–—*]|\d{1,3}[.)]|[a-z][.)])\s/.test(l.t)) novo = true;              // item de lista
        else if (/[.!?:;]["”')]?$/.test(ant.t) && (ant.fim - ant.x) < larg * .72) novo = true;  // linha curta que termina a frase
      }
      if (novo) { atual = {tipo: titulo ? 'h' : 'p', t: l.t}; blocos.push(atual) }
      else if (/[a-zà-ú]-$/i.test(atual.t) && /^[a-zà-ú]/.test(l.t)) atual.t = atual.t.slice(0, -1) + l.t;  // junta palavra separada por hífen
      else atual.t += ' ' + l.t;
    });
    return blocos;
  }

  // ---------------------------------------------------------------- leitura adaptada (refluxo)
  const RFX_TEMAS = {claro: ['#ffffff', '#1d1d1f'], sepia: ['#f4ecd8', '#3b2f1e'], escuro: ['#1c1f24', '#d7dae0'], preto: ['#000000', '#c9c9c9']};
  let RFX = null;
  function montarRefluxo() {
    const t = document.createElement('section'); t.className = 'tela tela-sub'; t.id = 't-refluxo';
    t.innerHTML = `<div class="subtopo"><button class="ib">${ic('esq')}</button><h3>Leitura adaptada</h3>
        <button class="ib" id="rfMenos" aria-label="Letra menor"><b style="font-size:13px">A−</b></button><button class="ib" id="rfMais" aria-label="Letra maior"><b style="font-size:17px">A+</b></button>
        <button class="ib" id="rfTema" aria-label="Cor do fundo">${ic('lua')}</button></div>
      <div class="subcorpo" id="rfCorpo"><article id="rfTexto"></article><div id="rfFim" class="vazio"></div></div>`;
    $('main').append(t);
    const aj = () => { AJ.refluxo = AJ.refluxo || {tam: 19, tema: 'claro'}; return AJ.refluxo };
    $('#rfMenos').onclick = () => { aj().tam = Math.max(13, aj().tam - 2); salvarAj(); estiloRefluxo() };
    $('#rfMais').onclick = () => { aj().tam = Math.min(34, aj().tam + 2); salvarAj(); estiloRefluxo() };
    $('#rfTema').onclick = () => { const k = Object.keys(RFX_TEMAS); aj().tema = k[(k.indexOf(aj().tema) + 1) % k.length]; salvarAj(); estiloRefluxo() };
    $('#rfCorpo').addEventListener('scroll', () => { if (!RFX) return; const c = $('#rfCorpo'); if (c.scrollTop + c.clientHeight > c.scrollHeight - 900) carregarMaisRefluxo(); RFX.pagVista = paginaVisivelRefluxo() }, {passive: true});
  }
  function estiloRefluxo() {
    const a = AJ.refluxo || {tam: 19, tema: 'claro'}, [bg, fg] = RFX_TEMAS[a.tema] || RFX_TEMAS.claro;
    const c = $('#rfCorpo'); c.style.background = bg; c.style.color = fg;
    $('#rfTexto').style.fontSize = a.tam + 'px';
  }
  function paginaVisivelRefluxo() {
    const c = $('#rfCorpo'), y = c.getBoundingClientRect().top + 60; let p = RFX.inicio;
    for (const s of $$('#rfTexto .rf-pg')) { if (s.getBoundingClientRect().top <= y) p = +s.dataset.p; else break }
    return p;
  }
  async function carregarMaisRefluxo() {
    if (!RFX || RFX.ocupado || RFX.prox >= E.pags.length) return;
    RFX.ocupado = true; const meu = RFX;
    try {
      const art = $('#rfTexto'); let n = 0;
      while (meu.prox < E.pags.length && n < 6) {
        const i = meu.prox++; n++;
        const bl = await blocosDaPagina(E.doc, i + 1); if (RFX !== meu) return;
        meu.comTexto += bl.length ? 1 : 0;
        const s = document.createElement('section'); s.className = 'rf-pg'; s.dataset.p = i;
        s.innerHTML = `<div class="rf-nr">Página ${i + 1}</div>` + (bl.length ? bl.map(b => b.tipo === 'h' ? `<h4>${esc(b.t)}</h4>` : `<p>${esc(b.t)}</p>`).join('') : `<p class="rf-vazia">Esta página não tem texto (pode ser foto ou desenho).</p>`);
        art.append(s);
      }
      $('#rfFim').textContent = meu.prox >= E.pags.length ? (meu.comTexto ? 'Fim do documento' : 'Este PDF não tem texto para adaptar: as páginas são imagens. Use "Reconhecer texto" no menu ⋮ para transformar as fotos em texto.') : 'Carregando…';
    } finally { meu.ocupado = false }
    const c = $('#rfCorpo'); if (c.scrollHeight <= c.clientHeight + 200) carregarMaisRefluxo();
  }
  async function abrirRefluxo() {
    if (!E.doc) return;
    if (!$('#t-refluxo')) montarRefluxo();
    RFX = {inicio: E.atual, prox: E.atual, comTexto: 0, pagVista: E.atual, ocupado: false};
    $('#rfTexto').innerHTML = ''; $('#rfFim').textContent = 'Carregando…';
    if (E.atual > 0) $('#rfTexto').innerHTML = `<button class="btn" id="rfAntes" style="margin:0 auto 14px;display:block">Mostrar desde a página 1</button>`;
    const b = $('#rfAntes'); if (b) b.onclick = () => { RFX.prox = 0; RFX.inicio = 0; $('#rfTexto').innerHTML = ''; carregarMaisRefluxo() };
    estiloRefluxo(); mostrarTela('refluxo'); $('#rfCorpo').scrollTop = 0;
    await carregarMaisRefluxo();
  }
  function fecharRefluxo() { const p = RFX ? RFX.pagVista : E.atual; RFX = null; mostrarTela('leitor'); setTimeout(() => irPara(p), 60) }

  // ---------------------------------------------------------------- converter (Word, imagens, texto)
  const xmlEsc = t => String(t).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  async function todosOsBlocos(progresso) {
    const out = [];
    for (let i = 0; i < E.pags.length; i++) { if (progresso) progresso(i); out.push(await blocosDaPagina(E.doc, i + 1)) }
    return out;
  }
  async function gerarDocx(paginas, titulo) {
    await carregarLib('lib/jszip.min.js', () => window.JSZip);
    const run = (t, h) => `<w:r>${h ? '<w:rPr><w:b/><w:sz w:val="30"/></w:rPr>' : ''}<w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r>`;
    let corpo = '';
    paginas.forEach((bl, k) => {
      if (k) corpo += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      if (!bl.length) corpo += `<w:p>${run('[Página ' + (k + 1) + ' sem texto]')}</w:p>`;
      bl.forEach(b => { corpo += b.tipo === 'h' ? `<w:p><w:pPr><w:pStyle w:val="Ttulo"/><w:spacing w:before="240" w:after="120"/></w:pPr>${run(b.t, true)}</w:p>` : `<w:p><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>${run(b.t)}</w:p>` });
    });
    const z = new JSZip();
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
    z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Ttulo"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style></w:styles>');
    z.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(titulo)}</dc:title><dc:creator>Jota PDF</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`);
    z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${corpo}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    return await z.generateAsync({type: 'uint8array', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }
  async function imagensDasPaginas(paginas, formato, dpi) {
    const bytes = await pdfFinal(), src = await pdfjsLib.getDocument({data: bytes, isEvalSupported: false}).promise, out = [];
    try {
      for (const i of paginas) {
        $('#carTxt').textContent = `Gerando imagem ${out.length + 1} de ${paginas.length}…`;
        const pg = await src.getPage(i + 1), vp = pg.getViewport({scale: dpi / 72});
        const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        await pg.render({canvasContext: x, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE}).promise;
        const blob = await new Promise(r => c.toBlob(r, formato === 'png' ? 'image/png' : 'image/jpeg', .9));
        out.push({bytes: new Uint8Array(await blob.arrayBuffer()), nome: `${base()} - página ${i + 1}.${formato === 'png' ? 'png' : 'jpg'}`, tipo: formato === 'png' ? 'image/png' : 'image/jpeg'});
        c.width = c.height = 0;
      }
    } finally { src.destroy() }
    return out;
  }
  async function converter() {
    if (!E.doc) return;
    const OP = [['word', 'word', 'Word (.docx)', 'Texto editável, com títulos e parágrafos'], ['jpg', 'imagem', 'Imagens JPG', 'Cada página vira uma foto (bom para WhatsApp)'],
      ['png', 'imagem', 'Imagens PNG', 'Máxima nitidez, arquivo maior'], ['txt', 'texto', 'Texto (.txt)', 'Só o texto, sem formatação']];
    const d = document.createElement('div');
    d.innerHTML = OP.map(([k, icn, t, s]) => `<button class="menu-it" data-k="${k}"><span class="bolha">${ic(icn)}</span><span>${t}<small>${s}</small></span></button>`).join('');
    d.querySelectorAll('.menu-it').forEach(b => b.onclick = () => fecharFolha(b.dataset.k));
    const k = await abrirFolha('Converter PDF', E.nome, d, [['Cancelar', null]]);
    if (!k) return;
    let paginas = E.pags.map((_, i) => i);
    if ((k === 'jpg' || k === 'png') && E.pags.length > 1) {
      const q = await abrirFolha('Quais páginas?', `O documento tem ${E.pags.length} páginas.`, null, [['Só a página ' + (E.atual + 1), 'uma'], ['Todas', 'todas', 'pri']]);
      if (!q) return; if (q === 'uma') paginas = [E.atual];
    }
    carregando(true, 'Convertendo…');
    try {
      if (k === 'jpg' || k === 'png') {
        const arqs = await imagensDasPaginas(paginas, k, k === 'png' ? 170 : 150);
        carregando(false); return entregarArquivos(arqs, arqs.length === 1 ? 'Imagem pronta' : 'Imagens prontas', arqs.length > 1 ? 'No WhatsApp, as imagens vão juntas, na ordem das páginas.' : '', base() + ' - imagens.zip');
      }
      const bl = await todosOsBlocos(i => $('#carTxt').textContent = `Lendo o texto… página ${i + 1} de ${E.pags.length}`);
      const vazias = bl.filter(b => !b.length).length;
      if (vazias === bl.length) { carregando(false); return abrirFolha('Sem texto', '', '<p style="margin:0">Este PDF não tem texto: as páginas são imagens (foto ou escaneado). Use <b>Reconhecer texto (OCR)</b> no menu ⋮ primeiro e depois converta.</p>', [['Entendi', null, 'pri']]) }
      let arq;
      if (k === 'word') arq = {bytes: await gerarDocx(bl, base()), nome: base() + '.docx', tipo: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
      else arq = {bytes: new TextEncoder().encode(bl.map((b, i) => `--- Página ${i + 1} ---\n\n` + b.map(x => x.t).join('\n\n')).join('\n\n\n')), nome: base() + '.txt', tipo: 'text/plain'};
      carregando(false);
      entregarArquivos([arq], 'Arquivo pronto', (vazias ? `${vazias} página(s) sem texto ficaram de fora. ` : '') + (k === 'word' ? 'O texto e os títulos vão para o Word; fotos e tabelas desenhadas não vão.' : ''));
    } catch (e) { carregando(false); console.error(e); toast('Não foi possível converter: ' + (e.message || e), 4500) }
  }

  // ---------------------------------------------------------------- dividir PDF
  function lerIntervalos(t, total) {
    const partes = [];
    for (const pedaco of String(t).split(/[;,]/)) {
      const m = pedaco.trim().match(/^(\d+)\s*(?:-|a|até)\s*(\d+)$/i) || pedaco.trim().match(/^(\d+)$/);
      if (!m) { if (pedaco.trim()) return null; continue }
      const a = +m[1], b = +(m[2] || m[1]);
      if (a < 1 || b > total || a > b) return null;
      partes.push(Array.from({length: b - a + 1}, (_, k) => a - 1 + k));
    }
    return partes.length ? partes : null;
  }
  async function dividir() {
    if (!E.doc) return;
    const n = E.pags.length;
    if (n < 2) return toast('O documento tem só 1 página.');
    const d = document.createElement('div');
    d.innerHTML = `<button class="comp-op on" data-k="cada"><span><b>Uma página por arquivo</b><small>${n} arquivos</small></span></button>
      <button class="comp-op" data-k="n"><span><b>A cada várias páginas</b><small>Ex.: de 2 em 2</small></span></button>
      <button class="comp-op" data-k="int"><span><b>Escolher os trechos</b><small>Ex.: 1-3, 4-10, 11</small></span></button>
      <label class="f-campo" id="dvCampo" hidden><span id="dvRot"></span><input type="text" id="dvVal" inputmode="text"></label>`;
    let modo = 'cada';
    d.querySelectorAll('.comp-op').forEach(b => b.onclick = () => {
      modo = b.dataset.k; d.querySelectorAll('.comp-op').forEach(x => x.classList.toggle('on', x === b));
      d.querySelector('#dvCampo').hidden = modo === 'cada';
      d.querySelector('#dvRot').textContent = modo === 'n' ? 'Quantas páginas em cada arquivo' : `Trechos (o documento tem ${n} páginas)`;
      const v = d.querySelector('#dvVal'); v.value = modo === 'n' ? '2' : `1-${Math.ceil(n / 2)}, ${Math.ceil(n / 2) + 1}-${n}`; v.inputMode = modo === 'n' ? 'numeric' : 'text';
    });
    let grupos;
    for (;;) {
      if (await abrirFolha('Dividir PDF', E.nome, d, [['Cancelar', null], ['Dividir', 'ok', 'pri']]) !== 'ok') return;
      const v = d.querySelector('#dvVal').value;
      if (modo === 'cada') grupos = E.pags.map((_, i) => [i]);
      else if (modo === 'n') { const k = parseInt(v, 10); if (!(k >= 1 && k < n)) { toast(`Digite um número de 1 a ${n - 1}.`); continue } grupos = []; for (let i = 0; i < n; i += k) grupos.push(Array.from({length: Math.min(k, n - i)}, (_, j) => i + j)) }
      else { grupos = lerIntervalos(v, n); if (!grupos) { toast('Escreva os trechos assim: 1-3, 4-10, 11'); continue } }
      break;
    }
    carregando(true, 'Dividindo…');
    try {
      const src = await PDFLib.PDFDocument.load(await pdfFinal()), arqs = [];
      for (const g of grupos) {
        const out = await PDFLib.PDFDocument.create(); (await out.copyPages(src, g)).forEach(p => out.addPage(p));
        const rot = g.length === 1 ? `página ${g[0] + 1}` : `páginas ${g[0] + 1}-${g[g.length - 1] + 1}`;
        arqs.push({bytes: await out.save(), nome: `${base()} (${rot}).pdf`, tipo: 'application/pdf'});
      }
      carregando(false);
      entregarArquivos(arqs, `${arqs.length} PDFs prontos`, '', base() + ' - dividido.zip');
    } catch (e) { carregando(false); console.error(e); toast('Não foi possível dividir: ' + (e.message || e), 4500) }
  }

  // ---------------------------------------------------------------- propriedades do documento
  async function propriedades() {
    if (!E.doc) return;
    let info = {}; try { info = (await E.doc.getMetadata()).info || {} } catch (e) {}
    const C = [['Title', 'Título'], ['Author', 'Autor'], ['Subject', 'Assunto'], ['Keywords', 'Palavras-chave']];
    const d = document.createElement('div');
    d.innerHTML = C.map(([k, r]) => `<label class="f-campo"><span>${r}</span><input type="text" data-k="${k}" value="${esc(info[k] || '')}"></label>`).join('') +
      `<p style="margin:6px 0 0;color:var(--soft);font-size:12.5px">${info.Creator ? 'Criado com: ' + esc(info.Creator) + '<br>' : ''}${info.Producer ? 'Gerado por: ' + esc(info.Producer) : ''}</p>`;
    if (await abrirFolha('Propriedades do documento', 'Aparecem no Windows, no Drive e em outros leitores', d, [['Cancelar', null], ['Salvar', 'ok', 'pri']]) !== 'ok') return;
    const v = k => d.querySelector(`[data-k="${k}"]`).value.trim();
    await opPdf('Salvando…', async pdf => {
      pdf.setTitle(v('Title'), {showInWindowTitleBar: !!v('Title')}); pdf.setAuthor(v('Author')); pdf.setSubject(v('Subject'));
      pdf.setKeywords(v('Keywords') ? v('Keywords').split(/[,;]/).map(x => x.trim()).filter(Boolean) : []);
    });
    toast('Propriedades salvas');
  }

  // ---------------------------------------------------------------- criar: PDF em branco e texto para PDF
  async function novoEmBranco() {
    const d = document.createElement('div'); let tam = 'a4', fundo = 'branco';
    d.innerHTML = `<div class="f-pg">Tamanho</div><div class="seg" data-g="tam"><button class="on" data-v="a4">A4</button><button data-v="carta">Carta</button><button data-v="a5">A5</button></div>
      <div class="f-pg">Página</div><div class="seg" data-g="fundo"><button class="on" data-v="branco">Lisa</button><button data-v="linhas">Pautada</button><button data-v="grade">Quadriculada</button></div>
      <label class="f-campo"><span>Quantas páginas</span><input type="number" id="nbQtd" min="1" max="100" value="1" inputmode="numeric"></label>`;
    d.querySelectorAll('.seg').forEach(s => s.querySelectorAll('button').forEach(b => b.onclick = () => { s.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); if (s.dataset.g === 'tam') tam = b.dataset.v; else fundo = b.dataset.v }));
    if (await abrirFolha('Novo PDF em branco', 'Para escrever, desenhar ou assinar', d, [['Cancelar', null], ['Criar', 'ok', 'pri']]) !== 'ok') return;
    const qtd = Math.max(1, Math.min(100, parseInt(d.querySelector('#nbQtd').value, 10) || 1));
    const [W, H] = {a4: [595.28, 841.89], carta: [612, 792], a5: [419.53, 595.28]}[tam];
    const pdf = await PDFLib.PDFDocument.create(), cinza = PDFLib.rgb(.78, .82, .88);
    for (let i = 0; i < qtd; i++) {
      const p = pdf.addPage([W, H]);
      if (fundo === 'linhas') for (let y = H - 72; y > 40; y -= 24) p.drawLine({start: {x: 40, y}, end: {x: W - 40, y}, thickness: .6, color: cinza});
      if (fundo === 'grade') { for (let y = H - 30; y > 20; y -= 18) p.drawLine({start: {x: 20, y}, end: {x: W - 20, y}, thickness: .4, color: cinza}); for (let x = 20; x < W - 10; x += 18) p.drawLine({start: {x, y: 20}, end: {x, y: H - 30}, thickness: .4, color: cinza}) }
    }
    pdf.setProducer('Jota PDF'); pdf.setCreator('Jota PDF');
    await abrirBytes(await pdf.save(), `Novo documento ${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.pdf`, {novo: true});
    toast('Use a aba Inserir para escrever (Texto) ou desenhar (Caneta).', 4000);
  }
  async function textoParaPdf() {
    const d = document.createElement('div');
    d.innerHTML = `<label class="f-campo"><span>Título (opcional)</span><input type="text" id="tpTit"></label>
      <label class="f-campo"><span>Texto</span><textarea id="tpTxt" style="min-height:38dvh" placeholder="Digite ou cole o texto aqui"></textarea></label>`;
    for (;;) {
      if (await abrirFolha('Texto para PDF', 'Vira um PDF A4 com letra fácil de ler', d, [['Cancelar', null], ['Criar PDF', 'ok', 'pri']]) !== 'ok') return;
      if (d.querySelector('#tpTxt').value.trim()) break;
      toast('Escreva ou cole algum texto.');
    }
    const tit = d.querySelector('#tpTit').value.trim(), txt = d.querySelector('#tpTxt').value.replace(/\r/g, '');
    carregando(true, 'Criando…');
    try {
      const pdf = await PDFLib.PDFDocument.create(), F = await pdf.embedFont(PDFLib.StandardFonts.Helvetica), FB = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
      const W = 595.28, H = 841.89, M = 56, T = 11.5, LH = T * 1.45, larg = W - 2 * M;
      let p = pdf.addPage([W, H]), y = H - M;
      const nova = () => { p = pdf.addPage([W, H]); y = H - M };
      const quebrar = (s, f, tam) => { const out = []; for (const par of s.split('\n')) { let lin = ''; for (const w of par.split(/(\s+)/)) { const t = lin + w; if (f.widthOfTextAtSize(t.trim(), tam) > larg && lin.trim()) { out.push(lin.trim()); lin = w.trimStart() } else lin = t } out.push(lin.trim()) } return out };
      if (tit) { for (const l of quebrar(limparTexto(tit, true), FB, 18)) { p.drawText(l, {x: M, y: y - 18, size: 18, font: FB, color: PDFLib.rgb(.1, .1, .12)}); y -= 26 } y -= 10 }
      for (const l of quebrar(limparTexto(txt, false), F, T)) { if (y - LH < M) nova(); y -= LH; if (l) p.drawText(l, {x: M, y, size: T, font: F, color: PDFLib.rgb(.12, .12, .14)}) }
      pdf.getPages().forEach((pg, i, a) => a.length > 1 && pg.drawText(`${i + 1} / ${a.length}`, {x: W / 2 - 12, y: 28, size: 9, font: F, color: PDFLib.rgb(.5, .5, .55)}));
      pdf.setTitle(tit || 'Texto'); pdf.setProducer('Jota PDF');
      carregando(false);
      await abrirBytes(await pdf.save(), (tit || 'Texto') .replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60) + '.pdf', {novo: true});
    } catch (e) { carregando(false); console.error(e); toast('Não foi possível criar: ' + (e.message || e), 4500) }
  }

  // ---------------------------------------------------------------- central de ferramentas (tela inicial)
  const TODAS = [
    ['proteger', 'cadeado', 'Proteger com senha', 'pdf'], ['semsenha', 'cadeadoAberto', 'Tirar a senha', 'pdf'], ['converter', 'converter', 'Converter PDF', 'pdf'],
    ['ocr', 'ocr', 'Reconhecer texto (OCR)', 'pdf'], ['comprimir', 'comprimir', 'Reduzir tamanho', 'pdf'], ['dividir', 'dividir', 'Dividir PDF', 'pdf'],
    ['refluxo', 'refluxo', 'Leitura adaptada', 'pdf'], ['form', 'form', 'Preencher formulário', 'pdf'], ['props', 'props', 'Propriedades', 'pdf'],
    ['novo', 'novo', 'PDF em branco', ''], ['texto', 'texto', 'Texto para PDF', ''], ['scanner', 'scanner', 'Escanear', ''],
  ];
  async function executar(k) {
    const F = {proteger: protegerComSenha, semsenha: salvarSemSenha, converter, ocr: () => window.OCR ? OCR.reconhecer() : carregarLib('ocr.js', () => window.OCR).then(() => OCR.reconhecer(), e => toast('O reconhecimento de texto precisa de internet na primeira vez.', 4500)),
      comprimir, dividir, refluxo: abrirRefluxo, form: preencherFormulario, props: propriedades, novo: novoEmBranco, texto: textoParaPdf, scanner: abrirScanner};
    return F[k] && F[k]();
  }
  async function centralFerramentas() {
    const d = document.createElement('div'); d.className = 'grade-ferr';
    d.innerHTML = TODAS.map(([k, icn, t]) => `<button class="at" data-k="${k}"><span class="icb">${ic(icn)}</span>${t}</button>`).join('');
    d.querySelectorAll('[data-k]').forEach(b => b.onclick = () => fecharFolha(b.dataset.k));
    const k = await abrirFolha('Ferramentas', 'Escolha o que fazer e depois o arquivo', d, [['Fechar', null]]);
    if (!k) return;
    const item = TODAS.find(x => x[0] === k);
    if (item[3] !== 'pdf') return executar(k);
    if (E.doc && $('#t-leitor').classList.contains('on')) return executar(k);
    const fs = await escolherArquivos('pdf'); if (!fs.length) return;
    let bytes; try { bytes = await lerArquivo(fs[0]) } catch (e) { return toast('Não foi possível ler o arquivo.') }
    if (!ehPdf(fs[0], bytes)) return toast('Escolha um arquivo PDF.');
    carregando(true, 'Abrindo…');
    try { await abrirBytes(bytes, fs[0].name || 'documento.pdf', {novo: true}) } finally { carregando(false) }
    if (!E.doc) return;
    if (k === 'semsenha' && !E.tinhaSenha) return toast('Este PDF não tem senha.');
    setTimeout(() => executar(k), 350);
  }
  function montarAtalhos() {
    const at = $('.atalhos'); if (!at || $('#aFerr')) return;
    const add = (id, icn, t, fn) => { const b = document.createElement('button'); b.className = 'at'; b.id = id; b.innerHTML = `<span class="icb">${ic(icn)}</span>${t}`; b.onclick = fn; at.append(b) };
    add('aProteger', 'cadeado', 'Proteger', () => executarComArquivo('proteger'));
    add('aConverter', 'converter', 'Converter', () => executarComArquivo('converter'));
    add('aOcr', 'ocr', 'Ler texto de foto', () => executarComArquivo('ocr'));
    add('aFerr', 'mais', 'Todas', centralFerramentas);
  }
  async function executarComArquivo(k) {
    const fs = await escolherArquivos('pdf'); if (!fs.length) return;
    let bytes; try { bytes = await lerArquivo(fs[0]) } catch (e) { return toast('Não foi possível ler o arquivo.') }
    if (!ehPdf(fs[0], bytes)) return toast('Escolha um arquivo PDF.');
    carregando(true, 'Abrindo…');
    try { await abrirBytes(bytes, fs[0].name || 'documento.pdf', {novo: true}) } finally { carregando(false) }
    if (E.doc) setTimeout(() => executar(k), 350);
  }

  // ---------------------------------------------------------------- ligações com o app
  const at = $('#aScanner'); if (at) at.onclick = abrirScanner;
  // ao abrir um PDF, avisa se tem formulário
  const _ab = window.abrirBytes;
  if (typeof _ab === 'function') window.abrirBytes = async function () { const r = await _ab.apply(this, arguments); setTimeout(avisarFormulario, 900); return r };
  // para a voz ao sair do documento
  const _mt = window.mostrarTela;
  if (typeof _mt === 'function') window.mostrarTela = function (t) { if (VOZ.ativo && t !== VOZ.tela) pararVoz(); return _mt.apply(this, arguments) };
  montarAtalhos();
  window.FERRAMENTAS = {contarCampos, preencherFormulario, comprimir, lerEmVozAlta, iniciarVoz, pararVoz, abrirScanner, diagnostico,
    protegerBytes, protegerComSenha, salvarSemSenha, converter, dividir, propriedades, novoEmBranco, textoParaPdf, abrirRefluxo, fecharRefluxo,
    centralFerramentas, executar, entregarArquivos, blocosDaPagina, carregarLib, imagensDasPaginas};
})();
