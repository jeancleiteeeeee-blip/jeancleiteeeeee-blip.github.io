/* =========================================================================
   Jota PDF · Reconhecer texto (OCR) em PDF escaneado ou foto.
   Usa o Tesseract (português), guardado no próprio app: só baixa na primeira vez.
   O texto reconhecido entra no PDF como uma camada invisível, em cima da imagem:
   a página continua igual, mas dá para buscar, copiar, ler em voz alta e converter.
   ========================================================================= */
(() => {
  'use strict';
  const BASE = new URL('ocr/', location.href).href;
  let worker = null, progresso = null;

  async function obterWorker() {
    if (worker) return worker;
    await FERRAMENTAS.carregarLib('ocr/tesseract.min.js', () => window.Tesseract);
    let falha;
    const erro = new Promise((_, nao) => { falha = nao });
    const criar = Tesseract.createWorker('por', 1 /* só LSTM: menor e mais preciso */, {
      workerPath: BASE + 'worker.min.js', corePath: BASE, langPath: BASE, gzip: true, workerBlobURL: false,
      logger: m => progresso && progresso(m), errorHandler: e => falha(e instanceof Error ? e : new Error(String(e))),
    });
    const prazo = new Promise((_, nao) => setTimeout(() => nao(new Error('demorou demais para carregar (network)')), 120000));
    try { worker = await Promise.race([criar, erro, prazo]) }
    catch (e) { criar.then(w => w && w.terminate()).catch(() => {}); worker = null; throw e }
    return worker;
  }

  async function paginasSemTexto() {
    const sem = [];
    for (let i = 0; i < E.pags.length; i++) { const it = await textoDaPagina(i); if (it.map(x => x.s).join('').replace(/\s/g, '').length < 20) sem.push(i) }
    return sem;
  }

  async function reconhecer() {
    if (!E.doc) return;
    carregando(true, 'Verificando as páginas…');
    let sem; try { sem = await paginasSemTexto() } finally { carregando(false) }
    const n = E.pags.length;
    const ops = [];
    if (sem.length && sem.length < n) ops.push(['sem', `Só as páginas sem texto (${sem.length})`]);
    ops.push(['todas', n === 1 ? 'Reconhecer esta página' : `Todas as ${n} páginas`]);
    if (n > 1) ops.push(['esta', `Só a página ${E.atual + 1}`]);
    const d = document.createElement('div');
    d.innerHTML = ops.map(([k, t], j) => `<button class="comp-op ${j ? '' : 'on'}" data-k="${k}"><span><b>${t}</b></span></button>`).join('') +
      `<p style="margin:4px 0 0;color:var(--soft);font-size:12.5px">${sem.length ? '' : 'Este PDF já tem texto. Reconhecer de novo serve para páginas que são foto. '}A página continua igual; o texto reconhecido fica por baixo, invisível, para buscar e copiar. Na primeira vez o app baixa cerca de 6 MB (precisa de internet); depois funciona sem internet.</p>`;
    let modo = ops[0][0];
    d.querySelectorAll('.comp-op').forEach(b => b.onclick = () => { modo = b.dataset.k; d.querySelectorAll('.comp-op').forEach(x => x.classList.toggle('on', x === b)) });
    if (await abrirFolha('Reconhecer texto (OCR)', E.nome, d, [['Cancelar', null], ['Reconhecer', 'ok', 'pri']]) !== 'ok') return;
    const alvo = modo === 'sem' ? sem : modo === 'esta' ? [E.atual] : E.pags.map((_, i) => i);

    carregando(true, 'Preparando o reconhecimento…');
    const resultados = [];
    let feitas = 0;
    progresso = m => {
      if (m.status === 'recognizing text') $('#carTxt').textContent = `Lendo a página ${alvo[feitas] + 1} (${feitas + 1} de ${alvo.length})… ${Math.round(m.progress * 100)}%`;
      else if (/loading|initializ/.test(m.status) && !feitas) $('#carTxt').textContent = 'Preparando o reconhecimento… ' + (m.progress ? Math.round(m.progress * 100) + '%' : '');
    };
    try {
      const w = await obterWorker();
      for (const i of alvo) {
        const pg = await E.doc.getPage(i + 1), v1 = pg.getViewport({scale: 1});
        const esc = Math.min(300 / 72, 2600 / Math.max(v1.width, v1.height));  // ~300 dpi, sem passar de 2600 px
        const vp = pg.getViewport({scale: esc});
        const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        await pg.render({canvasContext: x, viewport: vp}).promise;
        const {data} = await w.recognize(c, {}, {blocks: true, text: false});
        const palavras = [];
        for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const wd of l.words || []) {
          const t = (wd.text || '').trim();
          if (t && wd.confidence > 35) palavras.push({t, x0: wd.bbox.x0 / esc, y0: wd.bbox.y0 / esc, x1: wd.bbox.x1 / esc, y1: wd.bbox.y1 / esc, base: l.baseline ? (l.baseline.y0 + l.baseline.y1) / 2 / esc : null});
        }
        resultados.push({i, palavras});
        c.width = c.height = 0; feitas++;
      }
    } catch (e) {
      carregando(false); progresso = null; console.error(e);
      return toast(/fetch|network|Failed|load/i.test(String(e && e.message || e)) ? 'O reconhecimento precisa de internet na primeira vez. Conecte e tente de novo.' : 'Não foi possível reconhecer: ' + (e.message || e), 5000);
    }
    progresso = null; carregando(false);
    const total = resultados.reduce((s, r) => s + r.palavras.length, 0);
    if (!total) return abrirFolha('Nenhum texto encontrado', '', '<p style="margin:0">Não achei texto nas páginas. Se for foto, tente uma imagem mais nítida e reta.</p>', [['Entendi', null, 'pri']]);

    await opPdf('Gravando o texto no PDF…', async pdf => {
      const F = await pdf.embedFont(PDFLib.StandardFonts.Helvetica), pages = pdf.getPages();
      for (const r of resultados) {
        const page = pages[r.i], vp = E.pags[r.i].vp;
        const P = (x, y) => vp.convertToPdfPoint(x, y), o = P(0, 0), u = P(1, 0);
        const ang = Math.atan2(u[1] - o[1], u[0] - o[0]) * 180 / Math.PI;
        for (const p of r.palavras) {
          const t = limparTexto(p.t, false); if (!t) continue;
          const larg = p.x1 - p.x0, alt = p.y1 - p.y0, w1 = F.widthOfTextAtSize(t, 1);
          if (!(w1 > 0) || larg <= 0) continue;
          const tam = Math.max(2, Math.min(larg / w1, alt * 1.25));
          const yb = p.base != null && p.base > p.y0 && p.base <= p.y1 + 2 ? p.base : p.y1 - alt * .2;
          const [px, py] = P(p.x0, yb);
          page.drawText(t + ' ', {x: px, y: py, size: tam, font: F, opacity: 0, rotate: PDFLib.degrees(ang)});
        }
      }
    });
    E.textos = {};
    abrirFolha('Texto reconhecido', '', `<p style="margin:0"><b>${total}</b> palavras em ${resultados.length} página(s). Agora dá para <b>buscar</b>, <b>copiar</b>, <b>ler em voz alta</b> e <b>converter para Word</b>.</p><p style="margin:8px 0 0;color:var(--soft);font-size:12.5px">Salve ou compartilhe o PDF para levar o texto junto.</p>`, [['Ótimo', null, 'pri']]);
  }

  window.OCR = {reconhecer, obterWorker};
})();
