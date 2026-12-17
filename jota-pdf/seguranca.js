/* =========================================================================
   Jota PDF · Segurança: proteger PDF com senha (AES-256) e tirar a senha
   (abre PDFs protegidos com RC4 40/128, AES-128 e AES-256 mantendo o texto).
   Usa só o pdf-lib e a criptografia do próprio navegador (WebCrypto).
   ========================================================================= */
(function (G) {
  'use strict';
  const L = G.PDFLib;
  const {PDFDocument, PDFName, PDFDict, PDFArray, PDFString, PDFHexString, PDFRawStream, PDFNumber, PDFBool, PDFRef} = L;
  const sub = (G.crypto || globalThis.crypto).subtle;
  const rnd = n => (G.crypto || globalThis.crypto).getRandomValues(new Uint8Array(n));

  // ------------------------------------------------------------------ utilidades
  const enc = new TextEncoder();
  const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length } return o };
  const igual = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const N = n => PDFName.of(n);
  const PAD = new Uint8Array([0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41, 0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08, 0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80, 0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A]);
  const le32 = v => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);

  function bytesDe(o) {  // bytes de um texto do PDF (literal ou hexadecimal)
    if (!o) return new Uint8Array(0);
    if (o.asBytes) return o.asBytes();
    return new Uint8Array(0);
  }
  function senhaAntiga(s) {  // senhas dos formatos antigos (RC4/AES-128): Latin-1, 32 bytes completados com PAD
    const b = new Uint8Array(32); let n = 0;
    for (const ch of String(s || '')) { if (n >= 32) break; const c = ch.codePointAt(0); b[n++] = c < 256 ? c : 63 }
    b.set(PAD.subarray(0, 32 - n), n); return b;
  }
  const senhaNova = s => enc.encode(String(s || '').normalize('NFKC')).subarray(0, 127);  // AES-256: UTF-8, até 127 bytes

  // ------------------------------------------------------------------ MD5 e RC4 (para os PDFs mais antigos)
  function md5(d) {
    const K = new Int32Array(64), S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    const n = d.length, tot = ((n + 8) >> 6) + 1 << 6, m = new Uint8Array(tot); m.set(d); m[n] = 0x80;
    const bits = n * 8; m[tot - 8] = bits & 255; m[tot - 7] = (bits >>> 8) & 255; m[tot - 6] = (bits >>> 16) & 255; m[tot - 5] = (bits >>> 24) & 255;
    m[tot - 4] = Math.floor(n / 536870912) & 255;
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    const M = new Int32Array(16);
    for (let o = 0; o < tot; o += 64) {
      for (let j = 0; j < 16; j++) M[j] = m[o + j * 4] | m[o + j * 4 + 1] << 8 | m[o + j * 4 + 2] << 16 | m[o + j * 4 + 3] << 24;
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15 }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15 } else { F = C ^ (B | ~D); g = (7 * i) & 15 }
        const t = D; D = C; C = B;
        const x = (A + F + K[i] + M[g]) | 0; B = (B + ((x << S[i]) | (x >>> (32 - S[i])))) | 0; A = t;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16); [a0, b0, c0, d0].forEach((v, k) => out.set(le32(v), k * 4)); return out;
  }
  function rc4(key, data) {
    const s = new Uint8Array(256); for (let i = 0; i < 256; i++) s[i] = i;
    for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; const t = s[i]; s[i] = s[j]; s[j] = t }
    const o = new Uint8Array(data.length);
    for (let k = 0, i = 0, j = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + s[i]) & 255; const t = s[i]; s[i] = s[j]; s[j] = t; o[k] = data[k] ^ s[(s[i] + s[j]) & 255] }
    return o;
  }

  // ------------------------------------------------------------------ AES (WebCrypto)
  const chaves = new Map();
  async function chaveAes(k) { const id = hex(k); if (!chaves.has(id)) chaves.set(id, sub.importKey('raw', k, 'AES-CBC', false, ['encrypt', 'decrypt'])); return chaves.get(id) }
  async function aesEnc(k, iv, d, semPreenchimento) {
    const o = new Uint8Array(await sub.encrypt({name: 'AES-CBC', iv}, await chaveAes(k), d));
    return semPreenchimento ? o.subarray(0, d.length) : o;  // o navegador sempre completa; quando não queremos, corta o bloco extra
  }
  // decifra sem exigir que o preenchimento esteja certo: junta um bloco falso que decifra para 16 × 0x10
  async function aesDec(k, iv, d) {
    const n = d.length - d.length % 16; if (!n) return new Uint8Array(0);
    d = d.subarray(0, n);
    const ult = d.subarray(n - 16), extra = (await aesEnc(k, ult, new Uint8Array(16).fill(16), true)).subarray(0, 16);
    const o = new Uint8Array(await sub.decrypt({name: 'AES-CBC', iv}, await chaveAes(k), cat(d, extra)));
    return o.subarray(0, n);
  }
  function tirarPreenchimento(b) { const p = b[b.length - 1]; if (p >= 1 && p <= 16 && b.length >= p && b.subarray(b.length - p).every(x => x === p)) return b.subarray(0, b.length - p); return b }
  const sha = async (n, d) => new Uint8Array(await sub.digest('SHA-' + n, d));

  // hash do AES-256 (ISO 32000-2, algoritmo 2.B)
  async function hash2B(pw, sal, udata, r) {
    let k = await sha(256, cat(pw, sal, udata));
    if (r === 5) return k;
    let rodada = 0, E;
    for (;;) {
      rodada++;
      const um = cat(pw, k, udata), k1 = new Uint8Array(um.length * 64); for (let i = 0; i < 64; i++) k1.set(um, i * um.length);
      E = await aesEnc(k.subarray(0, 16), k.subarray(16, 32), k1, true);
      let soma = 0; for (let i = 0; i < 16; i++) soma += E[i];
      k = await sha([256, 384, 512][soma % 3], E);
      if (rodada >= 64 && E[E.length - 1] <= rodada - 32) break;
    }
    return k.subarray(0, 32);
  }

  // ------------------------------------------------------------------ lê o cadeado do arquivo
  function ler(dict, nome) { return dict && dict.lookup ? dict.lookup(N(nome)) : undefined }
  function num(o, pad) { return o instanceof PDFNumber ? o.asNumber() : pad }
  async function chaveDoArquivo(ctx, senha) {
    const encRef = ctx.trailerInfo.Encrypt;
    const D = encRef instanceof PDFRef ? ctx.lookup(encRef) : encRef;
    if (!(D instanceof PDFDict)) return null;
    const filtro = ler(D, 'Filter'); if (filtro && filtro !== N('Standard')) throw new Error('Tipo de proteção não suportado (certificado digital).');
    const V = num(ler(D, 'V'), 0), R = num(ler(D, 'R'), 2), P = num(ler(D, 'P'), -4);
    const O = bytesDe(ler(D, 'O')), U = bytesDe(ler(D, 'U'));
    const em = ler(D, 'EncryptMetadata'), encMeta = !(em instanceof PDFBool) || em.asBoolean();
    let metodo = 'rc4', stm = true, str = true;
    if (V >= 4) {
      const CF = ler(D, 'CF'), nomeStm = ler(D, 'StmF'), nomeStr = ler(D, 'StrF');
      const cfm = nm => { if (!nm || nm === N('Identity')) return null; const f = CF && CF.lookup(nm); const m = f && f.lookup(N('CFM')); return m ? m.decodeText ? m.decodeText() : m.asString().replace('/', '') : 'V2' };
      const a = cfm(nomeStm), b = cfm(nomeStr); stm = !!a; str = !!b;
      const m = a || b || 'V2'; metodo = /AESV3/.test(m) ? 'aes256' : /AESV2/.test(m) ? 'aes128' : 'rc4';
    }
    const base = {D, encRef, R, V, encMeta, stm, str};
    if (R >= 5) {
      const pw = senhaNova(senha), U48 = U.subarray(0, 48);
      if (igual(await hash2B(pw, U.subarray(32, 40), new Uint8Array(0), R), U.subarray(0, 32))) {
        const k = await hash2B(pw, U.subarray(40, 48), new Uint8Array(0), R);
        return {...base, metodo: 'aes256', chave: await aesDec(k, new Uint8Array(16), bytesDe(ler(D, 'UE')).subarray(0, 32)), dono: false};
      }
      if (igual(await hash2B(pw, O.subarray(32, 40), U48, R), O.subarray(0, 32))) {
        const k = await hash2B(pw, O.subarray(40, 48), U48, R);
        return {...base, metodo: 'aes256', chave: await aesDec(k, new Uint8Array(16), bytesDe(ler(D, 'OE')).subarray(0, 32)), dono: true};
      }
      return null;
    }
    const ids = ctx.trailerInfo.ID, id0 = ids instanceof PDFArray ? bytesDe(ids.lookup(0)) : new Uint8Array(0);
    const n = V === 1 ? 5 : V >= 4 ? 16 : Math.max(5, Math.min(16, num(ler(D, 'Length'), 40) / 8));
    const chaveUsuario = pw32 => {
      let h = md5(cat(pw32, O.subarray(0, 32), le32(P), id0, R >= 4 && !encMeta ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array(0)));
      if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
      return h.subarray(0, n);
    };
    const confere = k => {
      if (R === 2) return igual(rc4(k, PAD), U.subarray(0, 32));
      let x = rc4(k, md5(cat(PAD, id0)));
      for (let i = 1; i <= 19; i++) x = rc4(k.map(b => b ^ i), x);
      return igual(x.subarray(0, 16), U.subarray(0, 16));
    };
    let k = chaveUsuario(senhaAntiga(senha));
    if (confere(k)) return {...base, metodo, chave: k, dono: false};
    // senha do dono: decifra o O e chega na senha do usuário
    let h = md5(senhaAntiga(senha)); if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h);
    const ko = h.subarray(0, n); let u = O.subarray(0, 32);
    if (R === 2) u = rc4(ko, u); else for (let i = 19; i >= 0; i--) u = rc4(ko.map(b => b ^ i), u);
    k = chaveUsuario(u);
    if (confere(k)) return {...base, metodo, chave: k, dono: true};
    return null;
  }
  function chaveDoObjeto(c, ref) {
    if (c.metodo === 'aes256') return c.chave;
    const n = c.chave.length, nr = ref.objectNumber, g = ref.generationNumber;
    const h = md5(cat(c.chave, new Uint8Array([nr & 255, (nr >> 8) & 255, (nr >> 16) & 255, g & 255, (g >> 8) & 255]), c.metodo === 'aes128' ? new Uint8Array([0x73, 0x41, 0x6C, 0x54]) : new Uint8Array(0)));
    return h.subarray(0, Math.min(n + 5, 16));
  }
  async function decifrarBytes(c, k, b) {
    if (c.metodo === 'rc4') return rc4(k, b);
    if (b.length < 32) return new Uint8Array(0);  // IV + ao menos um bloco
    return tirarPreenchimento(await aesDec(k, b.subarray(0, 16), b.subarray(16)));
  }

  // percorre um objeto e troca cada texto pela versão (de)cifrada
  function coletarTextos(o, lista, pular) {
    if (o instanceof PDFDict) {
      const assin = o.lookup(N('Type')) === N('Sig') || o.has(N('ByteRange'));
      for (const [k, v] of o.entries()) {
        if (assin && k === N('Contents')) continue;
        if (v instanceof PDFString || v instanceof PDFHexString) lista.push({dono: o, chave: k, v});
        else if (v instanceof PDFDict || v instanceof PDFArray) coletarTextos(v, lista, pular);
      }
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) {
        const v = o.get(i);
        if (v instanceof PDFString || v instanceof PDFHexString) lista.push({dono: o, chave: i, v});
        else if (v instanceof PDFDict || v instanceof PDFArray) coletarTextos(v, lista, pular);
      }
    }
  }
  async function aplicarEmTudo(ctx, pularRefs, fazTexto, fazFluxo) {
    const objs = ctx.enumerateIndirectObjects();
    let n = 0;
    for (const [ref, obj] of objs) {
      if (pularRefs.has(ref.tag)) continue;
      if (++n % 200 === 0) await new Promise(r => setTimeout(r, 0));  // não trava a tela em PDFs grandes
      if (obj instanceof PDFString || obj instanceof PDFHexString) { ctx.assign(ref, PDFHexString.of(hex(await fazTexto(ref, bytesDe(obj))))); continue }
      const dict = obj instanceof PDFRawStream ? obj.dict : obj;
      const lista = []; coletarTextos(dict, lista);
      for (const t of lista) { const novo = PDFHexString.of(hex(await fazTexto(ref, bytesDe(t.v)))); t.dono instanceof PDFDict ? t.dono.set(t.chave, novo) : t.dono.set(t.chave, novo) }
      if (obj instanceof PDFRawStream) {
        const nb = await fazFluxo(ref, obj);
        if (nb) { obj.contents = nb; obj.dict.set(N('Length'), PDFNumber.of(nb.length)) }
      }
    }
  }

  // ------------------------------------------------------------------ tirar a senha
  function temCadeado(bytes) {  // procura "/Encrypt" no arquivo
    const alvo = [47, 69, 110, 99, 114, 121, 112, 116];
    outer: for (let i = 0, n = bytes.length - alvo.length; i <= n; i++) {
      if (bytes[i] !== 47) continue;
      for (let j = 1; j < alvo.length; j++) if (bytes[i + j] !== alvo[j]) continue outer;
      return true;
    }
    return false;
  }
  async function decifrar(bytes, senha) {
    // os "pacotes de objetos" vêm cifrados: guardamos para abrir depois, já decifrados
    const pacotes = [];
    const P = L.PDFParser.prototype, cabOrig = P.parseIndirectObjectHeader, fsOrig = L.PDFObjectStreamParser.forStream;
    let ultRef = null;
    P.parseIndirectObjectHeader = function () { return ultRef = cabOrig.apply(this, arguments) };
    L.PDFObjectStreamParser.forStream = (raw, espera) => { pacotes.push({ref: ultRef, raw, espera}); return {parseIntoContext: async () => {}} };
    let doc;
    try { doc = await PDFDocument.load(bytes, {ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false}) }
    finally { P.parseIndirectObjectHeader = cabOrig; L.PDFObjectStreamParser.forStream = fsOrig }
    const ctx = doc.context;
    if (!ctx.trailerInfo.Encrypt) return {bytes, tinhaSenha: false};
    const c = await chaveDoArquivo(ctx, senha);
    if (!c) { const e = new Error('Senha incorreta.'); e.name = 'SenhaIncorreta'; throw e }
    const pular = new Set(); if (c.encRef instanceof PDFRef) pular.add(c.encRef.tag);
    await aplicarEmTudo(ctx, pular,
      async (ref, b) => c.str ? decifrarBytes(c, chaveDoObjeto(c, ref), b) : b,
      async (ref, s) => {
        if (!c.stm) return null;
        const t = s.dict.lookup(N('Type'));
        if (t === N('XRef') || (t === N('Metadata') && !c.encMeta)) return null;
        return decifrarBytes(c, chaveDoObjeto(c, ref), s.contents);
      });
    for (const p of pacotes) {  // agora sim abre os pacotes, com o conteúdo decifrado
      const conteudo = c.stm ? await decifrarBytes(c, chaveDoObjeto(c, p.ref), p.raw.contents) : p.raw.contents;
      const raw = PDFRawStream.of(p.raw.dict, conteudo);
      await fsOrig(raw, p.espera).parseIntoContext();
    }
    if (c.encRef instanceof PDFRef) ctx.delete(c.encRef);
    ctx.largestObjectNumber = Math.max(0, ...ctx.enumerateIndirectObjects().map(([r]) => r.objectNumber));
    delete ctx.trailerInfo.Encrypt;
    const out = await doc.save({useObjectStreams: false});
    return {bytes: out, tinhaSenha: true, dono: c.dono, metodo: c.metodo};
  }

  // ------------------------------------------------------------------ proteger com senha (AES-256)
  // permissoes: {imprimir, copiar, editar} (true = permitido)
  async function proteger(bytes, senhaAbrir, {senhaDono, imprimir = true, copiar = true, editar = true} = {}) {
    const doc = await PDFDocument.load(bytes, {updateMetadata: false});
    const ctx = doc.context;
    if (ctx.trailerInfo.Encrypt) throw new Error('O arquivo já tem senha.');
    const FK = rnd(32), up = senhaNova(senhaAbrir), op = senhaDono ? senhaNova(senhaDono) : rnd(32);
    const uv = rnd(8), uk = rnd(8), ov = rnd(8), ok = rnd(8), z = new Uint8Array(0), iv0 = new Uint8Array(16);
    const U = cat(await hash2B(up, uv, z, 6), uv, uk);
    const UE = await aesEnc(await hash2B(up, uk, z, 6), iv0, FK, true);
    const O = cat(await hash2B(op, ov, U, 6), ov, ok);
    const OE = await aesEnc(await hash2B(op, ok, U, 6), iv0, FK, true);
    // permissões (bits 3 imprimir, 4 modificar, 5 copiar, 6 anotar, 9 formulários, 10 acessibilidade, 11 montar, 12 impressão boa)
    let P = 0xFFFFFFFC;
    if (!imprimir) P &= ~((1 << 2) | (1 << 11));
    if (!editar) P &= ~((1 << 3) | (1 << 5) | (1 << 8) | (1 << 10));
    if (!copiar) P &= ~(1 << 4);
    P = P | 0;
    const perms = cat(le32(P), new Uint8Array([255, 255, 255, 255]), enc.encode('Tadb'), rnd(4));
    const Perms = await aesEnc(FK, iv0, perms, true);
    await aplicarEmTudo(ctx, new Set(),
      async (ref, b) => cifrar(FK, b),
      async (ref, s) => cifrar(FK, s.contents));
    const D = ctx.obj({
      Filter: 'Standard', V: 5, R: 6, Length: 256, P,
      CF: {StdCF: {AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32}}, StmF: 'StdCF', StrF: 'StdCF', EncryptMetadata: true
    });
    D.set(N('O'), PDFHexString.of(hex(O))); D.set(N('U'), PDFHexString.of(hex(U)));
    D.set(N('OE'), PDFHexString.of(hex(OE))); D.set(N('UE'), PDFHexString.of(hex(UE))); D.set(N('Perms'), PDFHexString.of(hex(Perms)));
    ctx.trailerInfo.Encrypt = ctx.register(D);
    if (!(ctx.trailerInfo.ID instanceof PDFArray)) { const id = PDFHexString.of(hex(rnd(16))); ctx.trailerInfo.ID = ctx.obj([id, id]) }
    return await doc.save({useObjectStreams: false, updateFieldAppearances: false});
  }
  async function cifrar(k, b) { const iv = rnd(16); return cat(iv, await aesEnc(k, iv, b)) }

  G.SEGURANCA = {temCadeado, decifrar, proteger, _md5: md5};
})(typeof window !== 'undefined' ? window : globalThis);
