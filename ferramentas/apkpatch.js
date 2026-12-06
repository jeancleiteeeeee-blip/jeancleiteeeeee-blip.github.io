// Edita o AndroidManifest.xml (binário) de um APK, remonta o zip alinhado e assina com APK Signature Scheme v2.
// Funciona no Node 22 e no navegador (usa crypto.subtle, CompressionStream e DecompressionStream).
(function (raiz) {
  const sutil = (globalThis.crypto && globalThis.crypto.subtle);
  const TE = new TextEncoder(), TD = new TextDecoder();

  // ---------------------------------------------------------------- utilidades
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  async function fluxo(bytes, tr) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(tr)).arrayBuffer()) }
  const inflar = b => fluxo(b, new DecompressionStream('deflate-raw'));
  const deflar = b => fluxo(b, new CompressionStream('deflate-raw'));
  function concat(partes) { let n = 0; for (const p of partes) n += p.length; const o = new Uint8Array(n); let k = 0; for (const p of partes) { o.set(p, k); k += p.length } return o }
  function u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); return b }
  function u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return b }
  function u64(v) { const b = new Uint8Array(8); const d = new DataView(b.buffer); d.setUint32(0, v >>> 0, true); d.setUint32(4, Math.floor(v / 4294967296), true); return b }
  async function sha256(b) { return new Uint8Array(await sutil.digest('SHA-256', b)) }
  const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

  // ---------------------------------------------------------------- ZIP
  function lerZip(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let e = b.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('zip sem EOCD');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = [];
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('diretório central inválido');
      const ent = {
        versao: dv.getUint16(p + 6, true), flags: dv.getUint16(p + 8, true), metodo: dv.getUint16(p + 10, true),
        hora: dv.getUint16(p + 12, true), data: dv.getUint16(p + 14, true), crc: dv.getUint32(p + 16, true),
        csize: dv.getUint32(p + 20, true), usize: dv.getUint32(p + 24, true),
        atrExt: dv.getUint32(p + 38, true), lo: dv.getUint32(p + 42, true)
      };
      const fl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      ent.nomeB = b.slice(p + 46, p + 46 + fl); ent.nome = TD.decode(ent.nomeB);
      const lfl = dv.getUint16(ent.lo + 26, true), lxl = dv.getUint16(ent.lo + 28, true);
      ent.bruto = b.slice(ent.lo + 30 + lfl + lxl, ent.lo + 30 + lfl + lxl + ent.csize);
      out.push(ent); p += 46 + fl + xl + cl;
    }
    return out;
  }
  async function conteudo(ent) { return ent.metodo === 0 ? ent.bruto : await inflar(ent.bruto) }
  function escreverZip(ents) {
    const partes = [], cd = []; let pos = 0;
    for (const e of ents) {
      const flags = e.flags & ~0x0008 & ~0x0001;  // sem descritor de dados
      let extra = new Uint8Array(0);
      const cab = 30 + e.nomeB.length;
      if (e.metodo === 0) {  // alinha dados não comprimidos (4 bytes; .so em 4096)
        const al = /\.so$/.test(e.nome) ? 4096 : 4;
        let tam = (al - ((pos + cab) % al)) % al;
        while (tam > 0 && tam < 6) tam += al;  // campo de alinhamento do Android (id 0xd935): cabeçalho + alinhamento + zeros
        if (tam) { extra = new Uint8Array(tam); const dv = new DataView(extra.buffer); dv.setUint16(0, 0xd935, true); dv.setUint16(2, tam - 4, true); dv.setUint16(4, al, true) }
      }
      const lh = concat([u32(0x04034b50), u16(Math.max(20, e.versao & 0xff)), u16(flags), u16(e.metodo), u16(e.hora), u16(e.data), u32(e.crc), u32(e.csize), u32(e.usize), u16(e.nomeB.length), u16(extra.length), e.nomeB, extra]);
      const lo = pos; partes.push(lh, e.bruto); pos += lh.length + e.bruto.length;
      cd.push(concat([u32(0x02014b50), u16(0x0314), u16(Math.max(20, e.versao & 0xff)), u16(flags), u16(e.metodo), u16(e.hora), u16(e.data), u32(e.crc), u32(e.csize), u32(e.usize), u16(e.nomeB.length), u16(0), u16(0), u16(0), u16(0), u32(e.atrExt || 0), u32(lo), e.nomeB]));
    }
    const corpo = concat(partes), central = concat(cd);
    const eocd = concat([u32(0x06054b50), u16(0), u16(0), u16(ents.length), u16(ents.length), u32(central.length), u32(corpo.length), u16(0)]);
    return {corpo, central, eocd};
  }

  // ---------------------------------------------------------------- AXML (manifesto binário)
  function lerAxml(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint16(0, true) !== 0x0003) throw new Error('não é AXML');
    let p = dv.getUint16(2, true); const ax = {strings: [], utf8: false, resMap: [], nos: [], estilos: null};
    while (p < b.length) {
      const t = dv.getUint16(p, true), hs = dv.getUint16(p + 2, true), sz = dv.getUint32(p + 4, true);
      if (t === 0x0001) {
        const n = dv.getUint32(p + 8, true), ns = dv.getUint32(p + 12, true), fl = dv.getUint32(p + 16, true), ss = dv.getUint32(p + 20, true), st = dv.getUint32(p + 24, true);
        if (ns) throw new Error('manifesto com estilos: não suportado');
        ax.utf8 = !!(fl & 0x100);
        for (let i = 0; i < n; i++) {
          let o = p + ss + dv.getUint32(p + hs + i * 4, true);
          if (ax.utf8) {
            let l = b[o]; o += (l & 0x80) ? 2 : 1;
            let bl = b[o]; if (bl & 0x80) { bl = ((bl & 0x7f) << 8) | b[o + 1]; o += 2 } else o += 1;
            ax.strings.push(TD.decode(b.subarray(o, o + bl)));
          } else {
            let l = dv.getUint16(o, true); o += 2; if (l & 0x8000) { l = ((l & 0x7fff) << 16) | dv.getUint16(o, true); o += 2 }
            ax.strings.push(new TextDecoder('utf-16le').decode(b.subarray(o, o + l * 2)));
          }
        }
      } else if (t === 0x0180) {
        for (let i = 0; i < (sz - 8) / 4; i++) ax.resMap.push(dv.getUint32(p + 8 + i * 4, true));
      } else if (t >= 0x0100 && t <= 0x0104) {
        const no = {t, linha: dv.getUint32(p + 8, true), com: dv.getInt32(p + 12, true)};
        const c = p + hs;
        if (t === 0x0100 || t === 0x0101) { no.prefixo = dv.getInt32(c, true); no.uri = dv.getInt32(c + 4, true) }
        else if (t === 0x0102) {
          no.ns = dv.getInt32(c, true); no.nome = dv.getInt32(c + 4, true);
          const aStart = dv.getUint16(c + 8, true), aSize = dv.getUint16(c + 10, true), aCount = dv.getUint16(c + 12, true);
          no.idI = dv.getUint16(c + 14, true); no.clI = dv.getUint16(c + 16, true); no.stI = dv.getUint16(c + 18, true);
          no.attrs = [];
          for (let i = 0; i < aCount; i++) { const a = c + aStart + i * aSize; no.attrs.push({ns: dv.getInt32(a, true), nome: dv.getInt32(a + 4, true), raw: dv.getInt32(a + 8, true), vtam: dv.getUint16(a + 12, true), res0: b[a + 14], tipo: b[a + 15], dado: dv.getUint32(a + 16, true)}) }
        } else if (t === 0x0103) { no.ns = dv.getInt32(c, true); no.nome = dv.getInt32(c + 4, true) }
        else { no.dadoS = dv.getInt32(c, true); no.vtam = dv.getUint16(c + 4, true); no.res0 = b[c + 6]; no.tipo = b[c + 7]; no.dado = dv.getUint32(c + 8, true) }
        ax.nos.push(no);
      }
      p += sz;
    }
    return ax;
  }
  function escreverAxml(ax) {
    // pool de strings
    const offs = [], dados = [];
    let k = 0;
    for (const s of ax.strings) {
      let enc;
      if (ax.utf8) {
        const u = TE.encode(s), cl = [...s].length;  // comprimento em caracteres (aprox. UTF-16)
        const c16 = s.length;
        const pl = c16 > 0x7f ? [0x80 | (c16 >> 8), c16 & 0xff] : [c16];
        const bl = u.length > 0x7f ? [0x80 | (u.length >> 8), u.length & 0xff] : [u.length];
        enc = concat([new Uint8Array(pl), new Uint8Array(bl), u, new Uint8Array([0])]);
      } else {
        const u = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { u[i * 2] = s.charCodeAt(i) & 0xff; u[i * 2 + 1] = s.charCodeAt(i) >> 8 }
        enc = concat([u16(s.length), u, new Uint8Array(2)]);
      }
      offs.push(k); dados.push(enc); k += enc.length;
    }
    let dStr = concat(dados); const pad = (4 - dStr.length % 4) % 4; if (pad) dStr = concat([dStr, new Uint8Array(pad)]);
    const hs = 0x1c, ss = hs + offs.length * 4;
    const pool = concat([u16(0x0001), u16(hs), u32(ss + dStr.length), u32(ax.strings.length), u32(0), u32(ax.utf8 ? 0x100 : 0), u32(ss), u32(0), concat(offs.map(u32)), dStr]);
    const rmap = concat([u16(0x0180), u16(8), u32(8 + ax.resMap.length * 4), concat(ax.resMap.map(u32))]);
    const nos = [];
    for (const no of ax.nos) {
      const cab = [u16(no.t), u16(0x10)];
      const base = [u32(no.linha), u32(no.com)];
      let corpo;
      if (no.t === 0x0100 || no.t === 0x0101) corpo = concat([u32(no.prefixo), u32(no.uri)]);
      else if (no.t === 0x0102) {
        const at = no.attrs.map(a => concat([u32(a.ns), u32(a.nome), u32(a.raw), u16(8), new Uint8Array([0, a.tipo]), u32(a.dado)]));
        corpo = concat([u32(no.ns), u32(no.nome), u16(0x14), u16(0x14), u16(no.attrs.length), u16(no.idI), u16(no.clI), u16(no.stI), ...at]);
      } else if (no.t === 0x0103) corpo = concat([u32(no.ns), u32(no.nome)]);
      else corpo = concat([u32(no.dadoS), u16(8), new Uint8Array([0, no.tipo]), u32(no.dado)]);
      const tam = 16 + corpo.length;
      nos.push(concat([...cab, u32(tam), ...base, corpo]));
    }
    const resto = concat([pool, rmap, ...nos]);
    return concat([u16(0x0003), u16(8), u32(8 + resto.length), resto]);
  }
  // índice de uma string (cria se faltar). Nomes de atributo com id de recurso precisam ficar na faixa do mapa.
  function remapear(ax, f) {
    const m = i => (i < 0 ? i : f(i));
    for (const no of ax.nos) {
      if (no.t === 0x0100 || no.t === 0x0101) { no.prefixo = m(no.prefixo); no.uri = m(no.uri) }
      else if (no.t === 0x0102) { no.ns = m(no.ns); no.nome = m(no.nome); for (const a of no.attrs) { a.ns = m(a.ns); a.nome = m(a.nome); a.raw = m(a.raw); if (a.tipo === 3) a.dado = m(a.dado) } }
      else if (no.t === 0x0103) { no.ns = m(no.ns); no.nome = m(no.nome) }
      else { no.dadoS = m(no.dadoS); if (no.tipo === 3) no.dado = m(no.dado) }
    }
  }
  function str(ax, s) { const i = ax.strings.indexOf(s); if (i >= 0) return i; ax.strings.push(s); return ax.strings.length - 1 }
  function nomeAttr(ax, s, resId) {
    for (let i = 0; i < ax.resMap.length; i++) if (ax.resMap[i] === resId && ax.strings[i] === s) return i;
    const pos = ax.resMap.length;  // insere no fim da faixa mapeada e desloca o resto
    ax.strings.splice(pos, 0, s); ax.resMap.push(resId);
    remapear(ax, i => (i >= pos ? i + 1 : i));
    // corrige o próprio índice criado (o remapeamento não toca strings novas)
    return pos;
  }
  const RES = {name: 0x01010003, value: 0x01010024, mimeType: 0x01010026, scheme: 0x01010027};
  // insere filhos dentro da activity cujo android:name termina com `sufixo`
  function inserirNaActivity(ax, sufixo, elems) {
    const NS = str(ax, 'http://schemas.android.com/apk/res/android');
    // garante nomes de atributo antes de calcular índices de elementos (inserção desloca índices)
    const attrIdx = {}; for (const k of Object.keys(RES)) if (elems.some(e => JSON.stringify(e).includes('"' + k + '"'))) attrIdx[k] = nomeAttr(ax, k, RES[k]);
    const ns = ax.strings.indexOf('http://schemas.android.com/apk/res/android');
    for (const k of Object.keys(attrIdx)) attrIdx[k] = ax.strings.findIndex((s, i) => s === k && ax.resMap[i] === RES[k]);
    const nomeA = ax.strings.findIndex((s, i) => s === 'name' && ax.resMap[i] === RES.name);
    let alvo = -1, prof = 0, fim = -1;
    for (let i = 0; i < ax.nos.length; i++) {
      const no = ax.nos[i];
      if (alvo < 0 && no.t === 0x0102 && ['activity', 'activity-alias'].includes(ax.strings[no.nome])) {
        const a = no.attrs.find(x => x.nome === nomeA); const v = a && a.raw >= 0 ? ax.strings[a.raw] : '';
        if (v.endsWith(sufixo)) { alvo = i; prof = 0; continue }
      }
      if (alvo >= 0) { if (no.t === 0x0102) prof++; else if (no.t === 0x0103) { if (prof === 0) { fim = i; break } prof-- } }
    }
    if (fim < 0) throw new Error('activity não encontrada: ' + sufixo);
    const linha = ax.nos[fim].linha;
    const novos = [];
    const monta = (el) => {
      const attrs = Object.entries(el.a || {}).map(([k, v]) => { const vi = str(ax, v); return {ns, nome: attrIdx[k], raw: vi, tipo: 3, dado: vi, id: RES[k]} }).sort((x, y) => x.id - y.id);
      novos.push({t: 0x0102, linha, com: -1, ns: -1, nome: str(ax, el.tag), attrs, idI: 0, clI: 0, stI: 0});
      for (const f of el.filhos || []) monta(f);
      novos.push({t: 0x0103, linha, com: -1, ns: -1, nome: str(ax, el.tag)});
    };
    for (const el of elems) monta(el);
    ax.nos.splice(fim, 0, ...novos);
    return novos.length;
  }

  // ---------------------------------------------------------------- DER / certificado
  function derLen(n) { if (n < 0x80) return new Uint8Array([n]); const b = []; while (n) { b.unshift(n & 0xff); n >>= 8 } return new Uint8Array([0x80 | b.length, ...b]) }
  const der = (tag, ...c) => { const x = concat(c); return concat([new Uint8Array([tag]), derLen(x.length), x]) };
  const SEQ = (...c) => der(0x30, ...c), SET = (...c) => der(0x31, ...c);
  const OID = s => { const p = s.split('.').map(Number); const o = [40 * p[0] + p[1]]; for (const v of p.slice(2)) { const t = []; let x = v; t.unshift(x & 0x7f); x >>= 7; while (x) { t.unshift(0x80 | (x & 0x7f)); x >>= 7 } o.push(...t) } return der(0x06, new Uint8Array(o)) };
  const NULL = new Uint8Array([5, 0]);
  const INT = b => { if (b[0] & 0x80) b = concat([new Uint8Array([0]), b]); return der(0x02, b) };
  const UTF8 = s => der(0x0c, TE.encode(s)), PRINT = s => der(0x13, TE.encode(s));
  const GTIME = s => der(0x18, TE.encode(s)), UTIME = s => der(0x17, TE.encode(s));
  async function gerarChave() {
    return sutil.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
  }
  async function gerarCertificado(par, cn) {
    const spki = new Uint8Array(await sutil.exportKey('spki', par.publicKey));
    const alg = SEQ(OID('1.2.840.113549.1.1.11'), NULL);
    const nome = SEQ(SET(SEQ(OID('2.5.4.3'), UTF8(cn))), SET(SEQ(OID('2.5.4.10'), UTF8(cn))), SET(SEQ(OID('2.5.4.6'), PRINT('BR'))));
    const serie = crypto.getRandomValues(new Uint8Array(8)); serie[0] &= 0x7f;
    const agora = new Date(); const ini = agora.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z';
    const tbs = SEQ(der(0xa0, INT(new Uint8Array([2]))), INT(serie), alg, nome, SEQ(UTIME(ini), GTIME('20760101000000Z')), nome, spki);
    const sig = new Uint8Array(await sutil.sign('RSASSA-PKCS1-v1_5', par.privateKey, tbs));
    return SEQ(tbs, alg, der(0x03, concat([new Uint8Array([0]), sig])));
  }

  // ---------------------------------------------------------------- APK Signature Scheme v2
  const lp = b => concat([u32(b.length), b]);
  async function digestSecoes(secoes) {
    const ds = [];
    for (const s of secoes) for (let i = 0; i < s.length; i += 1048576) { const c = s.subarray(i, Math.min(s.length, i + 1048576)); ds.push(await sha256(concat([new Uint8Array([0xa5]), u32(c.length), c]))) }
    return sha256(concat([new Uint8Array([0x5a]), u32(ds.length), ...ds]));
  }
  async function assinarV2({corpo, central, eocd}, par, cert) {
    const dig = await digestSecoes([corpo, central, eocd]);
    const ALG = 0x0103;
    const dados = concat([lp(lp(concat([u32(ALG), lp(dig)]))), lp(lp(cert)), lp(new Uint8Array(0))]);
    const sig = new Uint8Array(await sutil.sign('RSASSA-PKCS1-v1_5', par.privateKey, dados));
    const spki = new Uint8Array(await sutil.exportKey('spki', par.publicKey));
    const signer = concat([lp(dados), lp(lp(concat([u32(ALG), lp(sig)]))), lp(spki)]);
    const valor = lp(lp(signer));
    const par1 = concat([u64(4 + valor.length), u32(0x7109871a), valor]);
    const tamBloco = par1.length + 8 + 16;
    const bloco = concat([u64(tamBloco), par1, u64(tamBloco), TE.encode('APK Sig Block 42')]);
    const novoEocd = eocd.slice(); new DataView(novoEocd.buffer).setUint32(16, corpo.length + bloco.length, true);
    return concat([corpo, bloco, central, novoEocd]);
  }

  // ---------------------------------------------------------------- fluxo completo
  async function corrigirApk(apk, {activity, elementos, par, cert}) {
    const ents = lerZip(apk);
    const m = ents.find(e => e.nome === 'AndroidManifest.xml');
    const ax = lerAxml(await conteudo(m));
    const n = inserirNaActivity(ax, activity, elementos);
    const novo = escreverAxml(ax);
    m.bruto = await deflar(novo); m.metodo = 8; m.crc = crc32(novo); m.csize = m.bruto.length; m.usize = novo.length;
    const fica = ents.filter(e => !/^META-INF\/(MANIFEST\.MF|[^/]+\.(SF|RSA|DSA|EC))$/i.test(e.nome));
    const z = escreverZip(fica);
    const out = await assinarV2(z, par, cert);
    return {apk: out, inseridos: n, manifesto: novo, impressao: (await sha256(cert))};
  }
  function impressaoTxt(d) { return hex(d).toUpperCase().match(/../g).join(':') }
  async function exportarChave(par) {
    const pk = new Uint8Array(await sutil.exportKey('pkcs8', par.privateKey));
    let s = ''; for (const x of pk) s += String.fromCharCode(x);
    const b64 = btoa(s).match(/.{1,64}/g).join('\n');
    return '-----BEGIN PRIVATE KEY-----\n' + b64 + '\n-----END PRIVATE KEY-----\n';
  }
  async function importarChave(pem, cert) {
    const b = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
    const privateKey = await sutil.importKey('pkcs8', b, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, true, ['sign']);
    return {privateKey};
  }
  raiz.ApkPatch = {lerZip, conteudo, lerAxml, escreverAxml, inserirNaActivity, corrigirApk, gerarChave, gerarCertificado, impressaoTxt, exportarChave, sha256, crc32};
})(typeof module !== 'undefined' ? module.exports : globalThis);
