/* Kabel Vision · camada local: troca o servidor por motor + armazenamento NO APARELHO. Intercepta /api/*. */
"use strict";
const LK = (() => {
  const DBN = "kvlocal"; let db = null;
  const open = () => db || (db = new Promise((ok, no) => { const q = indexedDB.open(DBN, 1); q.onupgradeneeded = () => q.result.createObjectStore("k"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error) }));
  const get = async k => { const d = await open(); return new Promise(ok => { const r = d.transaction("k").objectStore("k").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined) }) };
  const put = async (k, v) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction("k", "readwrite"); t.objectStore("k").put(v, k); t.oncomplete = () => ok(true); t.onerror = () => no(t.error) }) };
  const J = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { "Content-Type": "application/json" } });
  const hashBytes = b => { let h1 = 0x811c9dc5, h2 = 0x1000193; const u = new Uint8Array(b); for (let i = 0; i < u.length; i++) { h1 = Math.imul(h1 ^ u[i], 16777619); h2 = Math.imul(h2 + u[i], 2246822519) ^ (h2 >>> 13) } return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16) + u.length.toString(16) };
  const toCanvas = async blob => { const b = await createImageBitmap(blob), c = document.createElement("canvas"); c.width = b.width; c.height = b.height; c.getContext("2d").drawImage(b, 0, 0); return c };
  const slug = { 0: "0_Sem_Inspecao", 1: "1_Centrais_Fusiveis_Reles_Acessorios", 2: "2_Acessorios", 3: "3_Pokayoke", 4: "4_Splice" };
  const clean = v => String(v == null ? "" : v).replace(/;/g, ",").replace(/[\r\n]+/g, " ");
  const CFGD = { signal_dir: "(pasta escolhida neste aparelho)", ok_value: "01", nok_value: "00", ext: ".txt" };
  const cfg = async () => Object.assign({}, CFGD, (await get("cfg")) || {});
  const refCanv = {}; /* hash -> canvas */
  const VER = "8.0";

  /* pasta de saída do sinal e dos registros (File System Access, onde o navegador permitir) */
  async function dirH(ask) { try { let h = await get("dirh"); if (!h) return null; let p = await h.queryPermission({ mode: "readwrite" }); if (p !== "granted" && ask) p = await h.requestPermission({ mode: "readwrite" }); return p === "granted" ? h : null } catch (e) { return null } }
  async function writeFile(dir, parts, text, append) {
    let d = dir; for (const n of parts.slice(0, -1)) d = await d.getDirectoryHandle(n, { create: true });
    const fh = await d.getFileHandle(parts[parts.length - 1], { create: true }); let old = ""; if (append) { try { old = await (await fh.getFile()).text() } catch (e) { } }
    const w = await fh.createWritable(); await w.write(append ? old + text : text); await w.close();
  }
  async function pickDir() { if (!window.showDirectoryPicker) { return "Este navegador não permite escolher pasta. Use Chrome ou Edge no PC/Android; os dados continuam salvos no aparelho e podem ser exportados."; } try { const h = await window.showDirectoryPicker({ mode: "readwrite" }); await put("dirh", h); return "Pasta escolhida: " + h.name } catch (e) { return "Escolha de pasta cancelada." } }

  async function handle(url, o = {}) {
    const m = (o.method || "GET").toUpperCase(), path = url.split("?")[0];
    try {
      if (path === "/api/health") return J({ ok: true, version: VER, mode: "local" });
      if (path === "/api/store") return m === "PUT" ? J({ saved: true }) : J({ empty: true });
      if (path === "/api/ref") { const blob = o.body.get("file"), h = hashBytes(await blob.arrayBuffer()); if (!refCanv[h]) { refCanv[h] = await toCanvas(blob) } await KV.putRef(refCanv[h], h); return J({ hash: h }) }
      if (path === "/api/analyze") {
        const rec = JSON.parse(o.body.get("recipe")), opts = JSON.parse(o.body.get("opts") || "{}"), img = await toCanvas(o.body.get("file"));
        if (!KV.has(rec.ref_hash)) return J({ need_ref: true }, 409); return J(await KV.analyze(img, rec, rec.ref_hash, opts));
      }
      if (path === "/api/roifeat") { const b = JSON.parse(o.body); if (!KV.has(b.ref_hash)) return J({ need_ref: true }, 409); return J(await KV.roiFeat(b.ref_hash, b.roi)) }
      if (path === "/api/readref") { const b = JSON.parse(o.body); if (!KV.has(b.ref_hash)) return J({ need_ref: true }, 409); return J(await KV.readRef(b.ref_hash, b.roi)) }
      if (path === "/api/autorois") { const b = JSON.parse(o.body); if (!KV.has(b.ref_hash)) return J({ need_ref: true }, 409); return J(await KV.autoFuses(b.ref_hash)) }
      if (path === "/api/server-cfg") { if (m === "PUT") { const c = Object.assign(await cfg(), JSON.parse(o.body)); await put("cfg", c); return J(c) } return J(await cfg()) }
      if (path === "/api/signal") {
        const b = JSON.parse(o.body), c = await cfg(), v = b.value === "ok" ? c.ok_value : c.nok_value, mesa = String(b.mesa || "MESA01").replace(/[^\w\-]/g, "").slice(0, 40) || "MESA01", ts = new Date().toISOString();
        const L = (await get("sinal")) || []; L.unshift({ ts, mesa, v, rec: b.recipe, serial: b.serial, mat: b.mat, q: b.q, f: b.f, test: b.test ? 1 : 0 }); await put("sinal", L.slice(0, 2000)); await put("sinal_last_" + mesa, { v, ts });
        let where = "neste aparelho"; const dh = await dirH(false);
        if (dh) { try { await writeFile(dh, [mesa + c.ext], v + "\n"); await writeFile(dh, [mesa + ".wms"], clean(b.serial) + "\n"); await writeFile(dh, [mesa + ".log"], [ts, mesa, b.recipe, b.serial, b.mat, v, b.q, b.ct, b.f].map(clean).join(";") + "\n", true); where = "pasta " + dh.name } catch (e) { where = "neste aparelho (pasta sem permissão: reescolha em Config)" } }
        return J({ written: true, path: where, value: v, ts });
      }
      if (path === "/api/registro") {
        const b = JSON.parse(o.body), c = await cfg(), cat = +b.cat || 0, sl = slug[cat] || slug[0], now = new Date(), pad = n => String(n).padStart(2, "0"), dia = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const val = b.f === "ok" ? c.ok_value : (b.f === "no" || b.f === "na") ? c.nok_value : "SI", img = (b.img || "").startsWith("data:image") ? b.img : "";
        const cols = ["data_hora", "mesa", "matricula", "operador", "categoria", "receita", "versao_receita", "versao_sistema", "indice_pct", "ciclo_ms", "nao_conformidades", "evidencia", "dados_etiqueta_wms", "resultado"];
        const row = [now.toISOString().slice(0, 19), b.mesa, b.mat, b.op, sl, b.recipe, b.ver, VER, b.q, b.ct, b.nc, img ? "sim" : "", b.wms, val];
        const R = (await get("registros")) || []; R.push({ dia, sl, row }); await put("registros", R.slice(-20000));
        if (img) { const E = (await get("evid")) || {}; E[dia + "_" + now.getTime()] = img; const ks = Object.keys(E); while (ks.length > 150) delete E[ks.shift()]; await put("evid", E) }
        const dh = await dirH(false); let file = "aparelho/" + sl + "/" + dia;
        if (dh) { try { const p = [sl, dia.slice(0, 7), dia + ".csv"]; let d = dh; for (const n of p.slice(0, -1)) d = await d.getDirectoryHandle(n, { create: true }); let ex = false; try { await d.getFileHandle(p[2]); ex = true } catch (e) { } await writeFile(dh, p, (ex ? "" : "﻿" + cols.join(";") + "\n") + row.map(clean).join(";") + "\n", true); file = dh.name + "/" + p.join("/") } catch (e) { } }
        return J({ saved: true, file, resultado: val });
      }
      if (path === "/api/chamado") { const b = JSON.parse(o.body), id = "CH" + new Date().toISOString().replace(/\D/g, "").slice(0, 14), L = (await get("chamados")) || []; L.unshift(Object.assign({ id, t: Date.now(), status: "aberto" }, b)); await put("chamados", L.slice(0, 500)); return J({ id }) }
      if (path === "/api/chamados") return J({ items: (await get("chamados")) || [] });
      let mm = path.match(/^\/api\/chamados\/([^/]+)$/);
      if (mm && m === "PUT") { const b = JSON.parse(o.body), L = (await get("chamados")) || [], c = L.find(x => x.id === mm[1]); if (c) Object.assign(c, b, { fechado_em: Date.now() }); await put("chamados", L); return J({ ok: true }) }
      return J({ error: "rota desconhecida" }, 404);
    } catch (e) { return J({ error: String(e && e.message || e) }, 500) }
  }
  const _f = window.fetch.bind(window); window.fetch = (u, o) => (typeof u === "string" && u.startsWith("/api/")) ? handle(u, o) : _f(u, o);

  /* exportações */
  const dl = (name, text, type = "text/csv") => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 500) };
  const cols = ["data_hora", "mesa", "matricula", "operador", "categoria", "receita", "versao_receita", "versao_sistema", "indice_pct", "ciclo_ms", "nao_conformidades", "evidencia", "dados_etiqueta_wms", "resultado"];
  async function exportReg() { const R = (await get("registros")) || []; if (!R.length) return "Ainda não há registros neste aparelho."; dl("registros_kabel_vision_" + new Date().toISOString().slice(0, 10) + ".csv", "﻿" + cols.join(";") + "\n" + R.map(r => r.row.map(clean).join(";")).join("\n") + "\n"); return R.length + " registros exportados." }
  async function exportSinal() { const L = (await get("sinal")) || []; if (!L.length) return "Ainda não há sinais."; dl("sinais_01_00.csv", "﻿data_hora;mesa;valor;receita;etiqueta;matricula;indice;resultado;teste\n" + L.map(x => [x.ts, x.mesa, x.v, x.rec, x.serial, x.mat, x.q, x.f, x.test].map(clean).join(";")).join("\n") + "\n"); return L.length + " sinais exportados." }
  return { pickDir, exportReg, exportSinal, dl, get, put };
})();
async function kvPickDir() { say(await LK.pickDir()); R() }
async function kvExpReg() { say(await LK.exportReg()) }
async function kvExpSinal() { say(await LK.exportSinal()) }
