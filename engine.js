/* Kabel Vision · motor de visão NO APARELHO (OpenCV.js, WebAssembly). Nada sai do aparelho. */
"use strict";
const KV = (() => {
  let cv = null, loading = null;
  const refs = {};
  const nz = t => (t || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const f2 = (v, n = 2) => Number(v).toFixed(n).replace(".", ",");
  const FUSE_COR = { "5": "marrom", "7.5": "marrom", "10": "vermelho", "15": "azul", "20": "amarelo", "25": "branco", "30": "verde", "40": "laranja" };
  const COR_FUSE = { vermelho: "10", azul: "15", amarelo: "20", verde: "30", laranja: "40" };
  const CAUSA_OK = new Set(["azul-ciano", "ciano-azul", "verde-ciano", "ciano-verde"]);

  function load() {
    if (cv) return Promise.resolve(cv);
    if (loading) return loading;
    loading = new Promise((ok, no) => {
      const s = document.createElement("script"); s.src = "vendor/opencv.js"; s.async = true;
      s.onerror = () => no(new Error("Não foi possível carregar o motor de visão (vendor/opencv.js)."));
      s.onload = () => {
        const go = c => { cv = c; ok(c) };
        try {
          if (typeof window.cv === "function") window.cv().then(go, no);
          else if (window.cv && window.cv.then) window.cv.then(go, no);
          else if (window.cv && window.cv.Mat) go(window.cv);
          else { window.cv.onRuntimeInitialized = () => go(window.cv) }
        } catch (e) { no(e) }
      };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* ---------- utilidades de Mat ---------- */
  function fromCanvas(c) { const a = cv.imread(c), r = new cv.Mat(); cv.cvtColor(a, r, cv.COLOR_RGBA2RGB); a.delete(); return r }
  function toURL(m, q = 70, maxd = 0) {
    let w = m.cols, h = m.rows, src = m, tmp = null;
    if (maxd && Math.max(w, h) > maxd) { const k = maxd / Math.max(w, h); tmp = new cv.Mat(); cv.resize(m, tmp, new cv.Size(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), 0, 0, cv.INTER_AREA); src = tmp }
    const c = document.createElement("canvas"); cv.imshow(c, src); if (tmp) tmp.delete();
    return c.toDataURL("image/jpeg", q / 100);
  }
  function sharp(g) {
    const t = new cv.Mat(); let s = g;
    if (Math.max(g.cols, g.rows) > 200) { const k = 200 / Math.max(g.cols, g.rows); cv.resize(g, t, new cv.Size(Math.round(g.cols * k), Math.round(g.rows * k)), 0, 0, cv.INTER_AREA); s = t }
    const l = new cv.Mat(), mn = new cv.Mat(), sd = new cv.Mat(); cv.Laplacian(s, l, cv.CV_64F); cv.meanStdDev(l, mn, sd); const v = sd.data64F[0] ** 2; t.delete(); l.delete(); mn.delete(); sd.delete(); return v;
  }
  function gray(img) { const g = new cv.Mat(); cv.cvtColor(img, g, cv.COLOR_RGB2GRAY); return g }
  function features(img) {
    const g = gray(img), s = Math.min(1, 1400 / Math.max(g.cols, g.rows)); let gs = g;
    if (s < 1) { gs = new cv.Mat(); cv.resize(g, gs, new cv.Size(Math.round(g.cols * s), Math.round(g.rows * s)), 0, 0, cv.INTER_AREA) }
    const cl = new cv.CLAHE(2.0, new cv.Size(8, 8)), eq = new cv.Mat(); cl.apply(gs, eq);
    const orb = new cv.ORB(4000, 1.2, 8, 15, 0, 2, 0, 31, 8), kp = new cv.KeyPointVector(), de = new cv.Mat();
    orb.detectAndCompute(eq, new cv.Mat(), kp, de);
    const pts = []; for (let i = 0; i < kp.size(); i++) { const p = kp.get(i).pt; pts.push([p.x, p.y]) }
    kp.delete(); cl.delete(); orb.delete(); eq.delete(); if (s < 1) gs.delete();
    const sh = sharp(g); g.delete(); return { s, pts, de, sh };
  }

  async function putRef(canvas, key) {
    await load(); if (refs[key]) return key;
    const img = fromCanvas(canvas), f = features(img);
    refs[key] = { img, s: f.s, pts: f.pts, de: f.de, sh: f.sh, W: img.cols, H: img.rows }; return key;
  }

  /* ---------- alinhamento (ORB + RANSAC): homografia referência -> teste em pixels cheios ---------- */
  function align(ref, img) {
    const f = features(img); let H = null, inl = 0, ng = 0;
    if (f.de.rows >= 12 && ref.de.rows >= 12) {
      const bf = new cv.BFMatcher(cv.NORM_HAMMING, false), mm = new cv.DMatchVectorVector(); bf.knnMatch(ref.de, f.de, mm, 2);
      const src = [], dst = [];
      for (let i = 0; i < mm.size(); i++) { const m = mm.get(i); if (m.size() < 2) continue; const a = m.get(0), b = m.get(1); if (a.distance < 0.78 * b.distance) { src.push(ref.pts[a.queryIdx][0], ref.pts[a.queryIdx][1]); dst.push(f.pts[a.trainIdx][0], f.pts[a.trainIdx][1]) } }
      ng = src.length / 2; mm.delete(); bf.delete();
      if (ng >= 12) {
        const S = cv.matFromArray(ng, 1, cv.CV_32FC2, src), D = cv.matFromArray(ng, 1, cv.CV_32FC2, dst), mask = new cv.Mat();
        const Hm = cv.findHomography(S, D, cv.RANSAC, 5.0, mask);
        if (Hm && !Hm.empty()) { inl = 0; for (let i = 0; i < mask.rows; i++) inl += mask.data[i] ? 1 : 0; const a = Array.from(Hm.data64F);
          const Sr = [ref.s, 0, 0, 0, ref.s, 0, 0, 0, 1], St = [1 / f.s, 0, 0, 0, 1 / f.s, 0, 0, 0, 1]; H = mul(St, mul(a, Sr)); }
        if (Hm) Hm.delete(); S.delete(); D.delete(); mask.delete();
      }
    }
    f.de.delete(); return { H, inl, ng, sh: f.sh };
  }
  const mul = (A, B) => { const R = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) R[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j]; return R };
  const apply = (M, x, y) => { const w = M[6] * x + M[7] * y + M[8]; return [(M[0] * x + M[1] * y + M[2]) / w, (M[3] * x + M[4] * y + M[5]) / w] };

  /* ROI retificada: M = H·A leva coordenadas da ROI para a imagem de teste (WARP_INVERSE_MAP) */
  function rectM(x0, y0, w, h, k, mf) { return [1 / k, 0, x0 - w * mf, 0, 1 / k, y0 - h * mf, 0, 0, 1] }
  function rect(src, H, x0, y0, w, h, k, mf) {
    const A = rectM(x0, y0, w, h, k, mf), M = H ? mul(H, A) : A, pw = Math.max(8, Math.round(w * (1 + 2 * mf) * k)), ph = Math.max(8, Math.round(h * (1 + 2 * mf) * k));
    const Mm = cv.matFromArray(3, 3, cv.CV_64F, M), out = new cv.Mat();
    cv.warpPerspective(src, out, Mm, new cv.Size(pw, ph), cv.INTER_CUBIC | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 255)); Mm.delete();
    return { m: out, pw, ph, M };
  }

  /* ---------- medidas ---------- */
  function feat(p) {
    const s = new cv.Mat(); cv.resize(p, s, new cv.Size(6, 6), 0, 0, cv.INTER_AREA); const v = Array.from(s.data).slice(); s.delete();
    const m = v.reduce((a, b) => a + b, 0) / v.length || 1; return v.map(x => Math.round(x / m * 1000) / 1000);
  }
  const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length };
  function stats(p) {
    const s = new cv.Mat(); cv.resize(p, s, new cv.Size(12, 12), 0, 0, cv.INTER_AREA); const d = s.data, n = 144; let r = 0, g = 0, b = 0; const L = [];
    for (let i = 0; i < n; i++) { r += d[i * 3]; g += d[i * 3 + 1]; b += d[i * 3 + 2]; L.push(.3 * d[i * 3] + .59 * d[i * 3 + 1] + .11 * d[i * 3 + 2]) }
    const ml = L.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(L.reduce((a, x) => a + (x - ml) ** 2, 0) / n); s.delete(); return { rgb: [r / n, g / n, b / n], sd };
  }
  function lab(rgb) {
    const f = c => { c /= 255; return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4) }, r = f(rgb[0]), g = f(rgb[1]), b = f(rgb[2]);
    let X = (.4124564 * r + .3575761 * g + .1804375 * b) / .95047, Y = .2126729 * r + .7151522 * g + .072175 * b, Z = (.0193339 * r + .119192 * g + .9503041 * b) / 1.08883;
    const t = v => v > .008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116; X = t(X); Y = t(Y); Z = t(Z); return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  }
  const dab = (a, b) => { const A = lab(a), B = lab(b); return [Math.hypot(A[1] - B[1], A[2] - B[2]), Math.abs(A[0] - B[0])] };
  function cname(rgb) {
    const [r, g, b] = rgb, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, v = mx / 255, s = mx ? d / mx : 0;
    if (v < .2) return "preto"; if (s < .2) return v > .8 ? "branco" : "cinza";
    let h; if (mx === r) h = (((g - b) / d) % 6 + 6) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h = (h * 60 + 360) % 360;
    if (h < 15 || h >= 345) return v < .5 ? "marrom" : "vermelho"; if (h < 40) return v < .55 ? "marrom" : "laranja";
    for (const [lim, nm] of [[70, "amarelo"], [165, "verde"], [200, "ciano"], [260, "azul"], [300, "roxo"], [345, "rosa"]]) if (h < lim) return nm; return "rosa";
  }
  function bodyColor(p) {
    const s = new cv.Mat(), k = Math.min(1, 40 / Math.max(p.cols, p.rows)); cv.resize(p, s, new cv.Size(Math.max(1, Math.round(p.cols * k)), Math.max(1, Math.round(p.rows * k))), 0, 0, cv.INTER_AREA);
    const d = s.data, n = s.cols * s.rows, R = [], G = [], B = [], aR = [], aG = [], aB = [];
    for (let i = 0; i < n; i++) { const r = d[i * 3], g = d[i * 3 + 1], b = d[i * 3 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), S = mx ? 255 * (mx - mn) / mx : 0; aR.push(r); aG.push(g); aB.push(b); if (S > 70 && mx > 70) { R.push(r); G.push(g); B.push(b) } }
    s.delete(); const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1] || 0 };
    return R.length < 30 ? [med(aR), med(aG), med(aB)] : [med(R), med(G), med(B)];
  }
  function ink(p) {
    const g = gray(p), cl = new cv.CLAHE(2.0, new cv.Size(4, 4)), e = new cv.Mat(); cl.apply(g, e); cv.GaussianBlur(e, e, new cv.Size(3, 3), 0);
    const a = new cv.Mat(), b = new cv.Mat(); cv.adaptiveThreshold(e, a, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, 21, 6); cv.adaptiveThreshold(e, b, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 21, 6);
    const na = cv.countNonZero(a), nb = cv.countNonZero(b); g.delete(); cl.delete(); e.delete(); if (na < nb) { b.delete(); return a } a.delete(); return b;
  }
  function overlap(a, b) {
    let bb = b, rs = null; if (b.cols !== a.cols || b.rows !== a.rows) { rs = new cv.Mat(); cv.resize(b, rs, new cv.Size(a.cols, a.rows)); bb = rs }
    const ma = ink(a), mb = ink(bb), K = cv.Mat.ones(5, 5, cv.CV_8U), da = new cv.Mat(), db = new cv.Mat(), an = new cv.Point(-1, -1);
    cv.dilate(ma, da, K, an, 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue()); cv.dilate(mb, db, K, an, 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue());
    const A = ma.data, B = mb.data, DA = da.data, DB = db.data; let sa = 0, sb = 0, i1 = 0, i2 = 0;
    for (let i = 0; i < A.length; i++) { if (A[i]) { sa++; if (DB[i]) i1++ } if (B[i]) { sb++; if (DA[i]) i2++ } }
    [ma, mb, K, da, db].forEach(x => x.delete()); if (rs) rs.delete(); if (sa < 30 || sb < 30) return 0; return Math.min(i1 / sa, i2 / sb);
  }


  /* ---------- OCR (Tesseract, no aparelho) ---------- */
  const lev = (a, b) => { const m = a.length, n = b.length, d = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= n; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] !== b[j - 1] ? 1 : 0)); p = t } } return d[n] };
  const fold = t => t.replace(/O/g, "0").replace(/I/g, "1").replace(/L/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
  const f1 = t => t.replace(/O/g, "0").replace(/I/g, "1").replace(/L/g, "1");
  const same = (e, g) => !!e && (g.includes(e) || f1(g).includes(f1(e)));
  let tw = null, twP = null;
  function ocrInit() {
    if (tw) return Promise.resolve(tw); if (twP) return twP;
    twP = new Promise((ok, no) => {
      const s = document.createElement("script"); s.src = "vendor/tess/tesseract.min.js"; s.onerror = () => no(new Error("OCR não carregou")); s.onload = async () => {
        try { const w = await Tesseract.createWorker("eng", 1, { workerPath: "vendor/tess/worker.min.js", corePath: "vendor/tess/", langPath: "vendor/tess/", workerBlobURL: false, gzip: true });
          await w.setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-./ ", preserve_interword_spaces: "1" }); tw = w; ok(w) } catch (e) { twP = null; no(e) } };
      document.head.appendChild(s);
    }); return twP;
  }
  async function recog(m, psm) {
    const w = await ocrInit(), b = new cv.Mat(); cv.copyMakeBorder(m, b, 16, 16, 16, 16, cv.BORDER_REPLICATE); const c = document.createElement("canvas"); cv.imshow(c, b); b.delete();
    await w.setParameters({ tessedit_pageseg_mode: String(psm) }); const r = await w.recognize(c); return { t: (r.data.text || "").replace(/\s+/g, " ").trim(), c: r.data.confidence || 0 };
  }
  function rotM(m, a) { if (!a) return m.clone(); const o = new cv.Mat(); cv.rotate(m, o, a === 90 ? cv.ROTATE_90_CLOCKWISE : a === 180 ? cv.ROTATE_180 : cv.ROTATE_90_COUNTERCLOCKWISE); return o }
  function prepV(m, v) {
    if (v === 0) return m.clone(); const g = gray(m), cl = new cv.CLAHE(3.0, new cv.Size(4, 4)), c = new cv.Mat(); cl.apply(g, c); cl.delete(); g.delete();
    if (v === 2) cv.bitwise_not(c, c); const o = new cv.Mat(); cv.cvtColor(c, o, cv.COLOR_GRAY2RGB); c.delete(); return o;
  }
  /** lê a ROI retificada. esperado=null → leitura livre. Devolve {txt, conf, ang} */
  async function readText(patch, rots, expected, variants, alts, lines) {
    const h = patch.rows, w = patch.cols, k = Math.min(Math.max(1, 80 / h), 960 / w); let base = patch.clone();
    if (Math.abs(k - 1) > .05) { const t = new cv.Mat(); cv.resize(base, t, new cv.Size(Math.round(w * k), Math.round(h * k)), 0, 0, cv.INTER_CUBIC); base.delete(); base = t }
    const e = expected ? nz(expected) : null, AC = [e, ...(alts || []).map(nz)].filter(Boolean), psm = (lines || 1) > 1 ? 6 : 7; let best = { t: "", c: 0, a: rots[0], d: 99 };
    try {
      if (e === null) {
        const cand = []; for (const a of rots) { const im = rotM(base, a); const r = await recog(im, psm); im.delete(); cand.push({ ...r, a }) }
        cand.sort((x, y) => y.c - x.c); let b = cand[0];
        if (b.c < 90) { const im = rotM(base, b.a); for (let v = 1; v < variants; v++) { const pv = prepV(im, v), r = await recog(pv, psm); pv.delete(); if (r.c > b.c) b = { ...r, a: b.a } } im.delete() }
        return { txt: b.t, conf: b.c, ang: b.a };
      }
      const seq = []; for (let v = 0; v < variants; v++) seq.push([rots[0], v]); for (const a of rots.slice(1)) seq.push([a, 0]);
      for (let n = 0; n < seq.length; n++) {
        const [a, v] = seq[n], im = rotM(base, a), pv = prepV(im, v); im.delete(); const r = await recog(pv, psm); pv.delete();
        if (r.t) { const g = nz(r.t), d = AC.some(x => same(x, g)) ? 0 : Math.min(...AC.map(x => lev(x, g)));
          if (d === 0) return { txt: r.t, conf: r.c, ang: a }; if (d < best.d || (d === best.d && r.c > best.c)) best = { t: r.t, c: r.c, a, d }; if (d <= 1 && r.c >= 85) break }
        if (n === variants - 1 && best.c >= 60) break;
      }
      return { txt: best.t, conf: best.c, ang: best.a };
    } finally { base.delete() }
  }

  /* ---------- mensagens ---------- */
  function msg(R, ctx) {
    const c = R.cause || "", m = R.m || {}, n = R.n, p = x => Math.round(100 * x) + "%"; let t = "Conforme à referência", a = "", v = "";
    if (c === "nl") { t = `Referência não localizada na imagem: pontos coincidentes (inliers) = ${ctx.inl}, mínimo ${ctx.min_inl}`; a = "Enquadrar a peça e a jiga como na referência, com boa iluminação"; v = "Peça não localizada. Enquadre a peça como na referência." }
    else if (c === "bl") { t = `Imagem desfocada: nitidez relativa = ${f2(ctx.bl)} (mínimo 0,40 da referência). Avaliação suspensa`; a = "Estabilizar o aparelho, focar e evitar movimento"; v = "Imagem desfocada. Estabilize o aparelho e foque." }
    else if (c === "fc") { t = `ROI fora do campo de visão (cobertura ${p(m.cov || 0)})`; a = "Reenquadrar para incluir toda a região"; v = `${n}: região fora do campo. Reenquadre.` }
    else if (c === "cor") { t = `Desvio cromático: ΔE*ab = ${f2(m.dab, 1)} (limite 12,0) · referência ${m.cn[0]} · encontrado ${m.cn[1]} · índice de cor ${p(R.chk.cor)}`; a = "Substituir pelo componente com a cor especificada"; v = `${n}: cor diferente. Esperado ${m.cn[0]}, encontrado ${m.cn[1]}. Substituir pelo componente da cor especificada.` }
    else if (c === "abs") { t = `Perda de detalhe estrutural: σL = ${f2(m.sdB, 1)} contra ${f2(m.sdA, 1)} na referência. Possível ausência do componente`; a = "Montar o componente faltante"; v = `${n}: componente possivelmente ausente. Montar o componente faltante.` }
    else if (c === "nok") { t = `Similaridade com a classe NOK treinada: d_NOK = ${f2(m.no, 3)} < d_OK = ${f2(m.ok, 3)} · índice visual ${p(R.chk.vis)}`; a = "Corrigir a montagem conforme a referência"; v = `${n}: parecido com defeito já ensinado. Corrigir a montagem conforme a referência.` }
    else if (c === "dm") { t = `Divergência morfológica: d_OK = ${f2(m.ok, 3)} · índice visual ${p(R.chk.vis)} (mínimo ${p(ctx.accept)})`; a = "Conferir tipo, posição e sentido do componente"; v = `${n}: aparência diferente da referência. Conferir tipo, posição e sentido.` }
    else if (c === "ink") { t = `Faixa de incerteza: índice visual ${p(R.chk.vis)} (conforme ≥ ${p(ctx.accept)}). Decisão não conclusiva`; a = "Refazer a captura com boa iluminação; se persistir, acionar o supervisor"; v = `${n}: avaliação incerta. Refaça a captura com boa iluminação.` }
    else if (c === "txi") { t = `Texto/caractere diferente da referência: coincidência da tinta = ${p(m.ov)} (mínimo ${p(ctx.accept)})`; a = "Conferir o texto, os dígitos e o sentido da peça"; v = `${n}: texto diferente da referência. Conferir os caracteres.` }
    else if (c === "fus_cor") { t = `Cor do fusível incompatível com a amperagem ${m.exp} A: esperado ${m.cor_exp}, encontrado ${m.cn[1]}`; a = "Trocar pelo fusível da amperagem correta"; v = `${n}: fusível com cor incompatível. Esperado ${m.cor_exp}, encontrado ${m.cn[1]}. Trocar pelo fusível correto.` }
    else if (c === "dif") { t = `Divergência em relação à referência fora das regiões definidas: ΔE médio = ${f2(m.sev, 1)} · área ${f2(100 * m.area, 1)}% da peça`; a = "Conferir a região destacada: componente trocado, ausente ou fora de posição"; v = "Diferença encontrada na região destacada. Conferir o componente." }
    else if (c === "cor_mod") { t = `A cor encontrada é a do modelo “${m.outro}” (ΔE = ${f2(m.dq, 1)}) e não a do modelo esperado (ΔE = ${f2(m.dab, 1)})`; a = "Trocar pelo componente do modelo correto"; v = `${n}: componente de outro modelo (${m.outro}). Trocar pelo correto.` }
    else if (c === "ocr_div") { t = `Divergência de texto (OCR): esperado “${m.tx.exp}”, lido “${m.tx.lido}” · distância = ${m.tx.d} · confiança ${m.tx.conf}%`; a = "Conferir se a etiqueta ou identificação corresponde ao especificado"; v = `${n}: texto diferente. Esperado ${m.tx.exp}, lido ${m.tx.lido}.` }
    else if (c === "ocr_inc") { t = `Leitura inconclusiva: esperado “${m.tx.exp}”, lido “${m.tx.lido}” · distância = ${m.tx.d} · confiança ${m.tx.conf}%`; a = "Aproximar, estabilizar e repetir; persistindo, conferir visualmente"; v = `${n}: leitura do texto inconclusiva. Aproxime a câmera e repita.` }
    else if (c === "ocr_ileg") { t = `Texto ilegível: confiança ${m.tx.conf}% · lido “${m.tx.lido || "—"}” · possível desfoque, reflexo ou pouca luz`; a = "Melhorar iluminação e foco, evitar reflexo e enquadrar a etiqueta"; v = `${n}: texto ilegível. Melhore a iluminação, evite reflexo e enquadre a etiqueta.` }
    else if (c === "ocr_na" || c === "ocr_skip") { t = "Leitura de texto por OCR indisponível neste aparelho (item não avaliável: nunca aprova na dúvida)"; a = "Conferir o texto visualmente ou usar o tipo 'Texto fixo por imagem'"; v = `${n}: leitura de texto indisponível. Conferir visualmente.` }
    return { t, a, v };
  }

  /* ---------- análise ---------- */
  async function roi(img, ref, H, rec, i, gl, accept, out, W_, H_, tw_, th_, opts) {
    const o = rec.rois[i], tp = o.tp || "vis", x0 = o.x * W_, y0 = o.y * H_, w = o.w * W_, h = o.h * H_, M = [];
    const R = { i, n: o.n, tp, s: "na", idx: null, cause: "", chk: {}, m: {}, quad: null };
    if (gl) { R.cause = gl; return R }
    const txt = tp === "txi" || tp === "fus" || tp === "ocr", k = txt ? Math.min(3, Math.max(1, 110 / h)) : Math.min(1, 160 / Math.max(w, h)), mf = .12;
    const P = rect(img, H, x0, y0, w, h, k, mf); M.push(P.m); const pat = P.m, pw = P.pw, ph = P.ph;
    let ins = 0; for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) { const q = apply(P.M, (a + .5) / 12 * pw, (b + .5) / 12 * ph); if (q[0] >= 0 && q[1] >= 0 && q[0] < tw_ && q[1] < th_) ins++ }
    const cov = ins / 144; R.m.cov = cov;
    try {
      if (cov < .6) { R.cause = "fc"; return R }
      const T = rect(ref.img, null, x0, y0, w, h, k, mf); M.push(T.m);
      const tw = Math.round(w * k), th = Math.round(h * k), mx = (pw - tw) >> 1, my = (ph - th) >> 1; let dx = 0, dy = 0;
      const tpl = T.m.roi(new cv.Rect(Math.max(0, mx), Math.max(0, my), Math.min(tw, pw - mx), Math.min(th, ph - my))).clone(); M.push(tpl);
      const mn = new cv.Mat(), sd = new cv.Mat(); cv.meanStdDev(tpl, mn, sd); const tstd = Math.max(...Array.from(sd.data64F).slice(0, 3)); mn.delete(); sd.delete();
      if (tpl.cols > 2 && tpl.rows > 2 && tstd > 6 && pat.cols >= tpl.cols && pat.rows >= tpl.rows) {
        const g1 = gray(pat), g2 = gray(tpl), rr = new cv.Mat(); cv.matchTemplate(g1, g2, rr, cv.TM_CCOEFF_NORMED); const ml = cv.minMaxLoc(rr).maxLoc; dx = ml.x - mx; dy = ml.y - my; g1.delete(); g2.delete(); rr.delete();
      }
      const X = Math.max(0, mx + dx), Y = Math.max(0, my + dy), X2 = Math.min(pat.cols, X + tw), Y2 = Math.min(pat.rows, Y + th);
      if (Y2 - Y < 4 || X2 - X < 4) { R.cause = "fc"; return R }
      const ali = pat.roi(new cv.Rect(X, Y, X2 - X, Y2 - Y)).clone(); M.push(ali);
      const sx = dx / k, sy = dy / k, cs = [[x0 + sx, y0 + sy], [x0 + w + sx, y0 + sy], [x0 + w + sx, y0 + h + sy], [x0 + sx, y0 + h + sy]];
      R.quad = cs.map(c => { const q = apply(H, c[0], c[1]); return [Math.round(q[0] / tw_ * 1e4) / 1e4, Math.round(q[1] / th_ * 1e4) / 1e4] });
      const sA = stats(tpl), sB = stats(ali), [dabv, dL] = dab(sA.rgb, sB.rgb), cnA = cname(sA.rgb), cnB = cname(sB.rgb); Object.assign(R.m, { dab: dabv, dL, cn: [cnA, cnB], sdA: sA.sd, sdB: sB.sd });
      if (tp === "vis") {
        const ft = feat(ali); R.feat = ft; R.thumb = toURL(ali, 60, 64);
        const ds = S => (S || []).reduce((mn, a) => Math.min(mn, dist(ft, a)), 9), dOK = ds(o.ok), dNO = ds(o.no), idx = clamp(1 - dOK / .25);
        Object.assign(R.m, { ok: dOK, no: dNO }); R.chk.vis = idx; R.chk.cor = clamp(1 - .3 * dabv / 12);
        const colBad = cnA !== cnB && (dabv > 12 || dL > 25), lost = sA.sd > 8 && sB.sd < sA.sd * .55; let s = idx >= accept ? "ok" : (idx < accept - .12 ? "no" : "na"), c = "";
        if (dNO < dOK) s = "no"; else if (s === "ok" && dNO < dOK * 1.5) s = "na";
        if (lost && (colBad || s === "no")) { s = "no"; c = "abs" } else if (colBad) { s = "no"; c = "cor" } else if (s === "no") c = dNO < dOK ? "nok" : "dm"; else if (s === "na") c = "ink";
        R.s = s; R.cause = c; R.idx = Math.min(idx, R.chk.cor);
      } else if (tp === "cor") {
        const pick = (t, s_) => (o.ea === "media" ? s_.rgb : bodyColor(t)), cE = pick(tpl, sA), cT = pick(ali, sB), [dE, dLl] = dab(cE, cT), lim = +o.lim || 10, nE = cname(cE), nT = cname(cT);
        Object.assign(R.m, { dab: dE, dL: dLl, cn: [nE, nT], lim, rgbE: cE.map(Math.round), rgbT: cT.map(Math.round) }); R.chk.cor = clamp(1 - dE / (lim * 1.5)); R.idx = R.chk.cor;
        let s = (dE <= lim && dLl <= lim * 2.5) ? "ok" : (dE > lim * 1.5 || dLl > lim * 4) ? "no" : "na", c = s === "ok" ? "" : (s === "no" ? "cor" : "ink");
        for (const q of (o.others || [])) { const [dq] = dab(q.rgb, cT); if (dq < dE && dq <= lim) { s = "no"; c = "cor_mod"; R.m.outro = q.n; R.m.dq = dq; break } }
        R.s = s; R.cause = c;
      } else if (tp === "ocr") {
        const exp = o.tx || "", rots = opts.live ? [o.rot || 0] : [...new Set([o.rot || 0, 0, 90, 180, 270])];
        if (opts.noOcr || (opts.live && Object.values(out).some(z => z.s === "no"))) { R.cause = "ocr_skip"; R.s = "na"; return R }
        let rr; try { rr = await readText(ali, rots, exp, opts.live ? 2 : 3, o.alt, o.lines) } catch (e) { R.cause = "ocr_na"; R.s = "na"; return R }
        const e = nz(exp), g = nz(rr.txt), AC = [e, ...(o.alt || []).map(nz)].filter(Boolean), d = AC.some(x => same(x, g)) ? 0 : (Math.min(...AC.map(x => lev(x, g)), g.length)), idx = Math.max(0, 1 - d / Math.max(1, e.length)), conf = Math.round(rr.conf);
        R.m.tx = { exp, lido: g, d, conf, a: rr.ang }; R.chk.txt = idx; R.idx = idx; const tol = +o.tol || 0; let ov = null; try { ov = overlap(ali, tpl); R.m.ov = ov } catch (e2) { }
        if (d === 0 && ov !== null && ov < .45 && conf < 90) { R.s = "na"; R.cause = "ocr_inc"; R.idx = Math.min(idx, .6) }
        else if (d === 0) { R.s = "ok"; R.idx = 1 }
        else if (tol && d <= tol && conf >= 80) { R.s = "ok"; R.idx = Math.max(idx, .75); R.m.tx.tol = true }
        else if (conf < 55) { R.s = "na"; R.cause = "ocr_ileg" }
        else if (d <= 1 || fold(g).includes(fold(e))) { R.s = "na"; R.cause = "ocr_inc" }
        else { R.s = "no"; R.cause = "ocr_div" }
      } else {
        const ov = overlap(ali, tpl); R.m.ov = ov; const idx = clamp((ov - .55) / .40); R.chk.txt = idx; let s, c;
        if (idx >= accept) { s = "ok"; c = "" } else if (idx < accept - .12) { s = "no"; c = "txi" } else { s = "na"; c = "ink" }
        if (tp === "fus") {
          const exp = String(o.tx || ""), ce = FUSE_COR[exp.replace(",", ".")] || "", bA = bodyColor(tpl), bB = bodyColor(ali), [dfa, dfl] = dab(bA, bB), cA = cname(bA), cB = cname(bB);
          Object.assign(R.m, { exp, cor_exp: ce, cn: [cA, cB], dab: dfa }); R.chk.cor = clamp(1 - .3 * dfa / 12);
          if (ce && cB !== ce && !CAUSA_OK.has(ce + "-" + cB)) { s = "no"; c = "fus_cor" } else if (cA !== cB && (dfa > 12 || dfl > 25) && !CAUSA_OK.has(cA + "-" + cB)) { s = "no"; c = "cor" }
        }
        R.s = s; R.cause = c; R.idx = Math.min(idx, R.chk.cor === undefined ? 9 : R.chk.cor);
      }
      if (R.s !== "ok") { R.fo = toURL(ali, 70, 160); R.ex = toURL(tpl, 70, 160) }
      return R;
    } finally { M.forEach(m => { try { m.delete() } catch (e) { } }) }
  }

  function diffScan(img, ref, H, nroi, W_, H_, tw_, th_, lim) {
    const S_ = Math.min(1, 900 / Math.max(W_, H_)), rw = Math.round(W_ * S_), rh = Math.round(H_ * S_), Mx = mul(H, [1 / S_, 0, 0, 0, 1 / S_, 0, 0, 0, 1]), Mm = cv.matFromArray(3, 3, cv.CV_64F, Mx);
    const wt = new cv.Mat(), ones = new cv.Mat(img.rows, img.cols, cv.CV_8UC1, new cv.Scalar(255)), valid = new cv.Mat(), rf = new cv.Mat(), keep = [Mm, wt, ones, valid, rf];
    try {
      cv.warpPerspective(img, wt, Mm, new cv.Size(rw, rh), cv.INTER_AREA | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 255));
      cv.warpPerspective(ones, valid, Mm, new cv.Size(rw, rh), cv.INTER_NEAREST | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0));
      cv.resize(ref.img, rf, new cv.Size(rw, rh), 0, 0, cv.INTER_AREA);
      const la = new cv.Mat(), lb = new cv.Mat(), fa = new cv.Mat(), fb = new cv.Mat(); keep.push(la, lb, fa, fb);
      cv.cvtColor(rf, la, cv.COLOR_RGB2Lab); cv.cvtColor(wt, lb, cv.COLOR_RGB2Lab); la.convertTo(fa, cv.CV_32FC3); lb.convertTo(fb, cv.CV_32FC3);
      cv.GaussianBlur(fa, fa, new cv.Size(0, 0), 2.2, 2.2); cv.GaussianBlur(fb, fb, new cv.Size(0, 0), 2.2, 2.2);
      const vm = new cv.Mat(); keep.push(vm); cv.erode(valid, vm, cv.Mat.ones(15, 15, cv.CV_8U), new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue());
      const n = rw * rh, V = vm.data, K5 = cv.Mat.ones(1, 1, cv.CV_8U); keep.push(K5);
      /* tolerância a pequenos desalinhamentos: envelope (mín/máx) da imagem de teste */
      const bmx = new cv.Mat(), bmn = new cv.Mat(), sd = new cv.Mat(), mk = new cv.Mat(); keep.push(bmx, bmn, sd, mk);
      cv.dilate(fb, bmx, K5); cv.erode(fb, bmn, K5);
      const A = fa.data32F, B = fb.data32F, BX = bmx.data32F, BN = bmn.data32F;
      /* remove variação lenta de luz (gradiente/vinheta): diferença média suavizada em escala grande */
      sd.create(rh, rw, cv.CV_32FC3); mk.create(rh, rw, cv.CV_32FC1); const SD = sd.data32F, MK = mk.data32F;
      for (let i = 0; i < n; i++) { const v = V[i] ? 1 : 0; MK[i] = v; for (let c = 0; c < 3; c++) SD[i * 3 + c] = v ? A[i * 3 + c] - B[i * 3 + c] : 0 }
      const ga = new cv.Mat(rh, rw, cv.CV_32FC1), gb = new cv.Mat(rh, rw, cv.CV_32FC1); keep.push(ga, gb); { const a_ = ga.data32F, b_ = gb.data32F; for (let i = 0; i < n; i++) { a_[i] = V[i] ? A[i * 3] : 0; b_[i] = V[i] ? B[i * 3] : 0 } }
      const sg = Math.max(12, Math.min(rw, rh) / 6), sc = Math.max(12, Math.min(rw, rh) / 3.5); cv.GaussianBlur(ga, ga, new cv.Size(0, 0), sg, sg); cv.GaussianBlur(gb, gb, new cv.Size(0, 0), sg, sg); const GA = ga.data32F, GB = gb.data32F;
       cv.GaussianBlur(sd, sd, new cv.Size(0, 0), sc, sc); cv.GaussianBlur(mk, mk, new cv.Size(0, 0), sc, sc);
      const d = new cv.Mat(rh, rw, cv.CV_32FC1), D = d.data32F; keep.push(d);
      for (let i = 0; i < n; i++) {
        if (!V[i]) { D[i] = 0; continue }
        const w = Math.max(.05, MK[i]), q = [0, 0, 0];
        for (let c = 0; c < 3; c++) { let a = A[i * 3 + c], hi = BX[i * 3 + c], lo = BN[i * 3 + c]; if (c === 0) { const g = GA[i] / Math.max(1, GB[i]); hi *= g; lo *= g } else a -= SD[i * 3 + c] / w; q[c] = a > hi ? a - hi : (a < lo ? lo - a : 0) }
        D[i] = Math.sqrt(q[1] * q[1] + q[2] * q[2] + (.5 * q[0]) * (.5 * q[0]))
      }
      const de = new cv.Mat(); keep.push(de); cv.erode(d, de, cv.Mat.ones(5, 5, cv.CV_8U), new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue());
      const m = new cv.Mat(rh, rw, cv.CV_8UC1); keep.push(m); const DE = de.data32F, MD = m.data; for (let i = 0; i < n; i++) MD[i] = DE[i] > lim ? 1 : 0;
      const m2 = new cv.Mat(), m3 = new cv.Mat(); keep.push(m2, m3); cv.morphologyEx(m, m2, cv.MORPH_CLOSE, cv.Mat.ones(9, 9, cv.CV_8U), new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue()); cv.morphologyEx(m2, m3, cv.MORPH_OPEN, cv.Mat.ones(3, 3, cv.CV_8U), new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue());
      const lab_ = new cv.Mat(), st = new cv.Mat(), ce = new cv.Mat(); keep.push(lab_, st, ce); const nl = cv.connectedComponentsWithStats(m3, lab_, st, ce, 8, cv.CV_32S), LB = lab_.data32S, minA = .0012 * rw * rh, comps = [];
      for (let i = 1; i < nl; i++) { const x = st.intAt(i, 0), y = st.intAt(i, 1), w = st.intAt(i, 2), h = st.intAt(i, 3), ar = st.intAt(i, 4); if (ar < minA) continue; let s = 0, c = 0; for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (LB[yy * rw + xx] === i) { s += DE[yy * rw + xx]; c++ } comps.push({ ar, x, y, w, h, sev: s / Math.max(1, c) }) }
      comps.sort((a, b) => b.ar - a.ar);
      return comps.slice(0, 6).map((c, j) => {
        const pad = 3, cs = [[c.x - pad, c.y - pad], [c.x + c.w + pad, c.y - pad], [c.x + c.w + pad, c.y + c.h + pad], [c.x - pad, c.y + c.h + pad]];
        return { i: nroi + j, n: "Diferença " + (j + 1), tp: "dif", s: "no", idx: 0, cause: "dif", chk: {}, m: { sev: c.sev, area: c.ar / (rw * rh) }, quad: cs.map(p => { const q = apply(H, p[0] / S_, p[1] / S_); return [Math.round(q[0] / tw_ * 1e4) / 1e4, Math.round(q[1] / th_ * 1e4) / 1e4] }), thumb: null }
      });
    } finally { keep.forEach(x => { try { x.delete() } catch (e) { } }) }
  }


  /* ajuste automático de luz: compara a imagem de teste com a referência (mesma região da peça) e corrige ganho por canal */
  function gainNorm(img, ref, H) {
    const S_ = Math.min(1, 320 / Math.max(ref.W, ref.H)), rw = Math.round(ref.W * S_), rh = Math.round(ref.H * S_), Mx = mul(H, [1 / S_, 0, 0, 0, 1 / S_, 0, 0, 0, 1]), Mm = cv.matFromArray(3, 3, cv.CV_64F, Mx);
    const wt = new cv.Mat(), rf = new cv.Mat(), ones = new cv.Mat(img.rows, img.cols, cv.CV_8UC1, new cv.Scalar(255)), vd = new cv.Mat();
    try {
      cv.warpPerspective(img, wt, Mm, new cv.Size(rw, rh), cv.INTER_AREA | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 255)); cv.warpPerspective(ones, vd, Mm, new cv.Size(rw, rh), cv.INTER_NEAREST | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(0));
      cv.resize(ref.img, rf, new cv.Size(rw, rh), 0, 0, cv.INTER_AREA); const A = rf.data, B = wt.data, V = vd.data, g = [1, 1, 1];
      for (let c = 0; c < 3; c++) { const x = [], y = []; for (let i = 0; i < rw * rh; i += 2) if (V[i]) { x.push(A[i * 3 + c]); y.push(B[i * 3 + c]) } if (x.length < 400) return { img: null, g }; x.sort((a, b) => a - b); y.sort((a, b) => a - b); const mx = x[x.length >> 1], my = y[y.length >> 1]; g[c] = clamp(mx / Math.max(8, my), .55, 1.8) }
      if (Math.max(...g) - Math.min(...g) < .01 && Math.abs(g[0] - 1) < .02) return { img: null, g };
      const ch = new cv.MatVector(); cv.split(img, ch); for (let c = 0; c < 3; c++) { const m = ch.get(c); m.convertTo(m, -1, g[c], 0); m.delete() } const out = new cv.Mat(); cv.merge(ch, out); ch.delete(); return { img: out, g };
    } finally { [Mm, wt, rf, ones, vd].forEach(x => x.delete()) }
  }

  async function analyze(canvas, rec, key, opts = {}) {
    await load(); const t0 = performance.now(), ref = refs[key]; if (!ref) { const e = new Error("referência ausente"); e.need = true; throw e }
    const accept = clamp((rec.accept || 70) / 100, .3, .98), img0 = fromCanvas(canvas), tw_ = img0.cols, th_ = img0.rows; let img = img0, gn = null;
    try {
      const A = align(ref, img0);
      if (A.H && rec.luz !== 0 && A.inl >= 14) { try { gn = gainNorm(img0, ref, A.H); if (gn.img) img = gn.img } catch (e) { console.warn(e) } }
      let shv = A.sh; if (img !== img0) { const gg = gray(img); shv = sharp(gg); gg.delete() }
      const minInl = 14, bl = shv / (ref.sh || 1), gl = (!A.H || A.inl < minInl) ? "nl" : (bl < .4 ? "bl" : ""), ctx = { inl: A.inl, min_inl: minInl, bl, accept };
      const order = [...rec.rois.keys()].filter(i => rec.rois[i].tp !== "ocr").concat([...rec.rois.keys()].filter(i => rec.rois[i].tp === "ocr")), out = {};
      for (const i of order) out[i] = await roi(img, ref, A.H, rec, i, gl, accept, out, ref.W, ref.H, tw_, th_, opts);
      let res = rec.rois.map((_, i) => out[i]);
      if (rec.scan && !gl && A.H) { try { res = res.concat(diffScan(img, ref, A.H, rec.rois.length, ref.W, ref.H, tw_, th_, clamp(+rec.scan_de || 12, 8, 30))) } catch (e) { console.warn(e) } }
      res.forEach(r => r.msg = msg(r, ctx));
      const ev = res.filter(r => r.idx !== null && r.idx !== undefined).map(r => r.idx);
      let f = res.some(r => r.s === "no") ? "no" : res.some(r => r.s === "na") ? "na" : "ok"; if (gl) f = "na";
      return { id: Math.random().toString(36).slice(2, 10), f, gl, q: (gl || !ev.length) ? null : Math.round(100 * Math.min(...ev)), bl: Math.round(bl * 1e3) / 1e3, align: { inliers: A.inl, matches: A.ng, ok: !!(A.H && A.inl >= minInl) }, ms: Math.round(performance.now() - t0), accept: Math.round(accept * 100), luz: gn ? gn.g.map(x => Math.round(x * 100) / 100) : null, res };
    } finally { img0.delete(); if (img !== img0) img.delete() }
  }

  async function roiFeat(key, o) {
    await load(); const ref = refs[key], W = ref.W, H = ref.H, w = o.w * W, h = o.h * H, k = Math.min(1, 160 / Math.max(w, h)), P = rect(ref.img, null, o.x * W, o.y * H, w, h, k, 0);
    try { return { feat: feat(P.m), thumb: toURL(P.m, 60, 64) } } finally { P.m.delete() }
  }

  /* ---------- leitura da referência: cor (e amperagem do fusível pela cor) ---------- */
  async function readRef(key, o) {
    await load(); const ref = refs[key], W = ref.W, H = ref.H, w = o.w * W, h = o.h * H, k = Math.max(1, 120 / h), P = rect(ref.img, null, o.x * W, o.y * H, w, h, k, 0);
    try {
      const s = stats(P.m), bc = bodyColor(P.m), cn = cname(bc); let txt = "", conf = 0, rot = 0;
      try { let r = await readText(P.m, [0, 90, 270, 180], null, 1, [], o.lines); if (r.conf < 85) { const r2 = await readText(P.m, [r.ang], null, 3, [], o.lines); if (r2.conf > r.conf) r = r2 } txt = r.txt; conf = Math.round(r.conf); rot = r.ang } catch (e) { }
      if (o.tp === "fus" && !/\d/.test(txt) && COR_FUSE[cn]) { txt = COR_FUSE[cn]; conf = 60 }
      return { text: txt.trim(), conf, rot, cor: cn, rgb: s.rgb.map(Math.round), pred: bc.map(Math.round) };
    } finally { P.m.delete() }
  }

  /* ---------- regiões automáticas: fusíveis de lâmina pela cor ISO ---------- */
  async function autoFuses(key) {
    await load(); const ref = refs[key], s = Math.min(1, 1400 / Math.max(ref.W, ref.H)), im = new cv.Mat(), hsv = new cv.Mat(), sp = new cv.MatVector(), keep = [im, hsv]; const out = [];
    try {
      cv.resize(ref.img, im, new cv.Size(Math.round(ref.W * s), Math.round(ref.H * s)), 0, 0, cv.INTER_AREA); cv.cvtColor(im, hsv, cv.COLOR_RGB2HSV); const Wd = im.cols, Hd = im.rows, D = hsv.data;
      const rng = { "15": [100, 130], "10": [0, 8], "20": [20, 32], "30": [45, 80] };
      for (const amp of Object.keys(rng)) {
        const [lo, hi] = rng[amp], m = new cv.Mat(Hd, Wd, cv.CV_8UC1), MD = m.data;
        for (let i = 0; i < Wd * Hd; i++) { const Hh = D[i * 3], Ss = D[i * 3 + 1], Vv = D[i * 3 + 2]; MD[i] = (amp === "10" ? ((Hh <= 8 || Hh >= 172) && Ss > 150 && Vv > 110) : (Hh >= lo && Hh <= hi && Ss > 120 && Vv > 90)) ? 255 : 0 }
        const m2 = new cv.Mat(), m3 = new cv.Mat(), lb = new cv.Mat(), st = new cv.Mat(), ce = new cv.Mat();
        cv.morphologyEx(m, m2, cv.MORPH_CLOSE, cv.Mat.ones(5, 5, cv.CV_8U), new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue()); cv.morphologyEx(m2, m3, cv.MORPH_OPEN, cv.Mat.ones(3, 3, cv.CV_8U), new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue());
        const n = cv.connectedComponentsWithStats(m3, lb, st, ce, 8, cv.CV_32S);
        for (let i = 1; i < n; i++) {
          const x = st.intAt(i, 0), y = st.intAt(i, 1), w = st.intAt(i, 2), h = st.intAt(i, 3), ar = st.intAt(i, 4);
          if (ar < .00012 * Wd * Hd || ar > .01 * Wd * Hd) continue; const asp = h ? w / h : 0; if (asp < .25 || asp > 4 || ar / (w * h) < .55) continue;
          const pad = .25, x0 = Math.max(0, x - w * pad), y0 = Math.max(0, y - h * pad), x1 = Math.min(Wd, x + w * (1 + pad)), y1 = Math.min(Hd, y + h * (1 + pad));
          out.push({ amp: +amp, x: Math.round(x0 / Wd * 1e4) / 1e4, y: Math.round(y0 / Hd * 1e4) / 1e4, w: Math.round((x1 - x0) / Wd * 1e4) / 1e4, h: Math.round((y1 - y0) / Hd * 1e4) / 1e4 });
        }
        [m, m2, m3, lb, st, ce].forEach(x => x.delete());
      }
    } finally { keep.forEach(x => x.delete()); sp.delete() }
    return { rois: out.sort((a, b) => a.y - b.y || a.x - b.x).slice(0, 40) };
  }
  return { load, ocrInit, putRef, analyze, roiFeat, readRef, autoFuses, has: k => !!refs[k] };
})();
