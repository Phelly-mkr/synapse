"use strict";
/* SYNAPSE_VERSAO:143 */
const VERSAO_INSTALADA = 143;

/* Synapse — segundo cérebro. Por enquanto: Home e Rotina. Dados locais. */

const $ = (s, el = document) => el.querySelector(s);
const app = $("#app");

/* entrada da Home só na primeira abertura desta carga:
   re-render (sync) e reload (atualização de conteúdo baixada pelo app)
   não repetem a animação — era o glitch de apagar e entrar de novo */
let entradaHomeFeita = document.documentElement.classList.contains("sem-entrada");
let entradaHomeJaTocou = false;

/* ===== v132 PONTE+LUPA: nada some em silêncio =====
   Falha de gravação, dado ilegível, payload inválido, conflito e erro
   de código viram: (1) registro local diagnosticável SEM segredo
   (synapse:erros, últimos 50), (2) aviso visível quando é dado dele,
   (3) cópia preservada (quarentena/snapshot) antes de qualquer
   sobrescrita. Diagnóstico nunca guarda chave, token nem conteúdo. */
const COLECOES_SYNAPSE = ["tarefas", "listas-tarefas", "habitos", "journal",
  "objetivos", "capturas", "home-blocos", "financas", "modelos-tarefas"];
/* v141: modelos-tarefas sincroniza (exige a migração
   supabase-v141-modelos-tarefas.sql ANTES desta versão chegar ao
   aparelho; sem ela o empurrão é recusado pelo banco, o sujo fica
   pendente e as outras coleções seguem — nada se perde, mas avisa).
   Backup = as mesmas coleções, sem duplicar. */
const COLECOES_BACKUP = [...COLECOES_SYNAPSE];
function sanitizarDiagnostico(txt) {
  return String(txt ?? "")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/chave=[A-Za-z0-9_-]+/gi, "chave=[oculta]")
    .replace(/Bearer\s+\S+/gi, "Bearer [oculto]")
    .replace(/[A-Za-z0-9_-]{32,}/g, "[oculto]")
    .replace(/\s+/g, " ").trim().slice(0, 300);
}
function registrarErro(tipo, detalhe) {
  try {
    let lista = [];
    try { lista = JSON.parse(localStorage.getItem("synapse:erros") || "[]"); } catch {}
    if (!Array.isArray(lista)) lista = [];
    lista.push({ quando: new Date().toISOString(), tipo: String(tipo).slice(0, 60),
      detalhe: sanitizarDiagnostico(detalhe),
      rota: sanitizarDiagnostico((location.hash || "").split("?")[0]),
      versao: VERSAO_INSTALADA });
    localStorage.setItem("synapse:erros", JSON.stringify(lista.slice(-50)));
  } catch { /* sem espaço nem para o registro: nada mais a fazer aqui */ }
}
const _avisosFalha = new Map();
function avisarFalha(msg, sub) {
  const agora = Date.now();
  if (agora - (_avisosFalha.get(msg) || 0) < 15000) return;
  _avisosFalha.set(msg, agora);
  try { toast(msg, sub || ""); } catch {}
}
addEventListener("error", e => registrarErro("codigo",
  (e.message || "erro") + (e.filename ? " em " + String(e.filename).split("/").pop() + ":" + (e.lineno || "?") : "")));
addEventListener("unhandledrejection", e => registrarErro("promessa",
  (e.reason && e.reason.message) || String(e.reason || "rejeição sem detalhe")));
/* forma esperada de cada coleção: payload fora disso NÃO sobrescreve o local */
function colecaoValida(k, v) {
  if (k === "financas")
    return !!v && typeof v === "object" && !Array.isArray(v) &&
      ["contas", "transacoes", "categorias", "orcamentos"].every(
        c => v[c] === undefined || Array.isArray(v[c]));
  if (k === "home-blocos")
    return !!v && typeof v === "object" && !Array.isArray(v) && Array.isArray(v.widgets);
  if (k === "modelos-tarefas")
    /* forma que a UI consome: sem isto, modelo torto vindo do servidor
       quebrava criarDeModelo (m.tarefas.forEach) depois de aplicado */
    return Array.isArray(v) && v.length <= 1000 && v.every(m =>
      !!m && typeof m === "object" && !Array.isArray(m) &&
      typeof m.id === "string" && m.id.length > 0 && m.id.length <= 128 &&
      typeof m.nome === "string" &&
      Array.isArray(m.tarefas) && m.tarefas.length <= 1000);
  return Array.isArray(v);
}
/* v141: modelos são coleção de itens com id próprio e uso
   append-mostly. No primeiro contato (e em conflito com os dois lados
   não-vazios) a união por id evita o último-a-escrever apagar os
   modelos do outro aparelho; apagar modelo pode "voltar" só nesse
   conflito — ele apaga de novo, perda não. Mesmo id com conteúdo
   diferente: os dois ficam, o remoto ganha id derivado determinístico
   (re-fundir não duplica). Remoto vazio NÃO funde: apagar tudo no
   outro aparelho é decisão respeitada (cópia local preserva). */
function fundirModelosTarefas(local, remoto) {
  const ordenar = v => Array.isArray(v) ? v.map(ordenar)
    : (v && typeof v === "object")
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, ordenar(v[k])]))
      : v;
  const canon = v => JSON.stringify(ordenar(v));
  const saida = [...local];
  const porId = new Map(saida.map(m => [m.id, m]));
  for (const m of remoto) {
    const existente = porId.get(m.id);
    if (!existente) { saida.push(m); porId.set(m.id, m); continue; }
    if (canon(existente) === canon(m)) continue;
    const derivado = { ...m, id: m.id + "-remoto" };
    const jaTem = porId.get(derivado.id);
    if (!jaTem) { saida.push(derivado); porId.set(derivado.id, derivado); }
    else if (canon(jaTem) !== canon(derivado)) {
      let n = 2, candidato = { ...m, id: m.id + "-remoto-" + n };
      while (porId.has(candidato.id) &&
             canon(porId.get(candidato.id)) !== canon(candidato))
        candidato = { ...m, id: m.id + "-remoto-" + (++n) };
      if (!porId.has(candidato.id)) {
        saida.push(candidato); porId.set(candidato.id, candidato);
      }
    }
  }
  return saida;
}
const _quarentenaAvisada = new Set();
const _storeCache = new Map();
const store = {
  get(k, padrao) {
    let v = null;
    try { v = localStorage.getItem("synapse:" + k); } catch { return padrao; }
    if (!v) return padrao;
    const c = _storeCache.get(k);
    if (c && c.raw === v) return c.valor;
    try {
      const valor = JSON.parse(v);
      _storeCache.set(k, { raw: v, valor });
      return valor;
    } catch {
      /* ilegível não vira "vazio" calado: cru vai para quarentena
         (não sobrescreve quarentena anterior diferente) e ele é avisado */
      const marca = k + ":" + _checksumTexto(v);
      if (!_quarentenaAvisada.has(marca)) {
        _quarentenaAvisada.add(marca);
        try {
          const q = localStorage.getItem("synapse:quarentena:" + k);
          if (q === null) localStorage.setItem("synapse:quarentena:" + k, v);
          else if (q !== v)
            localStorage.setItem("synapse:quarentena:" + k + ":" +
              _checksumTexto(v), v);
        } catch {}
        registrarErro("dado-local-ilegivel", k);
        avisarFalha("Um dado guardado neste aparelho estava ilegível.",
          "Guardei a cópia crua em quarentena; nada foi apagado.");
      }
      return padrao;
    }
  },
  /* retorna true só se gravou de verdade; falha NÃO agenda sync
     (antes empurrava o valor velho com ts novo e envenenava o servidor) */
  set(k, v) {
    let cru;
    try { cru = JSON.stringify(v); } catch (e) {
      registrarErro("gravar-local", k + ": " + (e && e.name || "serialização"));
      avisarFalha("Não consegui guardar neste aparelho.", "O dado não foi sincronizado.");
      return false;
    }
    if (cru.length > 3500000)
      registrarErro("gravar-local", k + " com " + Math.round(cru.length / 1024) +
        " KB; perto do limite do aparelho");
    try { localStorage.setItem("synapse:" + k, cru); }
    catch (e) {
      registrarErro("gravar-local", k + ": " + (e && e.name || "quota"));
      avisarFalha("Não consegui guardar neste aparelho.",
        "Provável espaço cheio. Nada foi sincronizado por cima do servidor.");
      return false;
    }
    _storeCache.set(k, { raw: cru, valor: v });
    if (window.__synapseSync) window.__synapseSync(k);
    return true;
  }
};
/* snapshot local (1 geração + anterior): rede de segurança antes de
   sobrescrita vinda do servidor, conflito ou restauração */
function _checksumTexto(txt) {
  let h = 5381;
  for (let i = 0; i < txt.length; i++) h = (((h << 5) + h) + txt.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
function _montarSnapshot(motivo) {
  const dados = {};
  for (const k of COLECOES_BACKUP) {
    const cru = localStorage.getItem("synapse:" + k);
    if (cru !== null) dados[k] = cru;
  }
  return { quando: Date.now(), motivo: String(motivo).slice(0, 60),
    versao: VERSAO_INSTALADA, checksum: _checksumTexto(JSON.stringify(dados)), dados };
}
function _slotSnapshot(motivo) {
  return motivo === "manual" ? "synapse:snapshot-manual" : "synapse:snapshot";
}
function _lerSnapshot(slot) {
  try {
    const snap = JSON.parse(localStorage.getItem(slot) || "null");
    return (snap && snap.dados && typeof snap.dados === "object" &&
      Object.keys(snap.dados).length) ? snap : null;
  } catch { return null; }
}
function _snapshotMaisRecente() {
  /* manual manda: automática posterior (ex.: já sem uma coleção)
     nunca substitui a cópia que ele guardou de propósito */
  return _lerSnapshot("synapse:snapshot-manual") ||
    _lerSnapshot("synapse:snapshot");
}
function snapshotLocal(motivo) {
  try {
    const snap = _montarSnapshot(motivo);
    if (!Object.keys(snap.dados).length) return { ok: false, vazia: true };
    const slot = _slotSnapshot(motivo);
    const anterior = localStorage.getItem(slot);
    localStorage.setItem(slot, JSON.stringify(snap));
    if (anterior && slot === "synapse:snapshot") {
      try { localStorage.setItem("synapse:snapshot-anterior", anterior); }
      catch {}
    }
    return { ok: true, quando: snap.quando, colecoes: Object.keys(snap.dados) };
  } catch (e) {
    registrarErro("snapshot", motivo + ": " + (e && e.name || "quota"));
    return { ok: false };
  }
}
function infoSnapshot(slot) {
  const snap = slot ? _lerSnapshot(slot) : _snapshotMaisRecente();
  if (!snap) return null;
  return { quando: snap.quando, motivo: snap.motivo,
    colecoes: Object.keys(snap.dados),
    integro: snap.checksum === _checksumTexto(JSON.stringify(snap.dados)) };
}
function restaurarSnapshot() {
  const snap = _snapshotMaisRecente();
  if (!snap ||
      snap.checksum !== _checksumTexto(JSON.stringify(snap.dados))) {
    registrarErro("restaurar", "snapshot ausente ou checksum não confere");
    avisarFalha("A cópia local não passou na conferência.", "Nada foi restaurado.");
    return false;
  }
  for (const [k, cru] of Object.entries(snap.dados)) {
    let valor;
    try { valor = JSON.parse(cru); } catch { valor = undefined; }
    if (!COLECOES_BACKUP.includes(k) || !colecaoValida(k, valor)) {
      registrarErro("restaurar", "coleção inválida no snapshot: " + k);
      avisarFalha("A cópia local tem uma coleção inválida.", "Nada foi restaurado.");
      return false;
    }
  }
  /* estado atual vira o "anterior" antes de mexer: restaurar também tem volta */
  try {
    localStorage.setItem("synapse:snapshot-anterior",
      JSON.stringify(_montarSnapshot("antes-restaurar")));
  } catch (e) {
    registrarErro("restaurar", "sem espaço para guardar o estado atual");
    avisarFalha("Sem espaço para guardar o estado atual.", "Nada foi restaurado.");
    return false;
  }
  const gravadas = [];
  try {
    for (const k of COLECOES_BACKUP)
      if (!(k in snap.dados)) { localStorage.removeItem("synapse:" + k);
        _storeCache.delete(k); }
    for (const [k, cru] of Object.entries(snap.dados)) {
      localStorage.setItem("synapse:" + k, cru);
      _storeCache.delete(k);
      gravadas.push(k);
    }
  } catch (e) {
    /* falhou no meio: tenta voltar ao estado anterior inteiro */
    try {
      const ant = JSON.parse(localStorage.getItem("synapse:snapshot-anterior"));
      for (const [k, cru] of Object.entries(ant.dados)) {
        localStorage.setItem("synapse:" + k, cru); _storeCache.delete(k);
      }
    } catch {}
    registrarErro("restaurar", "falha no meio; volta tentada: " + (e && e.name || ""));
    avisarFalha("A restauração falhou no meio.", "Tentei voltar ao estado anterior.");
    return false;
  }
  try { finCacheBruto = null; finCacheValor = null; } catch {}
  /* restaurado manda: ts novo + sujo, senão o próximo puxar desfaz calado */
  for (const k of gravadas) if (window.__synapseSync) window.__synapseSync(k);
  registrarErro("restaurar-ok", gravadas.join(","));
  return true;
}
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ===== v133 PONTE+LUPA: rede com prazo/teto e backup fora do aparelho =====
   Toda busca externa tem timeout (fetch pendurado travava sync/cupom/
   mercado calado) e teto de tamanho. Exportar/importar a cópia local
   fecha o P13: snapshot só neste aparelho morre com o aparelho. */
async function fetchComPrazo(url, opcoes = {}, prazoMs = 12000) {
  const ctrl = ("AbortController" in window) ? new AbortController() : null;
  const limite = ctrl ? setTimeout(() => ctrl.abort(), prazoMs) : null;
  try {
    return await fetch(url, { ...opcoes, signal: ctrl ? ctrl.signal : undefined });
  } finally { if (limite) clearTimeout(limite); }
}
function usoLocalBytes() {
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("synapse:"))
        total += k.length + (localStorage.getItem(k) || "").length;
    }
  } catch {}
  return total;
}
function exportarCopiaLocal() {
  const snap = _montarSnapshot("exportada");
  const dados = {};
  for (const [k, cru] of Object.entries(snap.dados)) {
    try { dados[k] = JSON.parse(cru); } catch {}
  }
  return { aplicativo: "Synapse", formato: "copia-local", formatoVersao: 1,
    quando: snap.quando, versao: VERSAO_INSTALADA,
    checksum: _checksumTexto(JSON.stringify(dados)), dados };
}
/* importar valida TUDO antes de tocar em qualquer coleção e guarda o
   estado atual como snapshot-anterior: importar também tem volta */
function importarCopiaLocal(obj) {
  if (!obj || obj.formato !== "copia-local" || !obj.dados ||
      typeof obj.dados !== "object" ||
      obj.checksum !== _checksumTexto(JSON.stringify(obj.dados))) {
    registrarErro("importar", "arquivo sem formato/checksum válido");
    return { ok: false, motivo: "Este arquivo não é uma cópia válida do Synapse." };
  }
  const entradas = Object.entries(obj.dados);
  if (!entradas.length)
    return { ok: false, motivo: "A cópia está vazia; nada foi importado." };
  for (const [k, valor] of entradas) {
    if (!COLECOES_BACKUP.includes(k) || !colecaoValida(k, valor)) {
      registrarErro("importar", "coleção inválida no arquivo: " + k);
      return { ok: false, motivo: "A cópia tem uma coleção inválida (" + k + "). Nada foi importado." };
    }
  }
  try {
    localStorage.setItem("synapse:snapshot-anterior",
      JSON.stringify(_montarSnapshot("antes-importar")));
  } catch {
    return { ok: false, motivo: "Sem espaço para guardar o estado atual. Nada foi importado." };
  }
  const gravadas = [];
  try {
    for (const k of COLECOES_BACKUP)
      if (!(k in obj.dados)) { localStorage.removeItem("synapse:" + k);
        _storeCache.delete(k); }
    for (const [k, valor] of entradas) {
      localStorage.setItem("synapse:" + k, JSON.stringify(valor));
      _storeCache.delete(k); gravadas.push(k);
    }
  } catch (e) {
    try {
      const ant = JSON.parse(localStorage.getItem("synapse:snapshot-anterior"));
      for (const [k, cru] of Object.entries(ant.dados)) {
        localStorage.setItem("synapse:" + k, cru); _storeCache.delete(k);
      }
    } catch {}
    registrarErro("importar", "falha no meio; volta tentada");
    return { ok: false, motivo: "A importação falhou no meio; tentei voltar ao estado anterior." };
  }
  try { finCacheBruto = null; finCacheValor = null; } catch {}
  for (const k of gravadas) if (window.__synapseSync) window.__synapseSync(k);
  registrarErro("importar-ok", gravadas.join(","));
  return { ok: true, colecoes: gravadas };
}
/* cópia automática diária, só se couber folgado (snapshot dobra o uso;
   com comprovante grande, duplicar estouraria a quota e perderia dado) */
function snapshotAutomaticoSePreciso() {
  try {
    const snap = infoSnapshot("synapse:snapshot");
    if (snap && Date.now() - snap.quando < 24 * 60 * 60 * 1000) return;
    if (usoLocalBytes() > 2000000) return;
    snapshotLocal("automatica");
  } catch {}
}
setTimeout(snapshotAutomaticoSePreciso, 6000);

/* ===== renovação fluxo PONTE+LUPA (decisões 15-16) =====
   Preferências de notificação são DO APARELHO (synapse:preferencias-
   notificacao, fora das coleções): som/vibração/persistente são deste
   celular; sincronizar isso cobraria coleção nova + SQL sem ganho.
   Campo ausente = padrão antigo; leitura tolerante, sem migração
   destrutiva e sem SQL novo (coleções jsonb já aceitam campo novo). */
const PREF_NOTIF_PADRAO = { persistenteTarefas: false, persistenteHabitos: false,
  persistenteFinancas: false, financasAtivo: true, financasDiasAntes: 1,
  financasHora: "09:00", adiarMin: 10 };
function preferenciasNotificacao() {
  let bruto = {};
  try { bruto = JSON.parse(localStorage.getItem(
    "synapse:preferencias-notificacao") || "{}") || {}; } catch {}
  const hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(bruto.financasHora || "")
    ? bruto.financasHora : PREF_NOTIF_PADRAO.financasHora;
  const dias = Number(bruto.financasDiasAntes);
  const adiar = Number(bruto.adiarMin);
  return {
    persistenteTarefas: !!bruto.persistenteTarefas,
    persistenteHabitos: !!bruto.persistenteHabitos,
    persistenteFinancas: !!bruto.persistenteFinancas,
    financasAtivo: bruto.financasAtivo !== false,
    financasDiasAntes: Number.isFinite(dias)
      ? Math.min(7, Math.max(0, Math.round(dias))) : 1,
    financasHora: hora,
    adiarMin: [5, 10, 30, 60].includes(adiar) ? adiar : 10
  };
}
function salvarPreferenciasNotificacao(parcial) {
  const nova = { ...preferenciasNotificacao(), ...parcial };
  try { localStorage.setItem("synapse:preferencias-notificacao",
    JSON.stringify(nova)); } catch {
    registrarErro("preferencias", "não consegui guardar neste aparelho");
    avisarFalha("Não consegui guardar a preferência.");
    return preferenciasNotificacao();
  }
  try { agendarAlarmesNativos(); } catch {}
  return nova;
}
/* ensaio de restauração: valida a cópia INTEIRA sem aplicar nada.
   É a prova de que o backup presta antes do dia em que ele importa:
   checksum, forma de cada coleção e contagem do que voltaria. */
function ensaioRestauracaoSnapshot() {
  const snap = _snapshotMaisRecente();
  if (!snap || !snap.dados || typeof snap.dados !== "object")
    return { ok: false, problemas: ["nenhuma cópia guardada"], colecoes: [] };
  const problemas = [];
  if (snap.checksum !== _checksumTexto(JSON.stringify(snap.dados)))
    problemas.push("checksum não confere");
  const colecoes = [];
  for (const [k, cru] of Object.entries(snap.dados)) {
    let valor;
    try { valor = JSON.parse(cru); } catch { valor = undefined; }
    if (!COLECOES_BACKUP.includes(k) || !colecaoValida(k, valor)) {
      problemas.push(k + " inválida");
      continue;
    }
    const itens = Array.isArray(valor) ? valor.length
      : k === "financas" ? (valor.transacoes || []).length
      : (valor.widgets || []).length;
    colecoes.push({ nome: k, itens });
  }
  if (!colecoes.length && !problemas.length)
    problemas.push("cópia vazia");
  return { ok: !problemas.length, quando: snap.quando,
    motivo: snap.motivo, versao: snap.versao, colecoes, problemas };
}
/* migração leve de formato local: passo idempotente, cópia antes da
   primeira gravação no formato novo, nenhuma coleção é reescrita
   (normalização tolerante lê o antigo como sempre leu). */
function migrarDadosLocaisSePreciso() {
  try {
    const versao = Number(localStorage.getItem("synapse:dados-versao") || 0);
    if (versao >= 1) return;
    const temDado = COLECOES_SYNAPSE.some(k =>
      localStorage.getItem("synapse:" + k) !== null);
    if (temDado && !localStorage.getItem("synapse:snapshot"))
      snapshotLocal("antes-migracao"); /* nunca por cima da cópia dele */
    localStorage.setItem("synapse:dados-versao", "1");
  } catch { registrarErro("migracao", "passo local falhou; dado intacto"); }
}
setTimeout(migrarDadosLocaisSePreciso, 3500);

/* seta (chevron) em SVG limpo e centrado — nunca glifo de fonte,
   que renderizava torto e desalinhado conforme a fonte do aparelho */
const CAMINHOS_SETA = {
  baixo: "M6 9.5 12 15.5 18 9.5",
  cima: "M6 14.5 12 8.5 18 14.5",
  esquerda: "M14.5 6 8.5 12 14.5 18",
  direita: "M9.5 6 15.5 12 9.5 18"
};
const iconeSeta = (dir = "baixo") =>
  `<svg class="icone-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${CAMINHOS_SETA[dir]}"/></svg>`;
/* acesso rápido do Synapse: três pontos verticais, o mesmo em
   Tarefas, Hábitos e Finanças */
/* fechar/check em SVG limpo, mesmo molde das setas: glifo de fonte
   (✕/✓) renderizava torto conforme a fonte do aparelho */
const iconeFechar = () =>
  `<svg class="icone-fechar" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg>`;
const iconeCheck = () =>
  `<svg class="icone-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m4.5 12.5 5 5 10-11"/></svg>`;
const iconeTresPontos = () =>
  `<svg class="icone-tres-pontos" viewBox="0 0 8 26" aria-hidden="true" focusable="false"><circle cx="4" cy="4" r="3.4"/><circle cx="4" cy="13" r="3.4"/><circle cx="4" cy="22" r="3.4"/></svg>`;

/* vibração tátil seletiva: só toque importante (concluir, salvar, menu, erro) */
const PADROES_VIBRACAO = { tecla: 6, leve: 8, menu: 10, medio: 16, sucesso: [12, 45, 20], erro: [28, 45, 28] };
let _ultimaVibracao = 0;
function vibrar(tipo = "leve") {
  try {
    if (!("vibrate" in navigator)) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches && (tipo === "leve" || tipo === "tecla")) return;
    const agora = performance.now();
    if (agora - _ultimaVibracao < 42) return; /* toque global + handler não vibram dobrado */
    _ultimaVibracao = agora;
    navigator.vibrate(PADROES_VIBRACAO[tipo] ?? tipo);
  } catch {}
}

/* notificação Linha: linha branca no topo como barra de tempo, texto discreto embaixo, sem caixa */
function toast(msg, sub = "", acao = null) {
  if (/^(Informe|Escreva|Selecione|Valor maior|Valor guardado inválido|Saldo insuficiente|Cadastre uma conta|Resgate o valor)/.test(msg)) vibrar("erro");
  else if (/(salva|salvo|concluída|criad|adicionado|removid|apagad|atingida|guardado|resgatado)/.test(msg)) vibrar("sucesso");
  const t = $("#toast");
  t.querySelector(".toast-titulo").textContent = msg;
  const elSub = t.querySelector(".toast-sub");
  elSub.textContent = sub; elSub.hidden = !sub;
  let btnAcao = t.querySelector(".toast-acao");
  if (acao && acao.fn) {
    if (!btnAcao) { btnAcao = document.createElement("button"); btnAcao.className = "toast-acao"; t.appendChild(btnAcao); }
    btnAcao.textContent = acao.rotulo || "Desfazer"; btnAcao.hidden = false;
    btnAcao.onclick = () => { btnAcao.hidden = true; t.hidden = true; document.body.classList.remove("toast-on"); acao.fn(); };
  } else if (btnAcao) btnAcao.hidden = true;
  t.hidden = false;
  t.classList.remove("on", "rodando");
  void t.offsetWidth; /* reinicia a barra de tempo */
  /* empurra o conteúdo pra baixo: a notificação nunca fica sobre o título */
  document.body.classList.add("toast-on");
  requestAnimationFrame(() => t.classList.add("on", "rodando"));
  clearTimeout(t._h); clearTimeout(t._h2);
  t._h = setTimeout(() => {
    /* fade final sem tirar "rodando": a animação segura scaleX(0),
       senão a base scaleX(1) volta e a barra reenche no finalzinho */
    t.classList.remove("on");
    document.body.classList.remove("toast-on");
    t._h2 = setTimeout(() => { t.hidden = true; t.classList.remove("rodando"); }, 470);
  }, acao && acao.fn ? 6000 : 2600);
}

/* ===== núcleo de motion v131: tempos únicos + fim real da transição =====
   Fechar sempre um pouco mais rápido que abrir, e quem espera o fecho
   espera o transitionend de verdade (com rede de segurança), nunca um
   timer menor que a animação cortando o fim do movimento. */
/* fundacao fluxo: um relogio so — abrir 320, fechar 240 (tokens no CSS) */
const TEMPO_ABRIR = 320, TEMPO_FECHO_FOLHA = 240, TEMPO_FECHO_SELETOR = 240, TEMPO_FECHO_MENU = 240;
const reduzMovimento = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;
function aoTerminarTransicao(el, propriedade, ms, fn) {
  if (reduzMovimento()) { requestAnimationFrame(fn); return; }
  let feito = false;
  const concluir = () => {
    if (feito) return; feito = true;
    el.removeEventListener("transitionend", ouvir);
    clearTimeout(rede); fn();
  };
  const ouvir = e => {
    if (e.target === el && e.propertyName === propriedade) concluir();
  };
  const rede = setTimeout(concluir, ms + 60);
  el.addEventListener("transitionend", ouvir);
}
/* will-change só enquanto anima: promove, anima, limpa sozinho */
function promover(el, propriedade, ms) {
  if (!el) return;
  el.style.willChange = propriedade;
  const geracao = (el._promocao = (el._promocao || 0) + 1);
  setTimeout(() => {
    if (el._promocao === geracao) el.style.willChange = "";
  }, ms);
}

/* ===== v133 ATLAS: acesso rápido único, fora do #app =====
   Antes cada tela criava o seu botão dentro do #app: ele andava
   junto com o transform da troca de página (compensação em
   keyframes), o respiro dependia de :has() e o listener religava
   a cada render. Agora é UM botão irmão da folha; cada tela só
   troca ação/rótulo/classe via definirFab(). Visual idêntico
   (60px, molde 20px, margem da tela, bottom 18px+safe — v127).
   pointerdown pré-promove folha/véu: a camada do dock já nasce
   pronta no toque, igual à alça do menu. */
const fabGlobal = document.createElement("button");
fabGlobal.type = "button";
fabGlobal.id = "fab-global";
fabGlobal.className = "fab-global";
fabGlobal.hidden = true;
fabGlobal.innerHTML = iconeTresPontos();
document.body.appendChild(fabGlobal);
let fabAcao = null, fabDefinidoNaTela = false;
function definirFab({ id, rotulo, classe, acao, popup = false }) {
  fabDefinidoNaTela = true;
  const mesmo = fabGlobal.dataset.fabId === id && !fabGlobal.hidden;
  fabAcao = acao;
  fabGlobal.dataset.fabId = id;
  fabGlobal.id = id; /* ids antigos preservados (testes/atalhos) */
  fabGlobal.className = classe + " acesso-rapido fab-global";
  fabGlobal.setAttribute("aria-label", rotulo);
  if (popup) {
    fabGlobal.setAttribute("aria-haspopup", "menu");
    fabGlobal.setAttribute("aria-expanded", "false");
  } else {
    fabGlobal.removeAttribute("aria-haspopup");
    fabGlobal.removeAttribute("aria-expanded");
  }
  document.body.classList.add("tem-fab");
  if (mesmo) return; /* re-render da mesma tela: sem reentrar */
  fabGlobal.hidden = false;
  if (!reduzMovimento())
    fabGlobal.animate(
      [{ opacity: 0, transform: "translate3d(0,10px,0) scale(.92)" },
       { opacity: 1, transform: "none" }],
      { duration: 240, easing: "cubic-bezier(.22,1,.36,1)" });
}
/* fundacao fluxo (decisao 13): nenhuma area fica sem acesso rapido.
   Tela que nao define o proprio botao ganha o padrao: buscar e criar
   sem voltar pra Home. Tela com botao proprio mantem o dela; a busca
   global mora tambem no menu de acesso rapido padrao. */
function esconderFabSeNaoDefinido() {
  if (fabDefinidoNaTela) return;
  definirFab({ id: "acesso-rapido-global", rotulo: "Acesso rápido",
    classe: "tk-fab", popup: true, acao: abrirAcessoRapido });
}
function abrirAcessoRapido() {
  abrirFolha(`
    <div class="dock-k">Acesso rápido</div>
    <div class="dock-linhas">
      <button type="button" class="dock-linha" data-rapido="buscar"><span>Buscar</span><strong>Tudo</strong></button>
      <button type="button" class="dock-linha" data-rapido="tarefa"><span>Nova tarefa</span><strong></strong></button>
      <button type="button" class="dock-linha" data-rapido="lancamento"><span>Novo lançamento</span><strong></strong></button>
      <button type="button" class="dock-linha" data-rapido="habito"><span>Novo hábito</span><strong></strong></button>
      <button type="button" class="dock-linha" data-rapido="captura"><span>Capturar</span><strong></strong></button>
    </div>`, () => {
    folhaConteudo.querySelectorAll("[data-rapido]").forEach(b =>
      b.addEventListener("click", () => {
        const acao = b.dataset.rapido;
        if (acao === "buscar") abrirBuscaGlobal();
        else if (acao === "tarefa") abrirTarefa("", {}, redesenharRota);
        else if (acao === "lancamento") abrirOpcoesNovaTransacao(redesenharRota);
        else if (acao === "habito") abrirHabito("", redesenharRota);
        else abrirCaptura("pensamento");
      }));
  }, null, { classe: "dock-area", titulo: "Acesso rápido" });
}
/* busca global unica: tarefa, habito, journal, objetivo, transacao,
   conta e categoria num lugar so, sem saber em que area a coisa mora.
   Tocar abre o item (tarefa/habito) ou leva pra area dele. */
function abrirBuscaGlobal() {
  abrirFolha(`
    <div class="dock-k">Buscar</div>
    <div class="busca-global-caixa">
      <input id="busca-global" class="busca" type="search" autocomplete="off" aria-label="Buscar em tudo">
    </div>
    <div id="busca-global-resultados" class="busca-global-resultados"></div>`, () => {
    const campo = $("#busca-global"), caixa = $("#busca-global-resultados");
    let timer = 0;
    const ir = rota => { fecharFolha(); location.hash = "#/" + rota; };
    const desenhar = () => {
      const q = normalizarBusca(campo.value.trim());
      if (!q) { caixa.innerHTML = ""; return; }
      const bate = (...partes) => normalizarBusca(partes.join(" ")).includes(q);
      const f = financas();
      const grupos = [
        ["Tarefas", tarefas().filter(t => bate(t.titulo, t.notas, nomeLista(t.lista)))
          .slice(0, 6).map(t => ({ rotulo: t.titulo, valor: nomeLista(t.lista),
            acao: () => abrirTarefa(t.id, {}, redesenharRota) }))],
        ["Hábitos", habitos().filter(h => bate(h.nome))
          .slice(0, 4).map(h => ({ rotulo: h.nome, valor: "",
            acao: () => abrirHabito(h.id, redesenharRota) }))],
        ["Journal", journal().filter(e => bate(e.texto))
          .slice(0, 4).map(e => ({ rotulo: e.texto, valor: e.quando || "",
            acao: () => ir("rotina/journal") }))],
        ["Objetivos", objetivos().filter(o => bate(o.nome))
          .slice(0, 4).map(o => ({ rotulo: o.nome, valor: "",
            acao: () => ir("financas/objetivos") }))],
        ["Transações", (f.transacoes || []).filter(t => bate(t.descricao, t.observacao))
          .slice(0, 6).map(t => ({ rotulo: t.descricao || "Transação",
            valor: "R$ " + brl(t.valor), acao: () => ir("financas/transacoes") }))],
        ["Contas", (f.contas || []).filter(c => bate(c.nome))
          .slice(0, 4).map(c => ({ rotulo: c.nome, valor: "",
            acao: () => ir("financas/contas") }))],
        ["Categorias", (f.categorias || []).filter(c => bate(c.nome))
          .slice(0, 4).map(c => ({ rotulo: c.nome, valor: "",
            acao: () => ir("financas/categorias") }))]
      ].filter(([, itens]) => itens.length);
      if (!grupos.length) {
        caixa.innerHTML = `<p class="sub-nota">Nenhum resultado</p>`;
        return;
      }
      caixa.innerHTML = grupos.map(([nome, itens], gi) =>
        `<div class="sub-rotulo">${esc(nome)}</div><div class="dock-linhas">` +
        itens.map((it, ii) =>
          `<button type="button" class="dock-linha" data-busca="${gi}:${ii}">` +
          `<span>${esc(it.rotulo)}</span><strong>${esc(it.valor)}</strong></button>`).join("") +
        `</div>`).join("");
      caixa.querySelectorAll("[data-busca]").forEach(b =>
        b.addEventListener("click", () => {
          const [gi, ii] = b.dataset.busca.split(":").map(Number);
          grupos[gi][1][ii].acao();
        }));
    };
    campo.addEventListener("input", () => {
      clearTimeout(timer); timer = setTimeout(desenhar, 120);
    });
  }, null, { classe: "dock-area", titulo: "Buscar" });
}
fabGlobal.addEventListener("click", e => { if (fabAcao) fabAcao(e); });
fabGlobal.addEventListener("pointerdown", () => {
  promover(folha, "transform", 700);
  promover(folhaScrim, "opacity", 700);
}, { passive: true });

/* folha (pop-up) que sobe suave, tela limpa atrás */
const folha = $("#folha"), folhaScrim = $("#folha-scrim"), folhaConteudo = $("#folha-conteudo");
let folhaAberta = false, folhaAoFechar = null, folhaGeracao = 0, syncRenderPendente = false, folhaAoMaximizar = null;
let folhaOrigemFoco = null, superficiesGeracao = 0;
/* fundo inerte enquanto a camada está aberta: toque/teclado não
   vazam pra página atrás do véu; sai no começo do fecho */
function fundoInerte(ligar) {
  for (const el of [app, document.getElementById("handle"), fabGlobal])
    if (el) { if (ligar) el.setAttribute("inert", ""); else el.removeAttribute("inert"); }
}

/* ===== horário digital: teclado próprio + chips rápidos — 29/12 =====
   Sem relógio analógico, sem caixa do Android e sem teclado do sistema:
   quatro toques no teclado do próprio Synapse e o horário está pronto.
   O teclado só existe dentro do painel que ele abre tocando em Hora/Fim
   (ou na folha do hábito) — nada abre nem foca sozinho. */
function horarioHTML(valor, limparRotulo = "", limparCampo = "") {
  const atual = /^\d{2}:\d{2}$/.test(valor || "") ? valor : "";
  const digitos = atual ? atual.replace(":", "").split("") : ["–", "–", "–", "–"];
  const chips = [
    ["agora", "Agora"], ["mais15", "+15 min"], ["mais60", "+1 h"],
    ["06:00", "06:00"], ["12:00", "12:00"], ["18:00", "18:00"], ["21:00", "21:00"]
  ];
  if (limparRotulo) chips.push(["limpar", limparRotulo]);
  const digito = i =>
    `<button type="button" class="horario-digito${atual ? "" : " vazio"}" data-horario-pos="${i}" style="--i:${i}" aria-label="${i < 2 ? "Hora" : "Minuto"}"><span>${digitos[i]}</span></button>`;
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "apagar", "0", "ok"];
  return `
  <div class="horario${atual ? "" : " vazio"}" data-horario data-valor="${atual}" data-pos="0">
    <div class="horario-display" role="group" aria-label="Horário ${atual || "não definido"}">
      ${digito(0)}${digito(1)}<span class="horario-dois" aria-hidden="true">:</span>${digito(2)}${digito(3)}
      <span class="horario-cursor" aria-hidden="true"></span>
    </div>
    <div class="horario-chips" role="group" aria-label="Horários rápidos">
      ${chips.map(([v, r], i) =>
        `<button type="button" class="horario-chip" data-horario-chip="${v}"${v === "limpar" ? ` data-hora-limpar="${limparCampo}"` : ""} style="--i:${i}">${r}</button>`).join("")}
    </div>
    <div class="horario-teclado" role="group" aria-label="Teclado de horário">
      ${teclas.map((t, i) => t === "apagar"
        ? `<button type="button" class="horario-tecla apagar" data-horario-tecla="apagar" style="--i:${i}" aria-label="Apagar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/><path d="m12 9.5 5 5M17 9.5l-5 5"/></svg></button>`
        : t === "ok"
          ? `<button type="button" class="horario-tecla ok" data-horario-tecla="ok" style="--i:${i}" aria-label="Confirmar horário">OK</button>`
          : `<button type="button" class="horario-tecla" data-horario-tecla="${t}" style="--i:${i}">${t}</button>`).join("")}
    </div>
  </div>`;
}
function ligarHorario(raiz, aoMudar, aoConfirmar = null, aoLimpar = null) {
  const el = raiz.querySelector("[data-horario]");
  if (!el) return;
  const botoesDigito = [...el.querySelectorAll("[data-horario-pos]")];
  const spans = botoesDigito.map(b => b.querySelector("span"));
  const chips = [...el.querySelectorAll("[data-horario-chip]")];
  const teclas = [...el.querySelectorAll("[data-horario-tecla]")];
  /* centro de cada dígito medido do botão real (zoom/fonte do
     sistema não quebram), 1 leitura por desenho sem layout sujo */
  const cursorX = i => {
    const b = botoesDigito[Math.min(i, 3)];
    const display = el.querySelector(".horario-display");
    if (!b || !display) return 4;
    /* cursor mora em left:calc(50% - 97px) + translate(--cursor-x):
       mede o centro do dígito contra o display, desconta a base */
    const rb = b.getBoundingClientRect(), rd = display.getBoundingClientRect();
    return Math.round(rb.left - rd.left + rb.width / 2 - (rd.width / 2 - 97) - 17);
  };
  let digitos = el.dataset.valor ? el.dataset.valor.replace(":", "").split("") : [null, null, null, null];
  let valorAtual = el.dataset.valor || "";
  let pos = 0;
  let segmentoLimpo = false;
  let segmentoExplicito = false; /* tocar num dígito edita só aquele segmento;
     digitar direto começa um horário novo inteiro, sem fechar no meio */
  const completo = () => digitos.every(d => d !== null);
  const textoValor = () => digitos.slice(0, 2).join("") + ":" + digitos.slice(2).join("");
  const agoraTexto = () => {
    const d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  };
  function desenhar(animar = []) {
    digitos.forEach((d, i) => {
      spans[i].textContent = d === null ? "–" : d;
      botoesDigito[i].classList.toggle("vazio", d === null);
      botoesDigito[i].classList.toggle("ativo", pos === i);
      if (animar.includes(i) && !reduzMovimento() && spans[i].animate)
        spans[i].animate(
          [{ opacity: .35, transform: "translate3d(0,5px,0)" },
           { opacity: 1, transform: "none" }],
          { duration: 220, easing: "cubic-bezier(.22,1,.36,1)" });
    });
    el.dataset.pos = String(pos);
    el.style.setProperty("--cursor-x", cursorX(pos) + "px");
    el.classList.toggle("completo", completo());
    el.querySelector(".horario-display").setAttribute("aria-label",
      "Horário " + (completo() ? textoValor() : "incompleto"));
    const agora = agoraTexto();
    chips.forEach(c => {
      const v = c.dataset.horarioChip;
      c.classList.toggle("on",
        v === "limpar" ? !valorAtual && !completo()
        : v === "agora" ? completo() && textoValor() === agora
        : /^\d{2}:\d{2}$/.test(v) && completo() && textoValor() === v);
    });
    teclas.forEach(t => {
      const v = t.dataset.horarioTecla;
      t.disabled = v === "ok" ? !completo()
        : /^\d$/.test(v) && pos === 1 && digitos[0] === "2" && Number(v) > 3;
    });
  }
  function aplicar(novo, animar = [0, 1, 2, 3]) {
    digitos = novo.replace(":", "").split("");
    valorAtual = novo;
    pos = 4;
    segmentoLimpo = false;
    segmentoExplicito = false;
    el.dataset.valor = novo;
    el.classList.remove("vazio");
    desenhar(animar);
    aoMudar(novo);
    vibrar("leve");
  }
  function selecionar(novaPos, limparTudo = false) {
    pos = novaPos;
    if (limparTudo) digitos = [null, null, null, null];
    else if (pos < 2) { digitos[0] = null; digitos[1] = null; }
    else { digitos[2] = null; digitos[3] = null; }
    segmentoLimpo = true;
    desenhar();
  }
  function digitar(d) {
    if (pos >= 4) { selecionar(0, true); segmentoExplicito = false; }
    if (!segmentoLimpo) {
      if (segmentoExplicito) selecionar(pos);
      else selecionar(0, true);
    }
    if (pos === 0 && Number(d) > 2) {          /* 8 vira 08 e já pula pro minuto */
      digitos[0] = "0"; digitos[1] = d; pos = 2;
      segmentoLimpo = digitos[2] === null && digitos[3] === null;
      desenhar([0, 1]); vibrar("leve"); return;
    }
    if (pos === 1 && digitos[0] === "2" && Number(d) > 3) return;
    if (pos === 2 && Number(d) > 5) {          /* 8 no minuto vira 08 e fecha */
      digitos[2] = "0"; digitos[3] = d;
      aplicar(textoValor(), [2, 3]); return;
    }
    digitos[pos] = d;
    const animar = [pos];
    pos++;
    if (pos === 2) segmentoLimpo = digitos[2] === null && digitos[3] === null;
    if (completo()) aplicar(textoValor(), animar);
    else { desenhar(animar); vibrar("leve"); }
  }
  function apagar() {
    if (pos >= 4) { pos = 3; digitos[3] = null; }
    else if (digitos[pos] !== null) digitos[pos] = null;
    else if (pos > 0) { pos--; digitos[pos] = null; }
    else return;
    segmentoLimpo = true;
    desenhar([Math.min(pos, 3)]); /* apagar também anima o dígito */
    vibrar("leve");
  }
  function chip(v) {
    if (v === "limpar") {
      digitos = [null, null, null, null];
      valorAtual = ""; pos = 0; segmentoLimpo = true; segmentoExplicito = false;
      el.dataset.valor = "";
      el.classList.add("vazio");
      desenhar();
      if (aoLimpar) aoLimpar();
      vibrar("leve");
      return;
    }
    if (v === "agora") { aplicar(agoraTexto()); return; }
    if (v === "mais15" || v === "mais60") {
      const base = completo() ? textoValor() : agoraTexto();
      const [h, m] = base.split(":").map(Number);
      const total = (h * 60 + m + (v === "mais15" ? 15 : 60)) % 1440;
      aplicar(String(Math.floor(total / 60)).padStart(2, "0") + ":" +
              String(total % 60).padStart(2, "0"));
      return;
    }
    aplicar(v);
  }
  el.addEventListener("click", e => {
    const dig = e.target.closest("[data-horario-pos]");
    if (dig) { segmentoExplicito = true; selecionar(Number(dig.dataset.horarioPos)); vibrar("leve"); return; }
    const c = e.target.closest("[data-horario-chip]");
    if (c) { e.stopPropagation(); chip(c.dataset.horarioChip); return; }
    const t = e.target.closest("[data-horario-tecla]");
    if (!t || t.disabled) return;
    const v = t.dataset.horarioTecla;
    if (v === "apagar") apagar();
    else if (v === "ok") {
      if (!completo()) return;
      if (!reduzMovimento() && el.animate)
        el.animate([{ transform: "scale(.985)" }, { transform: "none" }],
          { duration: 260, easing: "cubic-bezier(.22,1,.36,1)" });
      vibrar("leve");
      if (aoConfirmar) aoConfirmar(textoValor());
    } else digitar(v);
  });
  el.addEventListener("keydown", e => {
    if (/^\d$/.test(e.key)) { e.preventDefault(); digitar(e.key); }
    else if (e.key === "Backspace") { e.preventDefault(); apagar(); }
    else if (e.key === "Enter" && completo()) {
      e.preventDefault();
      if (aoConfirmar) aoConfirmar(textoValor());
    }
  });
  desenhar();
}

function dockCabecalho(_cor, rotulo) {
  /* v102: sem pontinhos coloridos nos docks das áreas; o ponto de cor
     fica só em Finanças (despesa vermelha, receita verde,
     transferência amarela). */
  return `<div class="dock-k"><span>${rotulo}</span></div>`;
}
/* v124: sem maximizar. Tudo se faz no próprio pop-up: chip, aba
   interna ou subpop-up. Arrastar pra cima não mostra mais nada. */
function abrirFolha(html, aoMontar, aoFechar = null, opcoes = null) {
  voltarArvoreTarefa = null; /* quem tem pilha registra a sua ao montar */
  voltarInternoFolha = null; /* painel interno (chip) registra o seu */
  if (seletorAbertoId) fecharSeletor();
  superficiesGeracao++; /* cancela aquecimento em voo */
  if (!folhaAberta) {
    const ativo = document.activeElement;
    folhaOrigemFoco = ativo && ativo !== document.body ? ativo : null;
  }
  folha.classList.remove("aquecendo", "aquecendo-fim");
  folhaScrim.classList.remove("aquecendo", "aquecendo-fim");
  const geracao = ++folhaGeracao; /* invalida o fechamento anterior ainda em animação */
  folhaAoFechar = aoFechar;
  folha.classList.remove("maximizada");
  folha.className = opcoes && opcoes.classe ? opcoes.classe : "";
  folha.classList.remove("tem-maximizar");
  vibrar("leve");
  /* camada promovida ANTES de montar o miolo: criação de camada
     não compete com a pintura do dock no quadro do toque */
  promover(folha, "transform", TEMPO_ABRIR + 80); promover(folhaScrim, "opacity", TEMPO_ABRIR + 80);
  folhaConteudo.innerHTML = html;
  /* leitor de tela: a folha se anuncia pelo título dela */
  const tituloFolha = (opcoes && opcoes.titulo) ||
    (folhaConteudo.querySelector("h1,h2,.dock-titulo,.folha-titulo") || {}).textContent ||
    "Janela";
  folha.setAttribute("aria-label", String(tituloFolha).replace(/\s+/g, " ").trim().slice(0, 80));
  folha.scrollTop = 0;
  folha.hidden = false; folhaScrim.hidden = false;
  folha.setAttribute("aria-hidden", "false");
  fundoInerte(true);
  /* cascata alinhada com o .on: antes ela começava no innerHTML e
     corria atrás da folha ainda fechada, chegando gasta */
  folhaConteudo.classList.remove("conteudo-entra");
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (geracao === folhaGeracao && folhaAberta) {
      folha.classList.add("on"); folhaScrim.classList.add("on");
      folhaConteudo.classList.add("conteudo-entra");
      /* foco no painel (nunca em campo: teclado só no toque dele) */
      if (!folha.contains(document.activeElement)) {
        folha.tabIndex = -1;
        folha.focus({ preventScroll: true });
      }
    }
  }));
  folhaAberta = true;
  if (window.__synapseDiag) window.__synapseDiag.marcar("abrir-folha");
  folhaConteudo.querySelectorAll("[data-fechar-folha]").forEach(b =>
    b.addEventListener("click", fecharFolha));
  /* trabalho de montagem fora do quadro que pinta a folha fechada:
     o HTML já está na tela subindo, ligar eventos 1 quadro depois
     não se percebe e o primeiro frame não trava. Folha que nasce
     vazia (detalhe desenha no aoMontar) monta na hora. */
  if (aoMontar) {
    if (opcoes && opcoes.montarAntes) aoMontar(folhaConteudo);
    else if (String(html || "").trim())
      requestAnimationFrame(() => {
        if (geracao === folhaGeracao && folhaAberta) aoMontar(folhaConteudo);
      });
    else aoMontar(folhaConteudo);
  }
  /* sem foco automático: teclado só quando ele tocar num campo */
}
let folhaAposFechar = [];
/* sequencia o redesenho DEPOIS do fecho, sem timer chutado:
   quem salva chama aposFecharFolha(redesenhar) em vez de
   setTimeout(redesenhar, 200) concorrendo com a saída da folha */
function aposFecharFolha(fn) {
  if (folhaAberta || !folha.hidden) folhaAposFechar.push(fn);
  else requestAnimationFrame(fn);
}
function fecharFolha(depois) {
  if (typeof depois === "function") folhaAposFechar.push(depois);
  if (seletorAbertoId) fecharSeletor();
  if (!folhaAberta) {
    if (folha.hidden && folhaAposFechar.length) {
      const fila = folhaAposFechar; folhaAposFechar = [];
      requestAnimationFrame(() => fila.forEach(f => f()));
    }
    return;
  }
  congelarKb(TEMPO_FECHO_FOLHA + 60);
  folhaAberta = false;
  fundoInerte(false);
  /* v107: NÃO tirar as classes do dock/maximizada antes de fechar.
     Elas seguram a geometria (flutuante, respiro, raio) e escondem o
     formulário completo no compacto; tirar aqui fazia a folha virar
     formulário inteiro de tela cheia no meio da saída — a piscada que
     sobe e volta. As classes só saem no timeout, já fora da tela. */
  const geracao = folhaGeracao;
  const aoFechar = folhaAoFechar; folhaAoFechar = null;
  /* teclado fecha suave junto com a folha, sem corte */
  const ativo = document.activeElement;
  if (ativo && folha.contains(ativo) && ativo.blur) ativo.blur();
  promover(folha, "transform", TEMPO_FECHO_FOLHA + 80);
  promover(folhaScrim, "opacity", TEMPO_FECHO_FOLHA + 80);
  folha.classList.remove("on"); folhaScrim.classList.remove("on");
  folha.setAttribute("aria-hidden", "true");
  aoTerminarTransicao(folha, "transform", TEMPO_FECHO_FOLHA, () => {
    /* se outra folha abriu nesse meio-tempo (ex.: detalhe ao salvar),
       este fechamento velho não pode apagar o conteúdo novo */
    if (geracao !== folhaGeracao || folhaAberta) return;
    folha.hidden = true; folhaScrim.hidden = true; folhaConteudo.innerHTML = "";
    folhaConteudo.classList.remove("conteudo-entra");
    folha.className = ""; folha.style.transform = ""; folhaScrim.style.opacity = "";
    /* foco volta pra quem abriu, se ainda existir na tela */
    if (folhaOrigemFoco && folhaOrigemFoco.isConnected &&
        !folha.contains(document.activeElement))
      folhaOrigemFoco.focus({ preventScroll: true });
    folhaOrigemFoco = null;
    if (aoFechar) aoFechar();
    if (folhaAposFechar.length) {
      const fila = folhaAposFechar; folhaAposFechar = [];
      fila.forEach(f => f());
    }
    if (syncRenderPendente && !folhaAberta) { syncRenderPendente = false; redesenharRota(); }
  });
}
folhaScrim.addEventListener("click", fecharFolha);
/* ===== v136: voltar (gesto/botão Android, Escape) por camadas =====
   O APK chama __synapseVoltar() e só minimiza se retornar false.
   Ordem, da camada de cima pra baixo: teclado do sistema >
   subpop-up/seletor (desempilha pro anterior, se houver) > teclado
   de valor próprio > painel interno do pop-up (chip data/hora) >
   nível da árvore de subtarefas > pop-up (folha) > opções do
   acesso rápido de Finanças > menu > edição da Home > tela
   anterior. Só retorna false (sai do app) na Home sem camada.
   Antes não havia pilha de telas: qualquer página interna sem
   pop-up retornava false e o gesto saía do app. */
let voltarArvoreTarefa = null; /* pilha da árvore: voltar desempilha, não fecha */
let voltarInternoFolha = null; /* painel interno aberto registra como fecha */
let voltarDirecaoPendente = false; /* render desliza pra esquerda ao voltar */
/* pilha de telas desta sessão: hashchange empilha, voltar desempilha.
   Chegar na Home zera a pilha (Home é o fundo: voltar nela sai). */
const ROTAS_VOLTAR = new Set(["home", "rotina/tarefas", "rotina/calendario",
  "rotina/habitos", "rotina/journal", "financas/resumo", "financas/contas",
  "financas/transacoes", "financas/orcamentos", "financas/objetivos",
  "financas/analisar", "financas/relatorios", "financas/graficos",
  "financas/categorias", "configuracoes", "configuracoes/notificacoes",
  "configuracoes/copia", "configuracoes/atualizacoes"]);
const rotaNormalizadaVoltar = () => {
  const rota = rotaAtual();
  return ROTAS_VOLTAR.has(rota) ? rota : "home"; /* captura/desconhecida = Home */
};
const rotaPaiVoltar = rota =>
  rota === "home" ? null
  : rota.startsWith("configuracoes/") ? "configuracoes"
  : rota === "configuracoes" ? "home"
  : rota === "financas/resumo" ? "home"
  : rota.startsWith("financas/") ? "financas/resumo"
  : rota === "rotina/tarefas" ? "home"
  : rota.startsWith("rotina/") ? "rotina/tarefas"
  : "home";
let pilhaRotas = [rotaNormalizadaVoltar()];
let hashIgnorarVoltar = null; /* hash que o próprio voltar gerou */
addEventListener("hashchange", () => {
  const rota = rotaNormalizadaVoltar();
  if (rota === hashIgnorarVoltar) { hashIgnorarVoltar = null; return; }
  if (rota === pilhaRotas[pilhaRotas.length - 1]) return;
  if (rota === "home") { pilhaRotas = ["home"]; return; }
  pilhaRotas.push(rota);
  if (pilhaRotas.length > 60) pilhaRotas.splice(1, pilhaRotas.length - 60);
});
function voltarRota() {
  const atual = rotaNormalizadaVoltar();
  if (atual === "home") return false; /* fundo: quem chama sai do app */
  let destino;
  if (pilhaRotas.length > 1 && pilhaRotas[pilhaRotas.length - 1] === atual) {
    pilhaRotas.pop();
    destino = pilhaRotas[pilhaRotas.length - 1];
  } else {
    /* entrada direta na página interna (notificação, link, reload):
       sobe pro pai da área, com a cadeia montada até a Home */
    destino = rotaPaiVoltar(atual) || "home";
    const cadeia = [destino];
    let pai = rotaPaiVoltar(destino);
    while (pai) { cadeia.unshift(pai); pai = rotaPaiVoltar(pai); }
    pilhaRotas = cadeia;
  }
  voltarDirecaoPendente = true;
  hashIgnorarVoltar = destino;
  location.hash = "#/" + destino;
  return true;
}
window.__synapseVoltar = () => {
  /* teclado do sistema aberto: fecha só ele (o Android costuma
     consumir o voltar pro IME; isto cobre gesto preditivo/Escape) */
  const ativo = document.activeElement;
  if (document.body.classList.contains("teclado-aberto") && ativo &&
      (/^(INPUT|TEXTAREA|SELECT)$/.test(ativo.tagName) || ativo.isContentEditable)) {
    ativo.blur();
    return true;
  }
  /* subpop-up/seletor: se um abriu sobre outro, volta pro anterior */
  if (seletorAbertoId) {
    if (!voltarSubAnterior()) fecharSeletor();
    return true;
  }
  /* teclado de valor próprio aberto dentro do pop-up */
  if (document.querySelector(".fin-valor-teclado:not(.saindo)")) {
    fecharTecladosValor(true);
    return true;
  }
  if (folhaAberta && voltarInternoFolha && voltarInternoFolha()) return true;
  if (folhaAberta && voltarArvoreTarefa && voltarArvoreTarefa()) return true;
  if (folhaAberta) { fecharFolha(); return true; }
  const rapido = document.querySelector(".fin-rapido");
  if (rapido) {
    rapido.querySelector(".fin-rapido-fechar")?.click();
    return true;
  }
  if (drawer.classList.contains("on")) { fecharMenu(); return true; }
  if (typeof finModoLote !== "undefined" && finModoLote &&
      rotaNormalizadaVoltar() === "financas/transacoes") {
    finModoLote = false; finLoteSel.clear(); telaFinTransacoes();
    return true;
  }
  /* Home em edição é camada: escolher widget > editar > Home */
  if (rotaNormalizadaVoltar() === "home" && homeEscolhendo) {
    homeEscolhendo = false; homeBuscaWidget = ""; telaHome();
    return true;
  }
  if (rotaNormalizadaVoltar() === "home" && homeEditando) {
    homeEditando = false; telaHome();
    return true;
  }
  return voltarRota();
};
addEventListener("keydown", e => {
  if (e.key === "Escape") window.__synapseVoltar();
});
/* Tab com a folha aberta circula DENTRO dela (aria-modal de verdade);
   sem foco automático na abertura: só quem usa teclado cai aqui */
addEventListener("keydown", e => {
  if (e.key !== "Tab" || !folhaAberta || folha.hidden) return;
  const focaveis = [...folhaConteudo.querySelectorAll(
    "button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex='-1'])")]
    .filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!focaveis.length) { e.preventDefault(); return; }
  const atual = focaveis.indexOf(document.activeElement);
  if (atual === -1) { e.preventDefault(); focaveis[0].focus(); return; }
  if (e.shiftKey && atual === 0) { e.preventDefault(); focaveis[focaveis.length - 1].focus(); }
  else if (!e.shiftKey && atual === focaveis.length - 1) { e.preventDefault(); focaveis[0].focus(); }
});
/* Arrasto do pop-up sem brigar com rolagem nem teclado:
   - conteúdo rolado pra baixo = rolagem nativa, folha não se mexe;
   - no topo, arrastar pra baixo trava o gesto (preventDefault) e só a
     folha acompanha o dedo; pra cima só trava se houver maximizar,
     senão também é rolagem nativa;
   - enquanto arrasta/assenta/fecha, a altura do teclado (--kb) fica
     congelada: visualViewport mudando no meio do gesto era o trincado
     (bottom/max-height pulando junto com o transform). */
let kbCongelado = false, kbPendente = null, kbTimer = 0;
function congelarKb(ms = 0) {
  kbCongelado = true;
  clearTimeout(kbTimer);
  if (ms) kbTimer = setTimeout(descongelarKb, ms);
}
function descongelarKb() {
  clearTimeout(kbTimer);
  kbCongelado = false;
  if (kbPendente !== null && window.__synapseAplicarKb) {
    const kb = kbPendente; kbPendente = null;
    window.__synapseAplicarKb(kb);
  }
}
function gestoFolha(el, veu, opcoes) {
  let y0 = null, x0 = 0, dy = 0, raf = 0, travado = false, rolando = false;
  let ultimoY = 0, ultimoT = 0, vel = 0, scroll0 = 0;
  function pintar() {
    raf = 0;
    el.style.transform = `translate3d(0,${dy}px,0)`;
    /* véu clareia proporcional à altura da folha, não /320 fixo */
    if (veu) veu.style.opacity =
      String(Math.max(0, 1 - dy / Math.max(160, el.offsetHeight * .9)));
  }
  function limpar(assentarMs) {
    cancelAnimationFrame(raf); raf = 0;
    el.classList.remove("arrastando");
    el.style.transform = "";
    if (veu) veu.style.opacity = "";
    /* teclado só volta a mandar depois que a folha assentou/fechou */
    if (assentarMs) congelarKb(assentarMs); else descongelarKb();
    y0 = null; dy = 0; vel = 0; travado = false; rolando = false;
  }
  el.addEventListener("touchstart", e => {
    if (e.touches.length !== 1 || y0 !== null) { rolando = true; return; }
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX;
    dy = 0; vel = 0; travado = false; rolando = false;
    ultimoY = y0; ultimoT = performance.now();
    scroll0 = opcoes.scrollTop();
  }, { passive: true });
  el.addEventListener("touchmove", e => {
    if (y0 === null || rolando || e.touches.length !== 1) return;
    const y = e.touches[0].clientY, x = e.touches[0].clientX;
    const bruto = y - y0, dx = x - x0, agora = performance.now();
    if (!travado) {
      if (Math.abs(bruto) < 8 && Math.abs(dx) < 8) return;
      const querFechar = bruto > 0 && scroll0 <= 0; /* v124: pra cima é rolagem */
      if (Math.abs(dx) > Math.abs(bruto) || !querFechar) {
        rolando = true; return; /* rolagem nativa, sem transform junto */
      }
      travado = true;
      el.classList.add("arrastando"); /* uma vez só, no travar do gesto */
      congelarKb();
      /* cancela rolagem suave pendente do foco: ela brigava com o dedo */
      if (window.__synapseCancelarFoco) window.__synapseCancelarFoco();
    }
    if (e.cancelable) e.preventDefault();
    if (agora > ultimoT) {
      const v = (y - ultimoY) / (agora - ultimoT);
      vel = vel * .65 + v * .35;
    }
    ultimoY = y; ultimoT = agora;
    /* âncora no travar: os 8px de intenção não viram salto */
    dy = Math.max(0, bruto - 8); /* sem maximizar: pra cima não levanta */
    if (!raf) raf = requestAnimationFrame(pintar);
  }, { passive: false });
  function terminar(cancelado) {
    if (y0 === null) return;
    if (!travado) { y0 = null; dy = 0; vel = 0; rolando = false; return; }
    const d = dy, v = vel;
    if (!cancelado && (d > 84 || d > 30 && v > 0.55)) {
      /* fecha mantendo o transform inline: sai de onde o dedo soltou,
         sem voltar pro zero antes de descer. O fecho limpa o inline. */
      cancelAnimationFrame(raf); raf = 0;
      el.classList.remove("arrastando");
      el.style.transform = `translate3d(0,${d}px,0)`;
      requestAnimationFrame(() =>
        el.style.transform = "translate3d(0,110%,0)");
      congelarKb(460);
      y0 = null; dy = 0; vel = 0; travado = false; rolando = false;
      opcoes.aoFechar();
    } else limpar(460);
  }
  el.addEventListener("touchend", () => terminar(false), { passive: true });
  el.addEventListener("touchcancel", () => terminar(true), { passive: true });
}
gestoFolha(folha, folhaScrim, {
  /* v141: topo rolável do dock conta como rolagem da folha */
  scrollTop: () => Math.max(folha.scrollTop,
    folha.querySelector(".ft-dock-topo,.o-dock-topo")?.scrollTop || 0),
  aoFechar: fecharFolha
});


/* teclado: nenhuma tela abre focando campo — foco só tocando no campo.
   A interface sobe com o teclado (visualViewport) sem cobrir campo nem botão. */
(function adaptarTeclado() {
  const vv = window.visualViewport;
  let focoTimer = 0, focoRaf = 0, kbAtual = -1, ajusteRaf = 0;
  let alturaCheia = innerHeight, larguraCheia = innerWidth;
  function aplicar(kb) {
    if (kb === kbAtual) return; /* sem escrita de estilo à toa */
    kbAtual = kb;
    document.documentElement.style.setProperty("--kb", kb + "px");
    const focado = document.activeElement &&
      document.activeElement.matches("input,textarea");
    const encolheu = focado && alturaCheia - innerHeight > 80;
    document.body.classList.toggle("teclado-aberto", kb > 80 || encolheu);
  }
  window.__synapseAplicarKb = aplicar;
  window.__synapseCancelarFoco = () => {
    clearTimeout(focoTimer); cancelAnimationFrame(focoRaf); focoRaf = 0;
  };
  function ajustar() {
    /* visualViewport dispara resize+scroll várias vezes por quadro:
       --kb muda no máximo 1x por quadro, no rAF */
    if (ajusteRaf) return;
    ajusteRaf = requestAnimationFrame(() => {
      ajusteRaf = 0;
      if (innerWidth !== larguraCheia) { larguraCheia = innerWidth; alturaCheia = innerHeight; }
      else if (!document.activeElement?.matches("input,textarea"))
        alturaCheia = Math.max(alturaCheia, innerHeight);
      let kb = vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
      if (kb <= 80) kb = 0; /* barra do navegador não é teclado: pop-up fica ancorado embaixo */
      if (kbCongelado) { kbPendente = kb; return; }
      aplicar(kb);
    });
  }
  if (vv) { vv.addEventListener("resize", ajustar); vv.addEventListener("scroll", ajustar); }
  addEventListener("resize", ajustar);
  ajustar();
  document.addEventListener("focusin", e => {
    if (!e.target.matches("input,textarea")) return;
    clearTimeout(focoTimer);
    /* sem scrollIntoView suave: com o teclado subindo ele recalculava a
       cada quadro e a folha trincava. Só rola, de uma vez, se o campo
       realmente ficou fora da área visível acima do teclado. */
    focoTimer = setTimeout(() => {
      if (document.activeElement !== e.target || kbCongelado) return;
      const r = e.target.getBoundingClientRect();
      const caixaFolha = e.target.closest("#folha");
      const reserva = caixaFolha && caixaFolha.querySelector(".salvar") ? 92 : 16;
      const limite = (vv ? vv.offsetTop + vv.height : innerHeight) - reserva;
      /* v141: no dock compacto quem rola é o topo, não a folha */
      const caixa = e.target.closest(".ft-dock-topo,.o-dock-topo") ||
        e.target.closest("#folha") || app;
      let delta = 0;
      if (r.bottom > limite) delta = r.bottom - limite;
      else if (r.top < 12) delta = r.top - 12;
      if (!delta || !caixa) return;
      /* ajuste único e suave: desliza o scrollTop em 220ms, sem o
         corte seco de antes e sem recalcular a cada quadro */
      const de = caixa.scrollTop, para = de + delta, t0 = performance.now();
      cancelAnimationFrame(focoRaf);
      const passo = agora => {
        const t = Math.min(1, (agora - t0) / 220);
        caixa.scrollTop = de + (para - de) * (1 - Math.pow(1 - t, 3));
        if (t < 1) focoRaf = requestAnimationFrame(passo);
      };
      focoRaf = requestAnimationFrame(passo);
    }, 300);
  });
  document.addEventListener("focusout", () => clearTimeout(focoTimer));
})();

/* seletor próprio preto/branco: nada de lista nativa marrom do Android.
   O valor fica num input hidden com o mesmo id, então salvar continua igual. */
const seletores = new Map();
function seletorHTML(id, titulo, opcoes, valor, extra = null) {
  const ops = opcoes.map(([v, r, meta]) => [String(v), String(r), meta || null]);
  seletores.set(id, { titulo, opcoes: ops, extra });
  const atual = ops.find(([v]) => v === String(valor ?? "")) || ops[0] || ["", ""];
  return `<div><label id="${id}-rotulo">${esc(titulo)}</label>` +
    `<button type="button" class="seletor" data-seletor="${esc(id)}" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="${id}-rotulo">` +
    `<span class="seletor-texto">${esc(atual[1])}</span><span class="seletor-seta" aria-hidden="true">${iconeSeta("baixo")}</span></button>` +
    `<input type="hidden" id="${esc(id)}" value="${esc(atual[0])}"></div>`;
}
let seletorAbertoId = null;
let finAoCriarCategoria = null; /* quem está com o formulário aberto registra */
const seletorOverlay = document.createElement("div");
seletorOverlay.id = "seletor-overlay";
seletorOverlay.hidden = true;
seletorOverlay.innerHTML = `<div class="seletor-scrim" data-seletor-fechar></div>
  <div class="seletor-painel" role="listbox" aria-modal="true">
    <div class="folha-alca" aria-hidden="true"></div>
    <div class="seletor-titulo"></div>
    <div class="seletor-opcoes"></div>
  </div>`;
document.body.appendChild(seletorOverlay);
let seletorAposFechar = [], seletorOrigemFoco = null;
/* v136: pilha do overlay (subpop-up/seletor sobre subpop-up): abrir
   um por cima guarda o de baixo inteiro (nós, onclick, rolagem);
   voltar/Cancelar restaura ele em vez de fechar tudo. */
let pilhaSub = [];
function empilharSubAtual() {
  if (!seletorAbertoId || seletorOverlay.hidden) return;
  const caixa = seletorOverlay.querySelector(".seletor-opcoes");
  pilhaSub.push({ id: seletorAbertoId,
    titulo: seletorOverlay.querySelector(".seletor-titulo").textContent,
    filhos: [...caixa.childNodes], onclick: caixa.onclick,
    scroll: caixa.scrollTop });
}
function voltarSubAnterior() {
  const anterior = pilhaSub.pop();
  if (!anterior) return false;
  const caixa = seletorOverlay.querySelector(".seletor-opcoes");
  seletorAbertoId = anterior.id;
  seletorOverlay.querySelector(".seletor-titulo").textContent = anterior.titulo;
  seletorOverlay.querySelector(".seletor-painel")
    .setAttribute("aria-label", anterior.titulo);
  caixa.replaceChildren(...anterior.filhos);
  caixa.onclick = anterior.onclick;
  caixa.scrollTop = anterior.scroll;
  animarTrocaSub(caixa);
  focarPainelSeletor();
  return true;
}
function focarPainelSeletor() {
  const painel = seletorOverlay.querySelector(".seletor-painel");
  painel.tabIndex = -1;
  painel.focus({ preventScroll: true });
}
function animarTrocaSub(caixa) {
  if (reduzMovimento() || !caixa.animate) return;
  caixa.animate(
    [{ opacity: 0, transform: "translate3d(14px,0,0)" },
     { opacity: 1, transform: "none" }],
    { duration: 240, easing: "cubic-bezier(.22,1,.36,1)" });
}
function fecharSeletor(depois) {
  if (typeof depois === "function") seletorAposFechar.push(depois);
  if (!seletorAbertoId) {
    if (seletorOverlay.hidden && seletorAposFechar.length) {
      const fila = seletorAposFechar; seletorAposFechar = [];
      requestAnimationFrame(() => fila.forEach(f => f()));
    }
    return;
  }
  congelarKb(TEMPO_FECHO_SELETOR + 60);
  seletorAbertoId = null;
  pilhaSub = []; /* fechar o overlay fecha a pilha inteira */
  promover(seletorPainel, "transform", TEMPO_FECHO_SELETOR + 80);
  promover(seletorVeu, "opacity", TEMPO_FECHO_SELETOR + 80);
  seletorOverlay.classList.remove("on");
  document.querySelectorAll("[data-seletor]").forEach(b => b.setAttribute("aria-expanded", "false"));
  aoTerminarTransicao(seletorPainel, "transform", TEMPO_FECHO_SELETOR, () => {
    if (seletorAbertoId) return;
    seletorOverlay.hidden = true;
    seletorPainel.style.transform = ""; seletorVeu.style.opacity = "";
    const caixaOp = seletorOverlay.querySelector(".seletor-opcoes");
    if (caixaOp) { caixaOp.innerHTML = ""; caixaOp.onclick = null; }
    if (seletorOrigemFoco && seletorOrigemFoco.isConnected)
      seletorOrigemFoco.focus({ preventScroll: true });
    seletorOrigemFoco = null;
    /* blur da folha só volta quando o véu do subpop-up já saiu:
       nunca dois backdrop-filter de tela cheia ao mesmo tempo */
    document.body.classList.remove("subpopup-aberto");
    if (seletorAposFechar.length) {
      const fila = seletorAposFechar; seletorAposFechar = [];
      fila.forEach(f => f());
    }
  });
}
function abrirSeletor(id) {
  const def = seletores.get(id);
  const campo = document.getElementById(id);
  if (!def || !campo) return;
  vibrar("leve");
  superficiesGeracao++;
  if (!seletorAbertoId) {
    const ativo = document.activeElement;
    seletorOrigemFoco = ativo && ativo !== document.body ? ativo : null;
  }
  if (seletorAbertoId && seletorAbertoId !== id) empilharSubAtual();
  seletorAbertoId = id;
  /* handler de subpop-up anterior nunca sobrevive num seletor */
  seletorOverlay.querySelector(".seletor-opcoes").onclick = null;
  seletorOverlay.querySelector(".seletor-titulo").textContent = def.titulo;
  seletorOverlay.querySelector(".seletor-painel").setAttribute("aria-label", def.titulo);
  const caixaOp = seletorOverlay.querySelector(".seletor-opcoes");
  if (def.extra && def.extra.hierarquiaCategoria) {
    /* categoria principal e subcategoria NUNCA misturadas numa lista
       plana: grupo por principal (ela mesma selecionável), subs
       indentadas embaixo dela, busca mantendo a hierarquia */
    caixaOp.innerHTML = `
      <div class="seletor-cat-busca"><input type="search" autocomplete="off" aria-label="Buscar categoria"
         aria-label="Buscar categoria"></div>
      <div class="seletor-cat-lista"></div>
      <button type="button" class="seletor-cat-criar" data-seletor-criar-cat="">
        + Nova categoria</button>`;
    const lista = caixaOp.querySelector(".seletor-cat-lista");
    const norm = t => String(t || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const desenhar = termo => {
      const busca = norm(termo).trim();
      const vazia = def.opcoes.find(([v, , m]) => !v && !m);
      const principais = def.opcoes.filter(([, , m]) => m && m.principal);
      const subsDe = paiId => def.opcoes.filter(([, , m]) => m && !m.principal && m.paiId === paiId);
      const linha = ([v, r, m], i) => `
        <button type="button" role="option" aria-selected="${v === campo.value}"
          class="seletor-opcao seletor-cat-opcao ${m && !m.principal ? "sub" : "principal"} ${v === campo.value ? "on" : ""}"
          data-seletor-valor="${esc(v)}" style="--i:${i}">
          ${m && m.simboloHTML ? m.simboloHTML : ""}
          <span class="seletor-cat-texto"><span>${esc(m ? m.nome : r)}</span>
          <small>${m && !m.principal ? esc(m.paiNome) : ""}</small></span>
          <span class="seletor-marca" aria-hidden="true"></span>
        </button>`;
      let i = 0, html = "";
      if (vazia && !busca) html += linha(vazia, i++);
      for (const pai of principais) {
        const subs = subsDe(pai[0]);
        const paiCasa = !busca || norm(pai[2].nome).includes(busca);
        const subsCasam = subs.filter(([, , m]) =>
          !busca || paiCasa || norm(m.nome).includes(busca) ||
          norm(m.paiNome + " " + m.nome).includes(busca));
        if (!paiCasa && !subsCasam.length) continue;
        html += `<div class="seletor-cat-grupo" role="group" aria-label="${esc(pai[2].nome)}">` +
          linha(pai, i++) + subsCasam.map(sub => linha(sub, i++)).join("") +
          (busca ? "" : `<button type="button" class="seletor-cat-criar sub"
            data-seletor-criar-cat="${esc(pai[0])}">+ Nova subcategoria de ${esc(pai[2].nome)}</button>`) +
          `</div>`;
      }
      lista.innerHTML = html ||
        `<p class="sub-nota">Nenhuma categoria</p>`;
    };
    desenhar("");
    caixaOp.querySelector(".seletor-cat-busca input")
      .addEventListener("input", e => desenhar(e.target.value));
  } else caixaOp.innerHTML = def.opcoes.map(([v, r], i) => `
    <button type="button" class="seletor-opcao ${v === campo.value ? "on" : ""}" role="option"
      aria-selected="${v === campo.value}" data-seletor-valor="${esc(v)}" style="--i:${i}">
      <span>${esc(r)}</span><span class="seletor-marca" aria-hidden="true"></span>
    </button>`).join("");
  seletorOverlay.classList.remove("aquecendo", "aquecendo-fim");
  seletorOverlay.hidden = false;
  if (folhaAberta) document.body.classList.add("subpopup-aberto");
  document.querySelectorAll("[data-seletor]").forEach(b =>
    b.setAttribute("aria-expanded", String(b.dataset.seletor === id)));
  promover(seletorPainel, "transform", TEMPO_ABRIR + 80);
  promover(seletorVeu, "opacity", TEMPO_ABRIR + 80);
  const marcada = seletorOverlay.querySelector(".seletor-opcao.on");
  const caixaOpcoes = seletorOverlay.querySelector(".seletor-opcoes");
  requestAnimationFrame(() => {
    /* centra a marcada ainda fora da tela, sem salto depois de subir */
    if (marcada) caixaOpcoes.scrollTop =
      Math.max(0, marcada.offsetTop - caixaOpcoes.clientHeight / 2);
    requestAnimationFrame(() => {
      if (seletorAbertoId === id) {
        seletorOverlay.classList.add("on");
        focarPainelSeletor();
      }
    });
  });
}
seletorOverlay.addEventListener("click", e => {
  if (e.target.closest("[data-seletor-fechar]")) { fecharSeletor(); return; }
  const criarCat = e.target.closest("[data-seletor-criar-cat]");
  if (criarCat && seletorAbertoId) {
    const def = seletores.get(seletorAbertoId);
    const paiId = criarCat.dataset.seletorCriarCat || "";
    vibrar("leve");
    fecharSeletor(() => {
      if (def && def.extra && typeof def.extra.aoCriar === "function")
        def.extra.aoCriar(paiId);
      else if (typeof finAoCriarCategoria === "function") finAoCriarCategoria(paiId);
    });
    return;
  }
  const opcao = e.target.closest("[data-seletor-valor]");
  if (!opcao || !seletorAbertoId) return;
  const id = seletorAbertoId;
  const campo = document.getElementById(id);
  const botao = document.querySelector(`[data-seletor="${esc(id)}"]`);
  const def = seletores.get(id);
  const escolhida = def.opcoes.find(([v]) => v === opcao.dataset.seletorValor);
  if (campo && escolhida) {
    campo.value = escolhida[0];
    if (botao) botao.querySelector(".seletor-texto").textContent = escolhida[1];
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
  }
  vibrar("leve");
  fecharSeletor();
});
const seletorPainel = seletorOverlay.querySelector(".seletor-painel");
const seletorVeu = seletorOverlay.querySelector(".seletor-scrim");
gestoFolha(seletorPainel, seletorVeu, {
  scrollTop: () => seletorOverlay.querySelector(".seletor-opcoes").scrollTop,
  aoFechar: fecharSeletor
});
document.addEventListener("click", e => {
  const botao = e.target.closest("[data-seletor]");
  if (botao) abrirSeletor(botao.dataset.seletor);
});

/* ===== v122: subpop-up genérico pra todos os pop-ups =====
   Mesmo desenho do subpop-up da transação (v121), agora de todos:
   escolha, configuração curta e confirmação abrem por cima do pop-up
   atual, sem maximizar, sem perder o formulário e sem atrito.
   Cancelar volta exatamente pra onde estava. */
function abrirSubPopup(titulo, desenhar) {
  vibrar("leve");
  superficiesGeracao++;
  const jaAberto = !!seletorAbertoId && !seletorOverlay.hidden;
  if (!seletorAbertoId) {
    const ativo = document.activeElement;
    seletorOrigemFoco = ativo && ativo !== document.body ? ativo : null;
  }
  empilharSubAtual(); /* sub sobre sub/seletor: voltar restaura o de baixo */
  seletorAbertoId = "__sub";
  seletorOverlay.querySelector(".seletor-titulo").textContent = titulo;
  seletorOverlay.querySelector(".seletor-painel")
    .setAttribute("aria-label", titulo);
  const caixa = seletorOverlay.querySelector(".seletor-opcoes");
  caixa.onclick = null;
  caixa.scrollTop = 0;
  desenhar(caixa);
  if (jaAberto) animarTrocaSub(caixa); /* sub→sub sem corte seco */
  seletorOverlay.classList.remove("aquecendo", "aquecendo-fim");
  seletorOverlay.hidden = false;
  if (folhaAberta) document.body.classList.add("subpopup-aberto");
  promover(seletorPainel, "transform", TEMPO_ABRIR + 80);
  promover(seletorVeu, "opacity", TEMPO_ABRIR + 80);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (seletorAbertoId === "__sub") {
      seletorOverlay.classList.add("on");
      focarPainelSeletor();
    }
  }));
}
const fecharSubPopup = () => fecharSeletor();
const subRotuloHTML = txt => `<div class="sub-rotulo">${esc(txt)}</div>`;
const subNotaHTML = txt => `<p class="sub-nota">${esc(txt)}</p>`;
const subProntoHTML = (rotulo = "Pronto") =>
  `<button type="button" class="salvar dock-data-pronto" data-sub-pronto>${esc(rotulo)}</button>`;
function subGrupoHTML(opcoes, atual, atributo) {
  return `<div class="sub-grupo">${opcoes.map(([v, r]) =>
    `<button type="button" class="sub-opcao ${String(v) === String(atual) ? "on" : ""}"
      data-${atributo}="${esc(v)}">${esc(r)}</button>`).join("")}</div>`;
}
function subLinhasHTML(linhas) {
  return `<div class="sub-linhas">${linhas.map(([rotulo, valor]) =>
    `<div class="sub-linha"><span>${esc(rotulo)}</span><strong>${esc(valor)}</strong></div>`).join("")}</div>`;
}
/* confirmação por cima: cancelar volta pro pop-up/formulário intacto */
function abrirConfirmarSub(titulo, texto, rotuloConfirmar, aoConfirmar) {
  /* confirmação sobre um subpop-up: a pilha do overlay guarda o
     anterior; Cancelar/voltar restaura ele (promessa da v122) */
  abrirSubPopup(titulo, caixa => {
    caixa.innerHTML = `
      <p class="sub-confirmar-texto">${esc(texto)}</p>
      <div class="sub-confirmar-acoes">
        <button type="button" class="sub-cancelar" data-sub-cancelar>Cancelar</button>
        <button type="button" class="sub-confirmar" data-sub-confirmar>${esc(rotuloConfirmar)}</button>
      </div>`;
    caixa.onclick = e => {
      if (e.target.closest("[data-sub-cancelar]")) {
        vibrar("leve");
        if (!voltarSubAnterior()) fecharSubPopup();
        return;
      }
      if (e.target.closest("[data-sub-confirmar]")) {
        vibrar("medio"); fecharSubPopup(); aoConfirmar();
      }
    };
  });
}
/* calendário em subpop-up, reutilizável (objetivo, orçamento...) */
function abrirCalendarioSub(titulo, atualISO, aoEscolher, opcoes = {}) {
  let mesVisivel = (atualISO || diaChave()).slice(0, 7);
  let selecionada = atualISO || "";
  const meses = ["janeiro","fevereiro","março","abril","maio","junho","julho",
    "agosto","setembro","outubro","novembro","dezembro"];
  const gradeHTML = () => {
    const [ano, mes] = mesVisivel.split("-").map(Number);
    const primeiro = new Date(ano, mes - 1, 1, 12);
    const vazios = (primeiro.getDay() + 6) % 7;
    const total = new Date(ano, mes, 0).getDate();
    const hoje = diaChave();
    let dias = "";
    for (let i = 0; i < vazios; i++) dias += "<span></span>";
    for (let d = 1; d <= total; d++) {
      const chave = ano + "-" + String(mes).padStart(2, "0") + "-" +
        String(d).padStart(2, "0");
      dias += `<button type="button" class="tf-dia ${chave === selecionada ? "on" : ""}
        ${chave === hoje ? "hoje" : ""}" data-sub-dia="${chave}">${d}</button>`;
    }
    for (let i = vazios + total; i < 42; i++) dias += "<span></span>";
    return dias;
  };
  abrirSubPopup(titulo, caixa => {
    const hoje = diaChave();
    caixa.innerHTML = `
      <div class="sub-grupo">
        ${opcoes.limpar ? `<button type="button" class="sub-opcao ${!selecionada ? "on" : ""}" data-sub-dia="">Sem data</button>` : ""}
        <button type="button" class="sub-opcao ${selecionada === hoje ? "on" : ""}" data-sub-dia="${hoje}">Hoje</button>
        <button type="button" class="sub-opcao ${selecionada === somarDias(hoje, 1) ? "on" : ""}" data-sub-dia="${somarDias(hoje, 1)}">Amanhã</button>
        <button type="button" class="sub-opcao" data-sub-dia="${somarDias(hoje, 7)}">+7 dias</button>
        <button type="button" class="sub-opcao" data-sub-dia="${somarDias(hoje, 30)}">+30 dias</button>
      </div>
      <div class="tf-mes-topo">
        <button type="button" data-sub-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
        <span data-sub-mes-rotulo></span>
        <button type="button" data-sub-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
      </div>
      <div class="tf-semana"><span>seg</span><span>ter</span><span>qua</span><span>qui</span><span>sex</span><span>sáb</span><span>dom</span></div>
      <div class="tf-mes">${gradeHTML()}</div>
      ${subProntoHTML()}`;
    const rotulo = caixa.querySelector("[data-sub-mes-rotulo]");
    const grade = caixa.querySelector(".tf-mes");
    const atualizarRotulo = () => {
      const [ano, mes] = mesVisivel.split("-").map(Number);
      rotulo.textContent = meses[mes - 1] + " " + ano;
    };
    const atualizarSelecao = () => {
      caixa.querySelectorAll("[data-sub-dia]").forEach(b =>
        b.classList.toggle("on", b.dataset.subDia === selecionada));
    };
    const trocarMes = delta => {
      const [a, m] = mesVisivel.split("-").map(Number);
      const dt = new Date(a, m - 1 + delta, 1, 12);
      mesVisivel = dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0");
      grade.innerHTML = gradeHTML();
      atualizarRotulo();
      grade.classList.remove("mes-fwd", "mes-back"); void grade.offsetWidth;
      grade.classList.add(delta > 0 ? "mes-fwd" : "mes-back");
    };
    atualizarRotulo();
    caixa.onclick = e => {
      const dia = e.target.closest("[data-sub-dia]");
      if (dia) {
        selecionada = dia.dataset.subDia;
        vibrar("leve"); aoEscolher(selecionada);
        if (selecionada && selecionada.slice(0, 7) !== mesVisivel) {
          const [a1, m1] = mesVisivel.split("-").map(Number);
          const [a2, m2] = selecionada.slice(0, 7).split("-").map(Number);
          trocarMes((a2 - a1) * 12 + (m2 - m1));
        }
        atualizarSelecao();
        return;
      }
      const mesBtn = e.target.closest("[data-sub-mes]");
      if (mesBtn) { vibrar("leve"); trocarMes(Number(mesBtn.dataset.subMes)); return; }
      if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
    };
  });
}


/* v128: sem rodapé em lugar nenhum (ordem dele 30/12 16:29) */

/* menu lateral que vai e volta, expandido: Home, Rotina, Finanças */
const drawer = $("#drawer"), scrim = $("#scrim");
let menuAquecimento = 0; /* geração: abrir o menu cancela o aquecimento */
/* v141 ATLAS: acordeão do menu em FLIP (só transform/opacity).
   A altura (grid 0fr/1fr) troca de uma vez, sem transição de
   layout; quem se move são os filhos do menu, do lugar visual
   de antes pro lugar final, e o miolo do grupo desliza dentro
   do recorte. Grupo que fecha mantém a classe até o fim do
   movimento e só então colapsa, no mesmo quadro em que os
   transforms saem: vizinho nenhum salta. Toque repetido no
   meio assenta o movimento anterior e parte do lugar visual
   atual. Abertura do menu/aquecimento continuam instantâneos
   (animar=false ou drawer fechado), reduced-motion também. */
let grupoPendente = null; /* {fechar:[grupo], animacoes:[], timer} */
function assentarGrupo() {
  if (!grupoPendente) return;
  const p = grupoPendente; grupoPendente = null;
  clearTimeout(p.timer);
  p.animacoes.forEach(a => { try { a.cancel(); } catch {} });
  p.fechar.forEach(g => g.classList.remove("aberto"));
}
function expandirGrupo(nome, abrir, animar = true) {
  const grupos = [...drawer.querySelectorAll(".grupo")];
  const alvo = grupos.map(g => g.dataset.grupo === nome && abrir);
  const aplicarAria = () => grupos.forEach((g, i) =>
    g.querySelector(".grupo-titulo")
      .setAttribute("aria-expanded", String(alvo[i])));
  const filhos = [...drawer.querySelector(".drawer-inner").children];
  /* lugar visual atual, antes de assentar movimento em voo */
  const antes = filhos.map(el => el.getBoundingClientRect().top);
  assentarGrupo();
  const mudou = grupos.some((g, i) =>
    g.classList.contains("aberto") !== alvo[i]);
  if (!mudou) { aplicarAria(); return; }
  if (!animar || reduzMovimento() ||
      !drawer.classList.contains("on") ||
      drawer.classList.contains("sem-animar-grupo") ||
      !drawer.animate) {
    grupos.forEach((g, i) => g.classList.toggle("aberto", alvo[i]));
    aplicarAria();
    return;
  }
  aplicarAria();
  const estavaAberto = grupos.map(g => g.classList.contains("aberto"));
  const fechando = grupos.filter((g, i) => estavaAberto[i] && !alvo[i]);
  /* layout final medido uma vez; depois o grupo que fecha volta
     a ocupar o espaço até o movimento terminar */
  grupos.forEach((g, i) => g.classList.toggle("aberto", alvo[i]));
  const final = filhos.map(el => el.getBoundingClientRect().top);
  fechando.forEach(g => g.classList.add("aberto"));
  const layout = filhos.map(el => el.getBoundingClientRect().top);
  const dur = abrir ? TEMPO_ABRIR : TEMPO_FECHO_MENU;
  const curva = abrir ? "cubic-bezier(.22,1,.36,1)"
                      : "cubic-bezier(.32,.72,.2,1)";
  const animacoes = [];
  filhos.forEach((el, i) => {
    const de = antes[i] - layout[i], para = final[i] - layout[i];
    if (Math.abs(de - para) < .5) return;
    promover(el, "transform", dur + 80);
    animacoes.push(el.animate(
      [{ transform: `translate3d(0,${de}px,0)` },
       { transform: `translate3d(0,${para}px,0)` }],
      { duration: dur, easing: curva, fill: "forwards" }));
  });
  grupos.forEach((g, i) => {
    const inner = g.querySelector(".subitens-inner");
    const h = inner.getBoundingClientRect().height;
    if (!h) return;
    if (alvo[i] && !estavaAberto[i]) {
      promover(inner, "transform", dur + 80);
      animacoes.push(inner.animate(
        [{ transform: `translate3d(0,${-h}px,0)`, opacity: 0 },
         { transform: "translate3d(0,0,0)", opacity: 1 }],
        { duration: dur, easing: curva, fill: "forwards" }));
    } else if (fechando.includes(g)) {
      promover(inner, "transform", dur + 80);
      animacoes.push(inner.animate(
        [{ transform: "translate3d(0,0,0)", opacity: 1 },
         { transform: `translate3d(0,${-h}px,0)`, opacity: 0 }],
        { duration: dur, easing: curva, fill: "forwards" }));
    }
  });
  grupoPendente = { fechar: fechando, animacoes,
    timer: setTimeout(assentarGrupo, dur + 40) };
}
function abrirMenu() {
  vibrar("menu");
  menuAquecimento++;
  drawer.classList.remove("aquecendo", "aquecendo-fim");
  scrim.classList.remove("aquecendo", "aquecendo-fim");
  const atual = rotaAtual();
  drawer.querySelectorAll("[data-go]").forEach(b =>
    b.classList.toggle("atual", b.dataset.go === atual));
  /* grupo da área atual já nasce expandido, sem animar a altura na
     abertura (acordeão + cascata + deslize somavam ~1s). Animar a
     altura fica só pro toque manual no título do grupo. */
  drawer.classList.add("sem-animar-grupo");
  const area = atual.split("/")[0];
  if (area === "configuracoes") expandirGrupo("", false, false);
  else expandirGrupo(area === "financas" ? "financas" : "rotina", true, false);
  promover(drawer, "transform", TEMPO_ABRIR + 80); promover(scrim, "opacity", TEMPO_ABRIR + 80);
  drawer.classList.add("on"); drawer.setAttribute("aria-hidden", "false");
  $("#handle").setAttribute("aria-expanded", "true"); $("#handle").setAttribute("aria-label", "Fechar menu");
  scrim.hidden = false; requestAnimationFrame(() => scrim.classList.add("on"));
  requestAnimationFrame(() => requestAnimationFrame(() =>
    drawer.classList.remove("sem-animar-grupo")));
}
let menuAposFechar = [];
function fecharMenu(depois) {
  if (typeof depois === "function") menuAposFechar.push(depois);
  if (!drawer.classList.contains("on")) {
    if (menuAposFechar.length) {
      const fila = menuAposFechar; menuAposFechar = [];
      requestAnimationFrame(() => fila.forEach(f => f()));
    }
    return;
  }
  promover(drawer, "transform", TEMPO_FECHO_MENU + 80);
  promover(scrim, "opacity", TEMPO_FECHO_MENU + 80);
  drawer.classList.remove("on"); drawer.setAttribute("aria-hidden", "true");
  $("#handle").setAttribute("aria-expanded", "false"); $("#handle").setAttribute("aria-label", "Abrir menu");
  scrim.classList.remove("on");
  aoTerminarTransicao(drawer, "transform", TEMPO_FECHO_MENU, () => {
    if (drawer.classList.contains("on")) return;
    scrim.hidden = true;
    if (menuAposFechar.length) {
      const fila = menuAposFechar; menuAposFechar = [];
      fila.forEach(f => f());
    }
  });
}
$("#handle").addEventListener("click", abrirMenu);
scrim.addEventListener("click", fecharMenu);
drawer.querySelectorAll(".grupo-titulo").forEach(b =>
  b.addEventListener("click", () => {
    vibrar("leve");
    /* aria-expanded é a verdade do alvo: a classe .aberto do
       grupo que fecha só sai no fim do FLIP, e ler a classe aqui
       invertia o toque repetido no meio do movimento */
    expandirGrupo(b.dataset.expande,
      b.getAttribute("aria-expanded") !== "true");
  }));
drawer.querySelectorAll("[data-go]").forEach(b =>
  b.addEventListener("click", () => {
    const destino = "#/" + b.dataset.go;
    if (location.hash === destino) { fecharMenu(); return; }
    /* a página troca quando o drawer já cobriu a maior parte da
       saída (~130ms), não depois do fecho inteiro: navegação
       imediata sem render sob o blur cheio. Se ele reabrir o
       menu nesse meio-tempo, a navegação é cancelada. */
    const geracao = menuAquecimento;
    fecharMenu();
    setTimeout(() => {
      if (menuAquecimento === geracao && !drawer.classList.contains("on"))
        location.hash = destino;
    }, reduzMovimento() ? 0 : 130);
  }));

/* Pré-carregamento do menu — 29/12 (pacote v43, aguardando permissão)
   Primeira abertura travava de leve: drawer fechado estava
   visibility:hidden + will-change:auto, então o primeiro toque pagava
   pintura/raster da fonte grande, criação da camada GPU, scrim saindo
   do hidden e o acordeão do grupo abrindo — tudo no mesmo quadro.
   No ocioso logo após abrir o app, o menu é pintado uma vez invisível
   (opacity 0, sem transição, sem toque), a fonte do menu é carregada
   e o grupo Rotina já fica expandido. O primeiro toque só desliza uma
   camada já pronta, igual às aberturas seguintes.
   BUG v41: tirar .aquecendo de uma vez restaurava opacity 1 + a
   transição, e o menu fechava animado na tela ao abrir o app. Agora
   ele volta à posição fechada ainda invisível e sem transição
   (.aquecendo-fim); só depois a classe sai, já fora da tela. */
let menuAquecido = false;
function aquecerMenu() {
  if (menuAquecido || drawer.classList.contains("on")) return;
  menuAquecido = true;
  const geracao = ++menuAquecimento;
  try {
    document.fonts?.load('200 40px Manrope');
    document.fonts?.load('300 19px Manrope');
    document.fonts?.load('500 14px Manrope');
  } catch {}
  drawer.classList.add("aquecendo");
  scrim.hidden = false; scrim.classList.add("aquecendo");
  expandirGrupo("rotina", true, false);
  void drawer.offsetHeight; /* força layout/pintura agora, não no toque */
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (geracao !== menuAquecimento) return; /* ele abriu o menu: cancela */
    if (drawer.classList.contains("on")) {
      drawer.classList.remove("aquecendo", "aquecendo-fim");
      scrim.classList.remove("aquecendo", "aquecendo-fim");
      return;
    }
    /* estado fechado aplicado ainda invisível, sem transição nenhuma */
    drawer.classList.add("aquecendo-fim");
    scrim.classList.add("aquecendo-fim");
    drawer.classList.remove("aquecendo");
    scrim.classList.remove("aquecendo");
    void drawer.offsetHeight;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (geracao !== menuAquecimento) return;
      if (!drawer.classList.contains("on")) scrim.hidden = true;
      drawer.classList.remove("aquecendo-fim");
      scrim.classList.remove("aquecendo-fim");
    }));
  }));
}
if ("requestIdleCallback" in window)
  requestIdleCallback(aquecerMenu, { timeout: 1200 });
else
  setTimeout(aquecerMenu, 700);
/* toque na alça também promove a camada antes do clique fechar;
   promover() limpa o will-change sozinho (antes ficava pra sempre) */
$("#handle").addEventListener("pointerdown", () => {
  promover(drawer, "transform", 700);
}, { passive: true });

/* Aquecimento da folha e do seletor, igual ao do menu: primeira
   abertura não paga pintura/raster do dock nem do véu com blur.
   Invisível, sem toque, e volta ao estado fechado ainda invisível —
   nunca mostra superfície fechando sozinha ao abrir o app. */
let superficiesAquecidas = false;
function aquecerSuperficies() {
  if (superficiesAquecidas || folhaAberta || seletorAbertoId) return;
  superficiesAquecidas = true;
  const geracao = superficiesGeracao;
  folha.classList.add("aquecendo");
  folhaScrim.classList.add("aquecendo");
  folha.hidden = false; folhaScrim.hidden = false;
  seletorOverlay.classList.add("aquecendo");
  seletorOverlay.hidden = false;
  void folha.offsetHeight; /* pintura agora, não no primeiro toque */
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (geracao !== superficiesGeracao || folhaAberta || seletorAbertoId) {
      /* ele abriu no meio: limpa o aquecimento e esconde o que só
         estava aquecendo (overlay visível cobria a tela e comia
         o toque); o que abriu de verdade fica */
      folha.classList.remove("aquecendo", "aquecendo-fim");
      folhaScrim.classList.remove("aquecendo", "aquecendo-fim");
      seletorOverlay.classList.remove("aquecendo", "aquecendo-fim");
      if (!folhaAberta) { folha.hidden = true; folhaScrim.hidden = true; }
      if (!seletorAbertoId) seletorOverlay.hidden = true;
      return;
    }
    folha.classList.add("aquecendo-fim");
    folhaScrim.classList.add("aquecendo-fim");
    seletorOverlay.classList.add("aquecendo-fim");
    folha.classList.remove("aquecendo");
    folhaScrim.classList.remove("aquecendo");
    seletorOverlay.classList.remove("aquecendo");
    void folha.offsetHeight;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (geracao !== superficiesGeracao) {
        folha.classList.remove("aquecendo-fim");
        folhaScrim.classList.remove("aquecendo-fim");
        seletorOverlay.classList.remove("aquecendo-fim");
        if (!folhaAberta) { folha.hidden = true; folhaScrim.hidden = true; }
        if (!seletorAbertoId) seletorOverlay.hidden = true;
        return;
      }
      if (!folhaAberta) { folha.hidden = true; folhaScrim.hidden = true; }
      if (!seletorAbertoId) seletorOverlay.hidden = true;
      folha.classList.remove("aquecendo-fim");
      folhaScrim.classList.remove("aquecendo-fim");
      seletorOverlay.classList.remove("aquecendo-fim");
    }));
  }));
}
if ("requestIdleCallback" in window)
  requestIdleCallback(aquecerSuperficies, { timeout: 2600 });
else
  setTimeout(aquecerSuperficies, 1500);

let toqueX = null;
addEventListener("touchstart", e => {
  toqueX = (!folhaAberta && !seletorAbertoId &&
    !e.target.closest("#folha,#seletor-overlay,#drawer"))
    ? e.touches[0].clientX : null;
}, { passive: true });
addEventListener("touchend", e => {
  if (toqueX === null) return;
  const dx = e.changedTouches[0].clientX - toqueX;
  if (toqueX < 28 && dx > 60) abrirMenu();
  if (drawer.classList.contains("on") && dx < -60) fecharMenu();
  toqueX = null;
}, { passive: true });

/* ===== Home widgets sem cards — 29/12 (v115) =====
   Mockup aprovado por ele: quadro limpo, sem card e sem linha,
   separação só por respiro e tipografia. Cada área tem seu widget;
   ele escolhe quais entram, a ordem (arrastando pela alça no modo
   Editar) e o tamanho é do widget: meio ou inteiro. Dois meios
   lado a lado formam a dupla do mockup (Objetivo + Calendário).
   Composição do mockup vira o padrão da nova Home; ao editar, a
   escolha dele salva em home-blocos {v:2} e manda daí pra frente. */
/* ===== v131 fix3: helpers de motion fora de Finanças =====
   Só transform/opacity no caminho quente; altura só em colapso/
   expandir medido e curto. Nada aqui toca o núcleo global
   (blur/timers/menu/teclado do sistema) nem Finanças. */
const semMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function animarNumero(el, para, opcoes = {}) {
  if (!el) return;
  const de = Number(opcoes.de ?? el.dataset.numeroAtual ?? para) || 0;
  const fmt = opcoes.fmt || (v => String(Math.round(v)));
  el.dataset.numeroAtual = String(para);
  if (semMotion() || de === para) { el.textContent = fmt(para); return; }
  cancelAnimationFrame(el._numRaf || 0);
  const inicio = performance.now(), dur = opcoes.dur || 380;
  const passo = agora => {
    const t = Math.min(1, (agora - inicio) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(de + (para - de) * e);
    if (t < 1) el._numRaf = requestAnimationFrame(passo);
  };
  el._numRaf = requestAnimationFrame(passo);
}
function pulso(el) {
  if (!el || semMotion()) return;
  el.classList.remove("pulso"); void el.offsetWidth; el.classList.add("pulso");
  setTimeout(() => el.classList.remove("pulso"), 360);
}
/* espera o subpop-up fechar de verdade antes de redesenhar atrás */
function aposFecharSubPopup(fn) {
  let tentativas = 0;
  const checar = () => {
    if (!seletorAbertoId || ++tentativas > 40) { setTimeout(fn, semMotion() ? 0 : 330); return; }
    setTimeout(checar, 50);
  };
  setTimeout(checar, 50);
}
/* v141 FLIP de altura (achado Lupa: grid/height/margin animados em
   caminho quente). A altura troca de uma vez; quem anima é só
   transform/opacity: vizinhos deslizam do lugar visual antigo pro
   final e o conteúdo entra/sai com fade+deslize curto dentro do
   recorte. Mesmo molde do acordeão do menu (Atlas). */
const CURVA_FLIP = "cubic-bezier(.22,1,.36,1)";
function flipVizinhos(el, mudar, dur = 300, conteudo = true) {
  if (!el || semMotion() || !el.animate) { mudar(); return; }
  const pai = el.parentElement;
  const irmaos = pai ? [...pai.children] : [];
  const antes = irmaos.map(n => n.getBoundingClientRect().top);
  const hAntes = el.offsetHeight;
  mudar();
  irmaos.forEach((n, i) => {
    if (n === el || !n.isConnected) return;
    const dy = antes[i] - n.getBoundingClientRect().top;
    if (Math.abs(dy) < .5) return;
    promover(n, "transform", dur + 80);
    n.animate([{ transform: `translate3d(0,${dy}px,0)` },
               { transform: "translate3d(0,0,0)" }],
      { duration: dur, easing: CURVA_FLIP });
  });
  if (conteudo && el.isConnected && !el.hidden &&
      Math.abs(el.offsetHeight - hAntes) >= 2) {
    promover(el, "transform,opacity", dur + 80);
    el.animate([{ opacity: .35, transform: "translate3d(0,6px,0)" },
                { opacity: 1, transform: "translate3d(0,0,0)" }],
      { duration: dur, easing: CURVA_FLIP });
  }
}
/* sair da lista (apagar/concluir): o elemento segura a altura até o
   fim, some em fade/deslize e os vizinhos de baixo sobem em FLIP pro
   lugar final; no assentamento o redesenho remove de verdade e os
   transforms saem no mesmo quadro — nenhum salto, nenhum layout
   animado. */
function flipSair(nos, aoTerminar, dur = 300) {
  const vivos = nos.filter(Boolean);
  if (!vivos.length || semMotion() || !vivos[0].animate) {
    if (aoTerminar) aoTerminar(); return;
  }
  const ultimo = vivos[vivos.length - 1];
  const pai = ultimo.parentElement;
  const gap = pai ? parseFloat(getComputedStyle(pai).rowGap) || 0 : 0;
  const desloc = vivos.reduce((soma, n) => {
    const cs = getComputedStyle(n);
    return soma + n.offsetHeight +
      (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  }, 0) + gap * vivos.length;
  const vizinhos = [];
  let n = ultimo.nextElementSibling;
  while (n) { vizinhos.push(n); n = n.nextElementSibling; }
  vivos.forEach(v => {
    promover(v, "transform,opacity", dur + 80);
    v.animate([{ opacity: 1, transform: "translate3d(0,0,0)" },
               { opacity: 0, transform: "translate3d(14px,0,0)" }],
      { duration: dur, easing: CURVA_FLIP, fill: "forwards" });
  });
  const anims = vizinhos.map(v => {
    promover(v, "transform", dur + 80);
    return v.animate([{ transform: "translate3d(0,0,0)" },
      { transform: `translate3d(0,${-desloc}px,0)` }],
      { duration: dur, easing: CURVA_FLIP, fill: "forwards" });
  });
  setTimeout(() => {
    if (aoTerminar) aoTerminar();
    anims.forEach(a => { try { a.cancel(); } catch {} });
  }, dur);
}
function colapsarElemento(el, aoTerminar) {
  if (!el || semMotion()) { if (aoTerminar) aoTerminar(); return; }
  flipSair([el], aoTerminar, 300);
}
/* FLIP: captura posições, redesenha, vizinhos deslizam pro lugar novo */
function flipCapturar(seletor, chave) {
  const mapa = new Map();
  app.querySelectorAll(seletor).forEach(el => mapa.set(el.dataset[chave], el.getBoundingClientRect()));
  return mapa;
}
function flipAplicar(antes, seletor, chave) {
  if (!antes || semMotion()) return;
  app.querySelectorAll(seletor).forEach(el => {
    const a = antes.get(el.dataset[chave]); if (!a) return;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (!dx && !dy) return;
    el.style.transition = "none";
    el.style.transform = `translate3d(${dx}px,${dy}px,0)`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.style.transition = "transform .36s var(--saida)";
      el.style.transform = "";
      setTimeout(() => { el.style.transition = ""; }, 400);
    }));
  });
}
/* mostrar/ocultar bloco (frequência, captura): altura instantânea,
   vizinhos em FLIP, bloco em fade/deslize — sem animar height */
function mostrarBloco(el, mostrar) {
  if (!el) return;
  if (mostrar === !el.hidden) return;
  flipVizinhos(el, () => { el.hidden = !mostrar; }, mostrar ? 300 : 260);
}
const WIDGETS_HOME = {
  captura:    { area: "Captura",             nome: "Captura",    grupo: "Captura · Journal", desc: "Pensamento · tarefa",   tamanho: "inteiro", rota: "" },
  saldo:      { area: "Saldo",    nome: "Saldo",      grupo: "Finanças",          desc: "Agora e previsto",      tamanho: "inteiro", rota: "financas/resumo" },
  objetivo:   { area: "Objetivo",            nome: "Objetivo",   grupo: "Finanças",          desc: "Nome, guardado e meta", tamanho: "inteiro",    rota: "financas/objetivos" },
  transacoes: { area: "Transações", nome: "Transações", grupo: "Finanças",        desc: "Últimas do mês",        tamanho: "inteiro", rota: "financas/transacoes" },
  agora:      { area: "Próxima tarefa",      nome: "Agora",      grupo: "Rotina",            desc: "Agora e próximas tarefas", tamanho: "inteiro", rota: "rotina/tarefas" },
  hoje:       { area: "Hoje",       nome: "Hoje",       grupo: "Rotina",            desc: "Tarefas do dia",        tamanho: "inteiro", rota: "rotina/tarefas" },
  habito:     { area: "Hábito",              nome: "Hábito",     grupo: "Rotina",            desc: "Sequência e meta",      tamanho: "meio",    rota: "rotina/habitos" },
  calendario: { area: "Calendário",          nome: "Dia",        grupo: "Calendário",        desc: "Data e compromissos",   tamanho: "meio",    rota: "rotina/calendario" },
  semana:     { area: "Semana", nome: "Semana",     grupo: "Calendário",        desc: "Próximos 7 dias",       tamanho: "inteiro", rota: "rotina/calendario" },
  journal:    { area: "Journal",             nome: "Journal",    grupo: "Captura · Journal", desc: "Última entrada",        tamanho: "inteiro", rota: "rotina/journal" }
};
const GRUPOS_WIDGETS = ["Finanças", "Rotina", "Calendário", "Captura · Journal"];
/* Home limpa (correção dele 30/12 18:33): padrão só com o importante —
   Agora, Captura, Saldo, Objetivo. Calendário/Hoje e os demais seguem
   no catálogo pra ele adicionar no Editar; nada de dado é apagado. */
const HOME_PADRAO = ["agora", "captura", "saldo", "objetivo"];
const HOME_PADRAO_ANTIGO = ["captura", "agora", "saldo", "objetivo", "calendario", "hoje"];
function blocosHome() {
  const salvo = store.get("home-blocos", null);
  /* formato antigo (lista solta) é da Home anterior: nasce no padrão limpo */
  if (!salvo || Array.isArray(salvo) || salvo.v !== 2 || !Array.isArray(salvo.widgets))
    return [...HOME_PADRAO];
  const lista = [...new Set(salvo.widgets.filter(b => WIDGETS_HOME[b]))];
  /* salvo idêntico ao padrão antigo = nunca personalizou: migra pro
     padrão limpo sem gravar por cima. Qualquer escolha diferente dele
     é personalização e fica exatamente como está. */
  if (lista.length === HOME_PADRAO_ANTIGO.length &&
      lista.every((b, i) => b === HOME_PADRAO_ANTIGO[i]))
    return [...HOME_PADRAO];
  return lista;
}
function salvarBlocosHome(lista) {
  store.set("home-blocos", { v: 2, widgets: [...new Set(lista.filter(b => WIDGETS_HOME[b]))] });
}
let homeEditando = false, homeEscolhendo = false, homeBuscaWidget = "", homeSeqAnterior = null;

function cabecalhoWidget(tipo, rotulo, classeExtra = "") {
  const w = WIDGETS_HOME[tipo];
  const direita = homeEditando
    ? `<button class="widget-alca" data-widget-alca="${tipo}" aria-label="Arrastar ${w.nome} para reorganizar"><i></i><i></i><i></i><i></i><i></i><i></i></button>`
    : (w.rota ? `<button class="bloco-abrir" data-home-rota="${w.rota}" aria-label="Abrir ${w.nome}">${iconeSeta("direita")}</button>` : "");
  return `<div class="widget-cab"><span class="widget-area ${classeExtra}">${rotulo ?? w.area}</span>${direita}</div>`;
}
const widgetVazio = txt => `<div class="widget-vazio">${txt}</div>`;

function pensamentos() {
  const l = store.get("capturas", []);
  return (Array.isArray(l) ? l : []).filter(e => e && typeof e === "object" && String(e.texto || "").trim());
}
function widgetCapturaHTML() {
  const esperando = pensamentos().length;
  /* fora do Editar os botões se explicam sozinhos: sem rótulo em cima */
  return (homeEditando ? cabecalhoWidget("captura") : "") + `
    <div class="widget-captura-acoes">
      <button data-tipo="pensamento"><span class="mais">+</span>Pensamento</button>
      <button data-tipo="tarefa"><span class="mais">+</span>Tarefa</button>
      ${esperando ? `<button class="widget-captura-esperando" data-home-pensamentos>Pensamentos · ${esperando}</button>` : ""}
    </div>`;
}
function widgetSaldoHTML() {
  const f = financas();
  const privado = f.configResumo.privadoAtivo;
  const saldo = finSaldoTotal(f);
  const previsto = finSaldoPrevistoMes(f, finMesAtual());
  const [inteiro, centavos] = brl(Math.abs(saldo)).split(",");
  const valor = privado ? "R$ •••"
    : `${saldo < 0 ? "−" : ""}R$ ${inteiro}<small>,${centavos}</small>`;
  /* um número protagonista; previsto só entra se disser algo novo.
     A curva mora no Resumo — na Home ela virava dashboard. */
  const mostrarPrevisto = !privado && Math.round(previsto * 100) !== Math.round(saldo * 100);
  return cabecalhoWidget("saldo") + `
    <div class="widget-saldo-valor">${valor}</div>
    ${mostrarPrevisto ? `<div class="widget-sub widget-previsto">Previsto R$ ${brl(previsto)}</div>` : ""}`;
}
function widgetObjetivoHTML() {
  const lista = objetivos();
  const o = lista[0];
  if (!o) return cabecalhoWidget("objetivo") + widgetVazio("Nenhum objetivo.") +
    `<button class="widget-acao" data-home-criar-objetivo>+ Criar objetivo</button>`;
  const pct = o.meta > 0 ? Math.min(100, Math.round(o.guardado / o.meta * 100)) : 0;
  return cabecalhoWidget("objetivo") + `
    <div class="widget-objetivo-linha">
      <div class="widget-objetivo-texto">
        <div class="widget-titulo">${esc(o.nome)}</div>
        <div class="widget-sub">R$ ${Number.isInteger(o.guardado) ? o.guardado : brl(o.guardado)} de R$ ${Number.isInteger(o.meta) ? o.meta : brl(o.meta)}${lista.length > 1 ? ` · +${lista.length - 1}` : ""}</div>
      </div>
      <div class="widget-objetivo-pct">${pct}%</div>
    </div>`;
}
function widgetTransacoesHTML() {
  const f = financas();
  const mes = finMesAtual();
  const ultimas = f.transacoes
    .filter(t => t.data.slice(0, 7) === mes)
    .sort((a, b) => (b.data + (b.hora || "")).localeCompare(a.data + (a.hora || "")))
    .slice(0, 3);
  return cabecalhoWidget("transacoes") + (ultimas.length
    ? `<div class="widget-transacoes-lista">${ultimas.map((t, i) =>
        finTransacaoItemHTML(f, t, i, f.configResumo.privadoAtivo)).join("")}</div>`
    : widgetVazio("Nenhuma transação no mês."));
}
function normalizarBusca(txt) {
  return String(txt || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function tarefasDoDia(chave) {
  /* filha com data própria é item do dia em toda vista (R4);
     duração que cruza a meia-noite segue no dia de hoje até o fim */
  const agora = new Date();
  return ordenarTarefas(tarefas()
    .filter(t => !t.feito && String(t.titulo || "").trim() &&
      (ocorreEm(t, chave) || (chave === diaChave(agora) && emAndamentoDeOntem(t, agora)))));
}
/* Agora e próximas: o widget de tarefa da Home anterior, no quadro
   limpo. Uma ocorrência por tarefa — a de agora/atrasada ou a
   próxima — ordenada pelo horário; recorrente entra pela ocorrência
   de hoje (ou pela de ontem ainda em andamento, virando a meia-noite)
   e pela próxima, nunca empilhando as que já passaram. */
function instanteTarefa(data, hora) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data || "") || !/^\d{2}:\d{2}$/.test(hora || "")) return null;
  const [a, m, d] = data.split("-").map(Number);
  const [hh, mm] = hora.split(":").map(Number);
  if (hh > 23 || mm > 59) return null;
  const dt = new Date(a, m - 1, d, hh, mm);
  if (dt.getFullYear() !== a || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}
/* duração nativa início/fim: fim <= início cruza a meia-noite e
   termina no dia seguinte (Dormir 21:30-06:00 = 8h30). A ocorrência
   mora no dia do início; de madrugada ela segue "Agora" e entra na
   vista Hoje/Home até o fim. */
function minutosHora(hora) {
  const m = /^(\d{2}):(\d{2})$/.exec(hora || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function cruzaMeiaNoite(t) {
  const i = minutosHora(t && t.hora), f = minutosHora(t && t.fim);
  return i !== null && f !== null && f <= i;
}
function duracaoTarefaMin(t) {
  const i = minutosHora(t && t.hora), f = minutosHora(t && t.fim);
  if (i === null || f === null) return 0;
  return f > i ? f - i : f - i + 1440;
}
function fmtDuracao(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? h + "h" + (m ? String(m).padStart(2, "0") : "") : m + " min";
}
function rotuloHorarioTarefa(t, comDuracao = false) {
  if (!t || !t.hora) return "";
  let r = t.hora + (t.fim ? "–" + t.fim + (cruzaMeiaNoite(t) ? " (+1 dia)" : "") : "");
  if (comDuracao && t.fim) r += " · " + fmtDuracao(duracaoTarefaMin(t));
  return r;
}
function emAndamentoDeOntem(t, agora = new Date()) {
  if (!t || t.feito || !cruzaMeiaNoite(t)) return false;
  const ontem = somarDias(diaChave(agora), -1);
  if (!ocorreEm(t, ontem)) return false;
  const occ = ocorrenciaTarefa(t, ontem, agora);
  return !!(occ && agora >= occ.inicio && occ.fim && agora < occ.fim);
}
function ocorrenciaTarefa(t, chave, agora) {
  const inicio = instanteTarefa(chave, t.hora);
  if (!inicio) return null;
  let fim = instanteTarefa(chave, t.fim);
  if (fim && fim <= inicio) fim = new Date(fim.getTime() + 86400000);
  const estado = agora < inicio ? "Próxima tarefa"
    : (fim && agora < fim) || agora - inicio < 60000 ? "Agora" : "Atrasada";
  const quando = fmtData(chave) + " · " + rotuloHorarioTarefa(t, true) +
    (t.recorrencia && t.recorrencia !== "nenhuma"
      ? " · ↻ " + RECORRENCIAS[t.recorrencia].toLowerCase() : "");
  return { t, chave, inicio, fim, estado, quando };
}
function proximaOcorrenciaTarefa(t, agora) {
  if (!t.data || !t.hora) return null;
  if (!t.recorrencia || t.recorrencia === "nenhuma")
    return ocorrenciaTarefa(t, t.data, agora);
  const ontem = somarDias(diaChave(agora), -1);
  let chave = t.data > ontem ? t.data : ontem;
  const limite = somarDias(chave, 3660);
  while (chave <= limite) {
    if (ocorreEm(t, chave)) {
      const occ = ocorrenciaTarefa(t, chave, agora);
      /* ontem só entra se ainda está em andamento (fim depois da meia-noite) */
      if (occ && (chave !== ontem || (occ.fim && agora < occ.fim))) return occ;
    }
    chave = somarDias(chave, 1);
  }
  return null;
}
function ocorrenciasAgora() {
  const agora = new Date();
  return tarefas()
    .filter(t => !t.feito && String(t.titulo || "").trim())
    .map(t => proximaOcorrenciaTarefa(t, agora))
    .filter(Boolean)
    .sort((a, b) => a.inicio - b.inicio || (a.t.ordem - b.t.ordem));
}
function widgetAgoraHTML() {
  const lista = ocorrenciasAgora();
  /* sem "Rotina · Agora": o estado (Próxima tarefa/Agora/Atrasada)
     é o único rótulo do widget — pedido dele 30/12 */
  if (!lista.length) return cabecalhoWidget("agora", "Próxima tarefa") +
    widgetVazio("Nenhuma tarefa com horário.") +
    `<button class="widget-acao" data-home-nova-tarefa>+ Nova tarefa</button>`;
  const principal = lista[0];
  const prio = ["alta", "media", "baixa"].includes(principal.t.prioridade)
    ? `<span class="home-prio pri-${principal.t.prioridade}" aria-hidden="true"></span>` : "";
  return cabecalhoWidget("agora", `${prio}${principal.estado}`,
      principal.estado === "Atrasada" ? "atrasada" : "") + `
    <button class="home-proxima" data-home-tarefa="${esc(principal.t.id)}" data-home-ocorrencia="${esc(principal.chave)}">
      <span class="big home-tarefa-titulo">${esc(principal.t.titulo)}</span>
      <span class="home-quando">${esc(fmtData(principal.chave) + " · " + rotuloHorarioTarefa(principal.t, true))}</span>
    </button>
    <div class="widget-agora-acoes">
      <button data-home-agora-concluir="${esc(principal.t.id)}">Concluir</button>
      <button data-home-agora-adiar="${esc(principal.t.id)}">Adiar pra amanhã</button>
    </div>`;
}
function widgetHojeHTML() {
  const deHoje = tarefasDoDia(diaChave());
  if (!deHoje.length) return cabecalhoWidget("hoje") + widgetVazio("Nada para hoje.") +
    `<button class="widget-acao" data-home-nova-tarefa>+ Nova tarefa</button>`;
  return cabecalhoWidget("hoje") + deHoje.slice(0, 3).map(t => `
    <div class="widget-tarefa" data-item-id="${esc(t.id)}">
      <button class="widget-caixa marca" data-home-concluir="${esc(t.id)}" aria-label="Concluir ${esc(t.titulo)}"></button>
      <button class="widget-tarefa-nome" data-home-tarefa="${esc(t.id)}" data-home-ocorrencia="${esc(diaChave())}">${esc(t.titulo)}${t.pai ? `<span class="widget-mae-ref"> em ${esc((tarefas().find(x => x.id === t.pai) || {}).titulo || "")}</span>` : ""}</button>
      ${t.hora ? `<span class="widget-tarefa-hora">${t.hora}</span>` : ""}
    </div>`).join("") +
    (deHoje.length > 3 ? `<div class="widget-mais">+ ${deHoje.length - 3} hoje</div>` : "");
}
function widgetHabitoHTML() {
  const hoje = diaChave();
  const ativos = habitos().filter(h => !h.arquivado && String(h.nome || "").trim());
  const h = ativos.find(x => habitoAgendado(x, hoje)) || ativos[0];
  if (!h) return cabecalhoWidget("habito") + widgetVazio("Nenhum hábito.") +
    `<button class="widget-acao" data-home-novo-habito>+ Novo hábito</button>`;
  const feito = habitoFeitoNoDia(h, hoje);
  const seq = sequencia(h);
  const seqAnterior = homeSeqAnterior; homeSeqAnterior = seq;
  const devidos = ativos.filter(x => habitoAgendado(x, hoje)).slice(0, 3);
  const extras = devidos.filter(x => x.id !== h.id);
  return cabecalhoWidget("habito") + `
    <div class="widget-numero-grande" data-home-seq data-numero-atual="${seqAnterior ?? seq}">${seqAnterior ?? seq}</div>
    <div class="widget-titulo">${esc(h.nome)}</div>
    <div class="widget-sub" data-home-habito-sub>${h.metaQtd > 1 || h.unidade
      ? `${fmtQtd(h.registros[hoje] || 0)}/${fmtQtd(h.metaQtd)}${h.unidade ? " " + esc(h.unidade) : ""}`
      : habitoPulado(h, hoje) ? "pulado" : feito ? "feito" : "pendente"}${seq > 1 ? ` · ${seq} ${h.freqTipo === "vezes" ? "semanas" : "dias"}` : ""}</div>
    ${h.metaQtd > 1 || h.unidade
      ? `<button class="widget-acao" data-home-habito-mais="${esc(h.id)}">Preencher</button>`
      : `<button class="widget-acao" data-home-habito-marcar="${esc(h.id)}">${feito ? "Desmarcar" : "+ Marcar"}</button>`}
    ${extras.map(x => `<div class="widget-habito-extra"><span>${esc(x.nome)}</span><button data-home-habito-marcar="${esc(x.id)}" aria-label="Marcar ${esc(x.nome)} hoje">${habitoPulado(x, hoje) ? "pulado" : (x.metaQtd > 1 || x.unidade) ? "preencher · " + fmtQtd(x.registros[hoje] || 0) + "/" + fmtQtd(x.metaQtd) + (x.unidade ? " " + esc(x.unidade) : "") : habitoFeitoNoDia(x, hoje) ? "✓ feito" : "+ marcar"}</button></div>`).join("")}`;
}
function widgetCalendarioHTML() {
  const agora = new Date();
  const diasSemana = ["domingo", "segunda-feira", "terça-feira", "quarta-feira",
    "quinta-feira", "sexta-feira", "sábado"];
  const deHoje = tarefasDoDia(diaChave());
  const proxima = deHoje.find(t => t.hora);
  const sub = proxima ? `${proxima.hora} · ${proxima.titulo}`
    : deHoje.length ? `${deHoje.length} tarefa${deHoje.length > 1 ? "s" : ""} hoje` : "Nada hoje";
  return cabecalhoWidget("calendario") + `
    <div class="widget-numero-grande">${agora.getDate()}</div>
    <div class="widget-titulo">${diasSemana[agora.getDay()]}</div>
    <div class="widget-sub">${esc(sub)}</div>`;
}
function widgetSemanaHTML() {
  const hoje = diaChave();
  const curtos = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return cabecalhoWidget("semana") + Array.from({ length: 7 }, (_, i) => {
    const chave = somarDias(hoje, i);
    const d = dataDe(chave);
    const n = tarefasDoDia(chave).length;
    return `<div class="widget-semana-dia${i === 0 ? " hoje" : ""}">
      <span class="widget-semana-nome">${i === 0 ? "hoje" : curtos[d.getDay()]}</span>
      <span class="widget-semana-num">${d.getDate()}</span>
      <span class="widget-semana-qtd">${n ? n + (n > 1 ? " tarefas" : " tarefa") : ""}</span>
    </div>`;
  }).join("");
}
function widgetJournalHTML() {
  const entradas = journal();
  const ultima = entradas[0];
  return cabecalhoWidget("journal") +
    (ultima ? `<div class="widget-journal-texto">${esc(String(ultima.texto).length > 180 ? String(ultima.texto).slice(0, 180).trimEnd() + "…" : ultima.texto)}</div>
      <div class="widget-sub">${esc(ultima.quando || "")}</div>
      ${String(ultima.texto).length > 180 ? `<button class="widget-acao" data-home-rota="rotina/journal">Continuar lendo</button>` : ""}`
      : widgetVazio("Nenhuma entrada.")) +
    `<button class="widget-acao" data-home-nova-entrada>+ Nova entrada</button>`;
}
const WIDGET_HTML = {
  captura: widgetCapturaHTML, saldo: widgetSaldoHTML, objetivo: widgetObjetivoHTML,
  transacoes: widgetTransacoesHTML, agora: widgetAgoraHTML,
  hoje: widgetHojeHTML, habito: widgetHabitoHTML,
  calendario: widgetCalendarioHTML, semana: widgetSemanaHTML, journal: widgetJournalHTML
};
let assinaturaHomeAtual = "";
function assinaturaHome() {
  const cru = k => { try { return localStorage.getItem("synapse:" + k) || ""; } catch { return ""; } };
  const blocos = blocosHome();
  return [blocos.join(","), homeEditando, homeEscolhendo, diaChave(),
    blocos.includes("agora") ? Math.floor(Date.now() / 60000) : "",
    cru("tarefas"), cru("objetivos"), cru("habitos"), cru("journal"),
    cru("capturas"), cru("financas")].join("|");
}
function cabecalhoHome(titulo, acao, rotuloAcao) {
  const agora = new Date();
  const dias = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
    "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const kick = titulo === "Home."
    ? `${dias[agora.getDay()]} · ${agora.getDate()} de ${meses[agora.getMonth()]}` : "Home";
  return `<div class="home-topo">
    <div><div class="kick">${kick}</div><h1 class="big home-titulo">${titulo}</h1></div>
    ${acao ? `<button class="home-editar" id="${acao}">${rotuloAcao}</button>` : ""}
  </div>`;
}
function marcaWidget(tipo) {
  const hoje = new Date();
  const curtos = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  switch (tipo) {
    case "saldo": {
      const f = financas();
      return f.configResumo.privadoAtivo ? "R$ •••"
        : `R$ ${brl(finSaldoTotal(f)).split(",")[0]}<span class="mini-sub">prev. ${brl(finSaldoPrevistoMes(f, finMesAtual())).split(",")[0]}</span>`;
    }
    case "objetivo": {
      const o = objetivos()[0];
      const pct = o && o.meta > 0 ? Math.min(100, Math.round(o.guardado / o.meta * 100)) : 0;
      return `${pct}%<span class="mini-sub">anel</span>`;
    }
    case "transacoes":
      return `<span class="widget-ponto" style="background:#34d399"></span><span class="widget-ponto" style="background:#f87171"></span><span class="mini-sub">últimas</span>`;
    case "agora": {
      const principal = ocorrenciasAgora()[0];
      return principal
        ? `${principal.t.hora}<span class="mini-sub">${principal.estado === "Próxima tarefa" ? "próxima" : principal.estado.toLowerCase()}</span>`
        : `—<span class="mini-sub">agora</span>`;
    }
    case "hoje": return `${tarefasDoDia(diaChave()).length}<span class="mini-sub">hoje</span>`;
    case "habito": {
      const h = habitos().find(x => !x.arquivado && String(x.nome || "").trim());
      return `${h ? sequencia(h) : "—"}<span class="mini-sub">sequência</span>`;
    }
    case "calendario": return `${hoje.getDate()}<span class="mini-sub">${curtos[hoje.getDay()]}</span>`;
    case "semana": return `7<span class="mini-sub">dias</span>`;
    case "captura": return `+<span class="mini-sub">capturar</span>`;
    case "journal": return `—<span class="mini-sub">entrada</span>`;
    default: return "";
  }
}
function telaEscolherWidgets() {
  const opcoesHTML = () => {
    const ativos = blocosHome();
    const q = homeBuscaWidget.trim().toLowerCase();
    const combina = tipo => {
      const w = WIDGETS_HOME[tipo];
      return !q || `${w.nome} ${w.grupo} ${w.desc}`.toLowerCase().includes(q);
    };
    const html = GRUPOS_WIDGETS.map(grupo => {
      const tipos = Object.keys(WIDGETS_HOME)
        .filter(t => WIDGETS_HOME[t].grupo === grupo && combina(t));
      if (!tipos.length) return "";
      return `<div class="widget-grupo">
        <div class="widget-area">${grupo}</div>
        ${tipos.map(tipo => {
          const w = WIDGETS_HOME[tipo], jaTem = ativos.includes(tipo);
          return `<div class="widget-opcao${jaTem ? " ja-tem" : ""}">
            <div class="widget-marca">${marcaWidget(tipo)}</div>
            <div class="widget-opcao-texto">
              <span class="widget-opcao-nome">${w.nome}</span>
              <span class="widget-sub">${w.desc}</span>
            </div>
            <span class="widget-tamanho">${w.tamanho === "meio" ? "Meio" : "Inteiro"}</span>
            <button class="widget-por" data-widget-adicionar="${tipo}" ${jaTem ? "disabled" : ""}
              aria-label="${jaTem ? w.nome + " já está na Home" : "Adicionar " + w.nome}">${jaTem ? "✓" : "+"}</button>
          </div>`;
        }).join("")}
      </div>`;
    }).join("");
    return html || `<div class="vazio">Nenhum widget com esse nome.</div>`;
  };
  app.innerHTML = cabecalhoHome("Widgets.", "home-voltar-editar", "Voltar") + `
    <input class="widget-busca" id="widget-busca" type="search" 
      value="${esc(homeBuscaWidget)}" autocomplete="off" aria-label="Buscar widget">
    <div id="widget-opcoes">${opcoesHTML()}</div>`;
  $("#home-voltar-editar").addEventListener("click", () => {
    homeEscolhendo = false; homeBuscaWidget = ""; telaHome();
  });
  const busca = $("#widget-busca"), caixa = $("#widget-opcoes");
  busca.addEventListener("input", () => {
    homeBuscaWidget = busca.value;
    caixa.innerHTML = opcoesHTML();
    caixa.classList.remove("troca"); void caixa.offsetWidth; caixa.classList.add("troca");
  });
  caixa.addEventListener("click", e => {
    const b = e.target.closest("[data-widget-adicionar]");
    if (!b || b.disabled) return;
    const tipo = b.dataset.widgetAdicionar;
    salvarBlocosHome([...blocosHome(), tipo]);
    vibrar("sucesso");
    homeEscolhendo = false; homeBuscaWidget = "";
    telaHome({ entrar: tipo });
  });
}
function ligarArrastoWidgets() {
  app.querySelectorAll("[data-widget-alca]").forEach(alca => {
    alca.addEventListener("keydown", e => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const lista = blocosHome();
      const i = lista.indexOf(alca.dataset.widgetAlca);
      const j = i + (e.key === "ArrowUp" ? -1 : 1);
      if (i < 0 || j < 0 || j >= lista.length) return;
      const antes = flipCapturar(".home-widget", "widget");
      [lista[i], lista[j]] = [lista[j], lista[i]];
      salvarBlocosHome(lista); vibrar("leve"); telaHome({ flipAntes: antes });
      const nova = app.querySelector(`[data-widget-alca="${alca.dataset.widgetAlca}"]`);
      if (nova) nova.focus();
    });
    alca.addEventListener("pointerdown", e => {
      const secao = alca.closest(".home-widget");
      if (!secao) return;
      e.preventDefault();
      const tipo = alca.dataset.widgetAlca;
      const inicioY = e.clientY, inicioX = e.clientX;
      const secoes = [...app.querySelectorAll(".home-widget")];
      const slots = secoes.map(s => s.getBoundingClientRect());
      let arrastou = false, raf = 0, ultimoEv = null, destinoAtual = -1;
      secao.classList.add("arrastando");
      try { alca.setPointerCapture(e.pointerId); } catch {}
      const destinoDe = ev => {
        const outros = secoes.filter(s => s !== secao);
        const lista = blocosHome().filter(t => t !== tipo);
        let destino = lista.length;
        for (const o of outros) {
          const r = slots[secoes.indexOf(o)];
          const cy = r.top + r.height / 2, cx = r.left + r.width / 2;
          if (ev.clientY < cy - 24 || (Math.abs(ev.clientY - cy) <= 24 && ev.clientX < cx)) {
            destino = lista.indexOf(o.dataset.widget); break;
          }
        }
        return destino;
      };
      const abrirEspaco = destino => {
        if (destino === destinoAtual) return;
        destinoAtual = destino;
        const ordem = blocosHome().filter(t => t !== tipo);
        ordem.splice(destino, 0, tipo);
        secoes.forEach(s => {
          if (s === secao) return;
          const de = secoes.indexOf(s), para = ordem.indexOf(s.dataset.widget);
          const dx = slots[para].left - slots[de].left;
          const dy = slots[para].top - slots[de].top;
          s.style.transform = (dx || dy) ? `translate3d(${dx}px,${dy}px,0)` : "";
        });
      };
      const pintar = () => {
        raf = 0; if (!ultimoEv) return;
        const dy = ultimoEv.clientY - inicioY, dx = ultimoEv.clientX - inicioX;
        secao.style.transform = `translate3d(${dx}px,${dy}px,0) rotate(-1.4deg)`;
        abrirEspaco(destinoDe(ultimoEv));
      };
      const mover = ev => {
        if (Math.abs(ev.clientY - inicioY) + Math.abs(ev.clientX - inicioX) > 6) arrastou = true;
        ultimoEv = ev;
        if (!raf) raf = requestAnimationFrame(pintar);
      };
      const soltar = ev => {
        alca.removeEventListener("pointermove", mover);
        alca.removeEventListener("pointerup", soltar);
        alca.removeEventListener("pointercancel", soltar);
        cancelAnimationFrame(raf);
        if (!arrastou) {
          secao.classList.remove("arrastando"); secao.style.transform = "";
          secoes.forEach(s => { s.style.transform = ""; });
          return;
        }
        const antes = flipCapturar(".home-widget", "widget");
        const lista = blocosHome().filter(t => t !== tipo);
        lista.splice(destinoDe(ev), 0, tipo);
        salvarBlocosHome(lista);
        vibrar("leve");
        telaHome({ flipAntes: antes });
      };
      alca.addEventListener("pointermove", mover);
      alca.addEventListener("pointerup", soltar);
      alca.addEventListener("pointercancel", soltar);
    });
  });
}
function telaHome(opcoes = {}) {
  if (!opcoes || typeof opcoes !== "object" || (!opcoes.flipAntes && !opcoes.entrar)) opcoes = {};
  const scrollAntes = app.scrollTop;
  const semEntrada = entradaHomeFeita || entradaHomeJaTocou;
  app.className = "home" + (semEntrada ? " sem-entrada" : "");
  if (!semEntrada) {
    entradaHomeJaTocou = true;
    setTimeout(() => {
      entradaHomeFeita = true;
      if (app.classList.contains("home")) app.classList.add("sem-entrada");
    }, 620);
  }
  assinaturaHomeAtual = assinaturaHome();
  if (homeEscolhendo) { telaEscolherWidgets(); return; }
  const blocos = blocosHome();
  app.innerHTML = cabecalhoHome(homeEditando ? "Editar." : "Home.",
      homeEditando ? "home-concluir" : "home-editar-btn",
      homeEditando ? "Concluir" : "Editar") + `
    <div class="home-widgets">
      ${blocos.map((tipo, i) => `
        <section class="home-widget widget-${tipo} tamanho-${WIDGETS_HOME[tipo].tamanho}${homeEditando ? " editavel" : ""}${opcoes.entrar === tipo ? " widget-novo" : ""}"
          data-widget="${tipo}" style="--i:${i}">
          ${homeEditando ? `<button class="widget-tirar" data-widget-tirar="${tipo}" aria-label="Tirar ${WIDGETS_HOME[tipo].nome} da Home">−</button>` : ""}
          ${WIDGET_HTML[tipo]()}
        </section>`).join("")}
    </div>
    ${homeEditando ? `<button class="widget-adicionar" id="widget-adicionar">+ Adicionar widget</button>` : ""}`;
  app.scrollTop = scrollAntes;
  if (opcoes.flipAntes) flipAplicar(opcoes.flipAntes, ".home-widget", "widget");
  /* sequência do hábito conta até o valor novo */
  const seqEl = app.querySelector("[data-home-seq]");
  if (seqEl) animarNumero(seqEl, homeSeqAnterior ?? Number(seqEl.textContent) ?? 0);
  const btnEditar = $("#home-editar-btn");
  if (btnEditar) btnEditar.addEventListener("click", () => {
    const antes = flipCapturar(".home-widget", "widget");
    homeEditando = true; vibrar("leve"); telaHome({ flipAntes: antes });
  });
  const btnConcluir = $("#home-concluir");
  if (btnConcluir) btnConcluir.addEventListener("click", () => {
    const antes = flipCapturar(".home-widget", "widget");
    homeEditando = false; vibrar("leve"); telaHome({ flipAntes: antes });
  });
  const btnAdicionar = $("#widget-adicionar");
  if (btnAdicionar) btnAdicionar.addEventListener("click", () => { homeEscolhendo = true; telaHome(); });
  app.querySelectorAll("[data-widget-tirar]").forEach(b =>
    b.addEventListener("click", () => {
      const tipo = b.dataset.widgetTirar;
      const secao = b.closest(".home-widget");
      const antes = flipCapturar(".home-widget", "widget");
      vibrar("leve");
      const concluir = () => {
        salvarBlocosHome(blocosHome().filter(t => t !== tipo));
        telaHome({ flipAntes: antes });
      };
      if (secao && !semMotion()) {
        secao.classList.add("widget-saindo");
        setTimeout(concluir, 240);
      } else concluir();
    }));
  if (homeEditando) { ligarArrastoWidgets(); return; }
  app.querySelectorAll("[data-home-rota]").forEach(b =>
    b.addEventListener("click", () => { location.hash = "#/" + b.dataset.homeRota; }));
  app.querySelectorAll("[data-tipo]").forEach(b =>
    b.addEventListener("click", () => abrirCaptura(b.dataset.tipo)));
  const verPensamentos = app.querySelector("[data-home-pensamentos]");
  if (verPensamentos) verPensamentos.addEventListener("click", () => { location.hash = "#/rotina/journal"; });
  app.querySelectorAll("[data-home-tarefa]").forEach(b =>
    b.addEventListener("click", () => abrirDetalheTarefa(b.dataset.homeTarefa, telaHome,
      { ocorrencia: b.dataset.homeOcorrencia || "" })));
  app.querySelectorAll("[data-home-concluir]").forEach(b =>
    b.addEventListener("click", () => concluirTarefa(b.dataset.homeConcluir, telaHome, b)));
  app.querySelectorAll("[data-home-agora-concluir]").forEach(b =>
    b.addEventListener("click", () => concluirTarefa(b.dataset.homeAgoraConcluir, telaHome, null)));
  app.querySelectorAll("[data-home-agora-adiar]").forEach(b =>
    b.addEventListener("click", () => adiarTarefa(b.dataset.homeAgoraAdiar, "amanha", telaHome)));
  app.querySelectorAll("[data-home-nova-tarefa]").forEach(b =>
    b.addEventListener("click", () => abrirTarefa("", {}, telaHome)));
  const criarObjetivo = app.querySelector("[data-home-criar-objetivo]");
  if (criarObjetivo) criarObjetivo.addEventListener("click", () => abrirCriarObjetivo(telaHome));
  const novoHabito = app.querySelector("[data-home-novo-habito]");
  if (novoHabito) novoHabito.addEventListener("click", () => abrirHabito("", telaHome));
  app.querySelectorAll("[data-home-habito-marcar]").forEach(b =>
    b.addEventListener("click", () => {
      const hoje = diaChave();
      const lista = habitos(); const h = lista.find(x => x.id === b.dataset.homeHabitoMarcar);
      if (!h) return;
      const seqAntes = sequencia(h);
      const feitoAntes = habitoFeitoNoDia(h, hoje);
      if (habitoQuantitativo(h)) { abrirRegistroHabito(h, hoje, telaHome); return; }
      alternarHabitoHoje(h);
      salvarHabitos(lista); vibrar("sucesso");
      /* atualiza só o widget vivo: sequência conta, texto troca, sem redesenho */
      const seqDepois = sequencia(h);
      homeSeqAnterior = seqDepois;
      const secao = b.closest(".home-widget");
      if (!secao || !secao.querySelector("[data-home-seq]") || b.closest(".widget-habito-extra")) { telaHome(); return; }
      const feito = habitoFeitoNoDia(h, hoje);
      animarNumero(secao.querySelector("[data-home-seq]"), seqDepois, { de: seqAntes });
      const sub = secao.querySelector("[data-home-habito-sub]");
      if (sub) sub.textContent = (feito ? "feito hoje" : "pendente hoje") +
        (seqDepois > 1 ? ` · ${seqDepois} ${h.freqTipo === "vezes" ? "semanas" : "dias"} seguidos` : "");
      b.textContent = feito ? "Desmarcar hoje" : "+ Marcar hoje";
      pulso(secao.querySelector("[data-home-seq]"));
      assinaturaHomeAtual = assinaturaHome();
    }));
  app.querySelectorAll("[data-home-habito-mais]").forEach(b =>
    b.addEventListener("click", () => {
      const h = habitos().find(x => x.id === b.dataset.homeHabitoMais);
      if (h) abrirRegistroHabito(h, diaChave(), telaHome);
    }));
  const novaEntrada = app.querySelector("[data-home-nova-entrada]");
  if (novaEntrada) novaEntrada.addEventListener("click", () => abrirEscreverJournal(telaHome));
  if (blocos.includes("transacoes")) ligarFinTransacoes(financas(), telaHome);
}
/* o relógio muda o dia e os dados mudam por sync: redesenha direto,
   sem replay da animação de entrada e sem sair do modo Editar */
setInterval(() => {
  if (folhaAberta || drawer.classList.contains("on") || homeEditando || homeEscolhendo) return;
  if (typeof rotaAtual !== "function" || rotaAtual() !== "home") return;
  if (assinaturaHome() !== assinaturaHomeAtual) telaHome();
}, 30000);

/* ===== tarefas completas + calendário + hábitos completos — 28/12 =====
   Sem Pomodoro, sem Matriz, sem contagem regressiva por enquanto. Dados locais. */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function diaChave(d = new Date()) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function dataDe(chave) { const [a, m, d] = chave.split("-").map(Number); return new Date(a, m - 1, d, 12); }
function somarDias(chave, n) { const d = dataDe(chave); d.setDate(d.getDate() + n); return diaChave(d); }
function fmtData(chave) {
  if (!chave) return "sem data";
  const hoje = diaChave();
  if (chave === hoje) return "hoje";
  if (chave === somarDias(hoje, 1)) return "amanhã";
  if (chave === somarDias(hoje, -1)) return "ontem";
  const d = dataDe(chave);
  const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const dias = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return `${dias[d.getDay()]} · ${d.getDate()} ${meses[d.getMonth()]}`;
}
const PRIORIDADES = { alta: "Alta", media: "Média", baixa: "Baixa", nenhuma: "Nenhuma" };
const RECORRENCIAS = { nenhuma: "Não repete", diaria: "Todo dia", "dias-uteis": "Dias úteis", semanal: "Toda semana", mensal: "Todo mês", anual: "Todo ano", "apos-concluir": "Após concluir" };

/* lembretes múltiplos personalizados (tarefa: minutos antes; hábito: horários) */
function lembretesTarefa(t) {
  let lista = Array.isArray(t.lembretes) ? t.lembretes : null;
  if (!lista) lista = (t.lembrete === "" || t.lembrete === null || t.lembrete === undefined) ? [] : [t.lembrete];
  return [...new Set(lista.map(Number).filter(n => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b);
}
function rotuloLembreteMin(m) {
  m = Number(m);
  if (m === 0) return "Na hora";
  if (m < 60) return m + " min antes";
  if (m % 10080 === 0) return (m / 10080) + (m === 10080 ? " semana antes" : " semanas antes");
  if (m % 1440 === 0) return (m / 1440) + (m === 1440 ? " dia antes" : " dias antes");
  if (m % 60 === 0) return (m / 60) + (m === 60 ? " hora antes" : " horas antes");
  return Math.floor(m / 60) + "h " + (m % 60) + "min antes";
}
function lembretesHabito(h) {
  let lista = Array.isArray(h.lembretes) ? h.lembretes : null;
  if (!lista) lista = h.lembrete ? [h.lembrete] : [];
  return [...new Set(lista.filter(x => /^\d{2}:\d{2}$/.test(x)))].sort();
}


/* v141 listas: cor editável mora no item da coleção listas-tarefas
   (sync/backup já carregam a coleção inteira); cor tinge a caixa e o
   ponto das tarefas da lista e os pontos do calendário. */
const CORES_LISTA = ["#ffd60a", "#30d158", "#64d2ff", "#bf5af2",
  "#ff6482", "#ff9f0a", "#ff453a", "#f5f5f7"];
function listasTarefas() {
  let listas = store.get("listas-tarefas", null);
  if (!Array.isArray(listas) || !listas.length) { listas = [{ id: "entrada", nome: "Entrada" }]; store.set("listas-tarefas", listas); }
  return listas.filter(l => l && l.id && l.nome).map(l =>
    CORES_LISTA.includes(l.cor) ? l : { ...l, cor: "" });
}
function listasVisiveis() { return listasTarefas().filter(l => !l.arquivada); }
function salvarListas(l) { store.set("listas-tarefas", l); }
function nomeLista(id) { const l = listasTarefas().find(x => x.id === id); return l ? l.nome : "Entrada"; }
function corLista(id) {
  const l = listasTarefas().find(x => x.id === id);
  return l && CORES_LISTA.includes(l.cor) ? l.cor : "";
}

function novaTarefaBase(p = {}) {
  const base = Object.assign({
    id: uid(), titulo: "", notas: "", lista: "entrada", pai: "",
    data: "", hora: "", fim: "", prioridade: "nenhuma",
    checklist: [], recorrencia: "nenhuma", intervalo: 1, recorrenciaFim: "", recorrenciaRestantes: 0, diaAncora: 0, historicoOcorrencias: [],
    serieId: "", ocorrenciaDe: "", ocorrenciaOriginal: "", serieDesde: "", ocorrenciasExcluidas: [],
    lembrete: "", lembretes: [], persistente: false, feito: false, feitoEm: "", ordem: Date.now(), lembreteDisparado: "", lembretesDisparados: []
  }, p);
  base.id = String(base.id || uid());
  base.titulo = String(base.titulo ?? ""); base.notas = String(base.notas ?? "");
  base.lista = String(base.lista || "entrada"); base.pai = String(base.pai || "");
  /* hora/data fora do formato não entra crua no HTML nem no alarme:
     fallback vazio pra tela, original preservado (política v132) */
  if (base.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(base.hora)) {
    base.horaOriginalInvalido = base.hora; base.hora = "";
  }
  if (base.fim && !/^([01]\d|2[0-3]):[0-5]\d$/.test(base.fim)) {
    base.fimOriginalInvalido = base.fim; base.fim = "";
  }
  if (base.data && !/^\d{4}-\d{2}-\d{2}$/.test(base.data)) {
    base.dataOriginalInvalido = base.data; base.data = "";
  }
  if (!Array.isArray(base.checklist)) base.checklist = [];
  base.persistente = !!base.persistente;
  base.lembretes = lembretesTarefa(base);
  base.lembrete = base.lembretes.length ? String(base.lembretes[0]) : "";
  if (!Array.isArray(base.lembretesDisparados)) base.lembretesDisparados = base.lembreteDisparado ? [base.lembreteDisparado] : [];
  /* v141 escopo de recorrencia: serieId liga serie/excecao/continuacao;
     ocorrenciasExcluidas e o EXDATE da serie (dia destacado, pulado ou
     concluido fora da ancora). Campo vazio nao persiste: tarefa comum
     segue byte a byte como na v140 e a versao antiga preserva os campos
     (Object.assign) ao sincronizar, so nao os interpreta. */
  base.ocorrenciasExcluidas = [...new Set((Array.isArray(base.ocorrenciasExcluidas)
    ? base.ocorrenciasExcluidas : []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || "")))].sort();
  if (!base.ocorrenciasExcluidas.length) delete base.ocorrenciasExcluidas;
  for (const campo of ["serieId", "ocorrenciaDe", "ocorrenciaOriginal", "serieDesde"]) {
    if (base[campo]) base[campo] = String(base[campo]); else delete base[campo];
  }
  return base;
}
function tarefas() {
  let lista = store.get("tarefas", null);
  if (Array.isArray(lista)) return lista.filter(t => t && typeof t === "object").map(t => novaTarefaBase(t));
  /* migração da rotina antiga (hoje/amanhã/semana), sem perder nada */
  const antiga = store.get("rotina", null);
  const hoje = diaChave(), amanha = somarDias(hoje, 1);
  if (antiga) {
    lista = [];
    (antiga.hoje || []).forEach(i => lista.push(novaTarefaBase({ titulo: i.nome, notas: i.quando || "", data: hoje, feito: !!i.feito })));
    (antiga.amanha || []).forEach(i => lista.push(novaTarefaBase({ titulo: i.nome, notas: i.quando || "", data: amanha, feito: !!i.feito })));
    (antiga.semana || []).forEach(i => lista.push(novaTarefaBase({ titulo: i.nome, notas: i.quando || "", feito: !!i.feito })));
  } else {
    lista = [];
  }
  store.set("tarefas", lista);
  return lista;
}
function salvarTarefas(l) { store.set("tarefas", l); agendarAlarmesNativos(); }

/* ===== subtarefas aninhadas estilo TickTick: pai > filha > neta... =====
   Qualquer tarefa pode ser pai de várias; subtarefa é tarefa de verdade
   (data, prioridade, lembretes próprios), não item de checklist. */
function mapaTarefas(todas) { return new Map(todas.map(t => [t.id, t])); }
let _indiceFilhas = null, _indiceFilhasDe = null;
function indiceFilhas(todas) {
  if (_indiceFilhasDe === todas) return _indiceFilhas;
  const idx = new Map();
  for (const t of todas) {
    if (!t.pai) continue;
    if (!idx.has(t.pai)) idx.set(t.pai, []);
    idx.get(t.pai).push(t);
  }
  for (const lista of idx.values()) lista.sort((a, b) => (a.ordem - b.ordem) || a.titulo.localeCompare(b.titulo));
  _indiceFilhas = idx; _indiceFilhasDe = todas;
  return idx;
}
function filhasDe(todas, id) { return indiceFilhas(todas).get(id) || []; }
function descendentesDe(todas, id) {
  const idx = indiceFilhas(todas);
  const saida = [], vistos = new Set([id]), fila = [id];
  while (fila.length) {
    const atual = fila.shift();
    for (const f of idx.get(atual) || []) {
      if (vistos.has(f.id)) continue;
      vistos.add(f.id); saida.push(f); fila.push(f.id);
    }
  }
  return saida;
}
function ancestraisDe(todas, t) {
  const mapa = mapaTarefas(todas), saida = [], vistos = new Set([t.id]);
  let atual = t;
  while (atual && atual.pai && mapa.has(atual.pai) && !vistos.has(atual.pai)) {
    atual = mapa.get(atual.pai); vistos.add(atual.id); saida.unshift(atual);
  }
  return saida;
}
function progressoSubtarefas(todas, t) {
  const desc = descendentesDe(todas, t.id);
  return { feitas: desc.filter(x => x.feito).length, total: desc.length };
}
/* recolhidas: preferência do aparelho, não sincroniza */
function tarefasRecolhidas() {
  try { const v = JSON.parse(localStorage.getItem("synapse:tarefas-recolhidas") || "[]"); return new Set(Array.isArray(v) ? v : []); }
  catch { return new Set(); }
}
/* expandir/recolher: o ramo mora no DOM (.sub-arvore) e só a classe
   muda no elemento vivo — chevron gira, itens animam só ao abrir */
/* v141: expandir/recolher subtarefas em FLIP. Abrir: a classe sai de
   uma vez, o miolo desliza de dentro do recorte e os vizinhos descem
   em transform. Fechar: o ramo segura a altura até o fim (miolo sobe
   e some, vizinhos sobem pro lugar final) e só então colapsa, no
   mesmo quadro em que os transforms saem. Toque repetido assenta o
   movimento anterior e parte do lugar visual atual. */
const arvorePendente = new WeakMap();
function alternarArvoreFlip(arvore, abrindo) {
  if (!arvore) return;
  const pai = arvore.parentElement;
  const irmaos = pai ? [...pai.children] : [];
  const antes = irmaos.map(n => n.getBoundingClientRect().top);
  const pend = arvorePendente.get(arvore);
  if (pend) {
    clearTimeout(pend.timer);
    pend.anims.forEach(a => { try { a.cancel(); } catch {} });
    if (pend.fechando) arvore.classList.add("fechada");
    arvorePendente.delete(arvore);
  }
  if (semMotion() || !arvore.animate) {
    arvore.classList.toggle("fechada", !abrindo); return;
  }
  const dur = abrindo ? 320 : 260;
  const inner = arvore.querySelector(".sub-arvore-inner");
  const h = inner ? inner.getBoundingClientRect().height ||
    arvore.getBoundingClientRect().height : 0;
  /* layout final medido uma vez; fechando, o ramo volta a ocupar o
     espaço até o movimento terminar */
  arvore.classList.toggle("fechada", !abrindo);
  const final = irmaos.map(n => n.getBoundingClientRect().top);
  if (!abrindo) arvore.classList.remove("fechada");
  const layout = irmaos.map(n => n.getBoundingClientRect().top);
  const anims = [];
  irmaos.forEach((n, i) => {
    if (n === arvore) return;
    const de = antes[i] - layout[i], para = final[i] - layout[i];
    if (Math.abs(de - para) < .5) return;
    promover(n, "transform", dur + 80);
    anims.push(n.animate(
      [{ transform: `translate3d(0,${de}px,0)` },
       { transform: `translate3d(0,${para}px,0)` }],
      { duration: dur, easing: CURVA_FLIP, fill: "forwards" }));
  });
  if (inner && h) {
    promover(inner, "transform,opacity", dur + 80);
    anims.push(inner.animate(abrindo
      ? [{ transform: `translate3d(0,${-h}px,0)`, opacity: 0 },
         { transform: "translate3d(0,0,0)", opacity: 1 }]
      : [{ transform: "translate3d(0,0,0)", opacity: 1 },
         { transform: `translate3d(0,${-h}px,0)`, opacity: 0 }],
      { duration: dur, easing: CURVA_FLIP, fill: "forwards" }));
  }
  const assentar = () => {
    arvorePendente.delete(arvore);
    if (!abrindo) arvore.classList.add("fechada");
    anims.forEach(a => { try { a.cancel(); } catch {} });
  };
  arvorePendente.set(arvore,
    { fechando: !abrindo, anims, timer: setTimeout(assentar, dur + 40) });
}
function alternarRecolhida(id) {
  const conj = tarefasRecolhidas();
  if (conj.has(id)) conj.delete(id); else conj.add(id);
  try { localStorage.setItem("synapse:tarefas-recolhidas", JSON.stringify([...conj])); } catch {}
}
/* monta a árvore visível: quem combina com a vista + ancestrais (contexto)
   + descendentes de quem combina (subtarefa aparece dentro do pai) */
function arvoreTarefasHTML(todas) {
  const mapa = mapaTarefas(todas);
  const combinam = todas.filter(tarefaCombinaVista);
  const combinamIds = new Set(combinam.map(t => t.id));
  const temporal = !tarefaBusca && ["hoje", "amanha", "atrasadas"].includes(tarefaVista);
  const estrita = temporal || (!tarefaBusca && tarefaVista === "sem-data");
  const incluidas = new Set();
  for (const t of combinam) {
    incluidas.add(t.id);
    if (tarefaBusca) ancestraisDe(todas, t).forEach(a => incluidas.add(a.id));
    if (temporal) descendentesDe(todas, t.id).forEach(d => {
      /* filha sem data é plano do dia da mãe: não some da vista */
      if (!d.data && (!d.feito || mostrarConcluidas)) incluidas.add(d.id);
    });
    else if (!estrita && !tarefaBusca) descendentesDe(todas, t.id).forEach(d => {
      if (tarefaVista === "concluidas" ? d.feito : (!d.feito || mostrarConcluidas))
        incluidas.add(d.id);
    });
  }
  const recolhidas = tarefasRecolhidas();
  let idx = 0;
  const visitados = new Set();
  function ramo(t, nivel) {
    if (visitados.has(t.id)) return "";
    visitados.add(t.id);
    const filhas = filhasDe(todas, t.id).filter(f => incluidas.has(f.id) && !visitados.has(f.id) && !(estrita && combinamIds.has(f.id) && !combinamIds.has(t.id)));
    let html = itemTarefaHTML(t, idx++, todas, nivel, { arvore: true, temFilhas: filhas.length > 0, recolhida: recolhidas.has(t.id), maeRef: estrita && !!t.pai });
    if (filhas.length) {
      html += `<div class="sub-arvore${recolhidas.has(t.id) ? " fechada" : ""}" data-sub-arvore="${esc(t.id)}"><div class="sub-arvore-inner">` +
        filhas.map(f => ramo(f, nivel + 1)).join("") + `</div></div>`;
    }
    return html;
  }
  const emCiclo = t => { const v = new Set(); let a = t;
    while (a && a.pai && mapa.has(a.pai)) { if (v.has(a.pai)) return true;
      v.add(a.id); a = mapa.get(a.pai); } return false; };
  const raizes = ordenarTarefas(todas.filter(t => incluidas.has(t.id) &&
    (!t.pai || !incluidas.has(t.pai) || !mapa.has(t.pai) || emCiclo(t) || (estrita && combinamIds.has(t.id) && !combinamIds.has(t.pai)))));
  let html = raizes.map(t => ramo(t, 0)).join("");
  /* ciclo/órfão que escapou da raiz nunca some da tela */
  for (const t of ordenarTarefas(todas.filter(x => incluidas.has(x.id) && !visitados.has(x.id))))
    html += ramo(t, 0);
  return { html, total: incluidas.size };
}

/* recorrente ocorre nos dias seguintes mesmo antes de concluir a de hoje:
   rotina diária de hoje também aparece amanhã (vista Amanhã e calendário) */
function ocorreEm(t, chave) {
  if (Array.isArray(t.ocorrenciasExcluidas) && t.ocorrenciasExcluidas.includes(chave))
    return false; /* dia destacado/pulado/concluido fora da serie */
  if (!t.data || !chave || chave < t.data) return t.data === chave;
  if (t.recorrenciaFim && chave > t.recorrenciaFim) return false;
  if (!t.recorrencia || t.recorrencia === "nenhuma" || t.recorrencia === "apos-concluir") return t.data === chave;
  const n = Math.max(1, Number(t.intervalo) || 1);
  const diff = Math.round((dataDe(chave) - dataDe(t.data)) / 86400000);
  if (t.recorrencia === "diaria") return diff % n === 0;
  if (t.recorrencia === "dias-uteis") {
    if ([0, 6].includes(dataDe(chave).getDay())) return false;
    let uteis = 0, d = t.data;
    while (d < chave) { d = somarDias(d, 1); if (![0, 6].includes(dataDe(d).getDay())) uteis++; }
    return uteis % n === 0;
  }
  if (t.recorrencia === "semanal") return diff % (7 * n) === 0;
  const a = dataDe(t.data), b = dataDe(chave);
  const ancora = Number(t.diaAncora) || a.getDate();
  const ultimo = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  if (b.getDate() !== Math.min(ancora, ultimo)) return false;
  if (t.recorrencia === "mensal") return ((b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth()) % n === 0;
  if (t.recorrencia === "anual") return b.getMonth() === a.getMonth() && (b.getFullYear() - a.getFullYear()) % n === 0;
  return t.data === chave;
}
let tarefaVista = "sem-data", tarefaBusca = "", tarefaListaFiltro = "todas", mostrarConcluidas = false, animarListaTarefas = false;
try {
  const _est = JSON.parse(localStorage.getItem("synapse:rotina-estado") || "{}");
  /* v139: padrão Sem data; estado antigo (sem versão) migra uma vez,
     escolha manual depois persiste */
  if (_est.versao >= 139 &&
      ["hoje","amanha","atrasadas","todas","sem-data","concluidas"].includes(_est.vista))
    tarefaVista = _est.vista;
  if (typeof _est.lista === "string") tarefaListaFiltro = _est.lista;
  mostrarConcluidas = !!_est.mostrarConcluidas;
} catch {}
function salvarEstadoRotina() {
  try { localStorage.setItem("synapse:rotina-estado", JSON.stringify({
    versao: 139, vista: tarefaVista, lista: tarefaListaFiltro, mostrarConcluidas,
    calModo: typeof calModo !== "undefined" ? calModo : "agenda" })); } catch {}
}
function tarefaCombinaVista(t) {
  const hoje = diaChave();
  if (tarefaBusca) {
    /* busca sem acento e atravessando listas e vistas (R12) */
    const q = normalizarBusca(tarefaBusca.trim());
    const texto = normalizarBusca([t.titulo, t.notas, nomeLista(t.lista), ...(t.checklist || []).map(c => c.texto)].join(" "));
    if (!texto.includes(q)) return false;
  } else if (tarefaListaFiltro !== "todas" && t.lista !== tarefaListaFiltro) return false;
  if (tarefaBusca) return true; /* busca atravessa as vistas */
  if (tarefaVista === "concluidas") return t.feito;
  if (t.feito && !mostrarConcluidas) return false;
  if (tarefaVista === "hoje") return ocorreEm(t, hoje) || emAndamentoDeOntem(t);
  if (tarefaVista === "amanha") return ocorreEm(t, somarDias(hoje, 1));
  if (tarefaVista === "atrasadas") return t.data && t.data < hoje && !t.feito;
  if (tarefaVista === "sem-data") return !t.data;
  return true;
}
function ordenarTarefas(lista) {
  const peso = { alta: 0, media: 1, baixa: 2, nenhuma: 3 };
  return [...lista].sort((a, b) =>
    (a.feito - b.feito) ||
    String(a.data || "9999").localeCompare(String(b.data || "9999")) ||
    ((a.hora ? 0 : 1) - (b.hora ? 0 : 1)) ||
    String(a.hora || "99").localeCompare(String(b.hora || "99")) ||
    (peso[a.prioridade] - peso[b.prioridade]) || (a.ordem - b.ordem));
}
/* meta do card: só o essencial — hora e ícones pequenos.
   Lista, "hoje", prioridade e recorrência por extenso poluem o
   card; no detalhe isso vai pros balõezinhos embaixo. */
const ICONES_META = {
  repete: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  sub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  checklist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  sino: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>'
};
function metaTarefaHTML(t, todas, opcoes = {}) {
  const partes = [];
  if (opcoes.maeRef && t.pai) {
    const mae = todas.find(x => x.id === t.pai);
    if (mae) partes.push(`<span class="meta-item meta-mae">em ${esc(mae.titulo)}</span>`);
  }
  const hoje = diaChave();
  if (t.data && t.data !== hoje) partes.push(`<span class="meta-item${!t.feito && t.data < hoje ? " meta-atrasada" : ""}">${esc(fmtData(t.data))}</span>`);
  if (t.hora) partes.push(`<span class="meta-item meta-hora">${esc(rotuloHorarioTarefa(t))}</span>`);
  if (t.recorrencia && t.recorrencia !== "nenhuma")
    partes.push(`<span class="meta-item meta-icone" title="Repete: ${esc(RECORRENCIAS[t.recorrencia].toLowerCase())}" aria-label="Repete ${esc(RECORRENCIAS[t.recorrencia].toLowerCase())}">${ICONES_META.repete}</span>`);
  const prog = progressoSubtarefas(todas, t);
  if (prog.total)
    partes.push(`<span class="meta-item meta-icone" title="Subtarefas ${prog.feitas} de ${prog.total}" aria-label="Subtarefas ${prog.feitas} de ${prog.total}">${ICONES_META.sub}<span>${prog.feitas}/${prog.total}</span></span>`);
  const cl = t.checklist || [];
  if (cl.length)
    partes.push(`<span class="meta-item meta-icone" title="Checklist ${cl.filter(c => c.feito).length} de ${cl.length}" aria-label="Checklist ${cl.filter(c => c.feito).length} de ${cl.length}">${ICONES_META.checklist}<span>${cl.filter(c => c.feito).length}/${cl.length}</span></span>`);
  const lems = lembretesTarefa(t);
  if (lems.length)
    partes.push(`<span class="meta-item meta-icone" title="Lembrete ${esc(lems.map(m => rotuloLembreteMin(m).toLowerCase()).join(", "))}" aria-label="Lembrete ${esc(lems.map(m => rotuloLembreteMin(m).toLowerCase()).join(", "))}">${ICONES_META.sino}${lems.length > 1 ? `<span>${lems.length}</span>` : ""}</span>`);
  return partes.length ? `<span class="quando meta-linha">${partes.join("")}</span>` : "";
}
function pontoPrioridade(t) {
  return t.prioridade && t.prioridade !== "nenhuma" && !t.feito
    ? `<span class="prio-ponto pri-${t.prioridade}" title="Prioridade ${esc(PRIORIDADES[t.prioridade].toLowerCase())}" aria-label="Prioridade ${esc(PRIORIDADES[t.prioridade].toLowerCase())}"></span>` : "";
}
function itemTarefaHTML(t, idx, todas, nivel = 0, opcoes = {}) {
  const cor = corLista(t.lista);
  return `
  <div data-item-id="${esc(t.id)}" class="item tarefa-item pri-${t.prioridade} ${t.feito ? "feito" : ""} ${nivel ? "filha" : ""} ${t.prioridade === "alta" && !t.feito ? "prio-alta-item" : ""} ${cor ? "com-cor-lista" : ""}" style="--i:${Math.min(idx, 8)};--nivel:${Math.min(nivel, 5)}${cor ? ";--cor-lista:" + cor : ""}">
    <button class="marca tarefa-marca" data-marcar="${esc(t.id)}"${opcoes.ocorrencia ? ` data-marcar-ocorrencia="${esc(opcoes.ocorrencia)}"` : ""} aria-label="${t.feito ? "Desmarcar" : "Concluir"} ${esc(t.titulo)}">${t.feito ? "✓" : ""}</button>
    <button class="tarefa-abrir" data-abrir="${esc(t.id)}"${opcoes.ocorrencia ? ` data-abrir-ocorrencia="${esc(opcoes.ocorrencia)}"` : ""}>
      <span class="nome"><span class="nome-texto">${esc(t.titulo)}</span></span>
      ${metaTarefaHTML(t, todas, opcoes)}
    </button>
    ${opcoes.arvore && opcoes.temFilhas ? `
    <span class="tarefa-acoes-arvore">
      <button class="tarefa-recolher ${opcoes.recolhida ? "recolhida" : ""}" data-recolher="${esc(t.id)}" aria-expanded="${!opcoes.recolhida}" aria-label="${opcoes.recolhida ? "Expandir" : "Recolher"} subtarefas de ${esc(t.titulo)}">${iconeSeta("baixo")}</button>
    </span>` : ""}
  </div>`;
}
let _aoMudarTarefas = null, _delegacaoTarefas = false;
function ligarItensTarefa(aoMudar) {
  _aoMudarTarefas = aoMudar;
  if (_delegacaoTarefas) return;
  _delegacaoTarefas = true;
  app.addEventListener("click", e => {
    const marcar = e.target.closest("[data-marcar]");
    if (marcar) {
      /* calendario em dia futuro: marca aquela ocorrencia, nao a ancora.
         Hoje/atrasada segue o concluir de sempre (ancora avanca). */
      const occ = marcar.dataset.marcarOcorrencia || "";
      const alvo = occ ? tarefas().find(x => x.id === marcar.dataset.marcar) : null;
      if (alvo && occ > diaChave() && occ !== alvo.data && ocorrenciaValida(alvo, occ))
        concluirOcorrencia(alvo.id, occ, _aoMudarTarefas);
      else concluirTarefa(marcar.dataset.marcar, _aoMudarTarefas, marcar);
      return;
    }
    const recolher = e.target.closest("[data-recolher]");
    if (recolher) {
      vibrar("leve");
      const id = recolher.dataset.recolher;
      const item = recolher.closest(".tarefa-item");
      const arvore = item && item.nextElementSibling &&
        item.nextElementSibling.dataset.subArvore === id ? item.nextElementSibling : null;
      if (!arvore) { /* sem ramo vivo (ex.: calendário): caminho antigo */
        alternarRecolhida(id);
        if (_aoMudarTarefas) _aoMudarTarefas();
        return;
      }
      const abrindo = arvore.classList.contains("fechada");
      alternarRecolhida(id);
      recolher.classList.toggle("recolhida", !abrindo);
      recolher.setAttribute("aria-expanded", String(abrindo));
      recolher.setAttribute("aria-label",
        (recolher.getAttribute("aria-label") || "")
          .replace(/^(Expandir|Recolher)/, abrindo ? "Recolher" : "Expandir"));
      alternarArvoreFlip(arvore, abrindo);
      return;
    }
    const abrir = e.target.closest("[data-abrir]");
    if (abrir) {
      /* filtro Hoje/Amanha: o dia da vista e a ocorrencia em foco */
      let occ = abrir.dataset.abrirOcorrencia || "";
      if (!occ && (tarefaVista === "hoje" || tarefaVista === "amanha")) {
        const alvo = tarefas().find(x => x.id === abrir.dataset.abrir);
        const diaVista = tarefaVista === "hoje" ? diaChave() : somarDias(diaChave(), 1);
        if (alvo && ocorrenciaValida(alvo, diaVista)) occ = diaVista;
      }
      abrirDetalheTarefa(abrir.dataset.abrir, _aoMudarTarefas, { ocorrencia: occ });
    }
  });
}
function proximaDataRecorrenteBruta(t, baseData = "") {
  const n = Math.max(1, Number(t.intervalo) || 1);
  if (t.recorrencia === "apos-concluir") return somarDias(diaChave(), n);
  const base = baseData || t.data || diaChave();
  if (t.recorrencia === "diaria") return somarDias(base, n);
  if (t.recorrencia === "dias-uteis") {
    let d = base, faltam = n;
    while (faltam > 0) { d = somarDias(d, 1); if (![0, 6].includes(dataDe(d).getDay())) faltam--; }
    return d;
  }
  if (t.recorrencia === "semanal") return somarDias(base, 7 * n);
  const d = dataDe(base);
  const diaOriginal = Number(t.diaAncora) || d.getDate();
  if (t.recorrencia === "mensal") d.setMonth(d.getMonth() + n, 1);
  if (t.recorrencia === "anual") d.setFullYear(d.getFullYear() + n, d.getMonth(), 1);
  const ultimoDia = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(diaOriginal, ultimoDia));
  return diaChave(d);
}
function proximaDataRecorrente(t, baseData = "") {
  /* dia excluido (destacado/pulado/concluido) nunca vira a ancora:
     concluir e pular saltam por cima dele sem consumir restantes
     de novo (a conta ja saiu quando o dia saiu da serie). */
  const excluidas = Array.isArray(t.ocorrenciasExcluidas) ? t.ocorrenciasExcluidas : [];
  let proxima = proximaDataRecorrenteBruta(t, baseData);
  let guarda = 0;
  while (excluidas.includes(proxima) && guarda++ < 366)
    proxima = t.recorrencia === "apos-concluir"
      ? somarDias(proxima, Math.max(1, Number(t.intervalo) || 1))
      : proximaDataRecorrenteBruta(t, proxima);
  return proxima;
}

/* ===== v141: editar recorrente com escopo =====
   Modelo (sem colecao nova, sync na colecao tarefas de sempre):
   - Todos: edita o objeto da serie no lugar (comportamento v140).
     Excecao ja destacada e dia ja excluido nao voltam pra serie.
   - So este dia: a ocorrencia vira tarefa propria (recorrencia
     nenhuma, ocorrenciaDe/ocorrenciaOriginal apontam pra serie) e o
     dia entra em ocorrenciasExcluidas da serie (EXDATE). Calendario,
     Home, filtro e lembretes leem ocorreEm/ocorrenciasEntre, entao o
     dia aparece uma vez so, ja com os campos editados, e o lembrete
     dele sai da excecao. Se era a ancora, a serie avanca pra proxima
     ocorrencia (subtarefas da ocorrencia renascem como no concluir)
     ou encerra se era a ultima.
   - Este e os proximos: serie nova (serieDesde) a partir do dia, com
     fim/restantes/excluidas futuras herdados; a original e truncada
     na vespera (recorrenciaFim) e encerra de vez se o dia era a
     ancora. Historico fica na original.
   Subtarefa da ocorrencia (mesma data da ancora/do dia, ou sem data)
   acompanha o destino: clonada com estado preservado se o dia e a
   ancora, zerada se e futuro (como renasce no concluir); no corte na
   ancora ela e movida, nao clonada. Subtarefa com data propria e
   planejamento dela: fica na serie original, intacta (regra v132).
   restantes = ocorrencias que a serie ainda produz, ancora incluida,
   excluidas fora. Dia que sai da serie consome 1 se estava na conta. */
function ehRecorrenteEditavel(t) {
  return !!(t && !t.feito && t.data && t.recorrencia && t.recorrencia !== "nenhuma");
}
function ocorrenciaValida(t, chave) {
  return !!(t && /^\d{4}-\d{2}-\d{2}$/.test(chave || "") && chave >= t.data &&
    ocorreEm(t, chave));
}
function contarOcorrenciasAntes(t, ocorrencia) {
  let conta = 0, chave = t.data, guarda = 0;
  while (chave && chave < ocorrencia && guarda++ < 5000) {
    if (ocorreEm(t, chave)) conta++;
    chave = somarDias(chave, 1);
  }
  return conta;
}
function subtarefaDaOcorrencia(f, ancora, ocorrencia) {
  return !f.data || f.data === ancora || f.data === ocorrencia;
}
function clonarSubarvoreOcorrencia(lista, origem, novoPaiId, ancora, ocorrencia, preservarEstado) {
  for (const f of filhasDe(lista, origem.id)) {
    if (!subtarefaDaOcorrencia(f, ancora, ocorrencia)) continue;
    const clone = novaTarefaBase({ ...f, id: uid(), pai: novoPaiId,
      data: f.data ? ocorrencia : "",
      feito: preservarEstado ? !!f.feito : false,
      feitoEm: preservarEstado ? (f.feitoEm || "") : "",
      checklist: (f.checklist || []).map(c => ({ ...c, feito: preservarEstado ? !!c.feito : false })),
      lembretesDisparados: preservarEstado ? [...(f.lembretesDisparados || [])] : [],
      lembreteDisparado: preservarEstado ? (f.lembreteDisparado || "") : "",
      serieId: "", ocorrenciaDe: "", ocorrenciaOriginal: "", serieDesde: "" });
    lista.push(clone);
    clonarSubarvoreOcorrencia(lista, f, clone.id, ancora, ocorrencia, preservarEstado);
  }
}
function renascerSubtarefas(lista, t, ocorrencia, novaData) {
  descendentesDe(lista, t.id).forEach(d => {
    if (d.data && d.data !== ocorrencia) return;
    d.feito = false; d.feitoEm = "";
    if (d.data) { d.data = novaData; d.lembreteDisparado = ""; d.lembretesDisparados = []; }
    d.checklist = (d.checklist || []).map(c => ({ ...c, feito: false }));
  });
}
function encerrarSerie(t, ocorrencia) {
  t.feito = true; t.feitoEm = new Date().toISOString();
  if (ocorrencia) {
    const vespera = somarDias(ocorrencia, -1);
    if (!t.recorrenciaFim || vespera < t.recorrenciaFim) t.recorrenciaFim = vespera;
  }
}
function materializarEscopoRecorrencia(id, escopo, ocorrencia) {
  const lista = tarefas();
  const t = lista.find(x => x.id === id);
  if (!ehRecorrenteEditavel(t) || escopo === "todos") return id;
  const ancora = t.data;
  const dia = ocorrenciaValida(t, ocorrencia) ? ocorrencia : ancora;
  const serieId = t.serieId || t.id;
  t.serieId = serieId;
  const antes = contarOcorrenciasAntes(t, dia);
  const restantes = Math.max(0, Number(t.recorrenciaRestantes) || 0);
  const preservar = dia === ancora;
  const checklist = (t.checklist || []).map(c => ({ ...c, feito: preservar ? !!c.feito : false }));
  if (escopo === "este-dia") {
    const excecao = novaTarefaBase({ ...t, id: uid(), data: dia,
      recorrencia: "nenhuma", intervalo: 1, recorrenciaFim: "",
      recorrenciaRestantes: 0, diaAncora: 0, historicoOcorrencias: [],
      ocorrenciasExcluidas: [], serieId, ocorrenciaDe: serieId,
      ocorrenciaOriginal: dia, serieDesde: "", feito: false, feitoEm: "",
      lembretesDisparados: [...(t.lembretesDisparados || [])],
      ordem: (Number(t.ordem) || 0) + 0.001, checklist });
    lista.push(excecao);
    clonarSubarvoreOcorrencia(lista, t, excecao.id, ancora, dia, preservar);
    t.ocorrenciasExcluidas = [...new Set([...(t.ocorrenciasExcluidas || []), dia])].sort();
    if (restantes > 0 && antes < restantes) t.recorrenciaRestantes = restantes - 1;
    if (preservar) {
      const proxima = proximaDataRecorrente(t);
      if ((restantes > 0 && (antes >= restantes || t.recorrenciaRestantes <= 0)) ||
          (t.recorrenciaFim && proxima > t.recorrenciaFim)) encerrarSerie(t, dia);
      else { t.data = proxima; renascerSubtarefas(lista, t, dia, proxima); }
    }
    salvarTarefas(lista);
    return excecao.id;
  }
  /* este e os proximos */
  const nova = novaTarefaBase({ ...t, id: uid(), data: dia,
    historicoOcorrencias: [],
    ocorrenciasExcluidas: (t.ocorrenciasExcluidas || []).filter(d => d >= dia),
    serieId, ocorrenciaDe: "", ocorrenciaOriginal: "", serieDesde: dia,
    feito: false, feitoEm: "", lembretesDisparados: [...(t.lembretesDisparados || [])],
    ordem: (Number(t.ordem) || 0) + 0.001, checklist,
    recorrenciaRestantes: restantes > 0 ? Math.max(1, restantes - antes) : 0 });
  lista.push(nova);
  t.ocorrenciasExcluidas = (t.ocorrenciasExcluidas || []).filter(d => d < dia);
  if (!t.ocorrenciasExcluidas.length) delete t.ocorrenciasExcluidas;
  t.recorrenciaRestantes = restantes > 0 ? Math.min(antes, restantes) : 0;
  if (antes === 0) {
    /* nada da serie fica pra tras: subtarefa da ocorrencia muda de
       casa (na ancora com estado; em dia futuro, zerada e redatada) */
    for (const f of filhasDe(lista, t.id)) {
      if (!subtarefaDaOcorrencia(f, ancora, dia)) continue;
      f.pai = nova.id;
      if (!preservar) {
        if (f.data) f.data = dia;
        f.feito = false; f.feitoEm = "";
        f.checklist = (f.checklist || []).map(c => ({ ...c, feito: false }));
        descendentesDe(lista, f.id).forEach(d => {
          if (d.data && d.data !== ancora && d.data !== dia) return;
          if (d.data) d.data = dia;
          d.feito = false; d.feitoEm = "";
          d.checklist = (d.checklist || []).map(c => ({ ...c, feito: false }));
        });
      }
    }
    encerrarSerie(t, dia);
  } else {
    clonarSubarvoreOcorrencia(lista, t, nova.id, ancora, dia, false);
    const vespera = somarDias(dia, -1);
    if (!t.recorrenciaFim || vespera < t.recorrenciaFim) t.recorrenciaFim = vespera;
  }
  salvarTarefas(lista);
  return nova.id;
}
/* concluir/pular uma ocorrencia futura sem tocar a ancora: o dia sai
   da serie (EXDATE) e a conta de restantes anda junto. */
function tirarOcorrenciaDaSerie(id, ocorrencia, concluir) {
  const lista = tarefas();
  const t = lista.find(x => x.id === id);
  if (!ehRecorrenteEditavel(t) || !ocorrenciaValida(t, ocorrencia) ||
      ocorrencia === t.data) return null;
  const snapshot = JSON.stringify(lista);
  const antes = contarOcorrenciasAntes(t, ocorrencia);
  const restantes = Math.max(0, Number(t.recorrenciaRestantes) || 0);
  t.ocorrenciasExcluidas = [...new Set([...(t.ocorrenciasExcluidas || []), ocorrencia])].sort();
  if (restantes > 0 && antes < restantes) t.recorrenciaRestantes = restantes - 1;
  if (concluir)
    t.historicoOcorrencias = [...(t.historicoOcorrencias || []),
      { data: ocorrencia, feitoEm: new Date().toISOString() }].slice(-24);
  salvarTarefas(lista);
  return { t, snapshot };
}
function concluirOcorrencia(id, ocorrencia, aoMudar) {
  const r = tirarOcorrenciaDaSerie(id, ocorrencia, true);
  if (!r) return;
  toast("Tarefa concluída.", fmtData(ocorrencia) + (r.t.hora ? " · " + r.t.hora : ""),
    desfazerTarefas(r.snapshot, aoMudar));
  if (aoMudar) aoMudar();
}
function perguntarEscopoRecorrencia(t, ocorrencia, aoEscolher) {
  abrirSubPopup("Editar tarefa recorrente", caixa => {
    caixa.innerHTML = subRotuloHTML(fmtData(ocorrencia) + (t.hora ? " · " + t.hora : "")) + `
      <div class="sub-opcoes-lista">
        <button type="button" class="sub-opcao-lista" data-escopo-recorrencia="este-dia">Só este dia</button>
        <button type="button" class="sub-opcao-lista" data-escopo-recorrencia="proximos">Este e os próximos</button>
        <button type="button" class="sub-opcao-lista" data-escopo-recorrencia="todos">Todos</button>
        <button type="button" class="sub-opcao-lista" data-escopo-recorrencia="cancelar">Cancelar</button>
      </div>`;
    caixa.onclick = e => {
      const b = e.target.closest("[data-escopo-recorrencia]");
      if (!b) return;
      vibrar("leve"); fecharSubPopup();
      if (b.dataset.escopoRecorrencia === "cancelar") return;
      aposFecharSubPopup(() => aoEscolher(b.dataset.escopoRecorrencia));
    };
  });
}
const CHECK_SVG = '<svg class="marca-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.6 6.4 12 13 4.2"/></svg>';
let _concluirConfirmado = "";
function desfazerTarefas(snapshot, aoMudar) {
  let usado = false; /* desfazer vale uma vez: toque repetido não reaplica */
  return { rotulo: "Desfazer", fn: () => {
    if (usado) return; usado = true;
    salvarTarefas(JSON.parse(snapshot)); toast("Desfeito."); if (aoMudar) aoMudar();
  } };
}
function adiarTarefa(id, destino, aoMudar) {
  const lista = tarefas(); const t = lista.find(x => x.id === id); if (!t) return;
  const snapshot = JSON.stringify(lista);
  t.data = destino === "amanha" ? somarDias(diaChave(), 1)
    : destino === "+7" ? somarDias(t.data && t.data > diaChave() ? t.data : diaChave(), 7) : "";
  /* ancora nao pousa em dia excluido da serie (excecao mora la) */
  if (t.data && t.recorrencia && t.recorrencia !== "nenhuma" &&
      Array.isArray(t.ocorrenciasExcluidas) && t.ocorrenciasExcluidas.includes(t.data))
    t.data = proximaDataRecorrente(t, somarDias(t.data, -1));
  t.lembretesDisparados = []; t.lembreteDisparado = "";
  salvarTarefas(lista);
  toast("Tarefa adiada.", t.data ? fmtData(t.data) : "Sem data", desfazerTarefas(snapshot, aoMudar));
  if (aoMudar) aoMudar();
}
function pularOcorrencia(id, aoMudar, ocorrencia = "") {
  if (ocorrencia && ocorrencia > diaChave()) {
    const r = tirarOcorrenciaDaSerie(id, ocorrencia, false);
    if (r) {
      toast("Ocorrência pulada.", fmtData(ocorrencia), desfazerTarefas(r.snapshot, aoMudar));
      if (aoMudar) aoMudar();
      return;
    }
  }
  const lista = tarefas(); const t = lista.find(x => x.id === id);
  if (!t || !t.recorrencia || t.recorrencia === "nenhuma") return;
  const snapshot = JSON.stringify(lista);
  const proxima = proximaDataRecorrente(t);
  if ((t.recorrenciaRestantes > 0 && t.recorrenciaRestantes <= 1) || (t.recorrenciaFim && proxima > t.recorrenciaFim)) {
    t.feito = true; t.feitoEm = new Date().toISOString();
    toast("Série encerrada.", t.titulo, desfazerTarefas(snapshot, aoMudar));
  } else {
    if (t.recorrenciaRestantes > 0) t.recorrenciaRestantes--;
    t.data = proxima; t.lembretesDisparados = []; t.lembreteDisparado = "";
    toast("Ocorrência pulada.", "Próxima: " + fmtData(t.data), desfazerTarefas(snapshot, aoMudar));
  }
  salvarTarefas(lista); if (aoMudar) aoMudar();
}
/* modelos de tarefa: coleção própria sincronizada desde a v141
   (banco liberado pela migração v141; versão antiga ignora a coleção
   ao puxar e mantém os modelos locais dela). */
function modelosTarefas() { const l = store.get("modelos-tarefas", []); return Array.isArray(l) ? l : []; }
function salvarModeloTarefa(id) {
  const todas = tarefas(); const t = todas.find(x => x.id === id); if (!t) return;
  const arvore = [t, ...descendentesDe(todas, id)].map(x => ({ ...x, feito: false, feitoEm: "", lembretesDisparados: [], lembreteDisparado: "" }));
  const lista = modelosTarefas(); lista.unshift({ id: uid(), nome: t.titulo, tarefas: arvore });
  store.set("modelos-tarefas", lista); toast("Modelo salvo.", t.titulo);
}
function criarDeModelo(modeloId, aoMudar) {
  const m = modelosTarefas().find(x => x.id === modeloId); if (!m) return;
  const lista = tarefas(); const mapa = new Map();
  m.tarefas.forEach((orig, i) => {
    const novoId = uid(); mapa.set(orig.id, novoId);
    lista.push(novaTarefaBase({ ...orig, id: novoId, pai: orig.pai ? (mapa.get(orig.pai) || "") : "",
      data: "", feito: false, feitoEm: "", ordem: Date.now() + i,
      serieId: "", ocorrenciaDe: "", ocorrenciaOriginal: "", serieDesde: "",
      ocorrenciasExcluidas: [],
      checklist: (orig.checklist || []).map(c => ({ ...c, feito: false })) }));
  });
  salvarTarefas(lista); toast("Tarefa criada do modelo.", m.nome + " · sem data");
  if (aoMudar) aoMudar();
}
function concluirTarefa(id, aoMudar, el = null, depois = null) {
  const atual = tarefas().find(x => x.id === id);
  if (!atual) return;
  if (!atual.feito && (!atual.recorrencia || atual.recorrencia === "nenhuma") && _concluirConfirmado !== id) {
    const abertas = descendentesDe(tarefas(), id).filter(d => !d.feito);
    if (abertas.length) {
      abrirSubPopup("Subtarefas abertas", caixa => {
        caixa.innerHTML = `<p class="sub-nota">${abertas.length} subtarefa${abertas.length > 1 ? "s" : ""} aberta${abertas.length > 1 ? "s" : ""} em “${esc(atual.titulo)}”.</p>
          <div class="sub-opcoes-lista">
            <button type="button" class="sub-opcao-lista" data-mae="so">Concluir só esta</button>
            <button type="button" class="sub-opcao-lista" data-mae="tudo">Concluir tudo</button>
            <button type="button" class="sub-opcao-lista" data-mae="cancelar">Cancelar</button>
          </div>`;
        caixa.onclick = e => {
          const b = e.target.closest("[data-mae]"); if (!b) return;
          fecharSubPopup();
          if (b.dataset.mae === "cancelar") return;
          aposFecharSubPopup(() => {
            if (b.dataset.mae === "tudo") {
              const lista = tarefas();
              descendentesDe(lista, id).forEach(d => { if (!d.feito) { d.feito = true; d.feitoEm = new Date().toISOString(); } });
              salvarTarefas(lista);
            }
            _concluirConfirmado = id;
            concluirTarefa(id, aoMudar, null, depois);
            _concluirConfirmado = "";
          });
        };
      });
      return;
    }
  }
  const aplicarDados = () => {
    const snapshot = JSON.stringify(tarefas());
    const lista = tarefas();
    const t = lista.find(x => x.id === id);
    if (!t) return;
    if (!t.feito && t.recorrencia !== "nenhuma") {
      const ocorrencia = t.data;
      t.historicoOcorrencias = [...(t.historicoOcorrencias || []),
        { data: ocorrencia, feitoEm: new Date().toISOString() }].slice(-24);
      const proxima = proximaDataRecorrente(t);
      if ((t.recorrenciaRestantes > 0 && t.recorrenciaRestantes <= 1) ||
          (t.recorrenciaFim && proxima > t.recorrenciaFim)) {
        t.feito = true; t.feitoEm = new Date().toISOString();
        salvarTarefas(lista);
        toast("Série concluída.", t.titulo, desfazerTarefas(snapshot, aoMudar));
        return;
      }
      if (t.recorrenciaRestantes > 0) t.recorrenciaRestantes--;
      t.data = proxima;
      if (t.recorrencia !== "apos-concluir")
        while (t.data <= diaChave()) t.data = proximaDataRecorrente(t);
      t.checklist = (t.checklist || []).map(c => ({ ...c, feito: false }));
      /* filha com data própria diferente da ocorrência é planejamento
         dela: não reescrever data, estado nem checklist (modelo final
         da mãe recorrente segue decisão dele). Só renasce quem era da
         ocorrência (mesma data) ou passo sem data. */
      descendentesDe(lista, t.id).forEach(d => {
        if (d.data && d.data !== ocorrencia) return;
        d.feito = false; d.feitoEm = "";
        if (d.data) { d.data = t.data; d.lembreteDisparado = ""; d.lembretesDisparados = []; }
        d.checklist = (d.checklist || []).map(c => ({ ...c, feito: false }));
      });
      t.feitoEm = new Date().toISOString();
      /* disparados preservados: a chave é o instante do disparo, então
         o lembrete já tocado desta ocorrência não redispara e o da
         próxima (instante futuro) continua armado */
      salvarTarefas(lista);
      toast("Tarefa concluída.", "Próxima: " + fmtData(t.data) + (t.hora ? " · " + t.hora : ""),
        desfazerTarefas(snapshot, aoMudar));
    } else {
      t.feito = !t.feito;
      t.feitoEm = t.feito ? new Date().toISOString() : "";
      salvarTarefas(lista);
      if (t.feito) toast("Tarefa concluída.", t.titulo, desfazerTarefas(snapshot, aoMudar));
    }
  };
  const finalizar = () => { if (aoMudar) aoMudar(); if (depois) depois(); };
  const aplicar = () => { aplicarDados(); finalizar(); };
  const semMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (atual.feito || semMotion || !el) { aplicar(); return; }
  const item = el.closest ? el.closest(".tarefa-item,.det-sub,.widget-tarefa") : null;
  const marca = el.classList && el.classList.contains("marca") ? el
    : item && item.querySelector(".marca");
  if (!marca) {
    /* botão Concluir do detalhe: título risca e apaga, botão assenta */
    const det = el.closest && el.closest(".det");
    const titulo = det && det.querySelector(".det-titulo");
    if (!titulo || el.dataset.concluindo) { aplicar(); return; }
    el.dataset.concluindo = "1";
    titulo.classList.add("concluindo-nome");
    el.classList.add("concluindo-btn");
    setTimeout(aplicar, 320);
    return;
  }
  if (marca.dataset.concluindo) return;
  marca.dataset.concluindo = "1";
  marca.innerHTML = CHECK_SVG;
  marca.classList.add("concluindo");
  if (item) item.classList.add("concluindo");
  const saiDaVista = item && !item.classList.contains("det-sub") && !item.classList.contains("filha") &&
    (item.classList.contains("widget-tarefa") || !item.closest(".tk-lista") ||
      (!mostrarConcluidas && ["hoje", "amanha", "atrasadas", "sem-data"].includes(tarefaVista)));
  setTimeout(() => {
    if (!saiDaVista || !item.isConnected) { aplicar(); return; }
    aplicarDados(); /* dado entra no início da saída; redesenho só no fim */
    const arvore = item.nextElementSibling && item.nextElementSibling.classList.contains("sub-arvore")
      ? item.nextElementSibling : null;
    flipSair([item, arvore].filter(Boolean), finalizar, 300);
  }, 320);
}

/* v129: filtro das tarefas num subpop-up só — vista (Hoje, Amanhã,
   Atrasadas, Todas, Sem data, Concluídas) com contagem de cada uma e
   o mostrar/ocultar concluídas junto. Escolher fecha e a página
   redesenha já filtrada; o botão mostra a vista atual. */
function abrirFiltroTarefas(vistas, contagens) {
  abrirSubPopup("Filtrar", caixa => {
    const desenhar = () => {
      caixa.innerHTML = `
        ${subRotuloHTML("Mostrar")}
        <div class="sub-grupo tk-filtro-grupo">${vistas.map(([id, r]) =>
          `<button type="button" class="sub-opcao ${tarefaVista === id ? "on" : ""}"
            data-filtro-vista="${esc(id)}">${r}${contagens[id] ? ` <span class="tk-filtro-num">${contagens[id]}</span>` : ""}</button>`).join("")}
        </div>
        ${tarefaVista !== "concluidas" ? `
        ${subRotuloHTML("Concluídas na lista")}
        <div class="sub-grupo">
          <button type="button" class="sub-opcao ${!mostrarConcluidas ? "on" : ""}" data-filtro-conc="ocultar">Ocultar</button>
          <button type="button" class="sub-opcao ${mostrarConcluidas ? "on" : ""}" data-filtro-conc="mostrar">Mostrar</button>
        </div>` : ""}
        ${subProntoHTML()}`;
    };
    let pendente = false;
    const aplicarDepois = () => {
      if (pendente) return; pendente = true;
      aposFecharSubPopup(() => {
        if (typeof rotaAtual === "function" && rotaAtual() !== "rotina/tarefas") return;
        animarListaTarefas = true; telaTarefas();
      });
    };
    caixa.onclick = e => {
      const v = e.target.closest("[data-filtro-vista]");
      if (v) {
        tarefaVista = v.dataset.filtroVista; salvarEstadoRotina();
        caixa.querySelectorAll("[data-filtro-vista]").forEach(b =>
          b.classList.toggle("on", b === v));
        vibrar("leve"); fecharSubPopup(); aplicarDepois(); return;
      }
      const c = e.target.closest("[data-filtro-conc]");
      if (c) {
        mostrarConcluidas = c.dataset.filtroConc === "mostrar"; salvarEstadoRotina();
        caixa.querySelectorAll("[data-filtro-conc]").forEach(b =>
          b.classList.toggle("on", b === c));
        vibrar("leve"); aplicarDepois(); return;
      }
      if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
    };
    desenhar();
  });
}

function listaTarefasHTML(animar = false) {
  const arvore = arvoreTarefasHTML(tarefas());
  return arvore.total
    ? `<div class="lista tarefas-lista tk-lista${animar ? " lista-entra" : ""}">${arvore.html}</div>`
    : `<div class="tk-vazio"><div class="tk-vazio-circulo">${iconeCheck()}</div><p>${tarefaBusca ? "Nenhum resultado" : "Nada por aqui"}</p></div>`;
}
let indicadorListasPos = null;
function posicionarIndicadorListas(animar = true) {
  const caixa = app.querySelector(".tk-listas");
  const ind = caixa && caixa.querySelector(".tk-listas-indicador");
  const ativo = caixa && caixa.querySelector("[data-lista].on");
  if (!ind || !ativo) return;
  const x = ativo.offsetLeft, w = ativo.offsetWidth;
  if (!animar || semMotion() || !indicadorListasPos) {
    ind.style.transition = "none";
    ind.style.width = w + "px";
    ind.style.transform = `translate3d(${x}px,0,0)`;
    requestAnimationFrame(() => { ind.style.transition = ""; });
  } else {
    /* v141: largura troca de uma vez e quem anima é o scaleX junto
       do translate — width fora da transição (caminho quente) */
    ind.style.transition = "none";
    ind.style.width = w + "px";
    ind.style.transformOrigin = "0 50%";
    ind.style.transform =
      `translate3d(${indicadorListasPos.x}px,0,0) scaleX(${w ? indicadorListasPos.w / w : 1})`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      ind.style.transition = "";
      ind.style.transform = `translate3d(${x}px,0,0) scaleX(1)`;
    }));
  }
  indicadorListasPos = { x, w };
}
function telaTarefas() {
  const scrollAntes = app.scrollTop;
  app.className = "";
  const todas = tarefas();
  const hoje = diaChave();
  const naLista = t => tarefaListaFiltro === "todas" || t.lista === tarefaListaFiltro;
  const atrasadas = todas.filter(t => naLista(t) && !t.feito && t.data && t.data < hoje).length;
  /* v129: Hoje/Amanhã/etc. saem da página e moram num botão de
     filtro (ordem dele 30/12 16:33) — página de tarefas mais limpa */
  const amanha = somarDias(hoje, 1);
  const contagens = {
    hoje: todas.filter(t => naLista(t) && !t.feito && ocorreEm(t, hoje)).length,
    amanha: todas.filter(t => naLista(t) && !t.feito && ocorreEm(t, amanha)).length,
    atrasadas,
    todas: todas.filter(t => naLista(t) && !t.feito).length,
    "sem-data": todas.filter(t => naLista(t) && !t.feito && !t.data).length,
    concluidas: todas.filter(t => naLista(t) && t.feito).length
  };
  const vistas = [["hoje", "Hoje"], ["amanha", "Amanhã"], ["atrasadas", "Atrasadas"],
    ["todas", "Todas"], ["sem-data", "Sem data"], ["concluidas", "Concluídas"]];
  const vistaAtual = vistas.find(([id]) => id === tarefaVista) ||
    vistas.find(([id]) => id === "sem-data");
  const pendentesHoje = contagens.hoje;
  app.innerHTML = `
    <div class="tk-topo">
      <h1 class="tk-titulo">Tarefas</h1>
      ${pendentesHoje ? `<span class="tk-contagem">${pendentesHoje} hoje</span>` : ""}
    </div>
    <div class="tk-busca-linha">
      <div class="busca-caixa tk-busca">
        <span class="busca-icone" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg></span>
        <input id="t-busca" class="busca" type="search" autocomplete="off"  value="${esc(tarefaBusca)}" aria-label="Buscar tarefa, lista ou nota">
      </div>
      <button id="t-filtro" class="tk-filtro" aria-label="Filtrar tarefas, mostrando ${vistaAtual[1]}">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6.2 7.2V19l-3.6 2v-8.8L4 5z"/></svg>
        <span>${vistaAtual[1]}</span>
        ${atrasadas && tarefaVista !== "atrasadas" ? `<span class="tk-filtro-badge" aria-label="${atrasadas} atrasadas">${atrasadas}</span>` : ""}
        <svg class="tk-filtro-seta" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </button>
    </div>
    <div class="tabs listas-filtro tk-listas">
      <button data-lista="todas" class="${tarefaListaFiltro === "todas" ? "on" : ""}">Todas</button>
      ${listasVisiveis().map(l => `<button data-lista="${esc(l.id)}" class="${tarefaListaFiltro === l.id ? "on" : ""}">${l.cor ? `<span class="lista-ponto" style="background:${l.cor}" aria-hidden="true"></span>` : ""}${esc(l.nome)}</button>`).join("")}
      <button id="t-listas" class="lista-nova">+ Lista</button>
      <span class="tk-listas-indicador" aria-hidden="true"></span>
    </div>
    <div id="tk-lista-box">${listaTarefasHTML(animarListaTarefas)}</div>`;
  const busca = $("#t-busca"), caixaLista = $("#tk-lista-box");
  const atualizarLista = (animar = false) => {
    caixaLista.innerHTML = listaTarefasHTML(animar);
    if (!animar) {
      caixaLista.classList.remove("troca"); void caixaLista.offsetWidth;
      caixaLista.classList.add("troca");
    }
  };
  let buscaTimer = 0;
  busca.addEventListener("input", () => {
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => {
      if (busca.value === tarefaBusca) return;
      tarefaBusca = busca.value;
      atualizarLista(); /* só a lista; input vivo, sem refoco nem corte */
    }, 110);
  });
  animarListaTarefas = false;
  posicionarIndicadorListas(false);
  $("#t-filtro").addEventListener("click", () => abrirFiltroTarefas(vistas, contagens));
  app.querySelectorAll("[data-lista]").forEach(b => b.addEventListener("click", () => {
    if (tarefaListaFiltro === b.dataset.lista) return;
    tarefaListaFiltro = b.dataset.lista; salvarEstadoRotina();
    app.querySelectorAll("[data-lista]").forEach(x =>
      x.classList.toggle("on", x === b));
    posicionarIndicadorListas(true);
    atualizarLista(true);
  }));
  $("#t-listas").addEventListener("click", abrirListas);
  /* v123: pop-up conversa com a página — lista selecionada, vista e
     busca já entram preenchidas, sem selecionar de novo */
  definirFab({ id: "t-nova", rotulo: "Nova tarefa", classe: "tk-fab",
    acao: () => abrirTarefa("", {
      titulo: tarefaBusca.trim(),
      data: tarefaVista === "hoje" ? diaChave() : tarefaVista === "amanha" ? somarDias(diaChave(), 1) : "",
      lista: tarefaListaFiltro !== "todas" ? tarefaListaFiltro : "entrada"
    }, telaTarefas) });
  ligarItensTarefa(telaTarefas);
  app.scrollTop = scrollAntes;
}

function abrirListas() {
  const listas = listasTarefas();
  const modelos = modelosTarefas();
  const todas = tarefas();
  abrirFolha(`
    ${dockCabecalho("#ffd60a", "Tarefas")}
    <div class="dock-titulo-linha"><h2>Listas</h2></div>
    <div class="lista">${listas.map((l, i) => {
      const qtd = todas.filter(t => t.lista === l.id && !t.feito).length;
      return `
      <div class="item lista-item">
        <span class="lista-ponto grande" style="background:${l.cor || "#3a3a3c"}" aria-hidden="true"></span>
        <span class="nome">${esc(l.nome)}${l.arquivada ? ' <span class="quando">arquivada</span>' : ""}${l.id === "entrada" ? ' <span class="quando">padrão</span>' : ""}<span class="quando lista-qtd">${qtd} ${qtd === 1 ? "tarefa" : "tarefas"}</span></span>
      <span class="lista-acoes">
        ${i > 0 ? `<button data-lista-mover="${esc(l.id)}|-1" aria-label="Subir ${esc(l.nome)}">↑</button>` : ""}
        ${i < listas.length - 1 ? `<button data-lista-mover="${esc(l.id)}|1" aria-label="Descer ${esc(l.nome)}">↓</button>` : ""}
        <button data-lista-editar="${esc(l.id)}">Editar</button>
      </span></div>`; }).join("")}</div>
    <div class="form"><div><label for="l-nome">Nova lista</label>
    <input id="l-nome" autocomplete="off" aria-label="Nome da lista"></div></div>
    <button class="salvar" id="l-criar">Criar lista</button>
    ${modelos.length ? `<div class="dock-titulo-linha"><h2>Modelos</h2></div>
    <div class="lista">${modelos.map(m => `
      <div class="item"><span class="nome">${esc(m.nome)}</span>
      <button data-modelo-criar="${esc(m.id)}">Criar tarefa</button>
      <button class="mini-apagar" data-modelo-apagar="${esc(m.id)}" aria-label="Apagar modelo ${esc(m.nome)}">${iconeFechar()}</button></div>`).join("")}</div>` : ""}`, () => {
    $("#l-criar").addEventListener("click", () => {
      const nome = $("#l-nome").value.trim();
      if (!nome) { toast("Informe o nome."); return; }
      if (listasTarefas().some(l => normalizarBusca(l.nome) === normalizarBusca(nome))) {
        toast("Já existe uma lista com esse nome.", nome); return;
      }
      const l = listasTarefas();
      const usadas = new Set(l.map(x => x.cor));
      const cor = CORES_LISTA.find(c => !usadas.has(c)) || CORES_LISTA[l.length % CORES_LISTA.length];
      l.push({ id: uid(), nome, cor }); salvarListas(l);
      fecharFolha(); toast("Lista criada.", nome); aposFecharFolha(telaTarefas);
    });
    folhaConteudo.querySelectorAll("[data-lista-mover]").forEach(b => b.addEventListener("click", () => {
      const [id, dir] = b.dataset.listaMover.split("|");
      const l = listasTarefas(); const i = l.findIndex(x => x.id === id); const j = i + Number(dir);
      if (i < 0 || j < 0 || j >= l.length) return;
      [l[i], l[j]] = [l[j], l[i]]; salvarListas(l); vibrar("leve"); abrirListas();
    }));
    folhaConteudo.querySelectorAll("[data-modelo-criar]").forEach(b => b.addEventListener("click", () => {
      fecharFolha(); aposFecharFolha(() => criarDeModelo(b.dataset.modeloCriar, telaTarefas));
    }));
    folhaConteudo.querySelectorAll("[data-modelo-apagar]").forEach(b => b.addEventListener("click", () => {
      store.set("modelos-tarefas", modelosTarefas().filter(m => m.id !== b.dataset.modeloApagar));
      toast("Modelo apagado."); abrirListas();
    }));
    folhaConteudo.querySelectorAll("[data-lista-editar]").forEach(b =>
      b.addEventListener("click", () => editarLista(b.dataset.listaEditar)));
  }, null, { classe: "dock-area dock-listas", montarAntes: true });
}
/* editar lista: nome + cor; arquivar preservado; apagar exige
   escolher o destino das tarefas (mover pra Entrada ou apagar
   junto), nunca perda silenciosa — e Desfazer restaura tudo. */
function editarLista(id) {
  const alvo = listasTarefas().find(x => x.id === id); if (!alvo) return;
  const padrao = id === "entrada";
  let cor = alvo.cor || "";
  let nomeEditado = alvo.nome;
  abrirSubPopup("Editar lista", caixa => {
    const desenhar = () => {
      caixa.innerHTML = `
        ${padrao ? `<div class="sub-linhas"><div class="sub-linha"><span>Nome</span><strong>${esc(alvo.nome)} · padrão</strong></div></div>`
          : `<div class="form"><div><label for="l-editar-nome">Nome</label>
             <input id="l-editar-nome" autocomplete="off" value="${esc(nomeEditado)}"></div></div>`}
        <div class="sub-rotulo">Cor da lista</div>
        <div class="lista-cores" role="group" aria-label="Cor da lista">
          ${CORES_LISTA.map(c => `<button type="button" class="lista-cor ${cor === c ? "on" : ""}" data-lista-cor="${c}" style="background:${c}" aria-label="Cor ${c}" aria-pressed="${cor === c}"></button>`).join("")}
          <button type="button" class="lista-cor sem-cor ${!cor ? "on" : ""}" data-lista-cor="" aria-label="Sem cor" aria-pressed="${!cor}">∅</button>
        </div>
        ${padrao ? "" : `<div class="sub-opcoes-lista">
          <button type="button" class="sub-opcao-lista" data-lista-arquivar-editar>${alvo.arquivada ? "Desarquivar lista" : "Arquivar lista"}</button>
          <button type="button" class="sub-opcao-lista perigo" data-lista-apagar-editar>Apagar lista</button>
        </div>`}
        ${subProntoHTML()}`;
    };
    desenhar();
    caixa.onclick = e => {
      const corBtn = e.target.closest("[data-lista-cor]");
      if (corBtn) {
        const campoNome = caixa.querySelector("#l-editar-nome");
        if (campoNome) nomeEditado = campoNome.value;
        cor = corBtn.dataset.listaCor;
        const l = listasTarefas();
        const item = l.find(x => x.id === id); if (item) item.cor = cor;
        salvarListas(l); vibrar("leve"); desenhar(); return;
      }
      if (e.target.closest("[data-lista-arquivar-editar]")) {
        const l = listasTarefas();
        const item = l.find(x => x.id === id); if (!item) return;
        item.arquivada = !item.arquivada; salvarListas(l);
        if (item.arquivada && tarefaListaFiltro === id) { tarefaListaFiltro = "todas"; salvarEstadoRotina(); }
        fecharSubPopup(); toast(item.arquivada ? "Lista arquivada." : "Lista desarquivada.", item.nome);
        aposFecharSubPopup(abrirListas); return;
      }
      if (e.target.closest("[data-lista-apagar-editar]")) {
        apagarListaComDestino(id); return;
      }
      if (!e.target.closest("[data-sub-pronto]")) return;
      if (!padrao) {
        const nome = caixa.querySelector("#l-editar-nome").value.trim();
        if (!nome) { toast("Informe o nome."); return; }
        if (listasTarefas().some(l => l.id !== id && normalizarBusca(l.nome) === normalizarBusca(nome))) {
          toast("Já existe uma lista com esse nome.", nome); return;
        }
        const l = listasTarefas();
        const item = l.find(x => x.id === id);
        if (item) { item.nome = nome; item.cor = cor; }
        salvarListas(l); toast("Lista salva.", nome);
      }
      fecharSubPopup(); aposFecharSubPopup(abrirListas);
    };
  });
}
function apagarListaComDestino(id) {
  const nome = nomeLista(id);
  const dentro = tarefas().filter(t => t.lista === id);
  const qtd = dentro.length;
  abrirSubPopup("Apagar lista", caixa => {
    caixa.innerHTML = `
      <p class="sub-nota">${esc(nome)}${qtd
        ? " · " + qtd + (qtd === 1 ? " tarefa dentro." : " tarefas dentro.") +
          " Escolha o destino delas:"
        : " · nenhuma tarefa dentro."}</p>
      <div class="sub-opcoes-lista">
        ${qtd ? `<button type="button" class="sub-opcao-lista" data-apagar-destino="entrada">Mover ${qtd === 1 ? "a tarefa" : "as " + qtd + " tarefas"} pra Entrada e apagar a lista</button>
        <button type="button" class="sub-opcao-lista perigo" data-apagar-destino="junto">Apagar a lista e ${qtd === 1 ? "a tarefa" : "as " + qtd + " tarefas"} junto</button>`
        : `<button type="button" class="sub-opcao-lista perigo" data-apagar-destino="entrada">Apagar a lista</button>`}
        <button type="button" class="sub-opcao-lista" data-apagar-destino="cancelar">Cancelar</button>
      </div>`;
    caixa.onclick = e => {
      const b = e.target.closest("[data-apagar-destino]"); if (!b) return;
      const destino = b.dataset.apagarDestino;
      if (destino === "cancelar") { fecharSubPopup(); aposFecharSubPopup(() => editarLista(id)); return; }
      const snapListas = JSON.stringify(listasTarefas());
      const snapTarefas = JSON.stringify(tarefas());
      salvarListas(listasTarefas().filter(l => l.id !== id));
      if (destino === "junto") {
        const apagarIds = new Set(dentro.map(t => t.id));
        salvarTarefas(tarefas()
          .filter(t => !apagarIds.has(t.id))
          .map(t => apagarIds.has(t.pai) ? { ...t, pai: "", lista: "entrada" } : t));
      } else {
        salvarTarefas(tarefas().map(t => t.lista === id ? { ...t, lista: "entrada" } : t));
      }
      if (tarefaListaFiltro === id) { tarefaListaFiltro = "todas"; salvarEstadoRotina(); }
      fecharSubPopup(); fecharFolha();
      toast("Lista apagada.", destino === "junto" && qtd
        ? qtd + (qtd === 1 ? " tarefa apagada junto." : " tarefas apagadas junto.")
        : qtd ? "Tarefas movidas para Entrada." : nome,
        { rotulo: "Desfazer", fn: () => {
          salvarListas(JSON.parse(snapListas));
          salvarTarefas(JSON.parse(snapTarefas)); telaTarefas();
        }});
      aposFecharFolha(telaTarefas);
    };
  });
}

function abrirTarefa(id = "", preset = {}, aoMudar = telaTarefas, aoFechar = null, pilha = []) {
  /* v143: editar abre direto. Escopo só ao salvar (PRONTO) se algo
     relevante mudou — nunca ao tocar em Editar. */
  const alvoEscopo = id ? tarefas().find(t => t.id === id) : null;
  let escopoPendente = ehRecorrenteEditavel(alvoEscopo) && !preset.escopoResolvido;
  const diaEscopo = escopoPendente
    ? (ocorrenciaValida(alvoEscopo, preset.ocorrencia) ? preset.ocorrencia : alvoEscopo.data)
    : "";
  const todas = tarefas();
  let existente = id ? todas.find(t => t.id === id) : null;
  const { ocorrencia: _occPreset, escopoResolvido: _escPreset,
    aoEscopo: _aoEscopoPreset, ...presetLimpo } = preset;
  let t = existente || novaTarefaBase(presetLimpo);
  const proibidas = new Set([t.id, ...descendentesDe(todas, t.id).map(d => d.id)]);
  const maes = ordenarTarefas(todas.filter(x => !proibidas.has(x.id)));
  const rotuloPai = m => "— ".repeat(Math.min(ancestraisDe(todas, m).length, 4)) + m.titulo;
  const estado = {
    data: t.data || "", hora: t.hora || "", fim: t.fim || "",
    recorrencia: t.recorrencia || "nenhuma", intervalo: Math.max(1, Number(t.intervalo) || 1),
    recorrenciaFim: t.recorrenciaFim || "", recorrenciaRestantes: Math.max(0, Number(t.recorrenciaRestantes) || 0),
    lembretes: lembretesTarefa(t), persistente: !!t.persistente, prioridade: t.prioridade || "nenhuma",
    lista: t.lista || "entrada", pai: t.pai || "",
    checklist: (t.checklist || []).map(c => ({ texto: c.texto || "", feito: !!c.feito })),
    /* rascunhos de filha/irmã: {titulo, paiId, aposId}; viram tarefa
       de verdade no Enter/+ /entrar, sem data herdada */
    novasSubtarefas: []
  };
  let subtarefasExistentes = existente ? filhasDe(todas, t.id) : [];
  let persistirExterno = null;
  const caminhoArvore = existente ? ancestraisDe(todas, t) : [];
  let painelAberto = "";
  let mesVisivel = (estado.data || diaChave()).slice(0, 7);
  const LEMBRETES = [0, 5, 15, 30, 60, 120, 1440, 2880, 10080];
  let lembreteCustom = { qtd: 10, unidade: "min" };
  const rotulo = (ops, v) => (ops.find(([x]) => x === v) || ["", ""])[1];
  const capital = s => s ? s[0].toUpperCase() + s.slice(1) : s;

  abrirFolha(`
    <div class="tf${pilha.length ? " arvore-entra" : ""}">
    ${caminhoArvore.length ? `<nav class="arvore-caminho" aria-label="Caminho">${caminhoArvore.map(a =>
      `<button type="button" data-arvore-voltar="${esc(a.id)}" aria-label="Voltar para ${esc(a.titulo)}">${esc(a.titulo)}</button><span aria-hidden="true">›</span>`).join("")}<span class="arvore-atual">${esc(t.titulo)}</span></nav>`
      : dockCabecalho("#ffd60a", existente ? "Editar tarefa" : "Tarefa")}
    <textarea id="tf-titulo" class="tf-titulo" rows="1" autocomplete="off" aria-label="Nome da tarefa">${esc(t.titulo)}</textarea>
    <textarea id="tf-notas" class="tf-notas" rows="1" aria-label="Notas">${esc(t.notas)}</textarea>
    <div class="tf-chips" id="tf-chips"></div>
    <div class="tf-painel" id="tf-painel" hidden></div>
    <div class="dock-linhas" id="tf-dock-linhas"></div>
    <div class="tf-check">
      <div class="tf-check-topo"><span>Checklist</span><span id="tf-check-conta"></span></div>
      <div id="tf-check-itens"></div>
      <button type="button" class="tf-add-item" id="tf-add-item">+&nbsp; Item</button>
    </div>
    <div class="tf-check tf-subs">
      <div class="tf-check-topo"><span>Subtarefas</span><span id="tf-sub-conta"></span></div>
      <div id="tf-sub-existentes"></div>
      <div id="tf-sub-novas"></div>
      <button type="button" class="tf-add-item" id="tf-add-sub">+&nbsp; Subtarefa</button>
    </div>
    <button class="salvar tf-salvar" id="tf-salvar">PRONTO</button>
    ${existente ? `<div class="acoes"><button id="tf-duplicar">Duplicar</button><button id="tf-apagar">Apagar</button></div>` : ""}
    </div>`, () => {
    const chipsEl = $("#tf-chips"), painelEl = $("#tf-painel");

    function chipsHTML() {
      const defs = [
        ["data", "Data", estado.data ? capital(fmtData(estado.data)) : "Sem data"],
        ["hora", "Início", estado.hora || "Sem hora"],
        ["fim", "Fim", estado.fim ? estado.fim + (cruzaMeiaNoite(estado) ? " +1 dia" : "") : "—"],
        ["recorrencia", "Repete", estado.recorrencia === "nenhuma" ? "Não repete"
          : RECORRENCIAS[estado.recorrencia] + (estado.intervalo > 1 ? " · a cada " + estado.intervalo : "")],
        ["lembrete", "Lembretes", (!estado.lembretes.length ? "Sem lembrete"
          : estado.lembretes.length <= 2 ? estado.lembretes.map(rotuloLembreteMin).join(" · ")
          : estado.lembretes.length + " lembretes") + (estado.persistente && estado.lembretes.length ? " · persistente" : "")],
        ["prioridade", "Prioridade", PRIORIDADES[estado.prioridade]]
      ];
      /* v123 compacto limpo: chip no padrão some (mora no maximizar);
         chip fora do padrão/contexto aparece sozinho */
      const padrao = { fim: !estado.fim, recorrencia: estado.recorrencia === "nenhuma",
        prioridade: estado.prioridade === "nenhuma",
        hora: !estado.hora, lembrete: !estado.lembretes.length };
      return defs.map(([chave, nome, valor]) => `
        <button type="button" class="tf-chip ${padrao[chave] ? "padrao" : "contexto"} ${painelAberto === chave ? "on" : ""} ${chave === "prioridade" ? "pri-" + estado.prioridade : ""}" data-painel="${chave}" aria-expanded="${painelAberto === chave}">
          <span class="tf-chip-nome">${nome}</span><span class="tf-chip-valor">${esc(valor)}</span>
        </button>`).join("") +
        `<button type="button" class="tf-chip contexto" data-tf-mais><span class="tf-chip-valor">Mais</span></button>`;
    }
    function opcoesHTML(campo, ops) {
      return `<div class="tf-opcoes">${ops.map(([v, r]) =>
        `<button type="button" class="tf-opcao ${estado[campo] === v ? "on" : ""}" data-campo="${campo}" data-valor="${esc(v)}">${esc(r)}</button>`).join("")}</div>`;
    }
    function calendarioHTML() {
      const [ano, mes] = mesVisivel.split("-").map(Number);
      const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
      const primeiro = new Date(ano, mes - 1, 1, 12);
      const vazios = (primeiro.getDay() + 6) % 7;
      const total = new Date(ano, mes, 0).getDate();
      const hoje = diaChave();
      let dias = "";
      for (let i = 0; i < vazios; i++) dias += `<span></span>`;
      for (let d = 1; d <= total; d++) {
        const chave = ano + "-" + String(mes).padStart(2, "0") + "-" + String(d).padStart(2, "0");
        dias += `<button type="button" class="tf-dia ${chave === estado.data ? "on" : ""} ${chave === hoje ? "hoje" : ""}" data-dia="${chave}">${d}</button>`;
      }
      for (let i = vazios + total; i < 42; i++) dias += `<span></span>`;
      return `
        <div class="tf-opcoes">
          <button type="button" class="tf-opcao ${!estado.data ? "on" : ""}" data-dia="">Sem data</button>
          <button type="button" class="tf-opcao ${estado.data === hoje ? "on" : ""}" data-dia="${hoje}">Hoje</button>
          <button type="button" class="tf-opcao ${estado.data === somarDias(hoje, 1) ? "on" : ""}" data-dia="${somarDias(hoje, 1)}">Amanhã</button>
        </div>
        <div class="tf-mes-topo">
          <button type="button" data-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
          <span data-mes-rotulo>${meses[mes - 1]} ${ano}</span>
          <button type="button" data-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
        </div>
        <div class="tf-semana"><span>seg</span><span>ter</span><span>qua</span><span>qui</span><span>sex</span><span>sáb</span><span>dom</span></div>
        <div class="tf-mes">${dias}</div>`;
    }
    function horaHTML(campo) {
      const dur = estado.hora && estado.fim
        ? `<div class="tf-duracao" data-tf-duracao>Duração ${fmtDuracao(duracaoTarefaMin(estado))}${cruzaMeiaNoite(estado) ? " · termina no dia seguinte" : ""}</div>` : "";
      return dur + horarioHTML(estado[campo], "Sem " + (campo === "hora" ? "hora" : "fim"), campo);
    }
    function painelHTML() {
      if (painelAberto === "data") return calendarioHTML();
      if (painelAberto === "hora" || painelAberto === "fim") return horaHTML(painelAberto);
      if (painelAberto === "recorrencia") return opcoesHTML("recorrencia", Object.entries(RECORRENCIAS)) +
        (estado.recorrencia === "nenhuma" ? "" : `
        <div class="tf-intervalo"><span>A cada</span>
          <button type="button" data-intervalo="-1" aria-label="Diminuir">−</button>
          <strong>${estado.intervalo}</strong>
          <button type="button" data-intervalo="1" aria-label="Aumentar">+</button>
        </div>
        <div class="tf-intervalo"><span>Termina após</span>
          <button type="button" data-restantes="-1" aria-label="Diminuir">−</button>
          <strong>${estado.recorrenciaRestantes ? estado.recorrenciaRestantes + "x" : "nunca"}</strong>
          <button type="button" data-restantes="1" aria-label="Aumentar">+</button>
        </div>
        <button type="button" class="tf-add-item" data-recorrencia-fim>${estado.recorrenciaFim ? "Última ocorrência até " + fmtData(estado.recorrenciaFim) + " · trocar" : "+ Data da última ocorrência"}</button>`);
      if (painelAberto === "lembrete") return `
        ${estado.lembretes.length ? `<div class="lemb-ativos">${estado.lembretes.map(m =>
          `<button type="button" class="lemb-ativo" data-lembrete-remover="${m}">${rotuloLembreteMin(m)}<span aria-hidden="true">${iconeFechar()}</span></button>`).join("")}</div>` : ""}
        <div class="tf-opcoes">${LEMBRETES.map(m =>
          `<button type="button" class="tf-opcao ${estado.lembretes.includes(m) ? "on" : ""}" data-lembrete-toggle="${m}">${rotuloLembreteMin(m)}</button>`).join("")}</div>
        <div class="lemb-custom lemb-tipo">
          <span>Notificação</span>
          <div class="tf-opcoes">
            <button type="button" class="tf-opcao ${!estado.persistente ? "on" : ""}" data-notif-tipo="normal">Normal</button>
            <button type="button" class="tf-opcao ${estado.persistente ? "on" : ""}" data-notif-tipo="persistente">Persistente</button>
          </div>
        </div>
        <div class="lemb-custom">
          <span>Personalizado</span>
          <div class="tf-intervalo lemb-stepper">
            <button type="button" data-lembrete-qtd="-1" aria-label="Diminuir">−</button>
            <strong>${lembreteCustom.qtd}</strong>
            <button type="button" data-lembrete-qtd="1" aria-label="Aumentar">+</button>
          </div>
          <div class="tf-opcoes">${[["min", "min"], ["hora", "horas"], ["dia", "dias"]].map(([u, r]) =>
            `<button type="button" class="tf-opcao ${lembreteCustom.unidade === u ? "on" : ""}" data-lembrete-unidade="${u}">${r}</button>`).join("")}</div>
          <button type="button" class="tf-add-item lemb-adicionar" data-lembrete-adicionar>+&nbsp; Adicionar lembrete</button>
        </div>
`;
      if (painelAberto === "prioridade") return opcoesHTML("prioridade", Object.entries(PRIORIDADES));
      if (painelAberto === "lista") return opcoesHTML("lista", listasVisiveis().map(l => [l.id, l.nome]));
      if (painelAberto === "pai") return opcoesHTML("pai", [["", "Nenhuma, tarefa principal"], ...maes.map(m => [m.id, rotuloPai(m)])]);
      return "";
    }
    let painelRenderizado = null;
    function atualizarChips() {
      const html = chipsHTML();
      const botoes = chipsEl.querySelectorAll("[data-painel]");
      if (!botoes.length) { chipsEl.innerHTML = html; return; }
      const tmp = document.createElement("div"); tmp.innerHTML = html;
      const novos = tmp.querySelectorAll("[data-painel]");
      if (novos.length !== botoes.length) { chipsEl.innerHTML = html; return; }
      botoes.forEach((b, i) => {
        const n = novos[i];
        if (b.className !== n.className) b.className = n.className;
        b.setAttribute("aria-expanded", n.getAttribute("aria-expanded"));
        const valor = b.querySelector(".tf-chip-valor"), valorNovo = n.querySelector(".tf-chip-valor");
        if (valor && valorNovo && valor.textContent !== valorNovo.textContent) {
          valor.textContent = valorNovo.textContent; pulso(valor);
        }
      });
    }
    function atualizarLinhas() {
      const linhas = $("#tf-dock-linhas");
      if (!linhas) return;
      const notasTxt = ($("#tf-notas") ? $("#tf-notas").value.trim() : "");
      const totalSubs = subtarefasExistentes.length + estado.novasSubtarefas.filter(x => (x.titulo || "").trim()).length;
      const valores = {
        lista: nomeLista(estado.lista),
        notas: notasTxt ? notasTxt.slice(0, 42) : "Sem notas",
        checklist: estado.checklist.length ? estado.checklist.length + (estado.checklist.length === 1 ? " item" : " itens") : "Adicionar",
        subtarefas: totalSubs ? totalSubs + (totalSubs === 1 ? " subtarefa" : " subtarefas") : "Adicionar",
        pai: estado.pai ? (todas.find(m => m.id === estado.pai) || {}).titulo || "Principal" : "Principal",
        acoes: "Duplicar · Apagar"
      };
      const botoes = linhas.querySelectorAll("[data-sub-linha]");
      const esperado = ["lista", "pai", "notas", "checklist",
        ...(existente ? ["acoes"] : [])];
      if (botoes.length !== esperado.length ||
          [...botoes].some((b, i) => b.dataset.subLinha !== esperado[i])) {
        linhas.innerHTML = esperado.map(k => {
          const rotulo = { lista: "Lista", notas: "Notas", checklist: "Checklist",
            subtarefas: "Subtarefas", pai: "Subtarefa de", acoes: "Ações" }[k];
          return `<button type="button" class="dock-linha" data-sub-linha="${k}"><span>${rotulo}</span><strong>${esc(valores[k])}</strong></button>`;
        }).join("");
        return;
      }
      botoes.forEach(b => {
        const forte = b.querySelector("strong");
        const novo = valores[b.dataset.subLinha];
        if (forte && forte.textContent !== novo) { forte.textContent = novo; pulso(forte); }
      });
    }
    function animarAlturaPainel(mudar) {
      if (painelEl.hidden) { mudar(); return; }
      flipVizinhos(painelEl, mudar, 300);
    }
    function atualizarPainelVivo() {
      painelEl.querySelectorAll("[data-campo]").forEach(b =>
        b.classList.toggle("on", String(estado[b.dataset.campo]) === b.dataset.valor));
      painelEl.querySelectorAll("[data-dia]").forEach(b =>
        b.classList.toggle("on", b.dataset.dia === estado.data));
      painelEl.querySelectorAll("[data-lembrete-toggle]").forEach(b =>
        b.classList.toggle("on", estado.lembretes.includes(Number(b.dataset.lembreteToggle))));
      painelEl.querySelectorAll("[data-notif-tipo]").forEach(b =>
        b.classList.toggle("on", (b.dataset.notifTipo === "persistente") === estado.persistente));
      painelEl.querySelectorAll("[data-lembrete-unidade]").forEach(b =>
        b.classList.toggle("on", b.dataset.lembreteUnidade === lembreteCustom.unidade));
    }
    function desenhar(opcoes = {}) {
      atualizarChips();
      atualizarLinhas();
      /* v136: painel de chip aberto (calendário/teclado de hora) é
         camada: voltar fecha só ele, sem sair da tarefa nem da árvore */
      voltarInternoFolha = painelAberto ? () => {
        painelAberto = ""; atualizarChips(); desenhar(); return true;
      } : null;
      if (!painelAberto) {
        if (painelRenderizado !== null && !painelEl.hidden) {
          /* fecha de uma vez; o que está embaixo sobe em FLIP */
          flipVizinhos(painelEl, () => {
            painelEl.hidden = true; painelEl.innerHTML = "";
          }, 260, false);
        } else { painelEl.hidden = true; painelEl.innerHTML = ""; }
        painelRenderizado = null;
        return;
      }
      if (painelRenderizado === painelAberto && !opcoes.forcarPainel) {
        atualizarPainelVivo();
        return;
      }
      const primeiraAbertura = painelRenderizado === null;
      const montar = () => {
        painelEl.hidden = false;
        painelEl.innerHTML = `<div class="tf-painel-inner${primeiraAbertura ? " entra" : " troca"}">${painelHTML()}</div>`;
        painelRenderizado = painelAberto;
        if (painelAberto === "hora" || painelAberto === "fim") {
          const campo = painelAberto;
          ligarHorario(painelEl,
            novo => { estado[campo] = novo; atualizarChips(); },
            () => { painelAberto = ""; atualizarChips(); desenhar(); },
            () => { estado[campo] = ""; atualizarChips(); });
          requestAnimationFrame(() => painelEl.scrollIntoView({
            behavior: "auto", block: "start" }));
        }
      };
      if (primeiraAbertura) flipVizinhos(painelEl, montar, 320);
      else animarAlturaPainel(montar);
    }
    function trocarMesFormulario(dir) {
      const [a, m] = mesVisivel.split("-").map(Number);
      const d = new Date(a, m - 1 + dir, 1, 12);
      mesVisivel = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      const grade = painelEl.querySelector(".tf-mes");
      const rotulo = painelEl.querySelector("[data-mes-rotulo]");
      if (!grade) { desenhar({ forcarPainel: true }); return; }
      const tmp = document.createElement("div"); tmp.innerHTML = calendarioHTML();
      grade.innerHTML = tmp.querySelector(".tf-mes").innerHTML;
      if (rotulo) rotulo.textContent = tmp.querySelector("[data-mes-rotulo]").textContent;
      grade.classList.remove("mes-fwd", "mes-back"); void grade.offsetWidth;
      grade.classList.add(dir > 0 ? "mes-fwd" : "mes-back");
      atualizarPainelVivo();
    }
    function desenharChecklist(focarUltimo = false) {
      const feitos = estado.checklist.filter(c => c.feito).length;
      $("#tf-check-conta").textContent = estado.checklist.length ? feitos + " de " + estado.checklist.length : "";
      const caixa = $("#tf-check-itens");
      const linhas = caixa.querySelectorAll(".tf-item");
      if (linhas.length === estado.checklist.length) {
        /* mesmo tamanho: atualiza só o item tocado, sem recriar a lista */
        linhas.forEach((linha, i) => {
          const c = estado.checklist[i];
          linha.classList.toggle("feito", c.feito);
          const marca = linha.querySelector("[data-check-marca]");
          if (marca) marca.textContent = c.feito ? "✓" : "";
          const campo = linha.querySelector("[data-check-texto]");
          if (campo && document.activeElement !== campo && campo.value !== c.texto)
            campo.value = c.texto;
        });
      } else {
        caixa.innerHTML = estado.checklist.map((c, i) => `
        <div class="tf-item ${c.feito ? "feito" : ""}${focarUltimo && i === estado.checklist.length - 1 ? " novo" : ""}">
          <button type="button" class="tf-item-marca" data-check-marca="${i}" aria-label="Marcar item">${c.feito ? "✓" : ""}</button>
          <input data-check-texto="${i}" autocomplete="off" aria-label="Item" value="${esc(c.texto)}">
          <button type="button" class="tf-item-apagar" data-check-apagar="${i}" aria-label="Apagar item">${iconeFechar()}</button>
        </div>`).join("");
      }
      if (focarUltimo) {
        const campos = folhaConteudo.querySelectorAll("[data-check-texto]");
        const ultimo = campos[campos.length - 1];
        if (ultimo) ultimo.focus({ preventScroll: true });
      }
    }
    function desenharSubtarefas(foco = null) {
      /* árvore navegável no mesmo pop-up: filhas e netas em linhas
         editáveis, + cria filha, › entra, Enter cria irmã */
      const todasAgora = tarefas();
      subtarefasExistentes = existente ? filhasDe(todasAgora, t.id) : [];
      const total = subtarefasExistentes.length +
        estado.novasSubtarefas.filter(x => (x.titulo || "").trim()).length;
      $("#tf-sub-conta").textContent = total ? String(total) : "";
      const rascunhoHTML = (r, i, nivel) => `
        <div class="tf-item tf-sub-nova" style="--nivel:${Math.min(nivel, 5)}">
          <span class="tf-item-marca" aria-hidden="true"></span>
          <input data-sub-texto="${i}" autocomplete="off" aria-label="Nome da subtarefa" value="${esc(r.titulo)}">
          <button type="button" class="tf-item-apagar" data-sub-apagar="${i}" aria-label="Apagar subtarefa">${iconeFechar()}</button>
        </div>`;
      const ramoHTML = (sub, nivel) => {
        const filhas = filhasDe(todasAgora, sub.id);
        const prog = progressoSubtarefas(todasAgora, sub);
        let html = `
        <div class="tf-item tf-sub-existente ${sub.feito ? "feito" : ""}" style="--nivel:${Math.min(nivel, 5)}">
          <button type="button" class="tf-item-marca" data-sub-marcar="${esc(sub.id)}" aria-label="${sub.feito ? "Desmarcar" : "Concluir"} ${esc(sub.titulo)}">${sub.feito ? "✓" : ""}</button>
          <input data-sub-existente="${esc(sub.id)}" autocomplete="off" aria-label="Nome da subtarefa" value="${esc(sub.titulo)}">
          ${prog.total ? `<span class="tf-sub-prog">${prog.feitas}/${prog.total}</span>` : ""}
          <button type="button" class="tf-sub-mais" data-sub-filha="${esc(sub.id)}" aria-label="Nova subtarefa de ${esc(sub.titulo)}">+</button>
          <button type="button" class="tf-sub-entrar" data-sub-entrar="${esc(sub.id)}" aria-label="Entrar em ${esc(sub.titulo)}">›</button>
        </div>`;
        html += filhas.map(f => ramoHTML(f, nivel + 1)).join("");
        estado.novasSubtarefas.forEach((r, i) => {
          if (r.paiId === sub.id && !r.aposId) html += rascunhoHTML(r, i, nivel + 1);
        });
        estado.novasSubtarefas.forEach((r, i) => {
          if (r.aposId === sub.id) html += rascunhoHTML(r, i, nivel);
        });
        return html;
      };
      let html = subtarefasExistentes.map(sub => ramoHTML(sub, 0)).join("");
      estado.novasSubtarefas.forEach((r, i) => {
        if (!r.paiId && !r.aposId) html += rascunhoHTML(r, i, 0);
      });
      $("#tf-sub-existentes").innerHTML = html;
      $("#tf-sub-novas").innerHTML = "";
      if (foco !== null && foco !== false) {
        const seletor = typeof foco === "string" ? foco : "[data-sub-texto]";
        const campos = folhaConteudo.querySelectorAll(seletor);
        const alvo = typeof foco === "number" ? campos[foco] : campos[campos.length - 1];
        if (alvo) { alvo.focus({ preventScroll: true }); alvo.setSelectionRange(alvo.value.length, alvo.value.length); }
      }
    }
    /* salvar contínuo por nó: título válido grava a tarefa de verdade;
       rascunhos com título viram filhas SEM data (lista da mãe) */
    const assinaturaInicial = JSON.stringify({
      titulo: t.titulo || "", notas: t.notas || "", lista: estado.lista,
      prioridade: estado.prioridade, pai: estado.pai, data: estado.data,
      hora: estado.hora, fim: estado.fim, recorrencia: estado.recorrencia,
      intervalo: estado.intervalo, recorrenciaFim: estado.recorrenciaFim,
      recorrenciaRestantes: estado.recorrenciaRestantes,
      lembretes: estado.lembretes, persistente: estado.persistente,
      checklist: estado.checklist });
    function coletarDados() {
      const campoTitulo = $("#tf-titulo");
      const titulo = campoTitulo ? campoTitulo.value.trim() : t.titulo;
      if (!titulo) return null;
      return {
        titulo, notas: $("#tf-notas") ? $("#tf-notas").value.trim() : (t.notas || ""),
        lista: estado.lista, prioridade: estado.prioridade, pai: estado.pai,
        data: estado.data, hora: estado.hora, fim: estado.fim,
        recorrencia: estado.recorrencia, intervalo: estado.intervalo,
        recorrenciaFim: estado.recorrencia === "nenhuma" ? "" : estado.recorrenciaFim,
        recorrenciaRestantes: estado.recorrencia === "nenhuma" ? 0 : estado.recorrenciaRestantes,
        diaAncora: ["mensal", "anual"].includes(estado.recorrencia) && estado.data
          ? (existente && existente.data === estado.data &&
             existente.recorrencia === estado.recorrencia && Number(existente.diaAncora)
             ? Number(existente.diaAncora) : Number(estado.data.slice(8, 10))) : 0,
        lembretes: estado.lembretes, persistente: estado.persistente,
        lembrete: estado.lembretes.length ? String(estado.lembretes[0]) : "",
        checklist: estado.checklist.map(c => ({ texto: c.texto.trim(), feito: c.feito })).filter(c => c.texto)
      };
    }
    function mudouRelevante() {
      const d = coletarDados(); if (!d) return false;
      const { lembrete, diaAncora, ...comparavel } = d;
      return JSON.stringify(comparavel) !== assinaturaInicial ||
        estado.novasSubtarefas.some(r => (r.titulo || "").trim());
    }
    function persistirAtual(dadosProntos = null, destinoId = "") {
      const dados = dadosProntos || coletarDados();
      if (!dados) return "";
      /* com escopo pendente e mudança, nada grava na série antes da
         escolha no PRONTO */
      if (escopoPendente && !dadosProntos && mudouRelevante()) return t.id;
      const mesmoAgendamento = existente && existente.data === dados.data &&
        (existente.hora || "") === dados.hora &&
        JSON.stringify(lembretesTarefa(existente)) === JSON.stringify(dados.lembretes);
      dados.lembretesDisparados = mesmoAgendamento ? [...(existente.lembretesDisparados || [])] : [];
      dados.lembreteDisparado = mesmoAgendamento ? (existente.lembreteDisparado || "") : "";
      const lista = tarefas();
      if (dados.pai && (dados.pai === t.id || descendentesDe(lista, t.id).some(d => d.id === dados.pai))) dados.pai = "";
      let atual = lista.find(x => x.id === (destinoId || t.id));
      if (atual && existente && dados.data && dados.data !== existente.data &&
          Array.isArray(atual.ocorrenciasExcluidas) &&
          atual.ocorrenciasExcluidas.includes(dados.data)) {
        atual.ocorrenciasExcluidas =
          atual.ocorrenciasExcluidas.filter(d => d !== dados.data);
        if (!atual.ocorrenciasExcluidas.length) delete atual.ocorrenciasExcluidas;
      }
      if (atual) Object.assign(atual, dados);
      else { atual = novaTarefaBase({ ...dados, id: destinoId || t.id }); lista.push(atual); }
      existente = atual; t = atual; id = atual.id;
      const criadas = [];
      estado.novasSubtarefas = estado.novasSubtarefas.filter(r => {
        const tituloSub = (r.titulo || "").trim();
        if (!tituloSub) return false;
        const paiId = r.paiId || atual.id;
        const irmaos = lista.filter(x => (x.pai || "") === paiId);
        let ordem = Date.now() + criadas.length;
        if (r.aposId) {
          const apos = lista.find(x => x.id === r.aposId);
          const seguintes = irmaos.filter(x => (x.ordem || 0) > (apos ? apos.ordem || 0 : 0))
            .sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
          ordem = apos ? ((apos.ordem || 0) + (seguintes.length ? (seguintes[0].ordem || 0) : (apos.ordem || 0) + 2)) / 2
            : ordem;
          if (apos && ordem === (apos.ordem || 0)) ordem += 0.5;
        }
        const nova = novaTarefaBase({ titulo: tituloSub, pai: paiId,
          lista: dados.lista, data: "", hora: "", ordem });
        lista.push(nova); criadas.push(nova);
        return false;
      });
      salvarTarefas(lista);
      return atual.id;
    }
    function entrarSubtarefa(subId) {
      if (!persistirAtual()) { toast("Informe o nome da tarefa."); return; }
      vibrar("leve");
      abrirTarefa(subId, {}, aoMudar, aoFechar,
        [...pilha, { id: t.id, scroll: folha.scrollTop }]);
    }
    function voltarPara(destinoId) {
      persistirAtual();
      const indice = pilha.findIndex(q => q.id === destinoId);
      const novaPilha = indice >= 0 ? pilha.slice(0, indice) : [];
      const scroll = indice >= 0 ? pilha[indice].scroll : 0;
      vibrar("leve");
      abrirTarefa(destinoId, { escopoResolvido: true }, aoMudar, aoFechar, novaPilha);
      requestAnimationFrame(() => requestAnimationFrame(() => { folha.scrollTop = scroll || 0; }));
    }
    voltarArvoreTarefa = pilha.length ? () => {
      voltarPara(pilha[pilha.length - 1].id); return true;
    } : null;
    persistirExterno = persistirAtual;
    const minhaGeracao = folhaGeracao; /* listeners delegados antigos não disparam */
    desenhar(); desenharChecklist(); desenharSubtarefas();

    const abrirSubLista = () => abrirSubPopup("Lista", caixa => {
      const desenharSub = () => {
        caixa.innerHTML = subGrupoHTML(
          listasTarefas().map(l => [l.id, l.nome]), estado.lista, "sub-lista") +
          subRotuloHTML("Nova lista") +
          `<div class="sub-criar"><input id="sub-lista-nome" autocomplete="off" aria-label="Nome da lista">
           <button type="button" class="sub-opcao" data-sub-lista-criar>Criar</button></div>` +
          subProntoHTML();
      };
      caixa.onclick = e => {
        const op = e.target.closest("[data-sub-lista]");
        if (op) {
          estado.lista = op.dataset.subLista; vibrar("leve");
          caixa.querySelectorAll("[data-sub-lista]").forEach(b =>
            b.classList.toggle("on", b === op));
          atualizarChips(); atualizarLinhas(); return;
        }
        if (e.target.closest("[data-sub-lista-criar]")) {
          const campo = caixa.querySelector("#sub-lista-nome");
          const nome = campo.value.trim();
          if (!nome) { toast("Informe o nome."); return; }
          const l = listasTarefas();
          const usadasNova = new Set(l.map(x => x.cor));
          const nova = { id: uid(), nome,
            cor: CORES_LISTA.find(c => !usadasNova.has(c)) || CORES_LISTA[0] };
          l.push(nova); salvarListas(l); estado.lista = nova.id;
          const grupo = caixa.querySelector(".sub-grupo");
          caixa.querySelectorAll("[data-sub-lista]").forEach(b => b.classList.remove("on"));
          const botao = document.createElement("button");
          botao.type = "button"; botao.className = "sub-opcao on novo";
          botao.dataset.subLista = nova.id; botao.textContent = nome;
          grupo.appendChild(botao); campo.value = "";
          vibrar("leve"); atualizarChips(); atualizarLinhas(); return;
        }
        if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
      };
      desenharSub();
    });
    const abrirSubChecklist = () => abrirSubPopup("Checklist", caixa => {
      const desenharSub = () => {
        caixa.innerHTML = (estado.checklist.length
          ? `<div class="sub-check">${estado.checklist.map((c, i) => `
            <div class="tf-item ${c.feito ? "feito" : ""}">
              <button type="button" class="tf-item-marca" data-sub-check-marca="${i}" aria-label="Marcar item">${c.feito ? "✓" : ""}</button>
              <span class="det-check-texto">${esc(c.texto) || "Item"}</span>
              <button type="button" class="tf-item-apagar" data-sub-check-apagar="${i}" aria-label="Apagar item">${iconeFechar()}</button>
            </div>`).join("")}</div>`
          : "") +
          subRotuloHTML("Novo item") +
          `<div class="sub-criar"><input id="sub-check-nome" autocomplete="off" aria-label="Item">
           <button type="button" class="sub-opcao" data-sub-check-add>Adicionar</button></div>` +
          subProntoHTML();
      };
      caixa.onclick = e => {
        const marca = e.target.closest("[data-sub-check-marca]");
        if (marca) {
          const item = estado.checklist[Number(marca.dataset.subCheckMarca)];
          item.feito = !item.feito; vibrar("leve");
          marca.closest(".tf-item").classList.toggle("feito", item.feito);
          marca.textContent = item.feito ? "✓" : "";
          desenharChecklist(); atualizarLinhas(); return;
        }
        const apagar = e.target.closest("[data-sub-check-apagar]");
        if (apagar) {
          const i = Number(apagar.dataset.subCheckApagar);
          vibrar("leve");
          colapsarElemento(apagar.closest(".tf-item"), () => {
            estado.checklist.splice(i, 1);
            caixa.querySelectorAll("[data-sub-check-marca]").forEach((b, j) => b.dataset.subCheckMarca = j);
            caixa.querySelectorAll("[data-sub-check-apagar]").forEach((b, j) => b.dataset.subCheckApagar = j);
            desenharChecklist(); atualizarLinhas();
          });
          return;
        }
        if (e.target.closest("[data-sub-check-add]")) {
          const campo = caixa.querySelector("#sub-check-nome");
          const nome = campo.value.trim();
          if (!nome) { toast("Escreva o item."); return; }
          estado.checklist.push({ texto: nome, feito: false });
          let lista = caixa.querySelector(".sub-check");
          if (!lista) {
            const nota = caixa.querySelector(".sub-nota"); if (nota) nota.remove();
            lista = document.createElement("div"); lista.className = "sub-check";
            caixa.prepend(lista);
          }
          const i = estado.checklist.length - 1;
          lista.insertAdjacentHTML("beforeend", `
            <div class="tf-item novo">
              <button type="button" class="tf-item-marca" data-sub-check-marca="${i}" aria-label="Marcar item"></button>
              <span class="det-check-texto">${esc(nome)}</span>
              <button type="button" class="tf-item-apagar" data-sub-check-apagar="${i}" aria-label="Apagar item">${iconeFechar()}</button>
            </div>`);
          campo.value = "";
          vibrar("leve"); desenharChecklist(); atualizarLinhas(); return;
        }
        if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
      };
      desenharSub();
    });
    const abrirSubPai = () => abrirSubPopup("Subtarefa de", caixa => {
      const desenharSub = () => {
        caixa.innerHTML = `<div class="sub-opcoes-lista">
          <button type="button" class="sub-opcao-lista ${!estado.pai ? "on" : ""}" data-sub-pai="">Nenhuma, tarefa principal</button>
          ${maes.map(m => `<button type="button" class="sub-opcao-lista ${estado.pai === m.id ? "on" : ""}"
            data-sub-pai="${esc(m.id)}">${esc(rotuloPai(m))}</button>`).join("")}
          </div>` + subProntoHTML();
      };
      caixa.onclick = e => {
        const op = e.target.closest("[data-sub-pai]");
        if (op) {
          estado.pai = op.dataset.subPai; vibrar("leve");
          caixa.querySelectorAll("[data-sub-pai]").forEach(b =>
            b.classList.toggle("on", b === op));
          atualizarChips(); atualizarLinhas(); return;
        }
        if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
      };
      desenharSub();
    });
    const abrirSubNotas = () => abrirSubPopup("Notas", caixa => {
      caixa.innerHTML = `<textarea id="sub-notas" rows="5" autocomplete="off" aria-label="Notas"
        style="width:100%;box-sizing:border-box;background:#111;border:1px solid #2a2a2a;border-radius:16px;color:#fff;font:inherit;padding:13px;resize:vertical">${esc($("#tf-notas").value)}</textarea>` + subProntoHTML();
      caixa.querySelector("#sub-notas").addEventListener("input", e => { $("#tf-notas").value = e.target.value; });
      caixa.onclick = e => { if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); atualizarLinhas(); } };
    });
    const abrirSubSubtarefas = () => abrirSubPopup("Subtarefas", caixa => {
      const todasAgora = tarefas();
      const filhas = existente ? filhasDe(todasAgora, t.id) : [];
      caixa.innerHTML = (filhas.length || estado.novasSubtarefas.length
        ? `<div class="sub-check">${filhas.map(sub => {
            const prog = progressoSubtarefas(todasAgora, sub);
            return `<div class="tf-item ${sub.feito ? "feito" : ""}">
            <span class="tf-item-marca">${sub.feito ? "✓" : ""}</span>
            <span class="det-check-texto">${esc(sub.titulo)}</span>
            ${prog.total ? `<span class="tf-sub-prog">${prog.feitas}/${prog.total}</span>` : ""}
            <button type="button" class="tf-sub-mais" data-sub-sub-filha="${esc(sub.id)}" aria-label="Nova subtarefa de ${esc(sub.titulo)}">+</button>
            <button type="button" class="tf-sub-entrar" data-sub-sub-entrar="${esc(sub.id)}" aria-label="Entrar em ${esc(sub.titulo)}">›</button></div>`;
          }).join("")}
          ${estado.novasSubtarefas.map((r, i) => `
          <div class="tf-item"><span class="tf-item-marca"></span>
          <span class="det-check-texto">${esc(r.titulo)}</span>
          <button type="button" class="tf-item-apagar" data-sub-sub-apagar="${i}" aria-label="Apagar subtarefa">${iconeFechar()}</button></div>`).join("")}</div>`
        : "") +
        subRotuloHTML("Nova subtarefa") +
        `<div class="sub-criar"><input id="sub-sub-nome" autocomplete="off" aria-label="Nome da subtarefa">
         <button type="button" class="sub-opcao" data-sub-sub-add>Adicionar</button></div>` + subProntoHTML();
      const adicionar = () => {
        const campo = caixa.querySelector("#sub-sub-nome");
        const nome = campo.value.trim();
        if (!nome) return;
        estado.novasSubtarefas.push({ titulo: nome, paiId: "", aposId: "" });
        persistirAtual(); vibrar("leve");
        fecharSubPopup(); desenharSubtarefas(); atualizarLinhas();
      };
      caixa.querySelector("#sub-sub-nome").addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); adicionar(); }
      });
      caixa.onclick = e => {
        const entrar = e.target.closest("[data-sub-sub-entrar]");
        if (entrar) { fecharSubPopup(); aposFecharSubPopup(() => entrarSubtarefa(entrar.dataset.subSubEntrar)); return; }
        const filha = e.target.closest("[data-sub-sub-filha]");
        if (filha) {
          fecharSubPopup();
          aposFecharSubPopup(() => {
            estado.novasSubtarefas.push({ titulo: "", paiId: filha.dataset.subSubFilha, aposId: "" });
            desenharSubtarefas(true); atualizarLinhas();
          });
          return;
        }
        const apagar = e.target.closest("[data-sub-sub-apagar]");
        if (apagar) {
          estado.novasSubtarefas.splice(Number(apagar.dataset.subSubApagar), 1);
          vibrar("leve"); fecharSubPopup(); desenharSubtarefas(); atualizarLinhas(); return;
        }
        if (e.target.closest("[data-sub-sub-add]")) { adicionar(); return; }
        if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); atualizarLinhas(); }
      };
    });
    const abrirSubAcoes = () => abrirSubPopup("Ações", caixa => {
      caixa.innerHTML = `<div class="sub-opcoes-lista">
        <button type="button" class="sub-opcao-lista" data-tf-acao="duplicar">Duplicar tarefa</button>
        <button type="button" class="sub-opcao-lista" data-tf-acao="modelo">Salvar como modelo</button>
        <button type="button" class="sub-opcao-lista" data-tf-acao="apagar">Apagar tarefa</button></div>`;
      caixa.onclick = e => {
        const a = e.target.closest("[data-tf-acao]"); if (!a) return;
        fecharSubPopup();
        if (a.dataset.tfAcao === "modelo") { aposFecharSubPopup(() => salvarModeloTarefa(id)); return; }
        aposFecharSubPopup(() => { const b = $(a.dataset.tfAcao === "duplicar" ? "#tf-duplicar" : "#tf-apagar");
          if (b) b.click(); });
      };
    });
    const abrirSubMais = () => abrirSubPopup("Mais", caixa => {
      const itens = [["fim", "Fim", estado.fim ? estado.fim + (cruzaMeiaNoite(estado) ? " (+1 dia)" : "") +
          (estado.hora ? " · " + fmtDuracao(duracaoTarefaMin(estado)) : "") : "Sem fim"],
        ["recorrencia", "Repete", estado.recorrencia === "nenhuma" ? "Não repete" : RECORRENCIAS[estado.recorrencia]],
        ["prioridade", "Prioridade", PRIORIDADES[estado.prioridade]]];
      caixa.innerHTML = itens.map(([k, n, v]) =>
        `<button type="button" class="dock-linha" data-tf-mais-item="${k}"><span>${n}</span><strong>${esc(v)}</strong></button>`).join("");
      caixa.onclick = e => {
        const it = e.target.closest("[data-tf-mais-item]"); if (!it) return;
        fecharSubPopup(); vibrar("leve");
        aposFecharSubPopup(() => {
          painelAberto = it.dataset.tfMaisItem; desenhar();
          requestAnimationFrame(() => painelEl.scrollIntoView({ behavior: "auto", block: "center" }));
        });
      };
    });
    folhaConteudo.addEventListener("click", e => {
      if (minhaGeracao !== folhaGeracao) return;
      const voltar = e.target.closest("[data-arvore-voltar]");
      if (voltar) { voltarPara(voltar.dataset.arvoreVoltar); return; }
      const entrar = e.target.closest("[data-sub-entrar]");
      if (entrar) { entrarSubtarefa(entrar.dataset.subEntrar); return; }
      const filha = e.target.closest("[data-sub-filha]");
      if (filha) {
        persistirAtual();
        estado.novasSubtarefas.push({ titulo: "", paiId: filha.dataset.subFilha, aposId: "" });
        vibrar("leve"); desenharSubtarefas(true); atualizarLinhas(); return;
      }
      const marcarSub = e.target.closest("[data-sub-marcar]");
      if (marcarSub) {
        persistirAtual();
        concluirTarefa(marcarSub.dataset.subMarcar, () => { desenharSubtarefas(); atualizarLinhas(); }, marcarSub);
        return;
      }
      if (e.target.closest("[data-tf-mais]")) { vibrar("leve"); abrirSubMais(); return; }
      const linhaSub = e.target.closest("[data-sub-linha]");
      if (linhaSub) {
        if (linhaSub.dataset.subLinha === "lista") abrirSubLista();
        else if (linhaSub.dataset.subLinha === "checklist") abrirSubChecklist();
        else if (linhaSub.dataset.subLinha === "notas") abrirSubNotas();
        else if (linhaSub.dataset.subLinha === "subtarefas") abrirSubSubtarefas();
        else if (linhaSub.dataset.subLinha === "acoes") abrirSubAcoes();
        else abrirSubPai();
        return;
      }
      const chip = e.target.closest("[data-painel]");
      if (chip) {
        vibrar("leve");
        painelAberto = painelAberto === chip.dataset.painel ? "" : chip.dataset.painel;
        desenhar();
        return;
      }
      const dia = e.target.closest("[data-dia]");
      if (dia) {
        const anterior = mesVisivel;
        estado.data = dia.dataset.dia;
        vibrar("leve"); atualizarChips();
        if (estado.data && estado.data.slice(0, 7) !== anterior) {
          const dir = estado.data.slice(0, 7) > anterior ? 1 : -1;
          /* salta direto pro mês escolhido, deslizando na direção dele */
          const [a1, m1] = anterior.split("-").map(Number);
          const [a2, m2] = estado.data.slice(0, 7).split("-").map(Number);
          trocarMesFormulario((a2 - a1) * 12 + (m2 - m1) || dir);
        } else atualizarPainelVivo();
        return;
      }
      const mes = e.target.closest("[data-mes]");
      if (mes) { vibrar("leve"); trocarMesFormulario(Number(mes.dataset.mes)); return; }
      const limpar = e.target.closest("[data-hora-limpar]");
      if (limpar) { estado[limpar.dataset.horaLimpar] = ""; vibrar("leve"); atualizarChips(); return; }
      const intervalo = e.target.closest("[data-intervalo]");
      if (intervalo) {
        estado.intervalo = Math.min(99, Math.max(1, estado.intervalo + Number(intervalo.dataset.intervalo)));
        const forte = intervalo.parentElement.querySelector("strong");
        if (forte) { forte.textContent = estado.intervalo; pulso(forte); }
        vibrar("leve"); atualizarChips(); return;
      }
      const restantes = e.target.closest("[data-restantes]");
      if (restantes) {
        estado.recorrenciaRestantes = Math.min(999, Math.max(0, estado.recorrenciaRestantes + Number(restantes.dataset.restantes)));
        const forte = restantes.parentElement.querySelector("strong");
        if (forte) { forte.textContent = estado.recorrenciaRestantes ? estado.recorrenciaRestantes + "x" : "nunca"; pulso(forte); }
        vibrar("leve"); return;
      }
      if (e.target.closest("[data-recorrencia-fim]")) {
        abrirCalendarioSub("Última ocorrência", estado.recorrenciaFim, nova => {
          estado.recorrenciaFim = nova; desenhar({ forcarPainel: true });
        }, { limpar: true });
        return;
      }
      const notifTipo = e.target.closest("[data-notif-tipo]");
      if (notifTipo) { estado.persistente = notifTipo.dataset.notifTipo === "persistente"; vibrar("leve"); atualizarPainelVivo(); atualizarChips(); return; }
      const atualizarAtivos = () => {
        let caixa = painelEl.querySelector(".lemb-ativos");
        if (!estado.lembretes.length) { if (caixa) caixa.remove(); return; }
        if (!caixa) {
          caixa = document.createElement("div"); caixa.className = "lemb-ativos";
          painelEl.querySelector(".tf-painel-inner").prepend(caixa);
        }
        caixa.innerHTML = estado.lembretes.map(m =>
          `<button type="button" class="lemb-ativo" data-lembrete-remover="${m}">${rotuloLembreteMin(m)}<span aria-hidden="true">${iconeFechar()}</span></button>`).join("");
      };
      const lembRemover = e.target.closest("[data-lembrete-remover]");
      if (lembRemover) {
        estado.lembretes = estado.lembretes.filter(m => m !== Number(lembRemover.dataset.lembreteRemover));
        vibrar("leve"); animarAlturaPainel(atualizarAtivos); atualizarPainelVivo(); atualizarChips(); return;
      }
      const lembToggle = e.target.closest("[data-lembrete-toggle]");
      if (lembToggle) {
        const m = Number(lembToggle.dataset.lembreteToggle);
        estado.lembretes = estado.lembretes.includes(m) ? estado.lembretes.filter(x => x !== m) : [...estado.lembretes, m].sort((a, b) => a - b);
        vibrar("leve"); animarAlturaPainel(atualizarAtivos); atualizarPainelVivo(); atualizarChips(); return;
      }
      const lembQtd = e.target.closest("[data-lembrete-qtd]");
      if (lembQtd) {
        lembreteCustom.qtd = Math.min(999, Math.max(1, lembreteCustom.qtd + Number(lembQtd.dataset.lembreteQtd)));
        const forte = lembQtd.parentElement.querySelector("strong");
        if (forte) { forte.textContent = lembreteCustom.qtd; pulso(forte); }
        vibrar("leve"); return;
      }
      const lembUnidade = e.target.closest("[data-lembrete-unidade]");
      if (lembUnidade) { lembreteCustom.unidade = lembUnidade.dataset.lembreteUnidade; vibrar("leve"); atualizarPainelVivo(); return; }
      if (e.target.closest("[data-lembrete-adicionar]")) {
        const mult = { min: 1, hora: 60, dia: 1440 }[lembreteCustom.unidade];
        const m = lembreteCustom.qtd * mult;
        if (!estado.lembretes.includes(m)) estado.lembretes = [...estado.lembretes, m].sort((a, b) => a - b);
        vibrar("leve"); animarAlturaPainel(atualizarAtivos); atualizarPainelVivo(); atualizarChips(); return;
      }
      const opcao = e.target.closest("[data-campo]");
      if (opcao) {
        const campo = opcao.dataset.campo, eraNenhuma = estado.recorrencia === "nenhuma";
        estado[campo] = opcao.dataset.valor; vibrar("leve"); atualizarChips(); atualizarLinhas();
        /* recorrência ganha/perde o stepper: recria só o painel, sem replay */
        if (campo === "recorrencia" && eraNenhuma !== (estado.recorrencia === "nenhuma"))
          desenhar({ forcarPainel: true });
        else atualizarPainelVivo();
        return;
      }
      const marca = e.target.closest("[data-check-marca]");
      if (marca) {
        const item = estado.checklist[Number(marca.dataset.checkMarca)];
        item.feito = !item.feito; vibrar("leve"); desenharChecklist(); atualizarLinhas(); return;
      }
      const apagarItem = e.target.closest("[data-check-apagar]");
      if (apagarItem) {
        const i = Number(apagarItem.dataset.checkApagar);
        vibrar("leve");
        colapsarElemento(apagarItem.closest(".tf-item"), () => {
          estado.checklist.splice(i, 1); desenharChecklist(); atualizarLinhas();
        });
        return;
      }
      const apagarSub = e.target.closest("[data-sub-apagar]");
      if (apagarSub) {
        const i = Number(apagarSub.dataset.subApagar);
        vibrar("leve");
        colapsarElemento(apagarSub.closest(".tf-item"), () => {
          estado.novasSubtarefas.splice(i, 1); desenharSubtarefas(); atualizarLinhas();
        });
        return;
      }
    });
    folhaConteudo.addEventListener("input", e => {
      if (minhaGeracao !== folhaGeracao) return;
      const campo = e.target.closest("[data-check-texto]");
      if (campo) estado.checklist[Number(campo.dataset.checkTexto)].texto = campo.value;
      const campoSub = e.target.closest("[data-sub-texto]");
      if (campoSub && estado.novasSubtarefas[Number(campoSub.dataset.subTexto)])
        estado.novasSubtarefas[Number(campoSub.dataset.subTexto)].titulo = campoSub.value;
      const campoExistente = e.target.closest("[data-sub-existente]");
      if (campoExistente && campoExistente.value.trim()) {
        const lista = tarefas();
        const sub = lista.find(x => x.id === campoExistente.dataset.subExistente);
        if (sub && sub.titulo !== campoExistente.value) {
          sub.titulo = campoExistente.value; salvarTarefas(lista);
        }
      }
    });
    folhaConteudo.addEventListener("keydown", e => {
      if (minhaGeracao !== folhaGeracao) return;
      if (e.key === "Backspace" && e.target.closest("[data-sub-texto]") && !e.target.value) {
        e.preventDefault();
        estado.novasSubtarefas.splice(Number(e.target.dataset.subTexto), 1);
        desenharSubtarefas("[data-sub-existente]"); atualizarLinhas(); return;
      }
      if (e.key !== "Enter") return;
      const campoCheck = e.target.closest("[data-check-texto]");
      if (campoCheck) {
        e.preventDefault();
        const i = Number(campoCheck.dataset.checkTexto);
        estado.checklist.splice(i + 1, 0, { texto: "", feito: false });
        desenharChecklist(true);
        const campos = folhaConteudo.querySelectorAll("[data-check-texto]");
        if (campos[i + 1]) campos[i + 1].focus({ preventScroll: true });
        return;
      }
      const campoSub = e.target.closest("[data-sub-texto]");
      if (campoSub) {
        e.preventDefault();
        const i = Number(campoSub.dataset.subTexto);
        const rascunho = estado.novasSubtarefas[i];
        if (!rascunho || !rascunho.titulo.trim()) {
          /* Enter em linha vazia sai do nível: remove e volta à mãe */
          estado.novasSubtarefas.splice(i, 1);
          desenharSubtarefas("[data-sub-existente]"); atualizarLinhas(); return;
        }
        const paiId = rascunho.paiId || "";
        const aposId = rascunho.aposId || "";
        persistirAtual(); /* rascunho vira tarefa de verdade, sem data */
        const todasAgora = tarefas();
        const maeId = paiId || t.id;
        const irmaCriada = filhasDe(todasAgora, maeId)
          .filter(x => !aposId || x.id !== aposId).pop();
        estado.novasSubtarefas.push({ titulo: "", paiId,
          aposId: irmaCriada ? irmaCriada.id : aposId });
        vibrar("leve"); desenharSubtarefas(true); atualizarLinhas(); return;
      }
      const campoExistente = e.target.closest("[data-sub-existente]");
      if (campoExistente) {
        e.preventDefault();
        const subId = campoExistente.dataset.subExistente;
        const sub = tarefas().find(x => x.id === subId);
        const cursor = campoExistente.selectionStart ?? campoExistente.value.length;
        const resto = campoExistente.value.slice(cursor).trim();
        if (resto) {
          campoExistente.value = campoExistente.value.slice(0, cursor).trimEnd();
          campoExistente.dispatchEvent(new Event("input", { bubbles: true }));
        }
        persistirAtual();
        estado.novasSubtarefas.push({ titulo: resto,
          paiId: sub && sub.pai !== t.id ? sub.pai : "", aposId: subId });
        vibrar("leve"); desenharSubtarefas(true); atualizarLinhas();
      }
    });
    $("#tf-add-item").addEventListener("click", () => {
      estado.checklist.push({ texto: "", feito: false });
      vibrar("leve"); desenharChecklist(true);
    });
    $("#tf-add-sub").addEventListener("click", () => {
      if (!$("#tf-titulo").value.trim()) {
        toast("Informe o nome da tarefa."); $("#tf-titulo").focus(); return;
      }
      persistirAtual();
      estado.novasSubtarefas.push({ titulo: "", paiId: "", aposId: "" });
      vibrar("leve"); desenharSubtarefas(true); atualizarLinhas();
    });

    $("#tf-salvar").addEventListener("click", () => {
      const dadosSalvar = coletarDados();
      if (!dadosSalvar) { toast("Informe o nome da tarefa."); return; }
      if (escopoPendente && mudouRelevante()) {
        perguntarEscopoRecorrencia(alvoEscopo, diaEscopo, escopo => {
          const destino = materializarEscopoRecorrencia(id, escopo, diaEscopo);
          const dados = { ...dadosSalvar };
          if (escopo !== "todos") {
            /* só o que ele mudou entra no destino; o resto fica como a
               materialização deixou (restantes, checklist do dia, data
               da ocorrência, recorrência da exceção) */
            const inicial = JSON.parse(assinaturaInicial);
            const destinoTarefa = tarefas().find(x => x.id === destino) || {};
            for (const chave of Object.keys(inicial))
              if (JSON.stringify(dados[chave]) === JSON.stringify(inicial[chave]) &&
                  chave in destinoTarefa) dados[chave] = destinoTarefa[chave];
          }
          escopoPendente = false;
          persistirAtual(dados, destino);
          if (preset.aoEscopo) preset.aoEscopo(destino);
          if (estado.lembretes.length) pedirPermissaoNotificacao();
          voltarArvoreTarefa = null;
          if (aoFechar) aoMudar();
          else { folhaAoFechar = null; fecharFolha(); aposFecharFolha(aoMudar); }
        });
        return;
      }
      if (!persistirAtual()) { toast("Informe o nome da tarefa."); return; }
      if (estado.lembretes.length) pedirPermissaoNotificacao();
      const ativo = document.activeElement;
      if (ativo && ativo.blur) ativo.blur();
      voltarArvoreTarefa = null;
      if (aoFechar) aoMudar();
      else { folhaAoFechar = null; fecharFolha(); aposFecharFolha(aoMudar); }
    });
    if (existente) {
      $("#tf-duplicar").addEventListener("click", () => {
        const lista = tarefas();
        const original = lista.find(x => x.id === id);
        const mapaIds = new Map();
        const copiar = (orig, paiNovo) => {
          const novoId = uid(); mapaIds.set(orig.id, novoId);
          lista.push(novaTarefaBase({ ...orig, id: novoId, pai: paiNovo,
            serieId: "", ocorrenciaDe: "", ocorrenciaOriginal: "", serieDesde: "",
            titulo: orig.id === id ? orig.titulo + " (cópia)" : orig.titulo,
            feito: false, feitoEm: "", lembreteDisparado: "", lembretesDisparados: [],
            ordem: Date.now() + mapaIds.size,
            checklist: (orig.checklist || []).map(c => ({ ...c, feito: false })) }));
          filhasDe(tarefas(), orig.id).forEach(f => copiar(f, novoId));
        };
        copiar(original, original.pai || "");
        salvarTarefas(lista); toast("Tarefa duplicada.");
        if (aoFechar) aoMudar();
        else { folhaAoFechar = null; fecharFolha(); aposFecharFolha(aoMudar); }
      });
      $("#tf-apagar").addEventListener("click", () => {
        const descendentes = descendentesDe(tarefas(), id).length;
        abrirConfirmarSub("Apagar tarefa", t.titulo + (descendentes
          ? " · com " + descendentes + (descendentes === 1 ? " subtarefa." : " subtarefas.")
          : "."), "Apagar", () => {
          const snapshot = JSON.stringify(tarefas());
          const apagarIds = new Set([id, ...descendentesDe(tarefas(), id).map(d => d.id)]);
          salvarTarefas(tarefas().filter(x => !apagarIds.has(x.id)));
          toast("Tarefa apagada.", t.titulo, desfazerTarefas(snapshot, aoMudar));
          folhaAoFechar = null; fecharFolha(); if (aoMudar) aposFecharFolha(aoMudar);
        });
      });
    }
  }, () => {
    /* fechar sem PRONTO não perde a árvore: salva contínuo se há título */
    voltarArvoreTarefa = null;
    if (persistirExterno) persistirExterno(); /* sem título, descarta */
    if (aoFechar) aoFechar(); else if (aoMudar) aoMudar();
  }, { classe: "dock-area dock-tarefa", montarAntes: true });
}



/* ===== detalhe da tarefa: subtarefas marcáveis, editar separado =====
   Tocar numa tarefa abre o detalhe (não o formulário). É visualizar
   e fazer: título, checklist e subtarefas primeiro; os balõezinhos
   (lista/horário/recorrência/lembrete) ficam embaixo, discretos,
   antes de concluir. Configuração fica no botão Editar, separado:
   detalhe é só visualizar e fazer — sem nova subtarefa aqui.
   Adicionar subtarefa e checklist é só no modo editar. */
function abrirDetalheTarefa(id, aoMudar = telaTarefas, opcoes = {}) {
  let pctAnterior = null, paginaPendente = !!opcoes.paginaPendente, primeira = !opcoes.troca;
  const adiarPagina = () => {
    paginaPendente = true;
    folhaAoFechar = () => { if (paginaPendente && aoMudar) aoMudar(); };
  };
  function desenhar() {
    if (paginaPendente) adiarPagina();
    const scrollAntes = folha.scrollTop;
    const todas = tarefas();
    const t = todas.find(x => x.id === id);
    if (!t) { fecharFolha(); if (aoMudar) aoMudar(); return; }
    const caminho = ancestraisDe(todas, t);
    const prog = progressoSubtarefas(todas, t);
    const pct = prog.total ? Math.round(prog.feitas / prog.total * 100) : 0;
    const recolhidas = tarefasRecolhidas();
    const dataExibida = ocorrenciaValida(t, opcoes.ocorrencia) ? opcoes.ocorrencia : t.data;
    const ocorrenciaFutura = dataExibida !== t.data && dataExibida > diaChave();
    const chips = [{ texto: nomeLista(t.lista) },
      { texto: fmtData(dataExibida) + (t.hora ? " · " + rotuloHorarioTarefa(t, true) : "") }];
    if (t.prioridade !== "nenhuma")
      chips.push({ texto: PRIORIDADES[t.prioridade], classe: "det-chip-pri-" + t.prioridade });
    if (t.recorrencia !== "nenhuma")
      chips.push({ texto: RECORRENCIAS[t.recorrencia].toLowerCase(), icone: ICONES_META.repete });
    const lems = lembretesTarefa(t);
    if (lems.length)
      chips.push({ texto: "lembrete " + lems.map(m => rotuloLembreteMin(m).toLowerCase()).join(", ") + (t.persistente ? " · persistente" : ""), icone: ICONES_META.sino });

    function ramo(sub, nivel) {
      const filhas = filhasDe(todas, sub.id);
      const p = progressoSubtarefas(todas, sub);
      let html = `
      <div data-item-id="${esc(sub.id)}" class="det-sub ${sub.feito ? "feito" : ""}" style="--nivel:${Math.min(nivel, 5)}">
        <button class="marca det-sub-marca" data-det-marcar="${esc(sub.id)}" aria-label="${sub.feito ? "Desmarcar" : "Concluir"} ${esc(sub.titulo)}">${sub.feito ? "✓" : ""}</button>
        <button class="det-sub-abrir" data-det-abrir="${esc(sub.id)}">
          <span class="nome"><span class="nome-texto">${esc(sub.titulo)}</span></span>
          ${metaTarefaHTML(sub, todas)}
        </button>
        ${filhas.length ? `<button class="tarefa-recolher ${recolhidas.has(sub.id) ? "recolhida" : ""}" data-det-recolher="${esc(sub.id)}" aria-expanded="${!recolhidas.has(sub.id)}" aria-label="${recolhidas.has(sub.id) ? "Expandir" : "Recolher"} subtarefas de ${esc(sub.titulo)}">${iconeSeta("baixo")}</button>` : `<span class="tarefa-recolher-vazio"></span>`}
      </div>`;
      if (filhas.length) {
        html += `<div class="sub-arvore${recolhidas.has(sub.id) ? " fechada" : ""}" data-sub-arvore="${esc(sub.id)}"><div class="sub-arvore-inner">` +
          filhas.map(f => ramo(f, nivel + 1)).join("") + `</div></div>`;
      }
      return html;
    }
    const filhas = filhasDe(todas, t.id);

    const alturaAntes = primeira ? 0 : folhaConteudo.offsetHeight;
    folhaConteudo.innerHTML = `
    <div class="det${primeira ? "" : " det-troca"}">
      ${caminho.length ? `<nav class="arvore-caminho" aria-label="Caminho">${caminho.map(a =>
        `<button type="button" data-det-voltar="${esc(a.id)}" aria-label="Voltar para ${esc(a.titulo)}">${esc(a.titulo)}</button><span aria-hidden="true">›</span>`).join("")}</nav>`
        : dockCabecalho("#ffd60a", "Tarefa")}
      <div class="dock-titulo-linha"><h2 class="det-titulo ${t.feito ? "feito" : ""}">${esc(t.titulo)}</h2></div>
      ${t.notas ? `<p class="det-notas">${esc(t.notas)}</p>` : ""}
      ${(t.checklist || []).length ? `
      <div class="tf-check det-check">
        <div class="tf-check-topo"><span>Checklist</span><span>${t.checklist.filter(c => c.feito).length} de ${t.checklist.length}</span></div>
        ${t.checklist.map((c, i) => `
        <div class="tf-item ${c.feito ? "feito" : ""}">
          <button type="button" class="tf-item-marca" data-det-check="${i}" aria-label="Marcar item">${c.feito ? "✓" : ""}</button>
          <span class="det-check-texto">${esc(c.texto)}</span>
        </div>`).join("")}
      </div>` : ""}
      ${filhas.length ? `<div class="det-subs">
        <div class="tf-check-topo"><span>Subtarefas</span><span>${prog.feitas} de ${prog.total}</span></div>
        <div class="sub-progresso det-progresso"><span data-progresso-alvo="${pct / 100}" style="transform:scaleX(${(pctAnterior ?? pct) / 100})"></span></div>
        ${filhas.map(f => ramo(f, 0)).join("")}
      </div>` : ""}
      <button type="button" class="det-chips det-chips-botao" id="det-mais" aria-label="Detalhes e ações da tarefa">${chips.map(c => `<span class="det-chip ${c.classe || ""}">${c.icone || ""}<span>${esc(c.texto)}</span></span>`).join("")}<span class="det-mais-seta" aria-hidden="true">${iconeSeta("direita")}</span></button>
      <button class="salvar tf-salvar" id="det-concluir">${t.feito ? "Reabrir tarefa" : "Concluir tarefa"}</button>
    </div>`;

    pctAnterior = pct;
    const barra = folhaConteudo.querySelector("[data-progresso-alvo]");
    if (barra) requestAnimationFrame(() => requestAnimationFrame(() =>
      barra.style.transform = `scaleX(${barra.dataset.progressoAlvo})`));
    if (alturaAntes && !semMotion() && folhaConteudo.animate &&
        Math.abs(folhaConteudo.offsetHeight - alturaAntes) > 2) {
      /* v141: troca de nível sem animar height — fade/deslize curto */
      folhaConteudo.animate(
        [{ opacity: .45, transform: "translate3d(0,6px,0)" },
         { opacity: 1, transform: "translate3d(0,0,0)" }],
        { duration: 300, easing: "cubic-bezier(.22,1,.36,1)" });
    }
    primeira = false;
    const editarTarefa = () => {
      let destinoId = id;
      const voltar = () => {
        if (aoMudar) aoMudar();
        if (tarefas().some(x => x.id === destinoId))
          abrirDetalheTarefa(destinoId, aoMudar, { troca: true });
      };
      abrirTarefa(id, { ocorrencia: dataExibida,
        aoEscopo: novoId => { destinoId = novoId; } }, voltar, voltar);
    };
    folha.scrollTop = scrollAntes;
    $("#det-mais").addEventListener("click", () => {
      abrirSubPopup("Tarefa", caixa => {
        caixa.innerHTML = subLinhasHTML([
          ["Lista", nomeLista(t.lista)],
          ["Data", fmtData(dataExibida) || "Sem data"],
          ["Horário", t.hora ? rotuloHorarioTarefa(t, true) : "Sem hora"],
          ["Prioridade", PRIORIDADES[t.prioridade]],
          ["Repete", t.recorrencia === "nenhuma" ? "Não repete" : RECORRENCIAS[t.recorrencia]],
          ["Lembretes", lems.length
            ? lems.map(rotuloLembreteMin).join(" · ") + (t.persistente ? " · persistente" : "")
            : "Sem lembrete"],
          ["Subtarefas", prog.total ? prog.feitas + " de " + prog.total : "Nenhuma"]
        ]) +
        `<div class="sub-opcoes-lista">
          ${ocorrenciaFutura ? "" : `
          <button type="button" class="sub-opcao-lista" data-det-acao="adiar-amanha">Adiar pra amanhã</button>
          <button type="button" class="sub-opcao-lista" data-det-acao="adiar-7">Adiar 7 dias</button>
          <button type="button" class="sub-opcao-lista" data-det-acao="adiar-sem">Tirar a data</button>`}
          ${t.recorrencia && t.recorrencia !== "nenhuma" ? `<button type="button" class="sub-opcao-lista" data-det-acao="pular">Pular esta ocorrência</button>` : ""}
          <button type="button" class="sub-opcao-lista" data-det-acao="subir">Mover pra cima</button>
          <button type="button" class="sub-opcao-lista" data-det-acao="descer">Mover pra baixo</button>
          <button type="button" class="sub-opcao-lista" data-det-acao="modelo">Salvar como modelo</button>
          ${ocorrenciaFutura ? "" : `<button type="button" class="sub-opcao-lista" data-det-acao="apagar">Apagar tarefa</button>`}
        </div>
        <button type="button" class="salvar dock-data-pronto" data-det-editar>Editar tarefa</button>`;
        caixa.onclick = e => {
          if (e.target.closest("[data-det-editar]")) {
            fecharSubPopup();
            aposFecharSubPopup(editarTarefa);
            return;
          }
          const acao = e.target.closest("[data-det-acao]");
          if (!acao) return;
          const tipo = acao.dataset.detAcao;
          fecharSubPopup();
          aposFecharSubPopup(() => {
            const voltar = () => { desenhar(); adiarPagina(); };
            if (tipo === "adiar-amanha") adiarTarefa(id, "amanha", voltar);
            else if (tipo === "adiar-7") adiarTarefa(id, "+7", voltar);
            else if (tipo === "adiar-sem") adiarTarefa(id, "sem", voltar);
            else if (tipo === "pular") pularOcorrencia(id, voltar, dataExibida);
            else if (tipo === "modelo") salvarModeloTarefa(id);
            else if (tipo === "subir" || tipo === "descer") {
              const lista = tarefas();
              const irmaos = ordenarTarefas(lista.filter(x => (x.pai || "") === (t.pai || "")));
              const i = irmaos.findIndex(x => x.id === id);
              const j = i + (tipo === "subir" ? -1 : 1);
              if (i >= 0 && j >= 0 && j < irmaos.length) {
                const a = lista.find(x => x.id === irmaos[i].id), b = lista.find(x => x.id === irmaos[j].id);
                [a.ordem, b.ordem] = [b.ordem, a.ordem];
                if (a.ordem === b.ordem) a.ordem += tipo === "subir" ? -1 : 1;
                salvarTarefas(lista); vibrar("leve");
              }
              voltar();
            } else if (tipo === "apagar") {
              const snapshot = JSON.stringify(tarefas());
              const apagarIds = new Set([id, ...descendentesDe(tarefas(), id).map(d => d.id)]);
              salvarTarefas(tarefas().filter(x => !apagarIds.has(x.id)));
              toast("Tarefa apagada.", t.titulo, desfazerTarefas(snapshot, aoMudar));
              fecharFolha(); if (aoMudar) aposFecharFolha(aoMudar);
            }
          });
        };
      });
    });
    $("#det-concluir").addEventListener("click", ev => {
      if (ocorrenciaFutura) { concluirOcorrencia(id, dataExibida, () => { desenhar(); adiarPagina(); }); return; }
      concluirTarefa(id, null, ev.currentTarget, () => { desenhar(); adiarPagina(); });
    });
    folhaConteudo.querySelectorAll("[data-det-marcar]").forEach(b => b.addEventListener("click", () => {
      concluirTarefa(b.dataset.detMarcar, null, b, () => { desenhar(); adiarPagina(); });
    }));
    folhaConteudo.querySelectorAll("[data-det-abrir]").forEach(b => b.addEventListener("click", () =>
      abrirDetalheTarefa(b.dataset.detAbrir, aoMudar, { troca: true, paginaPendente,
        pilha: [...(opcoes.pilha || []), { id, scroll: folha.scrollTop }] })));
    folhaConteudo.querySelectorAll("[data-det-voltar]").forEach(b => b.addEventListener("click", () => {
      const destino = b.dataset.detVoltar;
      const indice = (opcoes.pilha || []).findIndex(q => q.id === destino);
      abrirDetalheTarefa(destino, aoMudar, { troca: true, paginaPendente,
        pilha: indice >= 0 ? opcoes.pilha.slice(0, indice) : [] });
    }));
    voltarArvoreTarefa = (opcoes.pilha && opcoes.pilha.length) ? () => {
      const anterior = opcoes.pilha[opcoes.pilha.length - 1];
      abrirDetalheTarefa(anterior.id, aoMudar, { troca: true, paginaPendente,
        pilha: opcoes.pilha.slice(0, -1) });
      requestAnimationFrame(() => { folha.scrollTop = anterior.scroll || 0; });
      return true;
    } : null;
    folhaConteudo.querySelectorAll("[data-det-recolher]").forEach(b => b.addEventListener("click", () => {
      vibrar("leve");
      const subId = b.dataset.detRecolher;
      const item = b.closest(".det-sub");
      const arvore = item && item.nextElementSibling &&
        item.nextElementSibling.dataset.subArvore === subId ? item.nextElementSibling : null;
      if (!arvore) return;
      const abrindo = arvore.classList.contains("fechada");
      alternarRecolhida(subId);
      b.classList.toggle("recolhida", !abrindo);
      b.setAttribute("aria-expanded", String(abrindo));
      b.setAttribute("aria-label",
        (b.getAttribute("aria-label") || "")
          .replace(/^(Expandir|Recolher)/, abrindo ? "Recolher" : "Expandir"));
      alternarArvoreFlip(arvore, abrindo);
    }));
    folhaConteudo.querySelectorAll("[data-det-check]").forEach(b => b.addEventListener("click", () => {
      const lista = tarefas();
      const atual = lista.find(x => x.id === id);
      const item = atual && atual.checklist[Number(b.dataset.detCheck)];
      if (!item) return;
      const aplicarCheck = () => {
        const l2 = tarefas(); const a2 = l2.find(x => x.id === id);
        const i2 = a2 && a2.checklist[Number(b.dataset.detCheck)];
        if (!i2) return;
        i2.feito = !i2.feito; vibrar("leve");
        salvarTarefas(l2);
        const linhaAtual = b.closest(".tf-item");
        if (linhaAtual) {
          linhaAtual.classList.toggle("feito", i2.feito);
          linhaAtual.classList.remove("concluindo");
          b.classList.remove("concluindo"); delete b.dataset.concluindo;
          b.textContent = i2.feito ? "✓" : "";
          const conta = folhaConteudo.querySelector(".det-check .tf-check-topo span:last-child");
          if (conta) conta.textContent = a2.checklist.filter(c => c.feito).length + " de " + a2.checklist.length;
        } else desenhar();
        adiarPagina();
      };
      const linha = b.closest(".tf-item");
      if (item.feito || !linha || b.dataset.concluindo ||
          matchMedia("(prefers-reduced-motion: reduce)").matches) { aplicarCheck(); return; }
      b.dataset.concluindo = "1";
      b.innerHTML = CHECK_SVG;
      b.classList.add("concluindo");
      linha.classList.add("concluindo");
      setTimeout(aplicarCheck, 300);
    }));
  }
  abrirFolha("", desenhar, null, { classe: "dock-area dock-detalhe" });
}


/* calendário: agenda, semana e mês */
let calModo = "agenda", calSemanaOffset = 0, calMesOffset = 0, calDiaSelecionado = "", calMesRenderizado = null;
try { const _e = JSON.parse(localStorage.getItem("synapse:rotina-estado") || "{}");
  if (["agenda","semana","mes"].includes(_e.calModo)) calModo = _e.calModo; } catch {}
function inicioSemana(chave) {
  const d = dataDe(chave);
  const diff = (d.getDay() + 6) % 7;
  return somarDias(chave, -diff);
}
function telaCalendario(opcoes = {}) {
  if (!opcoes || typeof opcoes !== "object") opcoes = {};
  const scrollAntes = app.scrollTop;
  app.className = "";
  const todas = tarefas();
  const hoje = diaChave();
  const hs = habitos().filter(h => !h.arquivado);
  /* intervalo visível conforme o modo */
  let diasRange = [];
  if (calModo === "agenda") diasRange = Array.from({ length: 21 }, (_, i) => somarDias(hoje, i - 7));
  else if (calModo === "semana") {
    const inicio = somarDias(inicioSemana(hoje), calSemanaOffset * 7);
    diasRange = Array.from({ length: 7 }, (_, i) => somarDias(inicio, i));
  } else {
    const agora = new Date();
    const primeiro = new Date(agora.getFullYear(), agora.getMonth() + calMesOffset, 1, 12);
    if (calMesRenderizado !== calMesOffset) {
      calMesRenderizado = calMesOffset;
      calDiaSelecionado = calMesOffset === 0 ? hoje : diaChave(primeiro);
    }
    if (!calDiaSelecionado) calDiaSelecionado = hoje;
    const gradeInicio = inicioSemana(diaChave(primeiro));
    diasRange = Array.from({ length: 42 }, (_, i) => somarDias(gradeInicio, i));
    if (!diasRange.includes(calDiaSelecionado)) diasRange = [...diasRange, calDiaSelecionado];
  }
  /* uma passada: mapa dia -> ocorrências (sem filtrar tudo por célula) */
  const noRange = new Set(diasRange);
  const mapaDia = new Map(diasRange.map(d => [d, []]));
  for (const t of todas) {
    if (t.feito) continue;
    if (!t.recorrencia || t.recorrencia === "nenhuma") {
      if (t.data && noRange.has(t.data)) mapaDia.get(t.data).push(t);
    } else {
      for (const chave of diasRange) if (ocorreEm(t, chave)) mapaDia.get(chave).push(t);
    }
  }
  const mapaHabitos = new Map(diasRange.map(d => [d,
    hs.filter(h => habitoAgendado(h, d))]));
  const entradasJournal = journal();
  const blocoDia = chave => {
    const doDia = ordenarTarefas(mapaDia.get(chave) || []);
    const habitosDia = mapaHabitos.get(chave) || [];
    const journalDia = entradasJournal.filter(e => e.data === chave);
    return `
    <div class="cal-dia ${chave === hoje ? "hoje" : ""}">
      <div class="cal-dia-topo"><span>${esc(fmtData(chave))}</span>
      <button data-nova-dia="${chave}" aria-label="Nova tarefa em ${esc(fmtData(chave))}">+</button></div>
      ${doDia.length ? doDia.map((t, i) => itemTarefaHTML(t, i, todas, 0, { ocorrencia: chave })).join("") : `<div class="cal-vazio">—</div>`}
      ${habitosDia.length ? `<div class="cal-habitos">${habitosDia.map(h =>
        `<button type="button" data-cal-habito="${h.id}|${chave}" class="${habitoFeitoNoDia(h, chave) ? "feito" : ""}" aria-label="Marcar ${esc(h.nome)} em ${esc(fmtData(chave))}">${habitoFeitoNoDia(h, chave) ? "✓ " : habitoPulado(h, chave) ? "– " : "○ "}${esc(h.nome)}${habitoPulado(h, chave) ? " · pulado" : ""}</button>`).join("")}</div>` : ""}
      ${journalDia.length ? `<div class="cal-journal">${journalDia.map(e =>
        `<span>Journal · ${esc(String(e.texto).slice(0, 90))}${String(e.texto).length > 90 ? "…" : ""}</span>`).join("")}</div>` : ""}
    </div>`;
  };
  let corpo = "";
  if (calModo === "agenda") {
    const atrasadasCal = ordenarTarefas(todas.filter(t => !t.feito && t.data && t.data < hoje &&
      (!t.recorrencia || t.recorrencia === "nenhuma" || t.data < hoje)));
    corpo = (atrasadasCal.length ? `<div class="cal-dia cal-atrasadas">
        <div class="cal-dia-topo"><span>Atrasadas · ${atrasadasCal.length}</span></div>
        ${atrasadasCal.map((t, i) => itemTarefaHTML(t, i, todas)).join("")}
      </div>` : "") +
      diasRange.filter(d => d >= hoje).map(blocoDia).join("") +
      `<div class="cal-dia-topo cal-passado-topo"><span>Últimos 7 dias</span></div>` +
      diasRange.filter(d => d < hoje).reverse().map(blocoDia).join("");
  } else if (calModo === "semana") {
    const inicio = diasRange[0];
    corpo = `
      <div class="acoes cal-nav">
        <button id="cal-antes">${iconeSeta("esquerda")}<span>Semana</span></button>
        <button id="cal-hoje">${fmtData(inicio)} – ${fmtData(somarDias(inicio, 6))}</button>
        <button id="cal-depois"><span>Semana</span>${iconeSeta("direita")}</button>
      </div>` + diasRange.map(blocoDia).join("");
  } else {
    const agora = new Date();
    const primeiro = new Date(agora.getFullYear(), agora.getMonth() + calMesOffset, 1, 12);
    const ano = primeiro.getFullYear(), mes = primeiro.getMonth();
    const mesesLongos = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
      "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    const celulas = diasRange.slice(0, 42);
    corpo = `
      <div class="acoes cal-nav">
        <button id="cal-mes-antes" aria-label="Mês anterior">${iconeSeta("esquerda")}<span>Mês</span></button>
        <button id="cal-mes-hoje" class="cal-mes-nome">${mesesLongos[mes][0].toUpperCase() + mesesLongos[mes].slice(1)} de ${ano}</button>
        <button id="cal-mes-depois" aria-label="Próximo mês"><span>Mês</span>${iconeSeta("direita")}</button>
      </div>
      <div class="cal-mes-semana" aria-hidden="true">
        ${["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map(d => `<span>${d}</span>`).join("")}
      </div>
      <div class="cal-mes-grade">
        ${celulas.map(chave => {
          const d = dataDe(chave);
          const doDiaMes = mapaDia.get(chave) || [];
          const pendentes = doDiaMes.length;
          const habito = hs.some(h => habitoFeitoNoDia(h, chave));
          const pontos = Math.min(pendentes, 3);
          const pontosHTML = doDiaMes.slice(0, pontos).map((t, i) =>
            chave < hoje && i === 0 ? '<i class="atrasada"></i>'
            : corLista(t.lista) ? `<i style="background:${corLista(t.lista)}"></i>` : "<i></i>").join("");
          return `<button class="cal-mes-dia ${d.getMonth() !== mes ? "fora" : ""} ${chave === hoje ? "hoje" : ""} ${chave === calDiaSelecionado ? "selecionado" : ""}"
            data-dia-mes="${chave}" aria-label="${esc(fmtData(chave))}${pendentes ? `, ${pendentes} tarefa${pendentes > 1 ? "s" : ""}` : ""}">
            <span class="cal-mes-numero">${d.getDate()}</span>
            <span class="cal-mes-pontos" aria-hidden="true">${pontosHTML}${!pontos && habito ? '<i class="habito"></i>' : ""}</span>
          </button>`;
        }).join("")}
      </div>
      <div class="cal-mes-detalhe">${blocoDia(calDiaSelecionado)}</div>`;
  }
  const dirClasse = opcoes.dir > 0 ? " cal-fwd" : opcoes.dir < 0 ? " cal-back" : opcoes.troca ? " cal-troca" : "";
  app.innerHTML = `
    <div class="kick">Rotina</div>
    <h1 class="big titulo">Calendário.</h1>
    <div class="tabs vistas">
      <button data-cal="agenda" class="${calModo === "agenda" ? "on" : ""}">Agenda</button>
      <button data-cal="semana" class="${calModo === "semana" ? "on" : ""}">Semana</button>
      <button data-cal="mes" class="${calModo === "mes" ? "on" : ""}">Mês</button>
    </div>
    <div class="cal cal-corpo${dirClasse}">${corpo}</div>`;
  app.scrollTop = opcoes.manterScroll ? scrollAntes : app.scrollTop;
  const ordem = ["agenda", "semana", "mes"];
  app.querySelectorAll("[data-cal]").forEach(b => b.addEventListener("click", () => {
    if (calModo === b.dataset.cal) return;
    const dir = ordem.indexOf(b.dataset.cal) > ordem.indexOf(calModo) ? 1 : -1;
    calModo = b.dataset.cal; salvarEstadoRotina(); telaCalendario({ dir });
  }));
  const ligarNovaDia = raiz => raiz.querySelectorAll("[data-nova-dia]").forEach(b =>
    b.addEventListener("click", () =>
      abrirTarefa("", { data: b.dataset.novaDia,
        lista: tarefaListaFiltro !== "todas" ? tarefaListaFiltro : "entrada" }, telaCalendario)));
  ligarNovaDia(app);
  app.querySelectorAll("[data-cal-habito]").forEach(b => b.addEventListener("click", () => {
    const [hid, chave] = b.dataset.calHabito.split("|");
    const lista = habitos(); const h = lista.find(x => x.id === hid); if (!h) return;
    if (habitoQuantitativo(h)) {
      abrirRegistroHabito(h, chave, () => telaCalendario({ manterScroll: true }), chave !== diaChave());
      return;
    }
    alternarHabitoDia(h, chave);
    salvarHabitos(lista); vibrar("sucesso");
    telaCalendario({ manterScroll: true });
  }));
  app.querySelectorAll("[data-dia-mes]").forEach(b => b.addEventListener("click", () => {
    if (calDiaSelecionado === b.dataset.diaMes) return;
    calDiaSelecionado = b.dataset.diaMes;
    /* só classes + detalhe com fade; a grade de 42 não reconstrói */
    app.querySelectorAll("[data-dia-mes]").forEach(x =>
      x.classList.toggle("selecionado", x === b));
    const detalhe = app.querySelector(".cal-mes-detalhe");
    if (detalhe) {
      detalhe.innerHTML = blocoDia(calDiaSelecionado);
      detalhe.classList.remove("detalhe-entra"); void detalhe.offsetWidth;
      detalhe.classList.add("detalhe-entra");
      ligarNovaDia(detalhe);
    }
  }));
  const antes = $("#cal-antes"), depois = $("#cal-depois"), calHoje = $("#cal-hoje");
  if (antes) antes.addEventListener("click", () => { calSemanaOffset--; telaCalendario({ dir: -1 }); });
  if (depois) depois.addEventListener("click", () => { calSemanaOffset++; telaCalendario({ dir: 1 }); });
  if (calHoje) calHoje.addEventListener("click", () => {
    const dir = calSemanaOffset > 0 ? -1 : 1; calSemanaOffset = 0; telaCalendario({ dir });
  });
  const mesAntes = $("#cal-mes-antes"), mesDepois = $("#cal-mes-depois"), mesHoje = $("#cal-mes-hoje");
  if (mesAntes) mesAntes.addEventListener("click", () => { calMesOffset--; telaCalendario({ dir: -1 }); });
  if (mesDepois) mesDepois.addEventListener("click", () => { calMesOffset++; telaCalendario({ dir: 1 }); });
  if (mesHoje) mesHoje.addEventListener("click", () => {
    const dir = calMesOffset > 0 ? -1 : 1;
    calMesOffset = 0; calDiaSelecionado = diaChave(); telaCalendario({ dir });
  });
  ligarItensTarefa(() => telaCalendario({ manterScroll: true }));
}

/* hábitos completos: frequência, meta, sequência honesta, histórico */
const numHabito = v => {
  const n = Number(String(v == null ? "" : v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0;
};
function habitos() {
  const lista = store.get("habitos", []);
  return (Array.isArray(lista) ? lista : []).filter(h => h && typeof h === "object").map(h => {
    const registros = (h.registros && typeof h.registros === "object" && !Array.isArray(h.registros)) ? h.registros : {};
    (Array.isArray(h.feitos) ? h.feitos : []).forEach(d => { if (!(d in registros)) registros[d] = 1; });
    const norm = Object.assign({
      id: uid(), nome: "", freqTipo: "diaria", dias: [1, 2, 3, 4, 5, 6, 0],
      vezesSemana: 3, metaQtd: 1, unidade: "", lembrete: "", lembretes: [], arquivado: false, criado: diaChave()
    }, h, { registros });
    norm.dias = (Array.isArray(norm.dias) ? norm.dias : [1,2,3,4,5,6,0])
      .map(Number).filter(d => d >= 0 && d <= 6);
    if (!["diaria","dias","vezes"].includes(norm.freqTipo)) norm.freqTipo = "diaria";
    norm.metaQtd = numHabito(norm.metaQtd) || 1;
    delete norm.passoQtd; /* migração v141: conceito removido */
    for (const dia of Object.keys(registros)) {
      const n = numHabito(registros[dia]);
      if (n > 0) registros[dia] = n; else delete registros[dia];
    }
    norm.vezesSemana = Math.min(7, Math.max(1, Number(norm.vezesSemana) || 3));
    norm.nome = String(norm.nome || ""); norm.unidade = String(norm.unidade || "").trim();
    norm.lembretes = lembretesHabito(norm);
    norm.lembrete = norm.lembretes[0] || "";
    if (!Array.isArray(norm.lembretesDisparados)) norm.lembretesDisparados = [];
    if (!Array.isArray(norm.pulados)) norm.pulados = [];
    if (!norm.parcialAntes || typeof norm.parcialAntes !== "object") norm.parcialAntes = {};
    return norm;
  });
}
function salvarHabitos(l) { store.set("habitos", l.map(({ feitos, passoQtd, ...resto }) => resto)); agendarAlarmesNativos(); }
function habitoAgendado(h, chave) {
  if (h.freqTipo === "diaria") return true;
  if (h.freqTipo === "dias") return (h.dias || []).includes(dataDe(chave).getDay());
  return true; /* vezes por semana: qualquer dia conta */
}
function habitoFeitoNoDia(h, chave) { return !habitoPulado(h, chave) && (h.registros[chave] || 0) >= Math.max(1, Number(h.metaQtd) || 1); }
function habitoPulado(h, chave) { return Array.isArray(h.pulados) && h.pulados.includes(chave); }
/* marcar sem apagar parcial: parcial guardado volta ao desmarcar;
   ciclo do histórico: vazio/parcial -> feito -> pulado -> vazio */
function alternarHabitoDia(h, chave) {
  const meta = Math.max(1, Number(h.metaQtd) || 1);
  if (!Array.isArray(h.pulados)) h.pulados = [];
  if (!h.parcialAntes || typeof h.parcialAntes !== "object") h.parcialAntes = {};
  if (habitoPulado(h, chave)) {
    h.pulados = h.pulados.filter(d => d !== chave);
    h.registros[chave] = 0; delete h.parcialAntes[chave];
  } else if (habitoFeitoNoDia(h, chave)) {
    h.registros[chave] = h.parcialAntes[chave] ?? 0;
    delete h.parcialAntes[chave];
  } else {
    const qtd = h.registros[chave] || 0;
    if (qtd > 0 && qtd < meta) h.parcialAntes[chave] = qtd;
    h.registros[chave] = meta;
  }
}
function alternarHabitoHoje(h) { alternarHabitoDia(h, diaChave()); }
function ciclarHabitoDia(h, chave) {
  const meta = Math.max(1, Number(h.metaQtd) || 1);
  if (!Array.isArray(h.pulados)) h.pulados = [];
  if (habitoPulado(h, chave)) { h.pulados = h.pulados.filter(d => d !== chave); h.registros[chave] = 0; }
  else if (habitoFeitoNoDia(h, chave)) h.pulados.push(chave);
  else h.registros[chave] = meta;
}

/* ===== hábito quantitativo: quantidade sem teto, unidade livre ===== */
function fmtQtd(n) {
  const v = Number(n) || 0;
  return String(Math.round(v * 1000) / 1000).replace(".", ","); /* 3000, 1250, 2,5 */
}
/* v141: sem passo fixo/personalizado. Tocar concluir/preencher
   abre o campo "quantas unidades fez" e o valor exato digitado é o
   total do dia. Unidade personalizada e histórico ficam. */
function habitoQuantitativo(h) { return !!(h && (h.metaQtd > 1 || h.unidade)); }
function somarHabitoDia(h, chave, delta) {
  if (!Array.isArray(h.pulados)) h.pulados = [];
  h.pulados = h.pulados.filter(d => d !== chave);
  h.registros[chave] = Math.max(0,
    Math.round((numHabito(h.registros[chave]) + (Number(delta) || 0)) * 1000) / 1000);
  if (!h.registros[chave]) delete h.registros[chave];
}
/* teclado próprio de quantidade (molde do teclado de valor, sem R$):
   digita a meta/registro, vírgula decimal, sem teto. Unidade
   livre com grafia dele: chips sugerem, campo aceita qualquer texto,
   nada é normalizado nem convertido. */
function abrirTecladoQuantidade(op) {
  let texto = op.valor ? fmtQtd(op.valor) : "";
  let intocado = !!op.valor;
  let unidade = op.unidade || "";
  let modo = op.modo || ""; /* "" | "somar" | "total" */
  abrirSubPopup(op.titulo, caixa => {
    const desenhar = () => {
      const unidades = [...new Set([...(op.unidadesUsadas || []),
        "ml", "mL", "L", "min", "páginas", "vezes"].filter(Boolean))];
      caixa.innerHTML = `
        <div class="qtd-visor"><span data-qtd-visor>${esc(texto || "0")}</span>${unidade ? `<small>${esc(unidade)}</small>` : ""}</div>
        ${op.modos ? `<div class="tf-opcoes qtd-modos">${[["somar", "Somar"], ["total", "Total"]].map(([v, r]) =>
          `<button type="button" class="tf-opcao ${modo === v ? "on" : ""}" data-qtd-modo="${v}">${r}</button>`).join("")}</div>` : ""}
        ${op.editarUnidade ? `
        <div class="tf-opcoes qtd-unidades">${unidades.map(u =>
          `<button type="button" class="tf-opcao ${unidade === u ? "on" : ""}" data-qtd-unidade="${esc(u)}">${esc(u)}</button>`).join("")}</div>
        <div class="sub-criar qtd-unidade-livre"><input id="qtd-unidade" autocomplete="off"
          aria-label="Unidade" value="${esc(unidade)}"></div>` : ""}
        <div class="qtd-teclas">${["1","2","3","4","5","6","7","8","9",",","0","⌫"].map(k =>
          `<button type="button" data-qtd-tecla="${k}" aria-label="${k === "⌫" ? "Apagar" : k}">${k}</button>`).join("")}</div>
        ${op.acoesExtra ? `<div class="tf-opcoes qtd-extra">${op.acoesExtra.map(([v, r]) =>
          `<button type="button" class="tf-opcao" data-qtd-extra="${v}">${r}</button>`).join("")}</div>` : ""}
        <button type="button" class="salvar dock-data-pronto" data-qtd-ok>OK</button>`;
      const campoU = caixa.querySelector("#qtd-unidade");
      if (campoU) campoU.addEventListener("input", () => {
        unidade = campoU.value; /* grafia dele, sem aparar/normalizar */
        const visor = caixa.querySelector(".qtd-visor small");
        if (visor) visor.textContent = unidade;
        caixa.querySelectorAll("[data-qtd-unidade]").forEach(b =>
          b.classList.toggle("on", b.dataset.qtdUnidade === unidade));
      });
    };
    desenhar();
    caixa.onclick = e => {
      const tecla = e.target.closest("[data-qtd-tecla]");
      if (tecla) {
        const k = tecla.dataset.qtdTecla;
        if (k === "⌫") { intocado = false; texto = texto.slice(0, -1); }
        else if (k === ",") {
          if (intocado) { texto = "0,"; intocado = false; }
          else if (!texto.includes(",")) texto = (texto || "0") + ",";
        }
        else if (intocado) { texto = k; intocado = false; }
        else texto = (texto === "0" ? "" : texto) + k;
        const visor = caixa.querySelector("[data-qtd-visor]");
        if (visor) { visor.textContent = texto || "0"; pulso(visor); }
        vibrar("tecla"); return;
      }
      const m = e.target.closest("[data-qtd-modo]");
      if (m) { modo = m.dataset.qtdModo; desenhar(); vibrar("leve"); return; }
      const u = e.target.closest("[data-qtd-unidade]");
      if (u) { unidade = u.dataset.qtdUnidade; desenhar(); vibrar("leve"); return; }
      const extra = e.target.closest("[data-qtd-extra]");
      if (extra) { fecharSubPopup(); op.aoExtra && op.aoExtra(extra.dataset.qtdExtra); return; }
      if (e.target.closest("[data-qtd-ok]")) {
        const valor = numHabito(texto.replace(/\./g, ""));
        fecharSubPopup();
        op.aoConfirmar(valor, unidade.trim(), modo);
      }
    };
  });
}
/* registro de um dia (hoje ou histórico): só o campo de quantas
   unidades fez, teclado do app, valor exato vira o total do dia
   (pré-preenchido com o atual; digitar substitui). Sem incremento
   preset. Histórico ganha Pulado/Limpar. */
function abrirRegistroHabito(h, chave, aoMudar, historico = false) {
  abrirTecladoQuantidade({
    titulo: "Quantas unidades fez?", valor: numHabito(h.registros && h.registros[chave]),
    unidade: h.unidade || "",
    acoesExtra: historico ? [["pulado", "Pulado"], ["limpar", "Limpar"]] : null,
    aoExtra: acao => {
      const l = habitos(); const atual = l.find(x => x.id === h.id); if (!atual) return;
      if (!Array.isArray(atual.pulados)) atual.pulados = [];
      if (acao === "pulado") {
        if (!atual.pulados.includes(chave)) atual.pulados.push(chave);
      } else { atual.pulados = atual.pulados.filter(d => d !== chave); delete atual.registros[chave]; }
      salvarHabitos(l); vibrar("leve"); if (aoMudar) aoMudar();
    },
    aoConfirmar: valor => {
      const l = habitos(); const atual = l.find(x => x.id === h.id); if (!atual) return;
      if (!Array.isArray(atual.pulados)) atual.pulados = [];
      atual.pulados = atual.pulados.filter(d => d !== chave);
      const total = numHabito(valor);
      if (total > 0) atual.registros[chave] = total; else delete atual.registros[chave];
      salvarHabitos(l); vibrar("sucesso"); if (aoMudar) aoMudar();
    }
  });
}

const _cacheSequencia = new Map();
function _chaveSequencia(h) {
  return [h.id, h.freqTipo, (h.dias || []).join(","), h.vezesSemana,
    h.metaQtd, diaChave(), JSON.stringify(h.registros)].join("|");
}
function sequencia(h) {
  const chave = _chaveSequencia(h);
  if (_cacheSequencia.has(chave)) return _cacheSequencia.get(chave);
  const valor = sequenciaSemCache(h);
  if (_cacheSequencia.size > 200) _cacheSequencia.clear();
  _cacheSequencia.set(chave, valor);
  return valor;
}
function sequenciaSemCache(h) {
  const hoje = diaChave();
  if (h.freqTipo === "vezes") {
    const metaSemana = Math.min(7, Math.max(1, Number(h.vezesSemana) || 1));
    let n = 0, inicio = inicioSemana(hoje);
    const contaSemana = ini => Array.from({ length: 7 }, (_, i) => somarDias(ini, i))
      .filter(d => habitoFeitoNoDia(h, d)).length;
    if (contaSemana(inicio) < metaSemana) inicio = somarDias(inicio, -7);
    while (contaSemana(inicio) >= metaSemana && n < 520) { n++; inicio = somarDias(inicio, -7); }
    return n;
  }
  let n = 0, d = hoje;
  if (habitoAgendado(h, d) && !habitoFeitoNoDia(h, d) && !habitoPulado(h, d)) d = somarDias(d, -1);
  for (let i = 0; i < 3650; i++) {
    if (habitoAgendado(h, d) && !habitoPulado(h, d)) {
      if (!habitoFeitoNoDia(h, d)) break;
      n++;
    }
    d = somarDias(d, -1);
  }
  return n;
}
function melhorSequencia(h) {
  const chave = "melhor|" + _chaveSequencia(h);
  if (_cacheSequencia.has(chave)) return _cacheSequencia.get(chave);
  const valor = melhorSequenciaSemCache(h);
  if (_cacheSequencia.size > 200) _cacheSequencia.clear();
  _cacheSequencia.set(chave, valor);
  return valor;
}
function melhorSequenciaSemCache(h) {
  const dias = Object.keys(h.registros).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && habitoFeitoNoDia(h, d)).sort();
  if (!dias.length) return 0;
  if (h.freqTipo === "vezes") {
    /* melhor em semanas (mesma unidade da sequência), não em dias */
    const metaSemana = Math.min(7, Math.max(1, Number(h.vezesSemana) || 1));
    const semanaAtual = inicioSemana(diaChave());
    let melhor = 0, atual = 0, ini = inicioSemana(dias[0]);
    for (let i = 0; i < 520 && ini <= semanaAtual; i++) {
      const feitos = Array.from({ length: 7 }, (_, j) => somarDias(ini, j))
        .filter(d => habitoFeitoNoDia(h, d)).length;
      if (feitos >= metaSemana) { atual++; melhor = Math.max(melhor, atual); }
      else if (ini < semanaAtual) atual = 0; /* semana atual aberta não quebra */
      ini = somarDias(ini, 7);
    }
    return melhor;
  }
  let melhor = 0, atual = 0, d = dias[0];
  const hoje = diaChave();
  for (let i = 0; i < 3650 && d <= hoje; i++) {
    if (habitoAgendado(h, d) && !habitoPulado(h, d)) {
      atual = habitoFeitoNoDia(h, d) ? atual + 1 : 0;
      melhor = Math.max(melhor, atual);
    }
    d = somarDias(d, 1);
  }
  return melhor;
}
/* consistência honesta: feitos sobre dias devidos nos últimos 28
   dias (hoje pendente não conta contra; "vezes" mede contra a meta
   de 4 semanas) */
function consistencia28(h) {
  const hoje = diaChave();
  let feitos = 0, devidos = 0;
  for (let i = 27; i >= 0; i--) {
    const d = somarDias(hoje, -i);
    if (habitoFeitoNoDia(h, d)) feitos++;
    if (h.freqTipo !== "vezes" && habitoAgendado(h, d) && !habitoPulado(h, d) &&
        (d < hoje || habitoFeitoNoDia(h, d))) devidos++;
  }
  if (h.freqTipo === "vezes")
    devidos = Math.min(28, Math.max(1, Number(h.vezesSemana) || 1) * 4);
  return { feitos, devidos };
}
function resumoHabitoTexto(h) {
  const total = Object.keys(h.registros).filter(d => habitoFeitoNoDia(h, d)).length;
  const c = consistencia28(h);
  return `${sequencia(h)} ${h.freqTipo === "vezes" ? "semanas" : "dias"} · melhor ${melhorSequencia(h)}` +
    (c.devidos ? ` · 28 dias ${c.feitos}/${c.devidos}` : "") + ` · total ${total}`;
}
function rotuloFrequencia(h) {
  if (h.freqTipo === "diaria") return "todo dia";
  if (h.freqTipo === "vezes") return `${h.vezesSemana}x por semana`;
  const nomes = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return (h.dias || []).slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => nomes[d]).join(" · ");
}
function detalheHabitoHTML(h, hoje, inicio) {
  const feito = habitoFeitoNoDia(h, hoje);
  const qtd = h.registros[hoje] || 0;
  const seq = sequencia(h);
  const naSemana = Array.from({ length: 7 }, (_, i) => somarDias(inicio, i)).filter(d => habitoFeitoNoDia(h, d)).length;
  return [
    esc(rotuloFrequencia(h)),
    h.metaQtd > 1 || h.unidade
      ? `<span data-habito-registro="${esc(h.id)}" role="button" aria-label="Registrar quantidade"><span data-qtd-num data-numero-atual="${qtd}">${fmtQtd(qtd)}</span>/${fmtQtd(h.metaQtd)}${h.unidade ? " " + esc(h.unidade) : ""}</span>`
      : (habitoPulado(h, hoje) ? "pulado" : feito ? "feito" : "pendente"),
    h.freqTipo === "vezes" ? `semana ${naSemana}/${h.vezesSemana}` : "",
    seq > 1 ? `<span data-seq-num data-numero-atual="${seq}">${seq}</span> ${h.freqTipo === "vezes" ? "semanas" : "dias"}` : "",
    lembretesHabito(h).length ? "lembrete " + lembretesHabito(h).join(", ") : ""
  ].filter(Boolean).join(" · ");
}
function telaHabitos() {
  const scrollAntes = app.scrollTop;
  app.className = "";
  const lista = habitos();
  const ativos = lista.filter(h => !h.arquivado);
  const hoje = diaChave();
  const inicio = inicioSemana(hoje);
  app.innerHTML = `
    <div class="kick">Rotina</div>
    <h1 class="big titulo">Hábitos.</h1>
    ${ativos.length ? `<div class="lista">${ativos.map((h, idx) => {
      const feito = habitoFeitoNoDia(h, hoje);
      return `
      <div class="item habito-item ${feito ? "feito-hoje" : ""}" data-habito-id="${esc(h.id)}" style="--i:${idx}">
        <button class="marca" data-habito-marcar="${esc(h.id)}" aria-label="${feito ? "Desmarcar" : "Marcar"} ${esc(h.nome)} hoje">${feito ? "✓" : ""}</button>
        <button class="tarefa-abrir" data-habito-abrir="${esc(h.id)}">
          <span class="nome">${esc(h.nome)}</span>
          <span class="quando" data-habito-detalhe>${detalheHabitoHTML(h, hoje, inicio)}</span>
        </button>
        ${h.metaQtd > 1 || h.unidade ? `<button class="habito-mais" data-habito-mais="${esc(h.id)}" aria-label="Preencher quantas unidades fez em ${esc(h.nome)}">Preencher</button>` : ""}
        <button class="habito-pular" data-habito-pular="${esc(h.id)}" aria-label="${habitoPulado(h, hoje) ? "Desfazer pulo de" : "Pular"} ${esc(h.nome)} hoje">${habitoPulado(h, hoje) ? "pulado" : "pular"}</button>
      </div>`;
    }).join("")}</div>`
    : `<div class="vazio vazio-composto"><span class="vazio-simbolo" aria-hidden="true">✓</span><strong>Nenhum hábito.</strong></div>`}`;
  app.scrollTop = scrollAntes;
  const atualizarItem = (botao, h, seqAntes, qtdAntes) => {
    const item = botao.closest(".habito-item");
    if (!item) { telaHabitos(); return; }
    const feito = habitoFeitoNoDia(h, hoje);
    item.classList.toggle("feito-hoje", feito);
    const marca = item.querySelector("[data-habito-marcar]");
    if (marca) {
      marca.setAttribute("aria-label", `${feito ? "Desmarcar" : "Marcar"} ${h.nome} hoje`);
      if (feito && !semMotion()) {
        marca.innerHTML = CHECK_SVG;
        marca.classList.remove("concluindo"); void marca.offsetWidth;
        marca.classList.add("concluindo");
        setTimeout(() => { if (marca.isConnected) marca.textContent = "✓"; }, 340);
      } else marca.textContent = feito ? "✓" : "";
    }
    const detalhe = item.querySelector("[data-habito-detalhe]");
    if (detalhe) {
      detalhe.innerHTML = detalheHabitoHTML(h, hoje, inicio);
      const seqEl = detalhe.querySelector("[data-seq-num]");
      if (seqEl) animarNumero(seqEl, sequencia(h), { de: seqAntes });
      const qtdEl = detalhe.querySelector("[data-qtd-num]");
      if (qtdEl) animarNumero(qtdEl, h.registros[hoje] || 0, { de: qtdAntes });
    }
    pulso(marca);
  };
  const mexer = (botao, id, fn) => {
    const l = habitos(); const h = l.find(x => x.id === id); if (!h) return;
    const seqAntes = sequencia(h), qtdAntes = h.registros[hoje] || 0;
    fn(h); salvarHabitos(l); vibrar("sucesso");
    atualizarItem(botao, h, seqAntes, qtdAntes);
  };
  app.querySelectorAll("[data-habito-marcar]").forEach(b => b.addEventListener("click", () => {
    const h = habitos().find(x => x.id === b.dataset.habitoMarcar);
    if (!h) return;
    if (habitoQuantitativo(h)) abrirRegistroHabito(h, hoje, telaHabitos);
    else mexer(b, h.id, x => alternarHabitoHoje(x));
  }));
  app.querySelectorAll("[data-habito-pular]").forEach(b => b.addEventListener("click", () => {
    const l = habitos(); const h = l.find(x => x.id === b.dataset.habitoPular); if (!h) return;
    if (!Array.isArray(h.pulados)) h.pulados = [];
    if (habitoPulado(h, hoje)) h.pulados = h.pulados.filter(d => d !== hoje);
    else h.pulados.push(hoje);
    salvarHabitos(l); vibrar("leve"); telaHabitos();
  }));
  app.querySelectorAll("[data-habito-mais]").forEach(b => b.addEventListener("click", () => {
    const h = habitos().find(x => x.id === b.dataset.habitoMais);
    if (h) abrirRegistroHabito(h, hoje, telaHabitos);
  }));
  /* delegação no item: tocar no registro abre o campo de unidades */
  app.querySelectorAll(".habito-item").forEach(item => item.addEventListener("click", e => {
    const el = e.target.closest("[data-habito-registro]");
    if (!el) return;
    e.stopPropagation(); e.preventDefault();
    const h = habitos().find(x => x.id === el.dataset.habitoRegistro);
    if (h) abrirRegistroHabito(h, hoje, telaHabitos);
  }, true));
  app.querySelectorAll("[data-habito-abrir]").forEach(b => b.addEventListener("click", () => abrirHabito(b.dataset.habitoAbrir)));
  definirFab({ id: "h-adicionar", rotulo: "Novo hábito", classe: "tk-fab",
    acao: () => abrirHabito("") });
}
function abrirHabito(id = "", aoMudar = telaHabitos) {
  const existente = id ? habitos().find(h => h.id === id) : null;
  const h = existente || { id: uid(), nome: "", freqTipo: "diaria", dias: [1, 2, 3, 4, 5, 6, 0], vezesSemana: 3, metaQtd: 1, unidade: "", lembrete: "", registros: {}, arquivado: false, criado: diaChave() };
  const nomesDias = [[1, "seg"], [2, "ter"], [3, "qua"], [4, "qui"], [5, "sex"], [6, "sáb"], [0, "dom"]];
  let lembretesH = lembretesHabito(h);
  let horaNova = "08:00";
  let vezesH = Math.min(7, Math.max(1, Number(h.vezesSemana) || 3));
  let metaH = Math.max(0, Number(h.metaQtd) || 1);
  let unidadeH = h.unidade || "";
  const ultimos28 = Array.from({ length: 28 }, (_, i) => somarDias(diaChave(), i - 27));
  const totalFeitos = Object.keys(h.registros).filter(d => habitoFeitoNoDia(h, d)).length;
  abrirFolha(`
    ${dockCabecalho("#30d158", existente ? "Editar hábito" : "Hábito")}
    <div class="dock-titulo-linha dock-so-max"><h2>${existente ? esc(h.nome) : "Novo hábito"}</h2></div>
    ${existente ? `
    <p class="texto" id="h-resumo">${resumoHabitoTexto(h)}</p>
    <div class="historico" aria-label="Últimos 28 dias, tocar pra corrigir">
      ${ultimos28.map(d => `<button data-dia="${d}" title="${esc(fmtData(d))}"
        class="${habitoFeitoNoDia(h, d) ? "feito" : (h.registros[d] || 0) > 0 ? "parcial" : ""} ${habitoPulado(h, d) ? "pulado" : ""} ${habitoAgendado(h, d) ? "" : "fora"} ${d === diaChave() ? "hoje" : ""}"
        style="--parcial:${Math.min(1, (h.registros[d] || 0) / Math.max(1, Number(h.metaQtd) || 1))}"
        aria-label="${esc(fmtData(d))}${(h.registros[d] || 0) ? ", " + fmtQtd(h.registros[d]) + (h.unidade ? " " + esc(h.unidade) : "") : ""}"></button>`).join("")}
    </div>
` : ""}
    <div class="form habito-form">
      <div class="h-nome-bloco"><label for="h-nome">Hábito</label><input id="h-nome" autocomplete="off" aria-label="Nome do hábito" value="${esc(h.nome)}"></div>
      <div class="h-freq-bloco">${seletorHTML("h-freq", "Frequência", [["diaria", "Todo dia"], ["dias", "Dias da semana"], ["vezes", "Vezes por semana"]], h.freqTipo)}</div>
      <div id="h-dias-bloco" ${h.freqTipo === "dias" ? "" : "hidden"}><label>Dias</label>
        <div class="capsulas dias-semana">${nomesDias.map(([d, r]) =>
          `<button type="button" data-dia-semana="${d}" class="${(h.dias || []).includes(d) ? "on" : ""}">${r}</button>`).join("")}</div></div>
      <div id="h-vezes-bloco" ${h.freqTipo === "vezes" ? "" : "hidden"}><label>Vezes por semana</label>
        <div class="tf-intervalo"><button type="button" data-h-step="vezes|-1" aria-label="Diminuir">−</button>
        <strong id="h-vezes-valor">${vezesH}</strong>
        <button type="button" data-h-step="vezes|1" aria-label="Aumentar">+</button></div></div>
      <button type="button" class="dock-linha h-meta-linha" id="h-meta"><span>Meta</span><strong id="h-meta-valor"></strong></button>
      <div class="h-unidade-bloco"><label for="h-unidade">Unidade</label><input id="h-unidade" autocomplete="off" aria-label="Unidade personalizada" value="${esc(h.unidade)}"></div>
      <div class="h-lembretes-bloco"><label>Lembretes</label>
        <div id="h-lembretes"></div>
        <div id="h-horario">${horarioHTML(horaNova)}</div>
        <button type="button" class="tf-add-item lemb-adicionar" id="h-lembrete-add">+&nbsp; Adicionar lembrete</button>
      </div>
    </div>
    <div class="dock-linhas">
      <button type="button" class="dock-linha" id="h-dock-freq"><span>Frequência</span><strong id="h-dock-freq-valor"></strong></button>
      <button type="button" class="dock-linha dock-lembrete-linha" id="h-dock-lembrete"><span>Lembrete</span><strong id="h-dock-lembrete-valor">${lembretesH[0] || "Sem lembrete"}</strong></button>
      ${existente ? `<button type="button" class="dock-linha" id="h-dock-historico"><span>Histórico</span><strong id="h-dock-historico-valor">${totalFeitos} dias feitos</strong></button>
      <button type="button" class="dock-linha" id="h-dock-acoes"><span>Ações</span><strong>${h.arquivado ? "Desarquivar" : "Arquivar"} · Apagar</strong></button>` : ""}
    </div>
    <button class="salvar" id="h-salvar"><span class="dock-rotulo-compacto">Salvar hábito</span><span class="dock-rotulo-completo">Salvar</span></button>
    ${existente ? `<div class="acoes"><button id="h-arquivar">${h.arquivado ? "Desarquivar" : "Arquivar"}</button><button id="h-apagar">Apagar</button></div>` : ""}`, () => {
    folhaConteudo.querySelectorAll("[data-dia-semana]").forEach(b => b.addEventListener("click", () => {
      b.classList.toggle("on");
      const freq = $("#h-freq");
      if (freq && !folha.classList.contains("maximizada")) {
        freq.value = "dias";
        freq.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }));
    const desenharLembretesH = () => {
      $("#h-lembretes").innerHTML = lembretesH.length
        ? `<div class="lemb-ativos">${lembretesH.map(x =>
            `<button type="button" class="lemb-ativo" data-h-lembrete-remover="${x}">${x}<span aria-hidden="true">${iconeFechar()}</span></button>`).join("")}</div>`
        : "";
      const dockValor = $("#h-dock-lembrete-valor");
      if (dockValor) dockValor.textContent = lembretesH[0] || "Sem lembrete";
    };
    desenharLembretesH();
    const sincronizarDockHabito = () => {
      const el = $("#h-dock-lembrete-valor");
      if (el) el.textContent = lembretesH[0] || "Sem lembrete";
    };
    sincronizarDockHabito();
    const rotuloFreqH = () => {
      const v = $("#h-freq").value;
      if (v === "dias") {
        const dias = [...folhaConteudo.querySelectorAll("[data-dia-semana].on")]
          .map(b => b.textContent.trim());
        return dias.length ? dias.join(" · ") : "Dias da semana";
      }
      if (v === "vezes") return vezesH + "x por semana";
      return "Todo dia";
    };
    const sincronizarFreqH = () => {
      const el = $("#h-dock-freq-valor");
      if (el) el.textContent = rotuloFreqH();
    };
    sincronizarFreqH();
    const sincronizarMetaH = () => {
      const m = $("#h-meta-valor");
      if (m) m.textContent = fmtQtd(metaH) + (unidadeH ? " " + unidadeH : "");
      const campoU = $("#h-unidade");
      if (campoU && campoU.value !== unidadeH) campoU.value = unidadeH;
    };
    sincronizarMetaH();
    $("#h-unidade").addEventListener("input", e => { unidadeH = e.target.value; sincronizarMetaH(); });
    $("#h-meta").addEventListener("click", () => abrirTecladoQuantidade({
      titulo: "Meta", valor: metaH, unidade: unidadeH, editarUnidade: true,
      unidadesUsadas: habitos().map(x => x.unidade).filter(Boolean),
      aoConfirmar: (valor, unidade) => {
        metaH = numHabito(valor); unidadeH = unidade;
        vibrar("leve"); sincronizarMetaH();
      }
    }));
    $("#h-dock-lembrete").addEventListener("click", () => {
      abrirSubPopup("Lembretes", caixa => {
        caixa.innerHTML = `<div data-sub-lemb-ativos></div>` +
          subRotuloHTML("Novo lembrete") +
          `<div id="sub-h-horario">${horarioHTML(horaNova)}</div>` +
          subProntoHTML();
        const atualizarAtivos = () => {
          caixa.querySelector("[data-sub-lemb-ativos]").innerHTML = lembretesH.length
            ? `<div class="lemb-ativos">${lembretesH.map(x =>
                `<button type="button" class="lemb-ativo" data-sub-lemb-remover="${x}">${x}<span aria-hidden="true">${iconeFechar()}</span></button>`).join("")}</div>`
            : "";
        };
        atualizarAtivos();
        ligarHorario(caixa.querySelector("#sub-h-horario"),
          novo => { horaNova = novo; },
          novo => {
            horaNova = novo;
            if (!lembretesH.includes(horaNova))
              lembretesH = [...lembretesH, horaNova].sort();
            desenharLembretesH(); atualizarAtivos();
          });
        caixa.onclick = e => {
          const remover = e.target.closest("[data-sub-lemb-remover]");
          if (remover) {
            lembretesH = lembretesH.filter(x => x !== remover.dataset.subLembRemover);
            vibrar("leve"); desenharLembretesH(); atualizarAtivos(); return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
      });
    });
    if (existente) {
      $("#h-dock-historico").addEventListener("click", () => abrirSubPopup("Histórico", caixa => {
        const atual0 = habitos().find(x => x.id === id) || h;
        caixa.innerHTML = `<p class="sub-nota" data-historico-nota></p>` +
          `<div class="historico">${ultimos28.map(d => `<button type="button" data-sub-dia="${d}"
            class="${habitoFeitoNoDia(atual0, d) ? "feito" : ""} ${habitoPulado(atual0, d) ? "pulado" : ""} ${habitoAgendado(atual0, d) ? "" : "fora"} ${d === diaChave() ? "hoje" : ""}"
            aria-label="${esc(fmtData(d))}"></button>`).join("")}</div>` + subProntoHTML();
        const atualizarNota = atual => {
          caixa.querySelector("[data-historico-nota]").textContent =
            sequencia(atual) + " dias · melhor " + melhorSequencia(atual) + " · 28 dias";
          const resumo = $("#h-resumo");
          if (resumo) {
            const total = Object.keys(atual.registros).filter(d => habitoFeitoNoDia(atual, d)).length;
            resumo.textContent = resumoHabitoTexto(atual);
            const dock = $("#h-dock-historico-valor");
            if (dock) dock.textContent = total + " dias feitos";
          }
        };
        atualizarNota(atual0);
        caixa.onclick = e => {
          const dia = e.target.closest("[data-sub-dia]");
          if (dia) {
            const atual = habitos().find(x => x.id === id); if (!atual) return;
            const d = dia.dataset.subDia;
            if (atual.metaQtd > 1 || atual.unidade) {
              abrirRegistroHabito(atual, d, () => abrirHabito(id, aoMudar), true);
            } else {
              const l = habitos(); const a2 = l.find(x => x.id === id);
              ciclarHabitoDia(a2, d); salvarHabitos(l); vibrar("leve");
              dia.classList.toggle("feito", habitoFeitoNoDia(a2, d));
              dia.classList.toggle("pulado", habitoPulado(a2, d));
              pulso(dia); atualizarNota(a2);
            }
            return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
      }));
      $("#h-dock-acoes").addEventListener("click", () => abrirSubPopup("Ações", caixa => {
        caixa.innerHTML = `<div class="sub-opcoes-lista">
          <button type="button" class="sub-opcao-lista" data-h-acao="arquivar">${h.arquivado ? "Desarquivar hábito" : "Arquivar hábito"}</button>
          <button type="button" class="sub-opcao-lista" data-h-acao="apagar">Apagar hábito</button></div>`;
        caixa.onclick = e => {
          const a = e.target.closest("[data-h-acao]"); if (!a) return;
          fecharSubPopup();
          aposFecharSubPopup(() => { const b = $(a.dataset.hAcao === "arquivar" ? "#h-arquivar" : "#h-apagar");
            if (b) b.click(); });
        };
      }));
    }
    ligarHorario($("#h-horario"), novo => { horaNova = novo; },
      novo => { horaNova = novo;
                if (!lembretesH.includes(horaNova)) lembretesH = [...lembretesH, horaNova].sort();
                desenharLembretesH(); });
    const minhaGeracaoH = folhaGeracao;
    folhaConteudo.addEventListener("click", e => {
      if (minhaGeracaoH !== folhaGeracao) return;
      const step = e.target.closest("[data-h-step]");
      if (step) {
        const [qual, delta] = step.dataset.hStep.split("|");
        if (qual === "vezes") { vezesH = Math.min(7, Math.max(1, vezesH + Number(delta))); const el = $("#h-vezes-valor"); el.textContent = vezesH; pulso(el); }
        else { /* meta é digitada no teclado próprio, sem teto */ }
        vibrar("leve"); return;
      }
      const remover = e.target.closest("[data-h-lembrete-remover]");
      if (remover) { lembretesH = lembretesH.filter(x => x !== remover.dataset.hLembreteRemover); vibrar("leve"); desenharLembretesH(); return; }
      if (e.target.closest("#h-lembrete-add")) {
        if (!lembretesH.includes(horaNova)) lembretesH = [...lembretesH, horaNova].sort();
        vibrar("leve"); desenharLembretesH();
      }
    });
    $("#h-freq").addEventListener("change", e => {
      /* no compacto o bloco de dias é sempre visível (CSS do dock):
         animar altura ali só piscaria */
      if (folha.classList.contains("maximizada"))
        mostrarBloco($("#h-dias-bloco"), e.target.value === "dias");
      else $("#h-dias-bloco").hidden = e.target.value !== "dias";
      mostrarBloco($("#h-vezes-bloco"), e.target.value === "vezes");
      sincronizarFreqH();
    });
    folhaConteudo.querySelectorAll(".historico [data-dia]").forEach(b => b.addEventListener("click", () => {
      const atual0 = habitos().find(x => x.id === id); if (!atual0) return;
      const d0 = b.dataset.dia;
      if (atual0.metaQtd > 1 || atual0.unidade) {
        abrirRegistroHabito(atual0, d0, () => abrirHabito(id, aoMudar), true);
        return;
      }
      const l = habitos(); const atual = l.find(x => x.id === id); if (!atual) return;
      const d = b.dataset.dia;
      ciclarHabitoDia(atual, d);
      salvarHabitos(l);
      b.classList.toggle("feito", habitoFeitoNoDia(atual, d));
      b.classList.toggle("pulado", habitoPulado(atual, d));
      pulso(b);
      const resumo = $("#h-resumo");
      if (resumo) {
        const total = Object.keys(atual.registros).filter(x => habitoFeitoNoDia(atual, x)).length;
        resumo.textContent = resumoHabitoTexto(atual);
        const dock = $("#h-dock-historico-valor");
        if (dock) dock.textContent = total + " dias feitos";
      }
      toast(habitoPulado(atual, d) ? "Dia pulado." : habitoFeitoNoDia(atual, d) ? "Registro salvo." : "Registro removido.", fmtData(d));
    }));
    $("#h-salvar").addEventListener("click", () => {
      const nome = $("#h-nome").value.trim();
      if (!nome) { toast("Informe o nome do hábito."); return; }
      const dados = {
        nome, freqTipo: $("#h-freq").value,
        dias: [...folhaConteudo.querySelectorAll("[data-dia-semana].on")].map(b => Number(b.dataset.diaSemana)),
        vezesSemana: vezesH, metaQtd: metaH > 0 ? metaH : 1,
        unidade: unidadeH.trim(),
        lembretes: lembretesH, lembrete: lembretesH[0] || "",
        lembretesDisparados: existente
          ? (existente.lembretesDisparados || []).filter(x => lembretesH.includes(String(x).slice(11, 16)))
          : []
      };
      if (dados.freqTipo === "dias" && !dados.dias.length) { toast("Selecione pelo menos um dia."); return; }
      const l = habitos();
      if (existente) Object.assign(l.find(x => x.id === id), dados);
      else l.push(Object.assign(h, dados));
      salvarHabitos(l);
      if (lembretesH.length) pedirPermissaoNotificacao();
      fecharFolha(); toast("Hábito salvo.", nome); aposFecharFolha(aoMudar);
    });
    if (existente) {
      $("#h-arquivar").addEventListener("click", () => {
        const l = habitos(); const atual = l.find(x => x.id === id);
        atual.arquivado = !atual.arquivado; salvarHabitos(l);
        fecharFolha(); toast(atual.arquivado ? "Hábito arquivado." : "Hábito desarquivado."); aposFecharFolha(aoMudar);
      });
      $("#h-apagar").addEventListener("click", () => {
        abrirConfirmarSub("Apagar hábito", h.nome + " · histórico junto.", "Apagar", () => {
          const snapshot = JSON.stringify(habitos());
          salvarHabitos(habitos().filter(x => x.id !== id));
          fecharFolha();
          toast("Hábito apagado.", h.nome, { rotulo: "Desfazer", fn: () => { salvarHabitos(JSON.parse(snapshot)); aoMudar(); } });
          aposFecharFolha(aoMudar);
        });
      });
    }
  }, null, { classe: "dock-area dock-habito" });
}

/* lembretes: no APK, alarme nativo do Android (toca com app fechado);
   no navegador, notificação do sistema se ele permitir */
/* permissão pedida no primeiro uso que precisa dela (salvar com
   lembrete), sem recriar botão Lembretes na página (v128) */
/* estado real das notificações, sem inventar: no APK vem da ponte
   (areNotificationsEnabled + canais); APK antigo sem a ponte nova
   devolve null e a tela diz o limite em vez de botão morto. */
function estadoNotificacoes() {
  try {
    if (window.SynapseAndroid && SynapseAndroid.estadoPermissoes) {
      const e = JSON.parse(SynapseAndroid.estadoPermissoes());
      return (e && typeof e === "object" && "notificacao" in e) ? e : null;
    }
  } catch {}
  return null;
}
function versaoApkInfo() {
  try {
    if (window.SynapseAndroid && SynapseAndroid.versaoApk) {
      const bruto = SynapseAndroid.versaoApk();
      const v = typeof bruto === "string" && bruto.trim().startsWith("{")
        ? JSON.parse(bruto) : bruto;
      if (v && typeof v === "object" && v.versionName) return v;
      if (typeof v === "string" && v.trim()) {
        const m = /^(.*?)\s*\((\d+)\)\s*$/.exec(v.trim());
        return m ? { versionName: m[1], versionCode: m[2] }
          : { versionName: v.trim(), versionCode: "" };
      }
    }
  } catch {}
  return null;
}
/* destino é lista fechada no nativo; a página nunca monta intent */
function abrirConfigAndroid(destino) {
  try {
    if (window.SynapseAndroid && SynapseAndroid.abrirConfiguracoesAndroid) {
      SynapseAndroid.abrirConfiguracoesAndroid(destino);
      return true;
    }
  } catch {}
  return false;
}
function pedirPermissaoNotificacao() {
  /* no APK: diálogo do sistema no contexto (salvar com lembrete ou
     tocar na página). Negada de vez, quem abre as configurações do
     Android é a página de Notificações, não um salvar qualquer. */
  if (window.SynapseAndroid) {
    try {
      if (SynapseAndroid.pedirPermissaoNotificacao)
        return SynapseAndroid.pedirPermissaoNotificacao();
    } catch {}
    return "sem-ponte";
  }
  if ("Notification" in window && Notification.permission === "default") {
    try { Notification.requestPermission(); } catch {}
    return "pedindo";
  }
  return ("Notification" in window && Notification.permission === "granted")
    ? "permitidas" : "bloqueadas";
}
/* ocorrências de uma tarefa entre duas datas (recorrente entra por
   cada ocorrência, não só pela armazenada) */
function ocorrenciasEntre(t, de, ate) {
  const saida = [];
  if (!t.data || !t.hora) return saida;
  let chave = de < t.data ? t.data : de;
  for (let i = 0; i < 400 && chave <= ate; i++) {
    if (ocorreEm(t, chave)) saida.push(chave);
    chave = somarDias(chave, 1);
  }
  return saida;
}
function avisar(titulo, sub) {
  toast(titulo, sub);
  /* no APK quem toca é o alarme nativo agendado; notificar aqui duplicaria */
  if (window.SynapseAndroid) return;
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification("Synapse", { body: titulo + (sub ? " · " + sub : "") }); } catch {}
  }
}
/* um cálculo só agenda e alimenta "Próximos lembretes" na página:
   o que a tela mostra é exatamente o que o Android recebeu. */
function montarLembretesAgendados() {
  const pref = preferenciasNotificacao();
  const agora = Date.now(), limite = agora + 14 * 24 * 3600000, itens = [];
  tarefas().forEach(t => {
    if (t.feito || !t.data || !t.hora) return;
    const lems = lembretesTarefa(t);
    if (!lems.length) return;
    /* recorrente agenda as ocorrências dos próximos 14 dias (mais o
       alcance do lembrete mais cedo), não só a ocorrência guardada */
    const alcance = Math.ceil(Math.max(...lems) / 1440);
    ocorrenciasEntre(t, diaChave(), somarDias(diaChave(), 14 + alcance)).forEach(chave => {
      lems.forEach(m => {
        const disparar = new Date(`${chave}T${t.hora}:00`).getTime() - m * 60000;
        if (disparar > agora && disparar < limite)
          itens.push({ quando: disparar, titulo: t.titulo, sub: fmtData(chave) + " · " + rotuloHorarioTarefa(t), tipo: "tarefa", itemId: t.id, persistente: !!t.persistente || pref.persistenteTarefas, adiarMin: pref.adiarMin });
      });
    });
  });
  const listaHabitos = habitos();
  for (let d = 0; d < 14; d++) {
    const dia = somarDias(diaChave(), d);
    listaHabitos.forEach(h => {
      if (h.arquivado || !habitoAgendado(h, dia)) return;
      if (d === 0 && habitoFeitoNoDia(h, dia)) return;
      lembretesHabito(h).forEach(hora => {
        const disparar = new Date(`${dia}T${hora}:00`).getTime();
        if (disparar > agora && disparar < limite)
          itens.push({ quando: disparar, titulo: h.nome, sub: "hábito de hoje", tipo: "habito", itemId: h.id, persistente: pref.persistenteHabitos, adiarMin: pref.adiarMin });
      });
    });
  }
  /* finanças: vencimento pendente avisa pela regra da página
     (padrão 1 dia antes às 9h). Concluir na notificação abre a
     transação; dinheiro nunca se marca pago por toque nela. */
  if (pref.financasAtivo) {
    try {
      financas().transacoes.forEach(t => {
        if (t.status !== "pendente" || t.tipo === "transferencia" ||
            t.objetivoId || !/^\d{4}-\d{2}-\d{2}$/.test(t.dataVencimento || ""))
          return;
        const dia = somarDias(t.dataVencimento, -pref.financasDiasAntes);
        const disparar = new Date(`${dia}T${pref.financasHora}:00`).getTime();
        if (disparar > agora && disparar < limite)
          itens.push({ quando: disparar, titulo: t.descricao || t.titulo || "Vencimento",
            sub: "vence " + fmtData(t.dataVencimento), tipo: "financa",
            itemId: t.id, persistente: pref.persistenteFinancas,
            adiarMin: pref.adiarMin });
      });
    } catch {}
  }
  return itens.sort((a, b) => a.quando - b.quando);
}
function agendarAlarmesNativos() {
  if (!window.SynapseAndroid || !SynapseAndroid.agendar) return;
  /* teto nativo: 200 alarmes e 262144 bytes de JSON — título longo
     truncado aqui, senão o nativo descarta a agenda inteira calado */
  try {
    const itens = montarLembretesAgendados().slice(0, 200).map(i => ({
      ...i, titulo: String(i.titulo || "").slice(0, 180),
      sub: String(i.sub || "").slice(0, 180) }));
    let json = JSON.stringify(itens);
    while (json.length > 240000 && itens.length) {
      itens.pop(); json = JSON.stringify(itens);
    }
    SynapseAndroid.agendar(json);
  } catch {}
}
function conferirLembretes() {
  const agora = new Date();
  const lista = tarefas();
  let mudou = false;
  lista.forEach(t => {
    if (t.feito || !t.data || !t.hora) return;
    if (!Array.isArray(t.lembretesDisparados)) t.lembretesDisparados = t.lembreteDisparado ? [t.lembreteDisparado] : [];
    const lems = lembretesTarefa(t);
    if (!lems.length) return;
    const alcance = Math.ceil(Math.max(...lems) / 1440);
    ocorrenciasEntre(t, somarDias(diaChave(), -1), somarDias(diaChave(), alcance)).forEach(dataOcc => {
      const quando = new Date(`${dataOcc}T${t.hora}:00`);
      lems.forEach(m => {
        const disparar = new Date(quando.getTime() - m * 60000);
        const chave = disparar.toISOString();
        if (agora >= disparar && agora - disparar < 12 * 3600000 && !t.lembretesDisparados.includes(chave)) {
          t.lembretesDisparados.push(chave); t.lembreteDisparado = chave; mudou = true;
          avisar(t.titulo, fmtData(dataOcc) + " · " + rotuloHorarioTarefa(t));
        }
      });
    });
  });
  if (mudou) salvarTarefas(lista);
  const hoje = diaChave();
  const hs = habitos(); let mudouH = false;
  hs.forEach(h => {
    if (h.arquivado || !habitoAgendado(h, hoje) || habitoFeitoNoDia(h, hoje)) return;
    if (!Array.isArray(h.lembretesDisparados)) h.lembretesDisparados = [];
    lembretesHabito(h).forEach(hora => {
      const disparar = new Date(`${hoje}T${hora}:00`);
      const chave = hoje + "T" + hora;
      if (agora >= disparar && agora - disparar < 12 * 3600000 && !h.lembretesDisparados.includes(chave)) {
        h.lembretesDisparados.push(chave); h.lembreteDisparado = chave; mudouH = true;
        avisar(h.nome, (h.metaQtd > 1 || h.unidade)
          ? "faltam " + fmtQtd(Math.max(0, h.metaQtd - (h.registros[hoje] || 0))) + (h.unidade ? " " + h.unidade : "")
          : "hábito de hoje");
      }
    });
  });
  if (mudouH) salvarHabitos(hs);
  agendarAlarmesNativos();
}
/* Concluir tocado na notificacao persistente: o APK guarda a acao e
   chama isto ao abrir/retomar. Tarefa conclui (recorrente avanca),
   habito marca o dia. */
window.__synapseAcaoLembrete = function(acao, tipo, id) {
  if (acao !== "concluir" || !id) return;
  if (tipo === "financa") {
    location.hash = "#/financas/transacoes";
    toast("Vencimento.", "Confira e efetive aqui dentro.");
    return;
  }
  if (tipo === "habito") {
    const lista = habitos();
    const h = lista.find(x => x.id === id);
    if (!h || habitoFeitoNoDia(h, diaChave())) return;
    alternarHabitoHoje(h);
    salvarHabitos(lista);
    toast("Hábito concluído.", h.nome);
    render();
    return;
  }
  const t = tarefas().find(x => x.id === id);
  if (!t || t.feito) return;
  concluirTarefa(id, render);
};
setInterval(conferirLembretes, 30000);
setTimeout(conferirLembretes, 2500);

/* journal: escrever o dia, dados locais */
let journalBusca = "";
function journal() {
  const l = store.get("journal", []);
  return (Array.isArray(l) ? l : []).filter(e => e && typeof e === "object" && String(e.texto || "").trim())
    .map((e, i) => ({ ...e, id: e.id || "legado-" + i, data: /^\d{4}-\d{2}-\d{2}$/.test(e.data || "") ? e.data : "" }));
}
function rotuloQuandoJournal(agora = new Date()) {
  const dias = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  return `${dias[agora.getDay()]} · ${agora.getDate()} ${meses[agora.getMonth()]} · ` +
    String(agora.getHours()).padStart(2, "0") + ":" + String(agora.getMinutes()).padStart(2, "0");
}
function telaJournal(opcoes = {}) {
  if (!opcoes || typeof opcoes !== "object") opcoes = {};
  const scrollAntes = app.scrollTop;
  app.className = "";
  const q = normalizarBusca(journalBusca.trim());
  const entradas = journal().filter(e => !q || normalizarBusca(e.texto + " " + (e.quando || "")).includes(q));
  const capturados = pensamentos();
  app.innerHTML = `
    <div class="kick">Rotina</div>
    <h1 class="big titulo">Journal.</h1>
    <div class="busca-caixa tk-busca journal-busca">
      <span class="busca-icone" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg></span>
      <input id="j-busca" class="busca" type="search" autocomplete="off"  value="${esc(journalBusca)}" aria-label="Buscar no journal">
    </div>
    ${capturados.length ? `
    <div class="kick pensamento-kick">Pensamentos · ${capturados.length}</div>
    <div class="lista pensamento-lista">${capturados.map((e, idx) => `
      <div class="item journal-item pensamento-item" style="--i:${Math.min(idx, 6)}">
        <div>
          <div class="texto-entrada">${esc(e.texto)}</div>
          <div class="quando">${esc(e.quando || "")}</div>
          <div class="pensamento-acoes">
            <button data-pensamento-tarefa="${idx}">Virar tarefa</button>
            <button data-pensamento-entrada="${idx}">Virar entrada</button>
          </div>
        </div>
        <button class="journal-apagar" data-pensamento-apagar="${idx}" aria-label="Apagar pensamento">${iconeFechar()}</button>
      </div>`).join("")}</div>` : ""}
    ${entradas.length ? `<div class="lista${opcoes.semCascata ? "" : " journal-entra"}">${entradas.map((e, idx) => `
      <div class="item journal-item${opcoes.novo && idx === 0 ? " novo" : ""}" style="--i:${Math.min(idx, 6)}">
        <button class="journal-abrir" data-journal-editar="${esc(e.id)}" aria-label="Editar entrada">
          <span class="texto-entrada">${esc(e.texto)}</span>
          <span class="quando">${esc(e.quando || (e.data ? fmtData(e.data) : ""))}</span>
        </button>
        <button class="journal-apagar" data-journal-apagar="${esc(e.id)}" aria-label="Apagar entrada">${iconeFechar()}</button>
      </div>`).join("")}</div>`
    : `<div class="vazio vazio-composto"><span class="vazio-simbolo" aria-hidden="true">✎</span><strong>${q ? "Nenhuma entrada com essa busca." : "Nenhuma entrada."}</strong></div>`}`;
  app.scrollTop = scrollAntes;
  let buscaTimer = 0;
  $("#j-busca").addEventListener("input", e => {
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => {
      if (e.target.value === journalBusca) return;
      journalBusca = e.target.value;
      const pos = e.target.selectionStart;
      telaJournal({ semCascata: true });
      const campo = $("#j-busca"); campo.focus(); campo.setSelectionRange(pos, pos);
    }, 140);
  });
  app.querySelectorAll("[data-journal-editar]").forEach(el =>
    el.addEventListener("click", () => {
      const entrada = journal().find(e => e.id === el.dataset.journalEditar);
      if (entrada) abrirEscreverJournal(telaJournal, entrada);
    }));
  app.querySelectorAll("[data-journal-apagar]").forEach(el =>
    el.addEventListener("click", () => {
      const entrada = journal().find(e => e.id === el.dataset.journalApagar);
      abrirConfirmarSub("Apagar entrada",
        entrada ? entrada.texto.slice(0, 90) : "", "Apagar", () => {
          const snapshot = JSON.stringify(journal());
          store.set("journal", journal().filter(e => e.id !== el.dataset.journalApagar));
          aposFecharSubPopup(() => {
            toast("Entrada apagada.", "", { rotulo: "Desfazer", fn: () => {
              store.set("journal", JSON.parse(snapshot)); telaJournal({ semCascata: true });
            }});
            const item = el.closest(".journal-item");
            colapsarElemento(item, () => telaJournal({ semCascata: true }));
          });
        });
    }));
  /* pensamento capturado tem destino: revisar aqui e promover sem
     duplicar — vira tarefa (sem data, na Entrada) ou entrada do
     Journal, e sai da lista de pensamentos */
  const tirarPensamento = idx => {
    const lista = pensamentos();
    const [item] = lista.splice(idx, 1);
    store.set("capturas", lista);
    return item;
  };
  app.querySelectorAll("[data-pensamento-tarefa]").forEach(el =>
    el.addEventListener("click", () => {
      const item = tirarPensamento(Number(el.dataset.pensamentoTarefa));
      if (!item) return;
      const lista = tarefas();
      lista.push(novaTarefaBase({ titulo: String(item.texto).trim() }));
      salvarTarefas(lista);
      toast("Tarefa criada.", "Sem data, na Entrada.");
      telaJournal({ semCascata: true });
    }));
  app.querySelectorAll("[data-pensamento-entrada]").forEach(el =>
    el.addEventListener("click", () => {
      const item = tirarPensamento(Number(el.dataset.pensamentoEntrada));
      if (!item) return;
      const lista = journal();
      lista.unshift({ id: uid(), texto: String(item.texto).trim(), quando: item.quando || rotuloQuandoJournal(), data: diaChave() });
      store.set("journal", lista);
      toast("Entrada salva.");
      telaJournal({ semCascata: true, novo: true });
    }));
  app.querySelectorAll("[data-pensamento-apagar]").forEach(el =>
    el.addEventListener("click", () => {
      const item = pensamentos()[Number(el.dataset.pensamentoApagar)];
      abrirConfirmarSub("Apagar pensamento",
        item ? String(item.texto).slice(0, 90) : "", "Apagar", () => {
          const snapshot = JSON.stringify(pensamentos());
          tirarPensamento(Number(el.dataset.pensamentoApagar));
          aposFecharSubPopup(() => {
            toast("Pensamento apagado.", "", { rotulo: "Desfazer", fn: () => {
              store.set("capturas", JSON.parse(snapshot)); telaJournal({ semCascata: true });
            }});
            const linha = el.closest(".pensamento-item");
            colapsarElemento(linha, () => telaJournal({ semCascata: true }));
          });
        });
    }));
  definirFab({ id: "j-nova-entrada", rotulo: "Nova entrada", classe: "tk-fab",
    acao: () => abrirEscreverJournal() });
}
function abrirEscreverJournal(aoMudar = telaJournal, entrada = null) {
  abrirFolha(`
    ${dockCabecalho("#bf5af2", "Journal")}
    <textarea id="j-texto" class="dock-texto" aria-label="Journal">${entrada ? esc(entrada.texto) : ""}</textarea>
    <button class="salvar" id="j-salvar">${entrada ? "Salvar alterações" : "Salvar entrada"}</button>`, () => {
    $("#j-salvar").addEventListener("click", () => {
      const texto = $("#j-texto").value.trim();
      if (!texto) { toast("Escreva o texto."); return; }
      const lista = journal();
      if (entrada) {
        const alvo = lista.find(e => e.id === entrada.id);
        if (alvo) { alvo.texto = texto; if (!alvo.data) alvo.data = diaChave(); }
        store.set("journal", lista);
        fecharFolha(); toast("Entrada salva.");
        aposFecharFolha(() => telaJournal({ semCascata: true }));
        return;
      }
      lista.unshift({ id: uid(), texto, quando: rotuloQuandoJournal(), data: diaChave() });
      store.set("journal", lista);
      fecharFolha();
      toast("Entrada salva.");
      aposFecharFolha(() => aoMudar === telaJournal ? telaJournal({ novo: true }) : aoMudar());
    });
  }, null, { classe: "dock-area dock-journal" });
}

/* finanças: módulo completo abaixo; Objetivos na coleção própria. */
const brl = v => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parseValor = txt => { const t = String(txt).trim(); return parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); };
function objetivos() {
  const l = store.get("objetivos", []);
  const lista = (Array.isArray(l) ? l : []).filter(o => o && typeof o === "object")
    .map(o => {
      const out = { ...o, id: o.id || uid(), nome: String(o.nome ?? ""),
        meta: Math.max(0, Number(o.meta) || 0),
        guardado: Math.max(0, Number(o.guardado) || 0),
        estado: ["ativo", "pausado", "concluido", "arquivado"].includes(o.estado)
          ? o.estado : "ativo",
        simbolo: finSimboloValido(o.simbolo), cor: FIN_CORES.includes(o.cor) ? o.cor : "#64d2ff",
        imagem: finImagemValida(o.imagem),
        contaId: String(o.contaId || ""),
        dataAlvo: /^\d{4}-\d{2}-\d{2}$/.test(o.dataAlvo || "") ? o.dataAlvo : "" };
      if (o.dataAlvo && !out.dataAlvo)
        preservarInvalido(out, "dataAlvo", o.dataAlvo, "objetivos", out.id);
      if (o.meta !== undefined && !Number.isFinite(Number(o.meta)))
        preservarInvalido(out, "meta", o.meta, "objetivos", out.id);
      if (o.guardado !== undefined && !Number.isFinite(Number(o.guardado)))
        preservarInvalido(out, "guardado", o.guardado, "objetivos", out.id);
      return out;
    });
  /* guardado derivado: se há movimentos guardar/resgatar, eles mandam;
     o campo salvo é só legado de objetivo sem movimento */
  try {
    const movs = financas().transacoes.filter(t => t.objetivoId && t.objetivoMovimento);
    for (const o of lista) {
      const meus = movs.filter(t => t.objetivoId === o.id);
      if (meus.length) o.guardado = Math.max(0, meus.reduce((s, t) =>
        s + (t.objetivoMovimento === "guardar" ? t.valor : -t.valor), 0));
    }
  } catch (e) { /* sem finanças ainda: vale o guardado salvo */ }
  return lista;
}
function salvarObjetivos(lista) { store.set("objetivos", lista); }

function telaObjetivos() {
  app.className = "";
  const lista = objetivos();
  const f = financas();
  app.innerHTML = `
    <div class="kick">Finanças</div>
    <h1 class="big titulo">Objetivos.</h1>
    ${lista.length ? (() => { const pat = finPatrimonio(f);
      const linha = (rotulo, valor) => `<div class="objetivo-patrimonio-linha">
        <span>${rotulo}</span><strong>R$ ${brl(valor)}</strong></div>`;
      return `<div class="objetivo-patrimonio">
        ${linha("Patrimônio", pat.total)}${linha("Livre", pat.saldo)}
        ${linha("Objetivos", pat.objetivos)}${linha("Investimentos", pat.investimentos)}
      </div>`; })() : ""}
    ${lista.length ? `<div class="lista">${lista.map((o, idx) => {
      const movs = f.transacoes.filter(t => t.objetivoId === o.id && t.objetivoMovimento)
        .sort((a, b) => a.data.localeCompare(b.data));
      const ultimoAporte = [...movs].reverse()
        .find(t => t.objetivoMovimento === "guardar");
      const ritmo = (() => {
        if (!movs.length || o.guardado <= 0 || o.meta <= o.guardado) return "";
        const meses = Math.max(1, (Date.now() - new Date(movs[0].data + "T12:00:00")) / (30.44 * 864e5));
        const porMes = o.guardado / meses;
        if (!(porMes > 0)) return "";
        const chega = new Date(Date.now() + (o.meta - o.guardado) / porMes * 30.44 * 864e5);
        return " · R$ " + brl(porMes) + "/mês · " +
          FIN_MESES[chega.getMonth()] + "/" + chega.getFullYear();
      })();
      const pct = o.meta > 0 ? Math.min(100, Math.round(o.guardado / o.meta * 100)) : 0;
      const falta = Math.max(0, o.meta - o.guardado);
      return `
      <div class="item objetivo-item" style="--i:${idx}">
        <button type="button" class="objetivo-topo objetivo-abrir" data-id="${esc(o.id)}"
          aria-label="Detalhe de ${esc(o.nome)}">
          ${finSimboloHTML(o)}
          <span class="objetivo-texto">
            <span class="nome">${esc(o.nome)}${o.estado !== "ativo" ? " · " + o.estado : ""}</span>
            <span class="quando">R$ ${brl(o.guardado)} de R$ ${brl(o.meta)}${falta > 0 ? ` · faltam R$ ${brl(falta)}` : " · meta atingida"}${(() => {
              if (!o.dataAlvo || falta <= 0) return "";
              const meses = Math.max(1, Math.ceil(
                (new Date(o.dataAlvo + "T12:00:00") - new Date()) / (30.44 * 864e5)));
              return " · até " + o.dataAlvo.slice(8, 10) + "/" + o.dataAlvo.slice(5, 7) +
                "/" + o.dataAlvo.slice(0, 4) + " · R$ " + brl(falta / meses) + "/mês";
            })()}${ritmo}</span>
          </span>
          <span class="objetivo-pct">${pct}%</span>
        </button>
        <div class="objetivo-trilho" aria-hidden="true">
          <div class="objetivo-barra" data-fin-barra="obj-${o.id}" data-p="${pct / 100}"
            style="transform:scaleX(${pct / 100})"></div>
          ${[25, 50, 75].map(m => `<span class="objetivo-marco ${pct >= m ? "atingido" : ""}"
            style="left:${m}%"></span>`).join("")}
        </div>
        <div class="objetivo-acoes">
          <button class="objetivo-adicionar" data-id="${esc(o.id)}">Guardar</button>
          ${ultimoAporte ? `<button class="objetivo-adicionar objetivo-de-novo"
            data-id="${esc(o.id)}" data-valor="${ultimoAporte.valor}">
            Guardar de novo R$ ${brl(ultimoAporte.valor)}</button>` : ""}
          <button class="objetivo-adicionar objetivo-detalhe" data-id="${esc(o.id)}">Detalhe</button>
        </div>
      </div>`;
    }).join("")}</div>`
    : `<div class="objetivo-vazio">
        ${finSimboloHTML({ nome: "Objetivo", cor: FIN_CORES[1], simbolo: "alvo" },
          "objetivo-vazio-simbolo")}
        <div class="objetivo-vazio-texto">Nenhum objetivo ainda.</div>
      </div>`}`;
  app.querySelectorAll(".objetivo-adicionar:not(.objetivo-de-novo):not(.objetivo-detalhe)")
    .forEach(el => el.addEventListener("click", () =>
      abrirAdicionarValor(el.dataset.id)));
  app.querySelectorAll(".objetivo-de-novo").forEach(el =>
    el.addEventListener("click", () =>
      abrirAdicionarValor(el.dataset.id, telaObjetivos, "guardar",
        Number(el.dataset.valor) || 0)));
  app.querySelectorAll(".objetivo-abrir, .objetivo-detalhe").forEach(el =>
    el.addEventListener("click", () => abrirDetalheObjetivo(el.dataset.id)));
  definirFab({ id: "o-criar", rotulo: "Criar objetivo", classe: "tk-fab",
    acao: () => abrirCriarObjetivo() });
}
/* detalhe do objetivo: histórico, marcos, ritmo e ações em linhas */
function abrirDetalheObjetivo(id) {
  const o = objetivos().find(x => x.id === id);
  if (!o) return;
  const f = financas();
  const movs = f.transacoes.filter(t => t.objetivoId === id && t.objetivoMovimento)
    .sort((a, b) => a.data.localeCompare(b.data) ||
      String(a.horaLancamento || "").localeCompare(String(b.horaLancamento || "")));
  const pct = o.meta > 0 ? Math.min(100, Math.round(o.guardado / o.meta * 100)) : 0;
  const falta = Math.max(0, o.meta - o.guardado);
  const ultimoAporte = [...movs].reverse()
    .find(t => t.objetivoMovimento === "guardar");
  const idealMes = o.dataAlvo && falta > 0
    ? falta / Math.max(1, Math.ceil(
        (new Date(o.dataAlvo + "T12:00:00") - new Date()) / (30.44 * 864e5)))
    : 0;
  const ritmoMes = (() => {
    if (!movs.length || o.guardado <= 0) return 0;
    const meses = Math.max(1,
      (Date.now() - new Date(movs[0].data + "T12:00:00")) / (30.44 * 864e5));
    return o.guardado / meses;
  })();
  let acumulado = 0;
  const historico = movs.map(t => {
    acumulado = Math.max(0, acumulado +
      (t.objetivoMovimento === "guardar" ? t.valor : -t.valor));
    return finLinhaValor(
      (t.objetivoMovimento === "guardar" ? "Guardar" : "Resgatar") +
        " · " + finDataBR(t.data),
      t.valor, t.objetivoMovimento === "guardar" ? "+" : "-");
  });
  abrirSubPopup(o.nome, caixa => {
    caixa.innerHTML = `
      <div class="objetivo-detalhe-topo">
        ${finSimboloHTML(o, "objetivo-detalhe-simbolo")}
        <div><strong>R$ ${brl(o.guardado)}</strong>
          <small>de R$ ${brl(o.meta)} · ${pct}%</small></div>
      </div>
      <div class="objetivo-trilho" aria-hidden="true">
        <div class="objetivo-barra" style="transform:scaleX(${pct / 100})"></div>
        ${[25, 50, 75].map(m => `<span class="objetivo-marco ${pct >= m ? "atingido" : ""}"
          style="left:${m}%"></span>`).join("")}
      </div>` +
      subLinhasHTML([
        finLinhaValor("Faltam", falta),
        ...(idealMes ? [finLinhaValor("Ideal por mês", idealMes)] : []),
        ...(ritmoMes ? [finLinhaValor("Ritmo", ritmoMes)] : []),
        ...(o.dataAlvo ? [["Data", finDataBR(o.dataAlvo)]] : []),
        ...(o.contaId && finContaNome(f, o.contaId)
          ? [["Conta", finContaNome(f, o.contaId)]] : []),
        ["Estado", o.estado]
      ]) +
      (historico.length ? subRotuloHTML("Histórico") + subLinhasHTML(historico) : "") +
      `<div class="dock-linhas">
        <button type="button" class="dock-linha" data-obj-guardar>
          <span>Guardar</span><strong></strong></button>
        ${ultimoAporte ? `<button type="button" class="dock-linha" data-obj-de-novo>
          <span>Guardar de novo</span><strong>R$ ${brl(ultimoAporte.valor)}</strong></button>` : ""}
        <button type="button" class="dock-linha" data-obj-resgatar>
          <span>Resgatar</span><strong></strong></button>
        <button type="button" class="dock-linha" data-obj-editar>
          <span>Editar</span><strong></strong></button>
        ${o.estado === "ativo" ? `<button type="button" class="dock-linha" data-obj-estado="pausado">
          <span>Pausar</span><strong></strong></button>
        <button type="button" class="dock-linha" data-obj-estado="concluido">
          <span>Concluir</span><strong></strong></button>` :
        `<button type="button" class="dock-linha" data-obj-estado="ativo">
          <span>Reativar</span><strong></strong></button>`}
        <button type="button" class="dock-linha" data-obj-estado="arquivado">
          <span>Arquivar</span><strong></strong></button>
        <button type="button" class="dock-linha" data-obj-apagar>
          <span>Apagar</span><strong></strong></button>
      </div>` + subProntoHTML();
    caixa.onclick = e => {
      const ir = fn => { fecharSubPopup(); setTimeout(fn, 60); };
      if (e.target.closest("[data-obj-guardar]"))
        return ir(() => abrirAdicionarValor(id));
      if (e.target.closest("[data-obj-de-novo]"))
        return ir(() => abrirAdicionarValor(id, telaObjetivos, "guardar",
          ultimoAporte.valor));
      if (e.target.closest("[data-obj-resgatar]"))
        return ir(() => abrirAdicionarValor(id, telaObjetivos, "resgatar"));
      if (e.target.closest("[data-obj-editar]"))
        return ir(() => abrirCriarObjetivo(telaObjetivos, id));
      const estadoBtn = e.target.closest("[data-obj-estado]");
      if (estadoBtn) {
        const lista = objetivos();
        const alvo = lista.find(x => x.id === id);
        if (alvo) alvo.estado = estadoBtn.dataset.objEstado;
        salvarObjetivos(lista); vibrar("leve");
        fecharSubPopup(); telaObjetivos(); return;
      }
      if (e.target.closest("[data-obj-apagar]"))
        return ir(() => abrirApagarObjetivo(id));
      if (e.target.closest("[data-sub-pronto]")) {
        vibrar("leve"); fecharSubPopup();
      }
    };
  });
}

function objetivoContasHTML(f, selecionada = "") {
  if (!finContasAtivas(f).length) return `<div class="objetivo-sem-conta">
    ${f.contas.length ? "Suas contas estão arquivadas. Desarquive ou cadastre uma conta ativa."
      : "Cadastre uma conta primeiro."}</div>`;
  return `<div class="objetivo-contas" role="radiogroup" aria-label="Conta do objetivo">
    ${finContasAtivas(f).map((c, i) => {
      const saldo = finSaldoConta(f, c);
      return `<button type="button" class="objetivo-conta ${c.id === selecionada ? "on" : ""}"
        data-objetivo-conta="${esc(c.id)}" role="radio" aria-checked="${c.id === selecionada}"
        style="--i:${i}">
        ${finLogoHTML(c)}
        <span class="objetivo-conta-texto"><span class="nome">${esc(c.nome)}</span>
          <span class="fin-conta-tipo">${esc(c.tipo)}</span></span>
        <span class="objetivo-conta-saldo"><small>saldo</small>R$ ${brl(saldo)}</span>
        <span class="objetivo-conta-marca" aria-hidden="true"></span>
      </button>`;
    }).join("")}
  </div>`;
}
function objetivoMovimentoSalvar(id, tipo, valor, contaId) {
  const f = financas();
  const conta = f.contas.find(c => c.id === contaId);
  if (!conta) return { ok: false, msg: "Selecione a conta.",
    sub: tipo === "guardar" ? "Conta de origem do valor." : "Conta de destino do resgate." };
  const lista = objetivos();
  const atual = lista.find(x => x.id === id);
  if (!atual) return { ok: false, msg: "Objetivo não encontrado." };
  const saldo = finSaldoConta(f, conta);
  if (tipo === "guardar" && valor > saldo)
    return { ok: false, msg: "Saldo insuficiente.",
      sub: conta.nome + " · saldo R$ " + brl(saldo) };
  if (tipo === "resgatar" && valor > atual.guardado)
    return { ok: false, msg: "Valor maior que o guardado.",
      sub: "Guardado: R$ " + brl(atual.guardado) };
  /* Transferência interna: mexe no saldo da conta sem virar receita
     nem despesa do mês. Guardar debita a origem; resgatar credita o destino. */
  f.transacoes.push({ id: uid(), tipo: "transferencia",
    descricao: (tipo === "guardar" ? "Guardar" : "Resgatar") + " · " + atual.nome,
    valor, data: diaChave(), dataLancamento: diaChave(),
    dataVencimento: diaChave(), dataEfetivacao: diaChave(),
    contaId: tipo === "guardar" ? conta.id : "",
    contaDestinoId: tipo === "resgatar" ? conta.id : "",
    categoriaId: "", status: "efetivada", tags: ["objetivo"],
    recorrente: false, objetivoId: atual.id, objetivoMovimento: tipo, cupom: null });
  atual.guardado = tipo === "guardar"
    ? atual.guardado + valor : Math.max(0, atual.guardado - valor);
  atual.contaId = conta.id;
  salvarFinancas(f);
  salvarObjetivos(lista);
  return { ok: true, atual, conta,
    saldoConta: saldo + (tipo === "guardar" ? -valor : valor) };
}

function abrirCriarObjetivo(aoMudar = telaObjetivos, editarId = "") {
  const f = financas();
  const editando = editarId ? objetivos().find(o => o.id === editarId) : null;
  let estadoObj = editando ? editando.estado : "ativo";
  const estadoSimboloObj = {
    cor: editando ? editando.cor : FIN_CORES[1],
    simbolo: editando ? editando.simbolo : "alvo",
    imagem: editando ? (editando.imagem || "") : "",
    herdado: false, tocou: false, usarPai: false,
    nome: () => { const el = document.getElementById("o-nome");
      return el ? el.value.trim() : (editando ? editando.nome : ""); },
    sub: () => "Objetivo"
  };
  let contaId = editando && editando.contaId ? editando.contaId
    : finContasAtivas(f)[0] ? finContasAtivas(f)[0].id : "";
  abrirFolha(`
    ${dockCabecalho("#64d2ff", "Objetivo")}
    <div class="form objetivo-form">
      <div class="o-nome-bloco"><label for="o-nome">Nome</label><input id="o-nome" autocomplete="off" value="${esc(editando ? editando.nome : "")}"></div>
      <div class="o-meta-bloco"><label for="o-meta">Meta</label><input id="o-meta" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${editando ? brl(editando.meta) : ""}"></div>
      <div class="dock-completo" ${editando ? "hidden" : ""}><label for="o-guardado">Valor guardado</label><input id="o-guardado" inputmode="decimal" autocomplete="off" placeholder="0,00"></div>
      <div class="dock-completo" ${editando ? "" : "hidden"}><label>Estado</label><div class="capsulas fin-capsulas" id="o-estado">
        ${[["ativo", "Ativo"], ["pausado", "Pausado"], ["concluido", "Concluído"], ["arquivado", "Arquivado"]]
          .map(([v, r]) => `<button data-valor="${v}" class="${v === estadoObj ? "on" : ""}">${r}</button>`).join("")}
      </div></div>
      <div class="dock-completo"><label>Símbolo e cor</label>
        <button type="button" class="seletor" id="o-simbolo-botao"><span class="seletor-texto" id="o-simbolo-texto">${finSimboloHTML({ nome: editando ? editando.nome : "Objetivo", cor: estadoSimboloObj.cor, simbolo: estadoSimboloObj.simbolo, imagem: estadoSimboloObj.imagem })}<span>${editando ? "Escolhido" : "Escolher"}</span></span></button></div>
      <div class="dock-completo"><label>Conta</label>
        <div id="o-contas">${objetivoContasHTML(f, contaId)}</div></div>
      <div class="dock-completo"><label for="o-data">Data</label><input id="o-data" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa" value="${editando && editando.dataAlvo ? finDataBR(editando.dataAlvo) : ""}"></div>
    </div>
    <div class="dock-linhas">
      ${editando ? "" : `<button type="button" class="dock-linha" id="o-linha-guardado"><span>Valor guardado</span><strong id="o-linha-guardado-valor">R$ 0,00</strong></button>`}
      <button type="button" class="dock-linha" id="o-linha-conta"><span>Conta do guardado</span><strong id="o-linha-conta-valor"></strong></button>
      <button type="button" class="dock-linha" id="o-linha-data"><span>Data pretendida</span><strong id="o-linha-data-valor">Sem data</strong></button>
    </div>
    <button class="salvar" id="o-salvar">Salvar objetivo</button>`, () => {
    const sincronizarLinhasObjetivo = () => {
      const conta = financas().contas.find(c => c.id === contaId);
      $("#o-linha-conta-valor").textContent = conta ? conta.nome : "Sem conta";
      const dataISO = finParseData($("#o-data").value);
      $("#o-linha-data-valor").textContent = dataISO ? finDataBR(dataISO) : "Sem data";
      const g = parseValor($("#o-guardado").value) || 0;
      $("#o-linha-guardado-valor").textContent = "R$ " + brl(g);
    };
    folhaConteudo.querySelectorAll("#o-estado button").forEach(b =>
      b.addEventListener("click", () => {
        estadoObj = b.dataset.valor;
        folhaConteudo.querySelectorAll("#o-estado button").forEach(x =>
          x.classList.toggle("on", x.dataset.valor === estadoObj));
      }));
    $("#o-simbolo-botao").addEventListener("click", () => {
      abrirSubPopup("Símbolo e cor", caixa =>
        finLigarSeletorSimbolo(caixa, estadoSimboloObj, () => {
          $("#o-simbolo-texto").innerHTML =
            finSimboloHTML({ nome: estadoSimboloObj.nome() || "Objetivo",
              cor: estadoSimboloObj.cor, simbolo: estadoSimboloObj.simbolo,
              imagem: estadoSimboloObj.imagem }) + "<span>Escolhido</span>";
        }));
    });
    const linhaGuardado = $("#o-linha-guardado");
    if (linhaGuardado) linhaGuardado.addEventListener("click", () => abrirSubPopup("Valor guardado", caixa => {
      caixa.innerHTML = `<div class="sub-criar"><input id="sub-o-guardado" inputmode="decimal" autocomplete="off" value="${esc($("#o-guardado").value)}"></div>` + subProntoHTML();
      caixa.querySelector("#sub-o-guardado").addEventListener("input", e => {
        $("#o-guardado").value = e.target.value; sincronizarLinhasObjetivo();
      });
      caixa.onclick = e => { if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); } };
    }));
    sincronizarLinhasObjetivo();
    $("#o-linha-conta").addEventListener("click", () => {
      const atual = financas();
      if (!finContasAtivas(atual).length) {
        toast("Cadastre uma conta primeiro.", "O valor guardado precisa sair de uma conta.");
        return;
      }
      abrirSubPopup("Conta do guardado", caixa => {
        const desenharSub = () => {
          caixa.innerHTML = `<div id="o-sub-contas">${objetivoContasHTML(atual, contaId)}</div>` +
            subProntoHTML();
        };
        caixa.onclick = e => {
          const op = e.target.closest("[data-objetivo-conta]");
          if (op) {
            contaId = op.dataset.objetivoConta; vibrar("leve");
            folhaConteudo.querySelectorAll("[data-objetivo-conta]").forEach(x => {
              const on = x.dataset.objetivoConta === contaId;
              x.classList.toggle("on", on);
              x.setAttribute("aria-checked", String(on));
            });
            sincronizarLinhasObjetivo(); desenharSub(); return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
        desenharSub();
      });
    });
    $("#o-linha-data").addEventListener("click", () =>
      abrirCalendarioSub("Data pretendida", finParseData($("#o-data").value), nova => {
        $("#o-data").value = nova ? finDataBR(nova) : "";
        sincronizarLinhasObjetivo();
      }, { limpar: true }));
    folhaConteudo.querySelectorAll("[data-objetivo-conta]").forEach(b =>
      b.addEventListener("click", () => {
        contaId = b.dataset.objetivoConta;
        folhaConteudo.querySelectorAll("[data-objetivo-conta]").forEach(x => {
          const on = x.dataset.objetivoConta === contaId;
          x.classList.toggle("on", on);
          x.setAttribute("aria-checked", String(on));
        });
        sincronizarLinhasObjetivo();
        vibrar("leve");
      }));
    $("#o-data").addEventListener("input", sincronizarLinhasObjetivo);
    $("#o-salvar").addEventListener("click", () => {
      const nome = $("#o-nome").value.trim();
      const meta = parseValor($("#o-meta").value);
      const guardadoTxt = $("#o-guardado").value.trim();
      const guardado = guardadoTxt ? parseValor(guardadoTxt) : 0;
      if (!nome) { toast("Informe o nome."); return; }
      if (!isFinite(meta) || meta <= 0) { toast("Informe a meta."); return; }
      if (!isFinite(guardado) || guardado < 0) { toast("Valor guardado inválido."); return; }
      const atualF = financas();
      const conta = atualF.contas.find(c => c.id === contaId);
      if (guardado > 0 && !conta) {
        toast("Cadastre uma conta primeiro.", "O valor guardado precisa sair de uma conta.");
        return;
      }
      if (guardado > 0 && guardado > finSaldoConta(atualF, conta)) {
        toast("Saldo insuficiente.", conta.nome + " · saldo R$ " + brl(finSaldoConta(atualF, conta)));
        return;
      }
      const lista = objetivos();
      if (editando) {
        const alvo = lista.find(x => x.id === editando.id);
        if (alvo) Object.assign(alvo, { nome, meta, estado: estadoObj,
          simbolo: estadoSimboloObj.simbolo, cor: estadoSimboloObj.cor,
          imagem: estadoSimboloObj.imagem, contaId,
          dataAlvo: finParseData($("#o-data").value) });
        salvarObjetivos(lista);
        fecharFolha();
        toast("Objetivo salvo.", nome + " · " + estadoObj);
        aposFecharFolha(aoMudar);
        return;
      }
      const novo = { id: uid(), nome, meta, guardado: 0, estado: estadoObj,
        simbolo: estadoSimboloObj.simbolo, cor: estadoSimboloObj.cor,
        imagem: estadoSimboloObj.imagem, contaId,
        dataAlvo: finParseData($("#o-data").value) };
      lista.push(novo);
      salvarObjetivos(lista);
      if (guardado > 0) {
        const mov = objetivoMovimentoSalvar(novo.id, "guardar", guardado, contaId);
        if (!mov.ok) { toast(mov.msg, mov.sub || ""); return; }
      }
      fecharFolha();
      toast("Objetivo criado.", nome + " · R$ " + brl(guardado) + " de R$ " + brl(meta) +
        (guardado > 0 ? " · saiu de " + conta.nome : ""));
      aposFecharFolha(aoMudar);
    });
  }, null, { classe: "dock-area dock-objetivo" });
}

function abrirAdicionarValor(id, aoMudar = telaObjetivos, tipoInicial = "guardar",
    valorInicial = 0) {
  const o = objetivos().find(x => x.id === id);
  if (!o) return;
  const f = financas();
  let tipo = tipoInicial === "resgatar" ? "resgatar" : "guardar";
  let contaId = (o.contaId && finContasAtivas(f).some(c => c.id === o.contaId))
    ? o.contaId : finContasAtivas(f)[0] ? finContasAtivas(f)[0].id : "";
  let chipContaAtual = null;
  /* Dock compacto igual ao mockup aprovado de Finanças: OBJETIVO sem
     pontinho, título em duas linhas à esquerda, valor à direita com
     centavos menores, chips Guardar/Resgatar/conta, prévia curta e
     teclado de números soltos com Salvar na última tecla. Arrastar
     pra cima (ou tocar na conta) maximiza: formulário completo com
     a lista de contas, saldo de cada uma e prévia. */
  abrirFolha(`
    <div class="o-dock-topo">
      <div class="ft-dock-k"><span>Objetivo</span></div>
      <div class="ft-dock-linha">
        <h2 id="o-dock-titulo"></h2>
        <div class="ft-dock-valor" id="o-dock-valor" aria-live="polite">0<small>,00</small></div>
      </div>
      <div class="ft-dock-chips">
        <button type="button" class="ft-chip" data-o-chip-tipo="guardar">Guardar</button>
        <button type="button" class="ft-chip" data-o-chip-tipo="resgatar">Resgatar</button>
        <button type="button" class="ft-chip o-chip-conta" id="o-chip-conta"></button>
      </div>
      <div class="o-valores-rapidos" id="o-valores-rapidos"></div>
      <p class="objetivo-previa o-dock-previa" id="o-previa" aria-live="polite"></p>
    </div>
    <div class="o-completo">
      ${dockCabecalho("", "Objetivo")}
      <div class="dock-titulo-linha"><h2>${esc(o.nome)}</h2><div class="dock-valor-resumo">R$ ${brl(o.guardado)}<small> de R$ ${brl(o.meta)}</small></div></div>
      <div class="capsulas" id="o-tipo">
        <button data-tipo-valor="guardar" class="${tipo === "guardar" ? "on" : ""}">Guardar</button>
        <button data-tipo-valor="resgatar" class="${tipo === "resgatar" ? "on" : ""}">Resgatar</button>
      </div>
    </div>
    <div class="form">
      <div class="o-valor-campo o-completo"><label for="o-valor">Valor</label><input id="o-valor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${valorInicial ? brl(valorInicial) : ""}"></div>
      <div class="o-completo"><label id="o-conta-rotulo">${tipo === "guardar" ? "Conta de origem" : "Conta de destino"}</label>
        <div id="o-contas">${objetivoContasHTML(f, contaId)}</div></div>
    </div>
    <p class="objetivo-previa o-completo" id="o-previa-completa" aria-live="polite"></p>
    ${finContasAtivas(f).length ? "" : `<button class="fin-botao-claro o-completo" id="o-criar-conta">Criar conta</button>`}
    <button class="salvar" id="o-adicionar-salvar">${tipo === "guardar" ? "Guardar" : "Resgatar"}</button>`, () => {
    const atualizar = () => {
      const valor = parseValor($("#o-valor").value) || 0;
      const conta = f.contas.find(c => c.id === contaId);
      $("#o-dock-titulo").innerHTML =
        (tipo === "guardar" ? "Guardar" : "Resgatar") + "<br>" + esc(o.nome);
      folhaConteudo.querySelectorAll("[data-o-chip-tipo]").forEach(x =>
        x.classList.toggle("on", x.dataset.oChipTipo === tipo));
      const chipConta = $("#o-chip-conta");
      const chaveChip = conta ? conta.id : "sem-conta";
      if (chaveChip !== chipContaAtual) {
        chipContaAtual = chaveChip;
        chipConta.innerHTML = conta
          ? finLogoHTML(conta) + "<span>" + esc(conta.nome) + "</span>"
          : "<span>Criar conta</span>";
        chipConta.classList.toggle("on", !!conta);
      }
      $("#o-conta-rotulo").textContent =
        tipo === "guardar" ? "Conta de origem" : "Conta de destino";
      $("#o-adicionar-salvar").textContent = tipo === "guardar" ? "Guardar" : "Resgatar";
      folhaConteudo.querySelectorAll("[data-tipo-valor]").forEach(x =>
        x.classList.toggle("on", x.dataset.tipoValor === tipo));
      folhaConteudo.querySelectorAll("[data-objetivo-conta]").forEach(x => {
        const on = x.dataset.objetivoConta === contaId;
        x.classList.toggle("on", on);
        x.setAttribute("aria-checked", String(on));
      });
      let texto, erro = false;
      if (!conta) {
        texto = "Sem conta.";
      } else if (valor > 0) {
        const saldoAntes = finSaldoConta(f, conta);
        const saldoDepois = saldoAntes + (tipo === "guardar" ? -valor : valor);
        const guardadoDepois = o.guardado + (tipo === "guardar" ? valor : -valor);
        texto = conta.nome + " R$ " + brl(saldoAntes) + " → R$ " + brl(saldoDepois) +
          "\n" + o.nome + " R$ " + brl(o.guardado) + " → R$ " +
          brl(Math.max(0, guardadoDepois));
        erro = (tipo === "guardar" && valor > saldoAntes) ||
          (tipo === "resgatar" && valor > o.guardado);
      } else {
        texto = "R$ " + brl(o.guardado) + " de R$ " + brl(o.meta);
      }
      const dockValor = $("#o-dock-valor");
      if (dockValor) dockValor.classList.toggle("erro", erro);
      for (const previa of [$("#o-previa"), $("#o-previa-completa")]) {
        if (!previa || previa.textContent === texto) continue;
        previa.textContent = texto;
        previa.classList.toggle("erro", erro);
        previa.classList.remove("troca"); void previa.offsetWidth;
        previa.classList.add("troca");
      }
      /* valores rápidos: 10/50/100, completar meta, parte do Livre */
      const rapidos = $("#o-valores-rapidos");
      if (rapidos) {
        const livre = finLivreMes(f, finMesAtual()).livre;
        const falta = Math.max(0, o.meta - o.guardado);
        const opcoes = tipo === "guardar"
          ? [[10, "R$ 10"], [50, "R$ 50"], [100, "R$ 100"],
             ...(falta > 0 ? [[falta, "Completar"]] : []),
             ...(livre > 0 ? [[Math.round(livre * 25) / 100, "25% do Livre"]] : [])]
          : [[10, "R$ 10"], [50, "R$ 50"], [100, "R$ 100"],
             ...(o.guardado > 0 ? [[o.guardado, "Tudo"]] : [])];
        const assinatura = tipo + "|" + opcoes.map(x => x[0]).join(",");
        if (rapidos.dataset.assinatura !== assinatura) {
          rapidos.dataset.assinatura = assinatura;
          rapidos.innerHTML = opcoes.map(([v, rotulo]) =>
            `<button type="button" class="ft-chip" data-o-rapido="${v}">${rotulo}</button>`).join("");
        }
      }
    };
    folhaConteudo.querySelectorAll("[data-o-chip-tipo]").forEach(b =>
      b.addEventListener("click", () => { tipo = b.dataset.oChipTipo; atualizar(); }));
    folhaConteudo.querySelectorAll("[data-tipo-valor]").forEach(b =>
      b.addEventListener("click", () => { tipo = b.dataset.tipoValor; atualizar(); }));
    $("#o-chip-conta").addEventListener("click", () => {
      if (!finContasAtivas(f).length) {
        abrirFormConta("", () => abrirAdicionarValor(id, aoMudar, tipo));
        return;
      }
      abrirSubPopup(tipo === "guardar" ? "Conta de origem" : "Conta de destino", caixa => {
        const desenharSub = () => {
          caixa.innerHTML = objetivoContasHTML(f, contaId) +
            subProntoHTML();
        };
        caixa.onclick = e => {
          const op = e.target.closest("[data-objetivo-conta]");
          if (op) {
            contaId = op.dataset.objetivoConta; vibrar("leve");
            atualizar(); desenharSub(); return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
        desenharSub();
      });
    });
    folhaConteudo.querySelectorAll("[data-objetivo-conta]").forEach(b =>
      b.addEventListener("click", () => {
        contaId = b.dataset.objetivoConta; vibrar("leve"); atualizar();
      }));
    $("#o-valor").addEventListener("input", atualizar);
    $("#o-valores-rapidos").addEventListener("click", e => {
      const b = e.target.closest("[data-o-rapido]");
      if (!b) return;
      const campo = $("#o-valor");
      campo.value = brl(Number(b.dataset.oRapido) || 0);
      campo.dispatchEvent(new Event("valor-externo", { bubbles: true }));
      campo.dispatchEvent(new Event("input", { bubbles: true }));
      vibrar("leve"); atualizar();
    });
    const criarConta = $("#o-criar-conta");
    if (criarConta) criarConta.addEventListener("click", () =>
      abrirFormConta("", () => abrirAdicionarValor(id, aoMudar, tipo)));
    atualizar();
    $("#o-adicionar-salvar").addEventListener("click", () => {
      const valor = parseValor($("#o-valor").value);
      if (!isFinite(valor) || valor <= 0) { toast("Informe o valor."); return; }
      if (!contaId) {
        toast("Sem conta.");
        return;
      }
      const mov = objetivoMovimentoSalvar(id, tipo, valor, contaId);
      if (!mov.ok) { toast(mov.msg, mov.sub || ""); return; }
      fecharFolha();
      toast((tipo === "guardar" ? "Valor guardado: R$ " : "Valor resgatado: R$ ") + brl(valor),
        mov.atual.nome + " · R$ " + brl(mov.atual.guardado) + " de R$ " + brl(mov.atual.meta) +
        " · " + mov.conta.nome + " R$ " + brl(mov.saldoConta));
      aposFecharFolha(aoMudar);
    });
    /* dock rápido: teclado de valor já aberto, sem foco nem teclado do sistema */
    requestAnimationFrame(() => { const v = $("#o-valor"); if (v) v.click(); });
  }, null, { classe: "dock-area dock-objetivo dock-objetivo-movimento" });
}

function abrirApagarObjetivo(id) {
  const o = objetivos().find(x => x.id === id);
  if (!o) return;
  if (o.guardado > 0) {
    abrirSubPopup("Apagar objetivo", caixa => {
      caixa.innerHTML = subLinhasHTML([
        ["Objetivo", o.nome],
        ["Guardado", "R$ " + brl(o.guardado) + " de R$ " + brl(o.meta)]
      ]) + subNotaHTML("Resgatar antes de apagar") +
      `<button type="button" class="salvar dock-data-pronto" data-o-resgatar-antes>Resgatar para uma conta</button>`;
      caixa.onclick = e => {
        if (e.target.closest("[data-o-resgatar-antes]")) {
          fecharSubPopup();
          setTimeout(() => abrirAdicionarValor(id, telaObjetivos, "resgatar"), 60);
        }
      };
    });
    return;
  }
  const movs = financas().transacoes.filter(t => t.objetivoId === id).length;
  abrirConfirmarSub("Apagar objetivo",
    o.nome + " · R$ " + brl(o.guardado) + " de R$ " + brl(o.meta) + "." +
    (movs ? " Os " + movs + " movimento(s) guardar/resgatar ficam no histórico da conta, sem objetivo. Arquivar mantém tudo ligado." : ""),
    "Apagar", () => {
      salvarObjetivos(objetivos().filter(x => x.id !== id));
      toast("Objetivo apagado.");
      telaObjetivos();
    });
}


/* ===== Finanças completo — 29/12 (pacote v63) =====
   Resumo, Contas, Transações / Planejar: Orçamentos, Objetivos, Categorias /
   Analisar: Relatórios, Gráficos. Sem cartão de crédito,
   sem Mia. Começa vazio: nenhum dado inventado, nenhuma categoria
   semeada — as sugeridas estilo Mobills só nascem se ele tocar.
   Categorias no modelo Mobills: receita e despesa separadas,
   subcategoria dentro da categoria, cor de destaque, arquivar sem
   apagar, criar durante o lançamento. Objetivos continuam na
   coleção própria, intactos. O resto mora na coleção "financas". */
let finMes = null;        /* "AAAA-MM" em foco nas telas mensais */
let finFiltro = "todas";  /* transações: todas | receita | despesa | transferencia | pendentes */
let finBusca = "";
let finDiaSel = "";   /* dia selecionado no calendário de Transações */
let finCatTipo = "despesa"; /* categorias: despesa | receita */
let finBuscaResumo = "";
let finContaFiltro = "";   /* extrato por conta em Transações */
let finSemContaFiltro = false; /* fila sem conta (Resumo) */
let finBuscaGlobal = false; /* busca em todos os meses */
let finModoLote = false;
let finCategoriaFiltro = "", finEstadoFiltro = "";
let finValorMinFiltro = 0, finValorMaxFiltro = 0;
let finDesfazerLote = null; /* { rotulo, antes: [transações] } */
let finLoteSel = new Set();
/* paleta premium: as 8 originais primeiro (categoria existente não
   muda de cor), depois os tons novos — todos com contraste pro
   símbolo preto em cima */
const FIN_CORES = ["#ffffff", "#34d399", "#f87171", "#fbbf24", "#60a5fa",
  "#a78bfa", "#f472b6", "#fb923c", "#2dd4bf", "#64d2ff", "#818cf8",
  "#e879f9", "#fb7185", "#facc15", "#a3e635", "#94a3b8",
  "#ff5a52", "#ff8a3d", "#ffd23f", "#9be15d", "#35b6ff", "#7d5cff",
  "#ff5ca8", "#c98a5e"]; /* 24 cores (mockup símbolos aprovado) */
const FIN_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];


/* Kit de símbolos das categorias (v119): desenho próprio em traço,
   sem emoji. Categoria sempre tem símbolo e cor; subcategoria herda
   o do pai se não tiver o seu. */
const FIN_SIMBOLOS = [
  ["alimentacao","Alimentação",'<path d="M7 3v7M4.5 3v4a2.5 2.5 0 0 0 5 0V3M7 10v11M17 3c-1.8 2-2.5 4.5-2.5 7 0 1.7.8 2.5 2.5 2.5V21M17 3v9.5"/>'],
  ["mercado","Mercado",'<path d="M4 5h2l2.2 11h9.6L20 8H7"/><circle cx="9.5" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'],
  ["transporte","Transporte",'<path d="M5 16 6.6 7.5A2 2 0 0 1 8.6 6h6.8a2 2 0 0 1 2 1.5L19 16M5 16h14M5 16v3M19 16v3M7.5 13h.01M16.5 13h.01M8 19h8"/>'],
  ["pet","Pet",'<circle cx="6" cy="9" r="2"/><circle cx="11" cy="6" r="2"/><circle cx="16.5" cy="8" r="2"/><path d="M12 11c3 0 5.5 2.4 5.5 5 0 1.9-1.5 3-3.4 2.6-1.4-.3-2.8-.3-4.2 0C8 19 6.5 17.9 6.5 16c0-2.6 2.5-5 5.5-5Z"/>'],
  ["casa","Casa",'<path d="m4 11 8-7 8 7M6.5 9.5V20h11V9.5M10 20v-5h4v5"/>'],
  ["saude","Saúde",'<path d="M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8 3.8c0 5.7-8 10.7-8 10.7Z"/><path d="M7 12h3l1.5-3 2 5L15 12h2"/>'],
  ["lazer","Lazer",'<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5Z"/><path d="M13.5 6v2M13.5 11v2M13.5 16v2"/>'],
  ["compras","Compras",'<path d="M6 8h12l-1 12H7L6 8ZM9 8V6a3 3 0 0 1 6 0v2"/>'],
  ["trabalho","Trabalho",'<rect x="3.5" y="8" width="17" height="11" rx="2"/><path d="M9 8V6a3 3 0 0 1 6 0v2M3.5 13h17"/>'],
  ["educacao","Educação",'<path d="m12 5 9 4-9 4-9-4 9-4ZM6.5 11v4.5c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V11M21 9v5"/>'],
  ["dinheiro","Dinheiro",'<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5v11M15 8.8c-.6-.8-1.7-1.2-3-1.2-1.8 0-3 .9-3 2.2 0 3 6.2 1.6 6.2 4.4 0 1.3-1.4 2.2-3.2 2.2-1.4 0-2.6-.5-3.2-1.4"/>'],
  ["salario","Salário",'<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.8"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>'],
  ["investimento","Investimento",'<path d="M4 19.5h16.5M6 16l4-5 3.5 3L19 7.5M15.5 7.5H19V11"/>'],
  ["presente","Presente",'<rect x="4" y="10" width="16" height="4"/><path d="M6 14v6.5h12V14M12 10v10.5M12 10a3 3 0 1 1 3-3c0 2-3 3-3 3Zm0 0a3 3 0 1 0-3-3c0 2 3 3 3 3Z"/>'],
  ["assinatura","Assinatura",'<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m10.5 9.5 4.5 2.5-4.5 2.5Z"/>'],
  ["imposto","Impostos",'<path d="M7 3.5h7L19 8v12.5H7Z"/><path d="M14 3.5V8h5M10 13h5M10 16.5h5"/>'],
  ["combustivel","Combustível",'<path d="M6 20.5v-14A1.5 1.5 0 0 1 7.5 5h5A1.5 1.5 0 0 1 14 6.5v14M4.5 20.5h11M14 10l3 2.5V17a2 2 0 0 0 4 0v-6.5L18.5 8M8.5 9h3"/>'],
  ["farmacia","Farmácia",'<path d="M10 4h4M11 4v5L5.5 17a2.4 2.4 0 0 0 2.1 3.5h8.8a2.4 2.4 0 0 0 2.1-3.5L13 9V4M8 15h8"/>'],
  ["roupa","Roupa",'<path d="M9 4.5 4 8l2 3 2-1v9.5h8V10l2 1 2-3-5-3.5a3 3 0 0 1-6 0Z"/>'],
  ["celular","Celular",'<rect x="7.5" y="3" width="9" height="18" rx="2"/><path d="M11 17.8h2"/>'],
  ["cafe","Café",'<path d="M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9ZM16 10h1.5a3 3 0 0 1 0 6H16M8.5 3.5c0 1.2-1 1.6-1 2.8M12 3.5c0 1.2-1 1.6-1 2.8"/>'],
  ["academia","Academia",'<path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"/>'],
  ["musica","Música",'<path d="M9 18.5V6l10-2v11.5"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>'],
  ["filme","Filme",'<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/>'],
  ["livro","Livro",'<path d="M6 3.5h13v17H6.5A2.5 2.5 0 0 1 4 18V6A2.5 2.5 0 0 1 6 3.5ZM4 18a2.5 2.5 0 0 1 2.5-2.5H19"/>'],
  ["viagem","Viagem",'<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V6a3 3 0 0 1 6 0v2M4 13h16M9.5 13v2M14.5 13v2"/>'],
  ["moto","Moto",'<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17 9 10h4l2.5 4M13 10l1.5-3.5H17M9 17h6.5"/>'],
  ["bicicleta","Bicicleta",'<circle cx="6" cy="17" r="3.5"/><circle cx="18" cy="17" r="3.5"/><path d="M6 17 10 9h5l3 8M10 9 8.5 6H6M15 9l-1.5-3h2"/>'],
  ["energia","Energia",'<path d="M13 2.5 5 13.5h5L9.5 21.5 19 10h-5.5L13 2.5Z"/>'],
  ["internet","Internet",'<path d="M3 9.5a13 13 0 0 1 18 0M6 13a8.5 8.5 0 0 1 12 0M9 16.3a4 4 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1.2"/>'],
  ["computador","Computador",'<rect x="3.5" y="5" width="17" height="11" rx="2"/><path d="M9.5 20.5h5M12 16v4.5"/>'],
  ["ferramenta","Ferramenta",'<path d="M14.5 6.5a4.2 4.2 0 0 1 5.6-4L17.5 5l1.8 1.8 2.5-2.6a4.2 4.2 0 0 1-5.5 5.3L7 18.7a2 2 0 0 1-2.8-2.8l9.3-9.4Z"/>'],
  ["beleza","Beleza",'<circle cx="7" cy="7" r="3"/><circle cx="7" cy="17" r="3"/><path d="M9.5 9.5 20 19M9.5 14.5 20 5"/>'],
  ["banco","Banco",'<path d="m3.5 9 8.5-5 8.5 5M5 9v9M9.7 9v9M14.3 9v9M19 9v9M3.5 20.5h17M3.5 18h17"/>'],
  ["cartao","Cartão",'<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M6.5 15h4"/>'],
  ["escudo","Seguro",'<path d="M12 3 5 5.5v6c0 4.5 3 7.7 7 9.5 4-1.8 7-5 7-9.5v-6L12 3Z"/><path d="m9 11.8 2.2 2.2L15.5 9.5"/>'],
  ["alvo","Objetivo",'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.3"/>'],
  ["calendario","Calendário",'<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'],
  ["estrela","Estrela",'<path d="m12 3.5 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.9l6.1-.8L12 3.5Z"/>'],
  ["chave","Chave",'<circle cx="8" cy="15.5" r="4.5"/><path d="m11.3 12.2 8.2-8.2M16.5 7.5l3 3M13.8 10.2l2.4 2.4"/>'],
  ["outros","Outros",'<circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/>']
];
/* Renovação de fluxo (Cofre): ~144 símbolos em famílias, buscáveis por
   nome e sinônimo. Os 41 originais mantêm a chave; estes somam. */
const FIN_SIMBOLO_FAMILIA = {
  alimentacao:"Comida", mercado:"Comida", cafe:"Comida",
  casa:"Casa", pet:"Casa", energia:"Casa", internet:"Casa",
  celular:"Casa", ferramenta:"Casa", chave:"Casa",
  transporte:"Transporte", combustivel:"Transporte", moto:"Transporte",
  bicicleta:"Transporte",
  saude:"Saúde", farmacia:"Saúde", academia:"Saúde",
  lazer:"Lazer", assinatura:"Lazer", musica:"Lazer", filme:"Lazer",
  livro:"Lazer", viagem:"Lazer",
  dinheiro:"Dinheiro", salario:"Dinheiro", investimento:"Dinheiro",
  imposto:"Dinheiro", banco:"Dinheiro", cartao:"Dinheiro",
  escudo:"Dinheiro", alvo:"Dinheiro",
  trabalho:"Trabalho", educacao:"Trabalho", computador:"Trabalho",
  compras:"Outros", presente:"Outros", roupa:"Outros", beleza:"Outros",
  calendario:"Outros", estrela:"Outros", outros:"Outros"
};
const FIN_SIMBOLO_SINONIMOS = {};
const FIN_SIMBOLOS_EXTRA = [
["pizza","Pizza","Comida","delivery lanche massa",'<path d="M4 5.5 12 20 20 5.5a15 15 0 0 0-16 0Z"/><circle cx="10" cy="9" r="1.3"/><circle cx="14" cy="12" r="1.3"/>'],
["hamburguer","Lanche","Comida","hamburguer burger fast food",'<path d="M5 9a7 7 0 0 1 14 0ZM4 13h16M5 16.5a7 3.5 0 0 0 14 0Z"/>'],
["sorvete","Sorvete","Comida","gelado acai sobremesa",'<path d="m7 10 5 11 5-11M6.5 10a5.5 5.5 0 0 1 11 0Z"/>'],
["bolo","Bolo","Comida","aniversario festa doce",'<path d="M5 21h14M6 21v-6h12v6M6 15c2 1.6 4-1.6 6 0s4-1.6 6 0M12 11V8M12 5.5h.01"/>'],
["pao","Padaria","Comida","pao cafe da manha",'<path d="M4 15a5 5 0 0 1 1-9.8A6 6 0 0 1 12 4a6 6 0 0 1 7 1.2A5 5 0 0 1 20 15v4H4v-4ZM9 10l1.5 2M14 10l1.5 2"/>'],
["fruta","Fruta","Comida","maca feira saudavel",'<path d="M12 8c1-2.5 3.5-4 6-3.5C18 7.5 16 9.5 13.5 9.5M12 8c-1.5-1.8-5-1.5-6.5 1C4 12 6.5 20 9.5 20c1 0 1.5-.5 2.5-.5s1.5.5 2.5.5c3 0 5.5-8 4-11-1.5-2.5-5-2.8-6.5-1Z"/>'],
["bebida","Bebida","Comida","suco refrigerante copo",'<path d="M6 4h12l-1.5 16h-9L6 4ZM7 10h10M13 4l2-2"/>'],
["cerveja","Cerveja","Comida","bar bebida alcool",'<path d="M6 8h10v11a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2V8ZM16 11h2.5a2.5 2.5 0 0 1 0 5H16M7 8a2.5 2.5 0 0 1 2-4 3 3 0 0 1 5.8 1A2.5 2.5 0 0 1 16 8"/>'],
["vinho","Vinho","Comida","taca bebida",'<path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM12 14v6M8.5 20.5h7M7 8h10"/>'],
["peixe","Peixe","Comida","pescado frutos do mar",'<path d="M3 12c3-4.5 7-6.5 10.5-6.5C17.5 5.5 21 9 21 12s-3.5 6.5-7.5 6.5C10 18.5 6 16.5 3 12Z"/><circle cx="16.5" cy="10.5" r="1"/><path d="M7 8.5c1.5 2 1.5 5 0 7"/>'],
["carne","Carne","Comida","acougue churrasco proteina",'<path d="M15.5 4a6.5 6.5 0 1 0 4.5 11.2L21.5 17a2.4 2.4 0 1 0-3.4-3.4l-1.3 1.3A6.5 6.5 0 0 0 15.5 4Z"/><circle cx="12.5" cy="10.5" r="2.6"/>'],
["ovo","Ovos","Comida","mercado proteina",'<path d="M12 3.5c3 0 6 6 6 10.5a6 6 0 0 1-12 0C6 9.5 9 3.5 12 3.5Z"/><circle cx="12" cy="14.5" r="2.4"/>'],
["pipoca","Pipoca","Comida","cinema lanche",'<path d="M6 10h12l-1.5 11h-9L6 10ZM6 10a3 3 0 0 1 1-5.8A3.5 3.5 0 0 1 12 3a3.5 3.5 0 0 1 5 1.2A3 3 0 0 1 18 10M10 10l1 11M14 10l-1 11"/>'],
["chocolate","Chocolate","Comida","doce bombom",'<rect x="6" y="4" width="12" height="16" rx="1.5"/><path d="M6 9.3h12M6 14.6h12M12 4v16"/>'],
["sofa","Móveis","Casa","sofa movel sala",'<path d="M6 11V8a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v3M4 13a2 2 0 0 1 4 0v1h8v-1a2 2 0 0 1 4 0v4H4v-4ZM6 20v-3M18 20v-3"/>'],
["cama","Quarto","Casa","cama dormir colchao",'<path d="M3 18v-8M3 14h18v4M3 16h18M6 14v-2.5A1.5 1.5 0 0 1 7.5 10h3A1.5 1.5 0 0 1 12 11.5V14"/>'],
["chuveiro","Banho","Casa","chuveiro banheiro agua",'<path d="M5 21V7a4 4 0 0 1 4-4h1M6 8h9l-1.5 3h-6L6 8ZM9 14.5v.01M12.5 14.5v.01M9 18v.01M12.5 18v.01"/>'],
["geladeira","Geladeira","Casa","eletrodomestico cozinha",'<rect x="7" y="3" width="10" height="18" rx="1.5"/><path d="M7 10h10M14.5 6.5v1.5M14.5 13v2"/>'],
["fogao","Cozinha","Casa","fogao panela gas",'<path d="M5 21V11M19 21V11M3 11h18M7 7.5h.01M12 7.5h.01M17 7.5h.01M8 16.5h8v3H8z"/>'],
["lavar","Lavanderia","Casa","maquina lavar roupa",'<rect x="5" y="3.5" width="14" height="17" rx="2"/><circle cx="12" cy="13.5" r="4.5"/><path d="M8 7h.01M11 7h4"/>'],
["tv","TV","Casa","televisao sala",'<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="m9 21 3-3 3 3"/>'],
["lampada","Iluminação","Casa","lampada luz ideia",'<path d="M9 18h6M10 21h4M12 3a6 6 0 0 1 3.5 10.8c-.7.6-1 1.3-1 2.2h-5c0-.9-.3-1.6-1-2.2A6 6 0 0 1 12 3Z"/>'],
["planta","Planta","Casa","jardim vaso verde",'<path d="M12 21v-8M12 13c0-4 3-7 8-7 0 5-3 8-8 7ZM12 11C12 7.5 9.5 5 5.5 5c0 4 2.5 6.5 6.5 6Z"/>'],
["limpeza","Limpeza","Casa","vassoura faxina produtos",'<path d="m14 4 6 6M12.5 5.5l6 6-4 4H9l-4.5 4.5a2.1 2.1 0 0 1-3-3L6 12.5v-5.5h5.5l1-1.5Z"/>'],
["tinta","Pintura","Casa","tinta rolo reforma parede",'<path d="M4 4h13v5H4zM17 6.5h3v5h-8v3M10.5 14.5h3V21h-3z"/>'],
["arcondicionado","Ar-condicionado","Casa","ar frio ventilador clima",'<rect x="3" y="5" width="18" height="8" rx="2"/><path d="M6 17c0 1.5 1.5 1.5 1.5 3M12 17c0 1.5 1.5 1.5 1.5 3M18 17c0 1.5 1.5 1.5 1.5 3M6 9.5h8"/>'],
["porta","Porta","Casa","entrada fechadura",'<rect x="6" y="3.5" width="12" height="17" rx="1"/><circle cx="15" cy="12" r="1.1"/>'],
["caixa","Caixa","Casa","embalagem encomenda entrega",'<path d="m12 3 8 4v10l-8 4-8-4V7l8-4ZM4 7l8 4 8-4M12 11v10"/>'],
["onibus","Ônibus","Transporte","coletivo passagem transporte publico",'<rect x="5" y="4" width="14" height="13" rx="2.5"/><path d="M5 11h14M8 20.5 7 17M16 20.5l1-3.5"/><circle cx="8.5" cy="14" r=".6"/><circle cx="15.5" cy="14" r=".6"/>'],
["metro","Metrô","Transporte","trem estacao trilho",'<rect x="6" y="3.5" width="12" height="13" rx="3"/><path d="M6 11h12M9 20.5 7.5 16.5M15 20.5l1.5-4"/><circle cx="9.5" cy="14" r=".6"/><circle cx="14.5" cy="14" r=".6"/>'],
["aviao","Avião","Transporte","voo passagem viagem",'<path d="M3 11.5 21 4l-4.5 16-4-6.5L6 17l1.5-4L3 11.5Z"/>'],
["barco","Barco","Transporte","navio lancha mar",'<path d="M4 15h16l-2 5H7L4 15ZM12 15V5M12 5l5 7h-5M12 8 8 12h4"/>'],
["taxi","Táxi","Transporte","corrida aplicativo uber",'<path d="M5 16 6.6 8.5A2 2 0 0 1 8.6 7h6.8a2 2 0 0 1 2 1.5L19 16M4 16h16v3.5h-2.5M4 19.5h2.5M9.5 7V5h5v2"/><circle cx="8" cy="17.5" r="1.4"/><circle cx="16" cy="17.5" r="1.4"/>'],
["caminhao","Caminhão","Transporte","frete mudanca carga",'<path d="M3 17V7h11v10M14 10h4l3 3.5V17M3 17h18"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'],
["capacete","Capacete","Transporte","moto seguranca",'<path d="M4 16a8 8 0 0 1 16 0v2.5H4V16ZM4 13.5h9.5a2.5 2.5 0 0 1 0 5H4"/>'],
["pneu","Pneu","Transporte","roda oficina manutencao",'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5M6 6l3.5 3.5M14.5 14.5 18 18M18 6l-3.5 3.5M9.5 14.5 6 18"/>'],
["mapa","Mapa","Transporte","rota gps localizacao",'<path d="m9 4-5 2v14l5-2 6 2 5-2V4l-5 2-6-2ZM9 4v14M15 6v14"/>'],
["semaforo","Semáforo","Transporte","transito sinal multa",'<rect x="9" y="3" width="6" height="18" rx="2"/><circle cx="12" cy="7.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="16.5" r="1.4"/>'],
["estacionamento","Estacionamento","Transporte","vaga carro zona azul",'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 17V7h3.5a3 3 0 0 1 0 6H10"/>'],
["pedagio","Pedágio","Transporte","estrada rodovia",'<path d="M4 20V10M20 20V10M4 10h16M4 14h16M8 20v-6M12 20v-6M16 20v-6"/>'],
["foguete","Foguete","Transporte","espaco lancamento",'<path d="M12 3c3.5 2 5 6 4.5 10L12 17.5 7.5 13C7 9 8.5 5 12 3Z"/><circle cx="12" cy="9" r="1.8"/><path d="M7.5 13 5 18l3.5-1M16.5 13 19 18l-3.5-1M10 20.5c.8-1 3.2-1 4 0"/>'],
["dente","Dentista","Saúde","dente boca odonto",'<path d="M7.5 4.5C5 4.5 3.8 7 4.3 9.8c.4 2.2 1.2 4 1.7 6.2.4 1.8.8 4.5 2.2 4.5 1.7 0 1.3-4.5 3.8-4.5s2.1 4.5 3.8 4.5c1.4 0 1.8-2.7 2.2-4.5.5-2.2 1.3-4 1.7-6.2.5-2.8-.7-5.3-3.2-5.3-1.8 0-2.7.8-4.5.8s-2.7-.8-4.5-.8Z"/>'],
["olho","Olhos","Saúde","oculos visao oftalmo",'<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="3"/>'],
["remedio","Remédio","Saúde","pilula comprimido farmacia",'<path d="m10.5 4.5 9 9a4.2 4.2 0 0 1-6 6l-9-9a4.2 4.2 0 0 1 6-6ZM8 8l8 8"/>'],
["vacina","Vacina","Saúde","seringa injecao",'<path d="m14 4 6 6M12 6l6 6M15 3l6 6M13.5 7.5 5 16l3 3 8.5-8.5M5 16l-2 5 5-2"/>'],
["termometro","Termômetro","Saúde","febre temperatura",'<path d="M14 4a2 2 0 0 1 4 0v9.3a4.5 4.5 0 1 1-4 0V4Z"/><circle cx="16" cy="17.5" r="1.6"/><path d="M16 15.9V8"/>'],
["curativo","Curativo","Saúde","bandagem ferimento",'<rect x="3.5" y="9" width="17" height="7" rx="3.5" transform="rotate(-35 12 12.5)"/><circle cx="12" cy="12.5" r="1.6"/><path d="M8.5 9.5h.01M15.5 15.5h.01"/>'],
["cruz","Hospital","Saúde","emergencia pronto socorro",'<path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5V4Z"/>'],
["cerebro","Mente","Saúde","cerebro psicologia terapia",'<path d="M9.5 4A3.5 3.5 0 0 0 6 7.5c-1.8.7-2.8 2.8-2 4.7-.9 2 .3 4.3 2.5 4.8.4 1.9 2.3 3 4 2.5V5.5C9.8 4.6 9.7 4.3 9.5 4ZM14.5 4A3.5 3.5 0 0 1 18 7.5c1.8.7 2.8 2.8 2 4.7.9 2-.3 4.3-2.5 4.8-.4 1.9-2.3 3-4 2.5V5.5c.7-.9.8-1.2 1-1.5Z"/>'],
["balanca","Peso","Saúde","balanca dieta corpo",'<rect x="5" y="4" width="14" height="16" rx="3"/><path d="M9 8.5h6M9.5 15.5h.01M14.5 15.5h.01"/>'],
["corrida","Corrida","Saúde","correr exercicio esporte",'<circle cx="14.5" cy="4.5" r="1.8"/><path d="M13 8l-3.5 2L7 13M13 8l2.5 3 3 1.5M9.5 10 12 14l-1 5M12 14l3.5 2 1 4.5"/>'],
["natacao","Natação","Saúde","piscina nadar esporte",'<path d="M2.5 17c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 6 0M2.5 20.5c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 6 0"/><circle cx="16.5" cy="6" r="1.8"/><path d="M4 14.5c3-4 7-6 11-5l3 2"/>'],
["garrafa","Água","Saúde","garrafa hidratacao beber",'<path d="M10 3.5h4M10.5 3.5v3L8.5 9v10a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2V9l-2-2.5v-3M8.5 14h7"/>'],
["controle","Jogos","Lazer","game videogame controle",'<path d="M7 8h10a5 5 0 0 1 5 5c0 2.8-2.2 4.5-4.5 3.8L15.5 15h-7L6.5 16.8C4.2 17.5 2 15.8 2 13a5 5 0 0 1 5-5Z"/><path d="M7.5 11v4M5.5 13h4"/><circle cx="16" cy="11.5" r=".7"/><circle cx="18" cy="14" r=".7"/>'],
["futebol","Futebol","Lazer","bola esporte jogo",'<circle cx="12" cy="12" r="8.5"/><path d="m12 8 3 2.2-1.1 3.6h-3.8L9 10.2 12 8ZM12 3.5V8M20 9.5l-5 .7M17.5 18l-3.6-4.2M6.5 18l3.6-4.2M4 9.5l5 .7"/>'],
["guitarra","Instrumento","Lazer","guitarra violao musica",'<path d="m14.5 4.5 5 5M16 3l5 5-2.5 2.5-5-5L16 3ZM13.5 10.5a5.5 5.5 0 1 0 3 8.8c2.4-.5 3.8-2.3 3.3-4.8l-6.3-4Z"/><circle cx="11" cy="14" r="1.8"/>'],
["camera","Foto","Lazer","camera fotografia",'<path d="M4 8h3l2-3h6l2 3h3a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8Z"/><circle cx="12" cy="13.5" r="3.5"/>'],
["fone","Fone","Lazer","audio musica ouvido",'<path d="M4.5 15v-3a7.5 7.5 0 0 1 15 0v3"/><rect x="3.5" y="14" width="4" height="6.5" rx="1.8"/><rect x="16.5" y="14" width="4" height="6.5" rx="1.8"/><path d="M19.5 20.5a3 3 0 0 1-3 1.5h-2"/>'],
["microfone","Microfone","Lazer","cantar karaoke podcast",'<rect x="9.5" y="3" width="5" height="11" rx="2.5"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>'],
["praia","Praia","Lazer","sol mar ferias guarda sol",'<path d="M12 4a8 8 0 0 1 8 8H4a8 8 0 0 1 8-8ZM12 4v13a2.5 2.5 0 0 0 5 0M3 20.5c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0"/>'],
["montanha","Natureza","Lazer","montanha trilha paisagem",'<path d="m3 19 6.5-11 4 6 2.5-3.5L21 19H3Z"/><circle cx="17.5" cy="5.5" r="1.8"/>'],
["barraca","Acampamento","Lazer","barraca camping natureza",'<path d="M12 5 3 20h18L12 5ZM12 12.5 8.5 20h7L12 12.5Z"/>'],
["pesca","Pesca","Lazer","anzol peixe rio",'<path d="M12 4v9a4.5 4.5 0 1 0 4.5 4.5M12 4a2 2 0 1 0 .01 0M16.5 13.5 19 11l-.5 3.5L16.5 13.5Z"/>'],
["dado","Dado","Lazer","jogo tabuleiro sorte",'<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><circle cx="8.5" cy="8.5" r="1.1"/><circle cx="15.5" cy="8.5" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="8.5" cy="15.5" r="1.1"/><circle cx="15.5" cy="15.5" r="1.1"/>'],
["skate","Skate","Lazer","esporte rua",'<path d="M3 15.5c4 1.5 14 1.5 18 0-.5 2-2.5 3-6 3H9c-3.5 0-5.5-1-6-3Z"/><circle cx="8" cy="20" r="1.3"/><circle cx="16" cy="20" r="1.3"/>'],
["cofrinho","Cofrinho","Dinheiro","porco poupanca guardar meta",'<path d="M5 13a6.5 6.5 0 0 1 13 0c0 3-2 5-4.5 5.5V20h-3v-1.2H9V20H6.5v-2C5.5 16.8 5 15 5 13ZM18 11.5h2.5v3H18M9.5 11h.01M10 6.5c1-1 2.5-1.2 4-.5"/>'],
["carteira","Carteira","Dinheiro","bolso dinheiro documentos",'<path d="M4 7a2 2 0 0 1 2-2h12v3M4 7v11a2 2 0 0 0 2 2h14a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 20 10H6a2 2 0 0 1-2-3Z"/><circle cx="17" cy="15" r="1.1"/>'],
["pix","Pix","Dinheiro","transferencia instantanea",'<path d="m12 3.5 6 6-6 6-6-6 6-6ZM12 15.5l-3 3M12 15.5l3 3M6 9.5l-2.5 2.5L6 14.5M18 9.5l2.5 2.5L18 14.5"/>'],
["boleto","Boleto","Dinheiro","codigo barras pagamento conta",'<path d="M5 5v14M8.5 5v14M11 5v14M14.5 5v14M17 5v14M20 5v14M4 21h16"/>'],
["moeda","Moeda","Dinheiro","troco centavo",'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M14.8 9.3c-.5-.7-1.5-1-2.8-1-1.6 0-2.7.8-2.7 1.9 0 2.6 5.5 1.4 5.5 3.9 0 1.1-1.2 1.9-2.8 1.9-1.2 0-2.3-.4-2.8-1.2"/>'],
["grafico-baixa","Queda","Dinheiro","grafico baixa prejuizo",'<path d="M4 4.5v15h16.5M6 9l4.5 4L14 10l5 6M19 12.5V16h-3.5"/>'],
["diamante","Diamante","Dinheiro","joia luxo valor",'<path d="M7 4h10l3.5 5L12 20.5 3.5 9 7 4ZM3.5 9h17M12 20.5 8.5 9 12 4l3.5 5L12 20.5"/>'],
["trofeu","Troféu","Dinheiro","premio conquista vitoria",'<path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM7 5.5H4.5a2.5 2.5 0 0 0 2.7 4.5M17 5.5h2.5a2.5 2.5 0 0 1-2.7 4.5M12 14v3.5M8.5 20.5h7M10 17.5h4l.7 3H9.3l.7-3Z"/>'],
["recibo","Recibo","Dinheiro","nota comprovante papel",'<path d="M6 3.5h12V21l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21V3.5ZM9 8h6M9 11.5h6M9 15h4"/>'],
["calculadora","Calculadora","Dinheiro","conta calculo numero",'<rect x="6" y="3.5" width="12" height="17" rx="2"/><path d="M9 7.5h6"/><circle cx="9.3" cy="12" r=".7"/><circle cx="12" cy="12" r=".7"/><circle cx="14.7" cy="12" r=".7"/><circle cx="9.3" cy="15.5" r=".7"/><circle cx="12" cy="15.5" r=".7"/><circle cx="14.7" cy="15.5" r=".7"/>'],
["aperto-mao","Acordo","Dinheiro","aperto mao negocio parceria",'<path d="m8 12-4.5 4.5a2.1 2.1 0 0 0 3 3L8 18M16 12l4.5 4.5a2.1 2.1 0 0 1-3 3L16 18M8 12l3.5-3.5a2 2 0 0 1 2.8 0L16 10M8 12l5 5M10 17.5l2 2M13.5 17l1.8 1.8"/>'],
["contrato","Contrato","Dinheiro","assinatura documento acordo",'<path d="M7 3.5h7L19 8v12.5H7V3.5ZM14 3.5V8h5M9.5 16.5c1.5-2.5 3-2.5 4.5 0 1 1.7 2 1.7 3 0"/>'],
["doacao","Doação","Dinheiro","doar ajuda caridade mao coracao",'<path d="M12 11.5S8.5 9 8.5 6.8A2.2 2.2 0 0 1 12 5.4a2.2 2.2 0 0 1 3.5 1.4c0 2.2-3.5 4.7-3.5 4.7ZM3.5 15.5 8 13l4.5 2.5h5a2 2 0 0 1 .5 3.9L12.5 21H7l-3.5-3.5v-2Z"/>'],
["impressora","Impressora","Trabalho","imprimir papel escritorio",'<path d="M7 8V4h10v4M5 8h14a2 2 0 0 1 2 2v6h-4M3 16v-6a2 2 0 0 1 2-2M7 13.5h10V21H7v-7.5Z"/>'],
["email","E-mail","Trabalho","correio mensagem envelope",'<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="m4 7 8 6 8-6"/>'],
["lupa","Busca","Trabalho","lupa pesquisar procurar",'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>'],
["engrenagem","Configuração","Trabalho","engrenagem ajuste sistema",'<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'],
["apresentacao","Apresentação","Trabalho","grafico reuniao quadro",'<path d="M4 4.5h16v11H4zM12 15.5V19M8.5 21 12 19l3.5 2M8 12.5v-3M12 12.5V7.5M16 12.5v-5"/>'],
["diploma","Diploma","Trabalho","certificado formatura curso",'<path d="M5 4.5h14v11H5zM8 8.5h8M8 11.5h5M15.5 13.5l-1 5 2-1.2 2 1.2-1-5"/><circle cx="16.5" cy="13" r="1.8"/>'],
["caneta","Caneta","Trabalho","escrever assinatura estudo",'<path d="m14.5 5.5 4 4L9 19l-5 1 1-5 9.5-9.5ZM12.5 7.5l4 4"/>'],
["mochila","Mochila","Trabalho","escola bolsa estudo",'<path d="M7 21v-9a5 5 0 0 1 10 0v9H7ZM7 15h10M10 7.5A2.5 2.5 0 0 1 12 5a2.5 2.5 0 0 1 2 2.5M10 21v-3.5h4V21"/>'],
["relogio-ponto","Horário","Trabalho","relogio ponto turno tempo",'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>'],
["telefone","Telefone","Trabalho","ligacao contato fixo",'<path d="M6.5 4h3l1.5 4.5-2 1.5a12 12 0 0 0 5 5l1.5-2L20 14.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4Z"/>'],
["bebe","Bebê","Outros","crianca filho fralda",'<circle cx="12" cy="9" r="5.5"/><path d="M12 3.5c.5-1.5 2-2 3.5-1.5M8.5 9h.01M15.5 9h.01M10 12c.7.7 3.3.7 4 0M6 20.5c1.5-2.5 3.5-3.5 6-3.5s4.5 1 6 3.5"/>'],
["pessoa","Pessoa","Outros","usuario perfil gente",'<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.5-3.5 4.5-5 7.5-5s6 1.5 7.5 5"/>'],
["familia","Família","Outros","pais filhos casa gente",'<circle cx="8.5" cy="8" r="3.2"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M3 20c1-3.2 3-4.5 5.5-4.5S13 16.8 14 20M15 15.8c2.8-.5 5 .8 6 4.2"/>'],
["anel","Casamento","Outros","anel alianca noivado",'<circle cx="12" cy="15" r="5.5"/><path d="m9 6.5 3-3 3 3-3 3.5L9 6.5ZM9 6.5h6"/>'],
["igreja","Igreja","Outros","culto fe templo cruz",'<path d="M12 3v4M10 5h4M6 21V11l6-4 6 4v10M4 21h16M10 21v-4.5a2 2 0 0 1 4 0V21"/>'],
["sino","Lembrete","Outros","sino alerta notificacao",'<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15L6 16ZM10 21a2.2 2.2 0 0 0 4 0"/>'],
["flor","Flor","Outros","jardim primavera presente",'<circle cx="12" cy="10" r="2.2"/><path d="M12 7.8c-2-2.5-1-6 0-6s2 3.5 0 6ZM14.2 10c2.5-2 6-1 6 0s-3.5 2-6 0ZM9.8 10c-2.5-2-6-1-6 0s3.5 2 6 0ZM12 12.2V21M12 17c-2.5 0-4.5-1.5-5-4 2.5 0 4.5 1.5 5 4Z"/>'],
["arvore","Árvore","Outros","natureza parque verde",'<path d="M12 21v-7M12 14c-4 0-7-2.8-7-6.5C5 4.5 8 2.5 12 2.5s7 2 7 5c0 3.7-3 6.5-7 6.5Z"/>'],
["sol","Sol","Outros","dia verao calor",'<circle cx="12" cy="12" r="4"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8"/>'],
["lua","Lua","Outros","noite dormir",'<path d="M20 15.5A8.5 8.5 0 1 1 8.5 4a7 7 0 0 0 11.5 11.5Z"/>'],
["chuva","Chuva","Outros","nuvem tempo guarda chuva",'<path d="M7 15a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 7.5 4 4 0 0 1 17.5 15H7ZM8.5 18.5l-.7 2M12.5 18.5l-.7 2M16.5 18.5l-.7 2"/>'],
["guarda-chuva","Guarda-chuva","Outros","chuva protecao",'<path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9ZM12 3v14a3 3 0 0 0 6 0"/>'],
["etiqueta","Etiqueta","Outros","tag rotulo preco",'<path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="8" cy="8" r="1.4"/>'],
["pin","Local","Outros","pin mapa lugar endereco",'<path d="M12 21s-6.5-5.5-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.5 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.4"/>'],
["bandeira","Bandeira","Outros","meta marco pais",'<path d="M6 21V4M6 5c4-2 7 2 12 0v8c-5 2-8-2-12 0"/>'],
["globo","Globo","Outros","mundo internet planeta",'<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5S9.5 5.8 12 3.5Z"/>'],
["cadeado","Cadeado","Outros","seguranca senha tranca",'<rect x="5.5" y="11" width="13" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/><circle cx="12" cy="15.5" r="1.3"/>'],
["despertador","Despertador","Outros","alarme acordar relogio",'<circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 1.5M5.5 4 8 6.5M18.5 4 16 6.5M7 19.5 5.5 21M17 19.5l1.5 1.5"/>']
];
for (const [k, nome, familia, sinonimos, desenho] of FIN_SIMBOLOS_EXTRA) {
  FIN_SIMBOLOS.push([k, nome, desenho]);
  FIN_SIMBOLO_FAMILIA[k] = familia;
  FIN_SIMBOLO_SINONIMOS[k] = sinonimos;
}

const finSimboloValido = k => FIN_SIMBOLOS.some(x => x[0] === k) ? k : "";
function finSimboloSugerido(nome) {
  const n = String(nome || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const regras = [
    [/mercado|supermercado|feira/, "mercado"], [/aliment|comida|restaurante|delivery|lanche/, "alimentacao"],
    [/transporte|onibus|metro|uber|app/, "transporte"], [/combust|gasolina|etanol/, "combustivel"],
    [/pet|gato|cachorro|racao|duky|suki/, "pet"], [/moradia|casa|aluguel|condominio|energia|agua|internet/, "casa"],
    [/saude|plano|consulta|dentista/, "saude"], [/farmacia|remedio/, "farmacia"],
    [/lazer|cinema|viagem|evento|jogo/, "lazer"], [/assinatura|streaming|spotify|netflix/, "assinatura"],
    [/compra|pessoal/, "compras"], [/roupa|vestuario|calcado/, "roupa"],
    [/trabalho|ferramenta/, "trabalho"], [/educacao|curso|escola|livro/, "educacao"],
    [/salario|pagamento/, "salario"], [/invest|dividendo|fii|acao/, "investimento"],
    [/presente|doacao/, "presente"], [/imposto|taxa|mei|das/, "imposto"],
    [/celular|telefone|vivo/, "celular"], [/reembolso|extra|comissao|renda/, "dinheiro"],
    [/cafe|cafeteria/, "cafe"], [/academia|treino|musculacao/, "academia"],
    [/musica|show/, "musica"], [/filme|cinema/, "filme"],
    [/livro|leitura/, "livro"], [/viagem|hotel|passagem/, "viagem"],
    [/moto|motoboy/, "moto"], [/bicicleta|bike/, "bicicleta"],
    [/energia|luz|eletrica/, "energia"], [/internet|wifi|fibra/, "internet"],
    [/computador|notebook|pc/, "computador"], [/ferramenta|conserto|reparo/, "ferramenta"],
    [/beleza|barbearia|salao|cabelo/, "beleza"], [/banco|conta/, "banco"],
    [/cartao|fatura/, "cartao"], [/seguro|protecao/, "escudo"],
    [/objetivo|meta/, "alvo"], [/assinatura.*anual|anuidade/, "calendario"]
  ];
  for (const [re, k] of regras) if (re.test(n)) return k;
  return "outros";
}
function finImagemValida(v) {
  return typeof v === "string" && v.length <= 180000 &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : "";
}
function finSimboloHTML(categoria, classe = "") {
  if (!categoria) return `<span class="fin-simbolo sem ${classe}" aria-hidden="true">?</span>`;
  const imagem = finImagemValida(categoria.imagem);
  if (imagem) return `<span class="fin-simbolo com-imagem ${classe}"
    role="img" aria-label="${esc(categoria.nome)}"><img src="${imagem}" alt=""></span>`;
  const def = FIN_SIMBOLOS.find(x => x[0] === categoria.simbolo) ||
    FIN_SIMBOLOS[FIN_SIMBOLOS.length - 1];
  return `<span class="fin-simbolo ${classe}" style="background:${categoria.cor}"
    role="img" aria-label="${esc(categoria.nome)}"><svg viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">${def[2]}</svg></span>`;
}
/* imagem própria: recorte central em disco, miniatura pequena
   (teto igual ao do comprovante reduzido) — símbolo continua reserva */
async function finImagemReduzir(arquivo) {
  const bmp = await createImageBitmap(arquivo);
  const ladoOrigem = Math.min(bmp.width, bmp.height);
  let lado = 192, qualidade = 0.82, dados = "";
  for (let i = 0; i < 5; i++) {
    const tela = document.createElement("canvas");
    tela.width = tela.height = lado;
    tela.getContext("2d").drawImage(bmp,
      (bmp.width - ladoOrigem) / 2, (bmp.height - ladoOrigem) / 2,
      ladoOrigem, ladoOrigem, 0, 0, lado, lado);
    dados = tela.toDataURL("image/jpeg", qualidade);
    if (dados.length <= 60000) break;
    lado = Math.round(lado * 0.75); qualidade = Math.max(0.5, qualidade - 0.12);
  }
  return dados;
}
const finNormSimbolo = txt => String(txt || "").toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function finSimbolosRecentes() {
  try {
    const lista = financas().configResumo.simbolosRecentes;
    return (Array.isArray(lista) ? lista : []).filter(finSimboloValido).slice(0, 12);
  } catch (e) { return []; }
}
function finRegistrarSimboloRecente(chave) {
  if (!finSimboloValido(chave)) return;
  const atual = financas();
  atual.configResumo.simbolosRecentes =
    [chave, ...finSimbolosRecentes().filter(k => k !== chave)].slice(0, 12);
  salvarFinancas(atual);
}
/* seletor símbolo/cor/imagem compartilhado (categoria e objetivo):
   prévia viva como aparece na lista e no chip, famílias, recentes,
   busca por nome/sinônimo, 24 cores, imagem própria em disco */
function finSeletorSimboloHTML(estado) {
  const familias = ["Comida", "Casa", "Transporte", "Saúde", "Lazer",
    "Dinheiro", "Trabalho", "Outros"];
  const recentes = finSimbolosRecentes();
  const botao = ([k, nome]) => `<button type="button" data-sel-simbolo="${k}"
      data-busca-simbolo="${esc(finNormSimbolo(nome + " " + (FIN_SIMBOLO_SINONIMOS[k] || "")))}"
      class="${k === estado.simbolo ? "on" : ""}" aria-label="${esc(nome)}" title="${esc(nome)}">
      ${finSimboloHTML({ nome, cor: estado.cor, simbolo: k })}</button>`;
  const secao = (titulo, itens) => itens.length
    ? `<div class="fin-simbolo-familia" data-familia>${subRotuloHTML(titulo)}
       <div class="fin-simbolos">${itens.map(botao).join("")}</div></div>` : "";
  return `<div class="fin-simbolo-previa" data-previa-simbolo></div>
    <div class="seletor-cat-busca fin-simbolo-busca"><input type="search"
      autocomplete="off" aria-label="Buscar símbolo" data-campo-busca-simbolo></div>
    ${secao("Recentes", recentes.map(k => FIN_SIMBOLOS.find(x => x[0] === k)).filter(Boolean))}
    ${familias.map(fam => secao(fam,
      FIN_SIMBOLOS.filter(([k]) => FIN_SIMBOLO_FAMILIA[k] === fam))).join("")}
    ${subRotuloHTML("Cor")}
    <div class="fin-cores">${FIN_CORES.map(c =>
      `<button type="button" data-sel-cor="${c}" class="${c === estado.cor ? "on" : ""}"
        style="background:${c}" aria-label="Cor ${c}"></button>`).join("")}</div>
    <div class="dock-linhas fin-imagem-linhas">
      <label class="dock-linha fin-imagem-escolher"><span>Imagem própria</span>
        <strong data-imagem-estado>${estado.imagem ? "Trocar" : "Escolher"}</strong>
        <input type="file" accept="image/*" hidden data-imagem-arquivo data-categoria-imagem></label>
      ${estado.imagem ? `<button type="button" class="dock-linha" data-imagem-remover>
        <span>Imagem</span><strong>Remover</strong></button>` : ""}
      ${estado.herdado ? `<button type="button" class="dock-linha" data-usar-pai>
        <span>Símbolo e cor</span><strong>Do pai</strong></button>` : ""}
    </div>` + subProntoHTML();
}
function finPreviaSimboloHTML(estado) {
  const nome = estado.nome() || "Categoria";
  const sub = estado.sub ? estado.sub() : "";
  const disco = finSimboloHTML(
    { nome, cor: estado.cor, simbolo: estado.simbolo, imagem: estado.imagem });
  return `<span class="fin-simbolo-previa-disco">${disco}</span>
    <span class="fin-simbolo-previa-texto"><strong>${esc(nome)}</strong>
    ${sub ? `<small>${esc(sub)}</small>` : ""}</span>
    <span class="fin-simbolo-previa-chip">${finSimboloHTML(
      { nome, cor: estado.cor, simbolo: estado.simbolo, imagem: estado.imagem },
      "ft-chip-simbolo")}<span>${esc(nome)}</span></span>`;
}
function finLigarSeletorSimbolo(caixa, estado, aoMudar) {
  let loteGen = 0;
  const desenhar = () => {
    const gen = ++loteGen;
    caixa.innerHTML = finSeletorSimboloHTML(estado);
    /* v136 Atlas: 147 símbolos em lotes — só recentes+1ª família no
       primeiro frame; o resto entra em rAF/idle sem travar a abertura.
       Buscar revela tudo na hora (handler abaixo chama revelar). */
    const familias = [...caixa.querySelectorAll("[data-familia]")];
    const pendentes = familias.slice(2);
    pendentes.forEach(sec => { sec.hidden = true; sec.dataset.lote = "1"; });
    const revelar = () => pendentes.forEach(sec => {
      if (sec.isConnected) { sec.hidden = false; delete sec.dataset.lote; } });
    caixa._revelarSimbolos = revelar;
    if (pendentes.length) {
      let i = 0;
      const passo = () => {
        if (gen !== loteGen || !caixa.isConnected) return;
        const sec = pendentes[i++];
        if (sec) { sec.hidden = false; delete sec.dataset.lote; }
        if (i < pendentes.length)
          (window.requestIdleCallback || requestAnimationFrame)(passo);
      };
      requestAnimationFrame(() => requestAnimationFrame(passo));
    }
    caixa.querySelector("[data-previa-simbolo]").innerHTML =
      finPreviaSimboloHTML(estado);
    const busca = caixa.querySelector("[data-campo-busca-simbolo]");
    busca.addEventListener("input", () => {
      if (caixa._revelarSimbolos) caixa._revelarSimbolos();
      const q = finNormSimbolo(busca.value).trim();
      caixa.querySelectorAll("[data-sel-simbolo]").forEach(b =>
        b.hidden = !!q && !b.dataset.buscaSimbolo.includes(q));
      caixa.querySelectorAll("[data-familia]").forEach(sec =>
        sec.hidden = ![...sec.querySelectorAll("[data-sel-simbolo]")]
          .some(b => !b.hidden));
    });
    const arquivo = caixa.querySelector("[data-imagem-arquivo]");
    arquivo.addEventListener("change", async e => {
      const arq = e.target.files[0]; if (!arq) return;
      try {
        estado.imagem = await finImagemReduzir(arq);
        estado.tocou = true; vibrar("leve"); desenhar(); aoMudar();
      } catch (err) { toast("Não consegui usar a imagem."); }
    });
  };
  caixa.onclick = e => {
    const corBtn = e.target.closest("[data-sel-cor]");
    if (corBtn) {
      estado.cor = corBtn.dataset.selCor; estado.tocou = true; vibrar("leve");
      caixa.querySelectorAll("[data-sel-cor]").forEach(x =>
        x.classList.toggle("on", x === corBtn));
      caixa.querySelectorAll("[data-sel-simbolo] .fin-simbolo").forEach(el =>
        el.style.background = estado.cor);
      caixa.querySelector("[data-previa-simbolo]").innerHTML =
        finPreviaSimboloHTML(estado);
      aoMudar(); return;
    }
    const simBtn = e.target.closest("[data-sel-simbolo]");
    if (simBtn) {
      estado.simbolo = simBtn.dataset.selSimbolo; estado.tocou = true;
      vibrar("leve");
      caixa.querySelectorAll("[data-sel-simbolo]").forEach(x =>
        x.classList.toggle("on", x.dataset.selSimbolo === estado.simbolo));
      caixa.querySelector("[data-previa-simbolo]").innerHTML =
        finPreviaSimboloHTML(estado);
      aoMudar(); return;
    }
    if (e.target.closest("[data-imagem-remover]")) {
      estado.imagem = ""; estado.tocou = true; vibrar("leve");
      desenhar(); aoMudar(); return;
    }
    if (e.target.closest("[data-usar-pai]")) {
      estado.usarPai = true; estado.tocou = false; vibrar("leve");
      fecharSubPopup(); aoMudar(); return;
    }
    if (e.target.closest("[data-sub-pronto]")) {
      finRegistrarSimboloRecente(estado.simbolo);
      vibrar("leve"); fecharSubPopup(); aoMudar();
    }
  };
  desenhar();
  return desenhar;
}

const finDataValida = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "";
const finHoraValida = v => /^\d{2}:\d{2}$/.test(v || "") ? v : "";
/* três datas: lançamento (registrou), vencimento (t.data, o mês que
   conta) e efetivação (mexeu no saldo). Saldo só muda na efetivação. */
const finDataEfetivacao = t => finDataValida(t.dataEfetivacao) || t.data;
const finJaEfetivou = t => t.status !== "pendente" && finDataEfetivacao(t) <= diaChave();
/* somar meses com âncora de dia: 31/01 -> 28/02 -> 31/03 (nunca pula
   o mês nem perde o dia original da série) */
function finDataSomarMeses(data, meses, diaAncora) {
  const [a, m, d] = data.split("-").map(Number);
  const alvo = new Date(a, m - 1 + meses, 1);
  const ultimo = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
  const dia = Math.min(diaAncora || d, ultimo);
  return alvo.getFullYear() + "-" + String(alvo.getMonth() + 1).padStart(2, "0") +
    "-" + String(dia).padStart(2, "0");
}
/* divisão multicategorias rateada entre parcelas: cada parcela fecha
   no seu valor e a soma por categoria fecha no total (centavos pelo
   acumulado, sem resto perdido) */
function finRatearDivisao(divisao, valorParcela, valorTotal, indice, vezes) {
  if (!Array.isArray(divisao) || !divisao.length || !(valorTotal > 0)) return [];
  const cent = v => Math.round(v * 100);
  const totalCent = cent(valorTotal);
  const parcelaCent = i => Math.floor(totalCent / vezes) + (i < totalCent % vezes ? 1 : 0);
  let antes = 0; for (let i = 0; i < indice; i++) antes += parcelaCent(i);
  const depois = antes + cent(valorParcela);
  return divisao.map(d => {
    const alvo = cent(d.valor);
    const cum = x => Math.round(alvo * x / totalCent);
    return { categoriaId: d.categoriaId, valor: (cum(depois) - cum(antes)) / 100 };
  }).filter(d => d.valor > 0);
}
/* reembolso válido: receita ligada a uma despesa que ainda existe.
   Ele abate a despesa original — não é receita nova. Sem original
   (apagado), volta a contar como receita, sem sumir do saldo. */
function finOriginalReembolso(f, t) {
  if (!t || t.tipo !== "receita" || !t.reembolsoDeId) return null;
  const original = finAgg(f).transPorId.get(t.reembolsoDeId);
  return original && original.tipo === "despesa" ? original : null;
}
const finEhReembolso = (f, t) => !!finOriginalReembolso(f, t);
/* linhas da divisão do original proporcionais ao valor reembolsado */
function finDivisaoReembolso(original, valor) {
  if (Array.isArray(original.categoriasDivisao) && original.categoriasDivisao.length &&
      original.valor > 0)
    return original.categoriasDivisao.map(d => ({ categoriaId: d.categoriaId,
      valor: Math.round(d.valor * valor / original.valor * 100) / 100 }))
      .filter(d => d.valor > 0);
  return original.categoriaId ? [{ categoriaId: original.categoriaId, valor }] : [];
}
/* valor assinado p/ orçamento: despesa soma, reembolso abate na
   categoria da despesa original */
function finValorAssinadoNasCategorias(f, t, ids) {
  if (t.tipo === "despesa") return ids ? finValorNasCategorias(t, ids) : t.valor;
  const original = finOriginalReembolso(f, t);
  if (!original) return 0;
  if (!ids) return -t.valor;
  return -finDivisaoReembolso(original, t.valor)
    .filter(d => ids.has(d.categoriaId)).reduce((x, d) => x + d.valor, 0);
}
/* quanto desta transação pertence a um conjunto de categorias,
   respeitando a divisão multicategorias quando ela existe */
function finValorNasCategorias(t, ids) {
  if (Array.isArray(t.categoriasDivisao) && t.categoriasDivisao.length)
    return t.categoriasDivisao.filter(d => ids.has(d.categoriaId))
      .reduce((s, d) => s + d.valor, 0);
  return ids.has(t.categoriaId) ? t.valor : 0;
}
function finIdsCategoriaComSubs(f, categoriaId) {
  return new Set([categoriaId,
    ...f.categorias.filter(c => c.paiId === categoriaId).map(c => c.id)]);
}

/* v131: financas() renormalizava a coleção inteira a cada chamada
   (48x numa abertura). Cache pela identidade do objeto bruto do
   store: salvarFinancas invalida, sync troca o bruto e invalida
   sozinho. Quem muta o resultado sempre salva em seguida (auditado:
   toda mutação de financas() termina em salvarFinancas). */
let finCacheBruto = null, finCacheValor = null;
const finAggCache = new WeakMap();
function financas() {
  const bruto = store.get("financas", null);
  if (bruto && bruto === finCacheBruto && finCacheValor) return finCacheValor;
  const valor = finNormalizar(bruto);
  finPrivadoAtivo = !!(valor.configResumo && valor.configResumo.privadoAtivo);
  if (bruto) { finCacheBruto = bruto; finCacheValor = valor; }
  return valor;
}
/* v132: normalização não corrige em silêncio. Campo desconhecido é
   preservado (spread do original primeiro); valor inválido ganha
   fallback só para a tela, mas o original fica salvo em
   <campo>OriginalInvalido e o fato entra no registro de erros. */
const _correcoesRegistradas = new Set();
function registrarCorrecao(colecao, id, campo) {
  const chave = colecao + ":" + id + ":" + campo;
  if (_correcoesRegistradas.has(chave)) return;
  _correcoesRegistradas.add(chave);
  registrarErro("normalizacao", colecao + " campo " + campo +
    " inválido; original preservado (id " + String(id).slice(0, 20) + ")");
}
function preservarInvalido(obj, campo, original, colecao, id) {
  obj[campo + "OriginalInvalido"] = original;
  registrarCorrecao(colecao, id, campo);
  return obj;
}
const alertaPctValido = v => {
  const n = Number(v);
  return (v === undefined || v === null || v === "" || !Number.isFinite(n))
    ? 80 : Math.min(100, Math.max(0, n)); /* 0 é escolha válida, não vira 80 */
};
function finNormalizar(f) {
  const base = { contas: [], transacoes: [], categorias: [], orcamentos: [], investimentos: [],
    filtrosSalvos: [], planejamento: { alertaPct: 80 },
    configResumo: { privadoSegurar: true, privadoAtivo: false,
      mostrarPorcentagem: false, considerarSaldoInicial: true,
      acumularFuturo: true, exibirInicialPrevisto: true,
      orcamentosNoPrevisto: true, deduzOrcamentosMarcados: true,
      mostrarGrafico: true, mostrarEixo: true, periodoGrafico: "dias-mes",
      mostrarVencimento: true, apenasVariaveis: false } };
  if (!f || typeof f !== "object") return base;
  const arr = k => (Array.isArray(f[k]) ? f[k].filter(x => x && typeof x === "object") : []);
  for (const k of ["contas", "transacoes", "categorias", "orcamentos",
      "investimentos", "filtrosSalvos"])
    if (f[k] !== undefined && !Array.isArray(f[k]))
      registrarCorrecao("financas", "-", k + " não é lista");
  return {
    ...f,
    contas: arr("contas").map(c => ({ ...c, id: c.id || uid(), nome: String(c.nome ?? ""),
      tipo: String(c.tipo || "Corrente"), logo: String(c.logo || ""),
      agencia: String(c.agencia || "").trim(),
      numeroConta: String(c.numeroConta || "").trim(),
      saldoInicial: Number(c.saldoInicial) || 0,
      incluirResumo: c.incluirResumo !== false,
      ignorarTotais: !!c.ignorarTotais,
      saldoInicialData: finDataValida(c.saldoInicialData),
      arquivada: !!c.arquivada, padrao: !!c.padrao,
      saldoBanco: (c.saldoBanco === null || c.saldoBanco === undefined || c.saldoBanco === "")
        ? null : Number(c.saldoBanco),
      conferidoEm: String(c.conferidoEm || "") })),
    investimentos: arr("investimentos").map(i => ({ ...i, id: i.id || uid(),
      contaId: String(i.contaId || ""),
      valorAtual: Number(i.valorAtual) || 0 })),
    transacoes: arr("transacoes").map(t => {
      const data = finDataValida(t.data) || diaChave();
      const status = ["pendente", "efetivada"].includes(t.status) ? t.status : "pendente";
      const encargos = Math.abs(Number(t.encargos) || 0);
      const desconto = Math.abs(Number(t.desconto) || 0);
      const valor = Math.abs(Number(t.valor) || 0);
      const out = { ...t, id: t.id || uid(),
      tipo: ["receita", "transferencia"].includes(t.tipo) ? t.tipo : "despesa",
      /* descrição é o título: a loja. Nome real do Pix vai em descricaoPix. */
      descricao: String(t.descricao ?? ""), valor,
      valorBase: (t.valorBase === undefined || t.valorBase === null)
        ? Math.max(0, valor - encargos + desconto) : Math.abs(Number(t.valorBase) || 0),
      encargos, desconto,
      descricaoPix: String(t.descricaoPix || ""),
      observacoes: String(t.observacoes || ""),
      itens: (Array.isArray(t.itens) ? t.itens : [])
        .filter(i => i && typeof i === "object" && String(i.nome || "").trim())
        .map(i => ({ ...i, nome: String(i.nome), quantidade: Number(i.quantidade) || 1,
          unidade: String(i.unidade || ""), valor: Math.abs(Number(i.valor) || 0),
          categoriaId: String(i.categoriaId || ""),
          precoUnitario: Math.abs(Number(i.precoUnitario) || 0) })),
      /* tipo em lista fechada e dados conferindo com o tipo: anexo
         adulterado não vira Blob de tipo arbitrário no "Ver" */
      comprovante: (() => {
        const c = t.comprovante;
        if (!c || typeof c !== "object" || typeof c.dados !== "string") return null;
        const tipos = { "image/jpeg": "data:image/jpeg;base64,",
          "image/png": "data:image/png;base64,",
          "image/webp": "data:image/webp;base64,",
          "application/pdf": "data:application/pdf;base64," };
        if (!tipos[c.tipo] || !c.dados.startsWith(tipos[c.tipo]) ||
            c.dados.length > 2800000) return null;
        return { ...c, nome: String(c.nome || "comprovante"),
          tipo: c.tipo, dados: c.dados };
      })(),
      data, hora: finHoraValida(t.hora),
      dataLancamento: finDataValida(t.dataLancamento) || data,
      horaLancamento: finHoraValida(t.horaLancamento) || finHoraValida(t.hora),
      dataVencimento: finDataValida(t.dataVencimento) || data,
      dataEfetivacao: status === "pendente" ? finDataValida(t.dataEfetivacao)
        : (finDataValida(t.dataEfetivacao) || data),
      horaEfetivacao: finHoraValida(t.horaEfetivacao) || finHoraValida(t.hora),
      efetivacaoAutomatica: t.efetivacaoAutomatica !== false,
      contaId: String(t.contaId || ""), contaDestinoId: String(t.contaDestinoId || ""),
      categoriaId: String(t.categoriaId || ""),
      categoriasDivisao: (Array.isArray(t.categoriasDivisao) ? t.categoriasDivisao : [])
        .filter(d => d && typeof d === "object" && d.categoriaId && Number(d.valor) > 0)
        .map(d => ({ ...d, categoriaId: String(d.categoriaId),
          valor: Math.abs(Number(d.valor) || 0) })),
      status,
      tags: Array.isArray(t.tags) ? t.tags.map(String).filter(Boolean) : [],
      recorrente: !!t.recorrente,
      serieId: String(t.serieId || ""),
      serieTipo: ["fixa", "repetida", "parcelada"].includes(t.serieTipo) ? t.serieTipo : "",
      /* fixa antiga sem período = mensal (compatível, sem migração) */
      seriePeriodo: ["dias", "semanas", "meses", "anos"].includes(t.seriePeriodo)
        ? t.seriePeriodo : "meses",
      parcelaAtual: Math.max(0, parseInt(t.parcelaAtual, 10) || 0),
      parcelaTotal: Math.max(0, parseInt(t.parcelaTotal, 10) || 0),
      serieDiaAncora: Math.min(31, Math.max(0, parseInt(t.serieDiaAncora, 10) || 0)),
      reembolsoDeId: String(t.reembolsoDeId || ""),
      conferida: !!t.conferida,
      ignorarOrcamento: !!t.ignorarOrcamento,
      encargoCategoriaId: String(t.encargoCategoriaId || ""),
      taxaDeId: String(t.taxaDeId || ""),
      objetivoId: String(t.objetivoId || ""),
      objetivoMovimento: ["guardar", "resgatar"].includes(t.objetivoMovimento)
        ? t.objetivoMovimento : "",
      cupom: (t.cupom && typeof t.cupom === "object") ? t.cupom : null };
      if (!finDataValida(t.data) && t.data !== undefined)
        preservarInvalido(out, "data", t.data, "transacoes", out.id);
      if (!["receita", "despesa", "transferencia"].includes(t.tipo) && t.tipo !== undefined)
        preservarInvalido(out, "tipo", t.tipo, "transacoes", out.id);
      if (!["pendente", "efetivada"].includes(t.status) && t.status !== undefined)
        preservarInvalido(out, "status", t.status, "transacoes", out.id);
      if (t.valor !== undefined && (!Number.isFinite(Number(t.valor)) || Number(t.valor) < 0))
        preservarInvalido(out, "valor", t.valor, "transacoes", out.id);
      if (t.comprovante && !out.comprovante)
        /* só metadado: preservar o anexo inteiro duplicava megabytes */
        preservarInvalido(out, "comprovante",
          { nome: String(t.comprovante.nome || ""), tipo: String(t.comprovante.tipo || ""),
            tamanho: typeof t.comprovante.dados === "string" ? t.comprovante.dados.length : 0 },
          "transacoes", out.id);
      if (finDataValida(t.data)) delete out.dataOriginalInvalido;
      if (["receita", "despesa", "transferencia"].includes(t.tipo)) delete out.tipoOriginalInvalido;
      if (["pendente", "efetivada"].includes(t.status)) delete out.statusOriginalInvalido;
      if (Number.isFinite(Number(t.valor)) && Number(t.valor) >= 0) delete out.valorOriginalInvalido;
      if (t.id && !/^[A-Za-z0-9_-]+$/.test(String(t.id)))
        registrarCorrecao("transacoes", out.id, "id fora do padrão");
      return out;
    }),
    categorias: (() => {
      const lista = arr("categorias").map(c => ({ ...c, id: c.id || uid(),
        nome: String(c.nome ?? ""),
        tipo: c.tipo === "receita" ? "receita" : "despesa",
        paiId: String(c.paiId || ""),
        cor: FIN_CORES.includes(c.cor) ? c.cor : "",
        simbolo: finSimboloValido(c.simbolo),
        imagem: finImagemValida(c.imagem),
        arquivada: !!c.arquivada }));
      /* símbolo não nasce em silêncio na normalização: quem não tem
         fica sem (a tela mostra o sugerido como prévia); subcategoria
         herda só o símbolo real do pai */
      for (const c of lista) {
        c.herdado = false;
        if (!c.paiId) { if (!c.cor) c.cor = "#ffffff"; continue; }
        const pai = lista.find(x => x.id === c.paiId);
        if (!pai) { if (!c.cor) c.cor = "#ffffff"; continue; }
        /* subcategoria herda símbolo/cor/imagem do pai até escolher
           os dela (campo vazio = herdado, selo "do pai" na tela) */
        if (!c.simbolo && pai.simbolo) { c.simbolo = pai.simbolo; c.herdado = true; }
        if (!c.cor) { c.cor = pai.cor || "#ffffff"; c.herdado = true; }
        if (!c.imagem && pai.imagem) { c.imagem = pai.imagem; c.herdado = true; }
      }
      return lista;
    })(),
    orcamentos: arr("orcamentos").map(o => ({ ...o, id: o.id || uid(),
      tipo: o.tipo === "evento" ? "evento" : "mensal",
      nome: String(o.nome || ""),
      categoriaId: String(o.categoriaId || ""),
      categoriaIds: Array.isArray(o.categoriaIds) ? o.categoriaIds.map(String) : [],
      tag: String(o.tag || ""),
      inicio: finDataValida(o.inicio), fim: finDataValida(o.fim),
      limite: Math.abs(Number(o.limite) || 0),
      historicoLimites: (Array.isArray(o.historicoLimites) ? o.historicoLimites : [])
        .filter(h => h && /^\d{4}-\d{2}$/.test(h.mes || "") && Number(h.limite) > 0)
        .map(h => ({ mes: h.mes, limite: Math.abs(Number(h.limite)) })),
      arquivado: !!o.arquivado,
      alertaPct: alertaPctValido(o.alertaPct),
      deduzirPrevisto: !!o.deduzirPrevisto })),
    filtrosSalvos: arr("filtrosSalvos").map(x => ({ ...x, id: x.id || uid(),
      nome: String(x.nome || "Filtro"), filtro: String(x.filtro || "todas"),
      termo: String(x.termo || ""), contaId: String(x.contaId || ""),
      categoriaId: String(x.categoriaId || ""),
      estado: ["pendente", "efetivada"].includes(x.estado) ? x.estado : "",
      valorMin: Number(x.valorMin) > 0 ? Number(x.valorMin) : 0,
      valorMax: Number(x.valorMax) > 0 ? Number(x.valorMax) : 0,
      global: !!x.global })),
    /* sem orçamento envelope (pedido dele): só o alerta padrão */
    planejamento: {
      ...(f.planejamento && typeof f.planejamento === "object" ? f.planejamento : {}),
      alertaPct: alertaPctValido(f.planejamento?.alertaPct)
    },
    configResumo: (() => {
      const c = (f.configResumo && typeof f.configResumo === "object") ? f.configResumo : {};
      const bool = (k, padrao) => typeof c[k] === "boolean" ? c[k] : padrao;
      return {
        ...c,
        privadoSegurar: bool("privadoSegurar", true),
        privadoAtivo: bool("privadoAtivo", false),
        mostrarPorcentagem: bool("mostrarPorcentagem", false),
        considerarSaldoInicial: bool("considerarSaldoInicial", true),
        acumularFuturo: bool("acumularFuturo", true),
        exibirInicialPrevisto: bool("exibirInicialPrevisto", true),
        orcamentosNoPrevisto: bool("orcamentosNoPrevisto", true),
        deduzOrcamentosMarcados: bool("deduzOrcamentosMarcados", true),
        mostrarGrafico: bool("mostrarGrafico", true),
        mostrarEixo: bool("mostrarEixo", true),
        periodoGrafico: c.periodoGrafico === "ultimos-7" ? "ultimos-7" : "dias-mes",
        mostrarVencimento: bool("mostrarVencimento", true),
        apenasVariaveis: bool("apenasVariaveis", false),
      };
    })()
  };
}
function salvarFinancas(f) {
  finCacheBruto = null; finCacheValor = null;
  if (f && typeof f === "object") finAggCache.delete(f);
  store.set("financas", f);
  agendarAlarmesNativos(); /* vencimento novo/editado entra no alarme */
}

const finMesAtual = () => diaChave().slice(0, 7);
function finMesFoco() { if (!finMes) finMes = finMesAtual(); return finMes; }
function finSomarMes(mes, delta) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}
const finMesNome = mes => {
  const [a, m] = mes.split("-").map(Number);
  return FIN_MESES[m - 1] + " de " + a;
};
const finDataBR = data => data.slice(8, 10) + "/" + data.slice(5, 7) + "/" + data.slice(0, 4);
function finParseData(txt) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(txt).trim());
  if (!m) return "";
  const d = +m[1], mes = +m[2], a = +m[3];
  const dt = new Date(a, mes - 1, d);
  if (dt.getFullYear() !== a || dt.getMonth() !== mes - 1 || dt.getDate() !== d) return "";
  return a + "-" + String(mes).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

/* ===== v131: agregados de Finanças em UMA passada (item 18) =====
   Antes cada saldo/gasto varria todas as transações de novo
   (Resumo/Contas/Categorias/Relatórios/Gráficos = dezenas de
   varreduras por tela, e o dock do objetivo varria a cada tecla).
   finAgg(f) pré-agrega por conta/mês/categoria uma vez por objeto
   f; salvarFinancas apaga o agregado. Resultado idêntico ao das
   varreduras antigas — só muda o custo. */
function finAgg(f) {
  let agg = finAggCache.get(f);
  if (agg) return agg;
  const hoje = diaChave();
  agg = {
    hoje,
    movContaEfet: new Map(), movContaTotal: new Map(),
    semContaEfet: 0, semContaTotal: 0,
    porMes: new Map(), pendentes: [],
    totaisMes: new Map(), gastoCatMes: new Map(),
    qtdCat: new Map(), saldoInicialMes: new Map(),
    diarioMes: new Map(), previstoMes: new Map(),
    porCategoria: new Map(), fixoVariavel: new Map(),
    idsResumo: new Set(f.contas.filter(finContaNosTotais).map(c => c.id)),
    contaPorId: new Map(f.contas.map(c => [c.id, c])),
    catPorId: new Map(f.categorias.map(c => [c.id, c])),
    transPorId: new Map(f.transacoes.map(t => [t.id, t]))
  };
  const soma = (mapa, chave, v) => mapa.set(chave, (mapa.get(chave) || 0) + v);
  for (const t of f.transacoes) {
    const efetivou = t.status !== "pendente" &&
      (finDataValida(t.dataEfetivacao) || t.data) <= hoje;
    const sinal = t.tipo === "receita" ? t.valor : -t.valor;
    if (t.tipo === "transferencia") {
      if (t.contaId) {
        soma(agg.movContaTotal, t.contaId, -t.valor);
        if (efetivou) soma(agg.movContaEfet, t.contaId, -t.valor);
      }
      if (t.contaDestinoId) {
        soma(agg.movContaTotal, t.contaDestinoId, t.valor);
        if (efetivou) soma(agg.movContaEfet, t.contaDestinoId, t.valor);
      }
    } else if (t.contaId) {
      soma(agg.movContaTotal, t.contaId, sinal);
      if (efetivou) soma(agg.movContaEfet, t.contaId, sinal);
    } else {
      agg.semContaTotal += sinal;
      if (efetivou) agg.semContaEfet += sinal;
    }
    const mes = t.data.slice(0, 7);
    if (!agg.porMes.has(mes)) agg.porMes.set(mes, []);
    agg.porMes.get(mes).push(t);
    if (t.status === "pendente") agg.pendentes.push(t);
    if (t.tipo !== "transferencia") {
      /* reembolso ligado a despesa existente abate a despesa (não
         infla receita); o saldo já somou o dinheiro de volta acima */
      const originalReembolso = t.tipo === "receita" && t.reembolsoDeId
        ? agg.transPorId.get(t.reembolsoDeId) : null;
      const ehReembolso = !!(originalReembolso && originalReembolso.tipo === "despesa");
      for (const incluir of [false, true]) {
        if (!incluir && t.status === "pendente") continue;
        const chave = mes + "|" + (incluir ? 1 : 0);
        let tot = agg.totaisMes.get(chave);
        if (!tot) agg.totaisMes.set(chave, tot = { receita: 0, despesa: 0 });
        if (ehReembolso) tot.despesa -= t.valor;
        else if (t.tipo === "receita") tot.receita += t.valor;
        else tot.despesa += t.valor;
      }
      if (t.status !== "pendente") {
        /* gasto/receita por categoria direta (divisão reparte);
           reembolso abate na categoria/divisão da despesa original */
        const chaveMes = mes + "|" + (ehReembolso ? "despesa" : t.tipo);
        let mapa = agg.gastoCatMes.get(chaveMes);
        if (!mapa) agg.gastoCatMes.set(chaveMes, mapa = new Map());
        if (ehReembolso) {
          for (const d of finDivisaoReembolso(originalReembolso, t.valor))
            soma(mapa, d.categoriaId, -d.valor);
        } else if (Array.isArray(t.categoriasDivisao) && t.categoriasDivisao.length)
          for (const d of t.categoriasDivisao) soma(mapa, d.categoriaId, d.valor);
        else if (t.categoriaId) soma(mapa, t.categoriaId, t.valor);
        if (t.tipo === "despesa" || ehReembolso) {
          const base = ehReembolso ? originalReembolso : t;
          const sinalFV = ehReembolso ? -t.valor : t.valor;
          let fv = agg.fixoVariavel.get(mes);
          if (!fv) agg.fixoVariavel.set(mes, fv = { fixo: 0, variavel: 0 });
          if (base.recorrente || base.serieId) fv.fixo += sinalFV;
          else fv.variavel += sinalFV;
        }
      }
    }
    const catsQtd = new Set();
    if (t.categoriaId) catsQtd.add(t.categoriaId);
    for (const d of t.categoriasDivisao || []) catsQtd.add(d.categoriaId);
    for (const i of t.itens || []) if (i.categoriaId) catsQtd.add(i.categoriaId);
    for (const id of catsQtd) soma(agg.qtdCat, id, 1);
  }
  finAggCache.set(f, agg);
  return agg;
}
const finMovReduzido = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;
/* contador de número (item 12): WAAPI/rAF ~400ms, tabular-nums,
   cancela o anterior, respeita privado/reduced-motion e só anima
   o que mudou de verdade (saldo agora igual não reanima). */
let finPrivadoAtivo = false; /* modo privado vale nas finanças inteiras */
function finFormatarNum(v, formato) {
  if (formato === "inteiro") return String(Math.round(v));
  if (formato === "pct") return Math.round(v) + "%";
  if (formato === "brl-sinal") return (v < 0 ? "−" : "+") + "R$ " + brl(Math.abs(v));
  if (formato === "brl-neg") return (v < 0 ? "−" : "") + "R$ " + brl(Math.abs(v));
  return "R$ " + brl(v);
}
function finNumHTML(chave, valor, formato = "brl", classe = "") {
  if (finPrivadoAtivo && formato.startsWith("brl"))
    return `<span class="fin-num ${classe}">R$ •••</span>`;
  return `<span class="fin-num ${classe}" data-fin-num="${chave}" ` +
    `data-valor="${valor}" data-formato="${formato}">${finFormatarNum(valor, formato)}</span>`;
}
function finSnapshotNumeros(raiz = app) {
  const mapa = new Map();
  if (!raiz || !raiz.querySelectorAll) return mapa;
  raiz.querySelectorAll("[data-fin-num]").forEach(el =>
    mapa.set(el.dataset.finNum,
      Number(el.dataset.atual ?? el.dataset.valor)));
  const saldo = raiz.querySelector("[data-fin-saldo]");
  if (saldo) mapa.set("saldo-agora",
    Number(saldo.dataset.atual ?? saldo.dataset.finSaldo));
  const livre = raiz.querySelector("[data-fin-livre]");
  if (livre) mapa.set("livre",
    Number(livre.dataset.atual ?? livre.dataset.finLivre));
  return mapa;
}
function finContarNumeros(antes, raiz = app) {
  if (!antes || !antes.size || finMovReduzido()) return;
  raiz.querySelectorAll("[data-fin-num]").forEach(el => {
    const chave = el.dataset.finNum, novo = Number(el.dataset.valor);
    if (!antes.has(chave)) return;
    const velho = antes.get(chave);
    if (!isFinite(velho) || !isFinite(novo) ||
        Math.abs(novo - velho) < 0.005) return;
    if (el._finConta) cancelAnimationFrame(el._finConta);
    const formato = el.dataset.formato || "brl";
    el.textContent = finFormatarNum(velho, formato);
    el.dataset.atual = velho;
    let t0 = null; const dur = 400;
    const passo = agora => {
      if (t0 === null) t0 = agora;
      const t = Math.max(0, Math.min(1, (agora - t0) / dur));
      const e = 1 - Math.pow(1 - t, 3);
      const v = velho + (novo - velho) * e;
      el.textContent = finFormatarNum(v, formato);
      el.dataset.atual = v;
      if (t >= 1) delete el.dataset.atual;
      el._finConta = t < 1 ? requestAnimationFrame(passo) : 0;
    };
    el._finConta = requestAnimationFrame(passo);
  });
}
/* saldo grande do Resumo conta sem trocar o desenho (moeda/inteiro/
   centavos): só os textos mudam durante a contagem. */
function finContarSaldoGrande(antes) {
  const el = app.querySelector(".fin-saldo-grande[data-fin-livre]");
  if (!el || !antes || !antes.has("livre") || finMovReduzido()) return;
  const novo = Number(el.dataset.finLivre), velho = antes.get("livre");
  if (!isFinite(novo) || Math.abs(novo - velho) < 0.005) return;
  const inteiro = el.querySelector(".fin-saldo-inteiro");
  const centavos = el.querySelector(".fin-saldo-centavos");
  const moeda = el.querySelector(".fin-saldo-moeda");
  if (!inteiro || !centavos) return;
  { const [i0, c0] = brl(Math.abs(velho)).split(",");
    inteiro.textContent = i0; centavos.textContent = "," + c0;
    if (moeda) moeda.textContent = (velho < 0 ? "−" : "") + "R$";
    el.classList.toggle("negativo", velho < 0);
    el.dataset.atual = velho; }
  if (el._finConta) cancelAnimationFrame(el._finConta);
  let t0 = null; const dur = 400;
  const passo = agora => {
    if (t0 === null) t0 = agora;
    const t = Math.max(0, Math.min(1, (agora - t0) / dur));
    const e = 1 - Math.pow(1 - t, 3);
    const v = velho + (novo - velho) * e;
    el.dataset.atual = v;
    if (t >= 1) delete el.dataset.atual;
    const [i, c] = brl(Math.abs(v)).split(",");
    inteiro.textContent = i; centavos.textContent = "," + c;
    inteiro.classList.toggle("longo", i.length > 6 && i.length <= 9);
    inteiro.classList.toggle("muito-longo", i.length > 9);
    if (moeda) moeda.textContent = (v < 0 ? "−" : "") + "R$";
    el.classList.toggle("negativo", v < 0);
    el._finConta = t < 1 ? requestAnimationFrame(passo) : 0;
  };
  el._finConta = requestAnimationFrame(passo);
}
/* troca de conteúdo (aba/subpop-up): altura instantânea, vizinhos
   em FLIP e conteúdo em fade/deslize — animate(height) fora (v141) */
function finAnimarAltura(el, mutar) {
  if (!el || finMovReduzido()) { mutar(); return; }
  flipVizinhos(el, mutar, 260);
}
/* seletor categoria/conta (item 9): posiciona a opção marcada no
   centro ANTES do slide assentar; o scrollIntoView de 60ms do
   núcleo vira no-op porque já está centrada. */
function finPrePosicionarSeletor() {
  const caixa = seletorOverlay.querySelector(".seletor-opcoes");
  const marcada = caixa && caixa.querySelector(".seletor-opcao.on");
  if (!caixa || !marcada) return;
  caixa.scrollTop = Math.max(0,
    marcada.offsetTop - caixa.clientHeight / 2 + marcada.offsetHeight / 2);
}

const finTransMes = (f, mes) => finAgg(f).porMes.get(mes) || [];
function finTotais(lista, incluirPendentes = false) {
  let receita = 0, despesa = 0;
  for (const t of lista) {
    if (t.tipo === "transferencia") continue;
    if (!incluirPendentes && t.status === "pendente") continue;
    if (t.tipo === "receita" && t.reembolsoDeId) despesa -= t.valor;
    else if (t.tipo === "receita") receita += t.valor;
    else despesa += t.valor;
  }
  return { receita, despesa, balanco: receita - despesa };
}
const finPendentes = f => finAgg(f).pendentes;
function finTotaisMes(f, mes, incluirPendentes = false) {
  const tot = finAgg(f).totaisMes.get(mes + "|" + (incluirPendentes ? 1 : 0));
  const receita = tot ? tot.receita : 0, despesa = tot ? tot.despesa : 0;
  return { receita, despesa, balanco: receita - despesa };
}
/* previsto no fim do mês em foco: saldo atual + pendentes até lá
   (acumularFuturo desligado: só as pendentes do próprio mês).
   Orçamentos marcados deduzem o restante do teto, se configurado. */
function finSaldoPrevistoMes(f, mes) {
  const cfg = f.configResumo;
  const agg = finAgg(f);
  const chave = [mes, cfg.acumularFuturo, cfg.orcamentosNoPrevisto,
    cfg.deduzOrcamentosMarcados, cfg.considerarSaldoInicial].join("|");
  if (agg.previstoMes.has(chave)) return agg.previstoMes.get(chave);
  const fimMes = mes + "-31";
  const idsResumo = agg.idsResumo;
  /* pendente pelo vencimento + efetivada com efetivação futura (ela
     ainda não está no saldo; sem isto sumia dos dois números) */
  const candidatas = f.transacoes
    .filter(t => t.status === "pendente" ||
      finDataEfetivacao(t) > agg.hoje)
    .map(t => [t, t.status === "pendente" ? t.data : finDataEfetivacao(t)]);
  let previsto = finSaldoTotal(f) + candidatas
    .filter(([, ref]) => cfg.acumularFuturo ? ref <= fimMes : ref.slice(0, 7) === mes)
    .reduce((s, [t]) => {
      if (t.tipo === "transferencia") {
        if (idsResumo.has(t.contaId) && !idsResumo.has(t.contaDestinoId)) return s - t.valor;
        if (idsResumo.has(t.contaDestinoId) && !idsResumo.has(t.contaId)) return s + t.valor;
        return s;
      }
      if (t.contaId && !idsResumo.has(t.contaId)) return s;
      return s + (t.tipo === "receita" ? t.valor : -t.valor);
    }, 0);
  if (cfg.orcamentosNoPrevisto && cfg.deduzOrcamentosMarcados) {
    /* restante já desconta gasto efetivado E pendente da categoria;
       orçamento duplicado/sobreposto (pai + sub) não deduz de novo */
    const cobertas = new Set();
    for (const o of f.orcamentos.filter(o => o.deduzirPrevisto && !o.arquivado && o.tipo !== "evento")) {
      const ids = finIdsCategoriaComSubs(f, o.categoriaId);
      if ([...ids].some(id => cobertas.has(id))) continue;
      ids.forEach(id => cobertas.add(id));
      const pend = finTransMes(f, mes)
        .filter(t => t.status === "pendente" && !t.ignorarOrcamento)
        .reduce((x, t) => x + finValorAssinadoNasCategorias(f, t, ids), 0);
      previsto -= Math.max(0, finOrcamentoLimiteMes(o, mes) -
        finOrcamentoGasto(f, o, mes) - pend);
    }
  }
  agg.previstoMes.set(chave, previsto);
  return previsto;
}

/* Logos das contas: ícones originais dos aplicativos, baixados das
   listagens oficiais da App Store (arte 1024px, servida em 256px).
   Itaú e Íon primeiro, a pedido dele. */
const FIN_LOGOS = [
  ["itau", "Itaú", "assets/logos/itau.webp"],
  ["ion", "Íon", "assets/logos/ion.webp"],
  ["nubank", "Nubank", "assets/logos/nubank.webp"],
  ["inter", "Inter", "assets/logos/inter.webp"],
  ["interempresas", "Inter Empresas", "assets/logos/interempresas.webp"],
  ["c6", "C6 Bank", "assets/logos/c6.webp"],
  ["btg", "BTG Pactual", "assets/logos/btg.webp"],
  ["xp", "XP", "assets/logos/xp.webp"],
  ["rico", "Rico", "assets/logos/rico.webp"],
  ["clear", "Clear", "assets/logos/clear.webp"],
  ["bb", "Banco do Brasil", "assets/logos/bb.webp"],
  ["caixa", "Caixa", "assets/logos/caixa.webp"],
  ["bradesco", "Bradesco", "assets/logos/bradesco.webp"],
  ["santander", "Santander", "assets/logos/santander.webp"],
  ["picpay", "PicPay", "assets/logos/picpay.webp"],
  ["mercadopago", "Mercado Pago", "assets/logos/mercadopago.webp"],
  ["pagbank", "PagBank", "assets/logos/pagbank.webp"],
  ["neon", "Neon", "assets/logos/neon.webp"],
  ["next", "Next", "assets/logos/next.webp"],
  ["sofisa", "Sofisa", "assets/logos/sofisa.webp"],
  ["modal", "Modal", "assets/logos/modal.webp"],
  ["genial", "Genial", "assets/logos/genial.webp"],
  ["toro", "Toro", "assets/logos/toro.webp"],
  ["avenue", "Avenue", "assets/logos/avenue.webp"],
  ["nomad", "Nomad", "assets/logos/nomad.webp"],
  ["wise", "Wise", "assets/logos/wise.webp"],
  ["carteira", "Carteira", ""]
];
/* Logos embutidos no app.js: o atualizador do APK só baixa
   index/app/style/config/manifest, então arquivo separado
   (assets/logos.js) nunca chegava ao aparelho e o ícone quebrava. */
window.FIN_LOGOS_DATA={"avenue":"data:image/webp;base64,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","bb":"data:image/webp;base64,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","bradesco":"data:image/webp;base64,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","btg":"data:image/webp;base64,UklGRjQXAABXRUJQVlA4ICgXAACQWwCdASoAAQABPikUiEKhoSER+Y0cGAKEsbdwulB4La/qv5AeINavsP5lf1j9tPmQrj9I/Gnr47j+rPNY8r/Xv9r91XzO/uv9I9gH57/zf5//QB+mv6+/3jsJeYD+S/2z/vf4T3hP8t+1XuN/uf+e/UT4AP6v/oP/j62PsL+gd/PP936Yf7i/CL+2H7We0F/8PYA///qAf//rX+oH9r7Rf6V+PH9V7CzvH6++bl5JYlPxj6ufZP7L+235r/IH+b8HfVD6hH4r/D/69+S/9y/af3GdnNqP+f9AL2b+n/2f+z/t//bfSL/nPQzxAP1b/1H5tesp4LVAD+e/3T/g/3T9uf7t9KX8J/tf7z+WXtu/L/7d/q/7z/mP2p+wn+Sf0z/Rf2j/Df+j/If///3fcL7J/2N9l39aP+uROI0DjwbjqQABx4Nx1IAA48G2+u5QTH3C7OWH1xg6apDkQ80mc1vATcdEycahzij9+RFAwdLfoeMDQbCuBRJwbFYVmbtiIbssbs0gA456Xs2ZxVtRA3TCsto5REZenJgj7BaZVt8Pp94drIvwZoCGhKuderZXtTDjzW5j1U6eAQzjIzSUNLQRyKqrQQAqywFEMSVLc/nNpGZJo9AmoaWe90YhP3XMxQPd+WR2w+Lo+KvXSWtUOqe8C/G/gokHrVSNpk0gT0NO7RLGyzKhRpzcEL1M9YAQim/turuN+S+DyeTVTu/Bjg+6HbJY1kXP2LCj/M9rqPFkEbLXkdJm/dAaP9MYsg1HmmdExo11FIXooVxM7vCu/ww5bSK8S4dkvSWEbUN/b+NMSGgaI1Ym3og+2sLranxdzucPzR39n+XuZRqFISxeregUxSNwPFBiCtmxqJFF3BuNdEx8XcxdfAMLP/2KqJe/2peMVtoCl4A92FveMm3HfKsf4zSCqPVd/xx0WYSSu+aCc/RqhtVemyerMECfdw/9C7siNSAAOPBu3+OOpAAHHg3HUgADgwAA/v/ML+u1YasleQziYomSGTnwAAAAK3DbeXx434P/4IifeHqjWi1+haWtLynkt/0355JSB/QtR/KeW/UxuUwtFXeCOeJe3JVoSNg4rrD+GMUBkfxH6CxkmHU+ccffx+kLhCbXiNR8JF2jcmZ8fHQ8g4S80Ot3W4/m3dGZ0D39F3tGdlYhmZvlhbNCy4S1bQijEpO8RfJLp8yc2Jfb5+4dXi7O4EMGVfdVNFj8o3GvQIT3oo+5fJ1nLysBs/5AtSH5f1sIYQZ+FXraNZf41P2bsbS5NlB9lyzZ0s9zT5ms3IbWe9M9ZupPSk6nXhzO//TRBGoaWItveT9SHCOo4a8F7Ki1/6PgFSP4PaOk0xR0vpYTP3n9j7bm7nGTG/wt4es+4CbmnUqOvof6AIDdoMh4331G9btzoLvcAO87nmxNKQNsNltKGWCJle58yQ6a0ZKaN9Ks4dYRBtRHDWbADamwSoaizqo3ypUytGcEBupbrz4vqNIa306YOUrnJoKYdatQySuI4OEmi65V/al2rmFBBCjMxjyiPeGFtIixX7kkLzpAkXxRgIQWlWkFQnRnlt1dwPj/qR1/KlfLvy/2KNTdEL3mhA2kIZSTyoenWTDwmxqSRSJnBfcTF+tAv21HQ32UwqMl74Fc2W6Y7OMAhxpwZz1gxNc3RJbwLQDkYt0+PUA+ZH6EFVcmM9b702Yd98hXqvCpw6EMn+uXLDa43/kLvPidQ0zG1DA4K3j3X0dpyknStvKfAFQXO0KfLjltpM/zqullTVTzMK0tvqfTYBF/xFc24AhzUUtkBu6t+dXXBquSflkxyU4L0WxrflY5WbYk2or3oZ3yi0/gGP18AcGbB8nkeQhkMFWIm2GmpjzjXHYkzAAALSpIdcyQmyLyFyy3sTPQPyVzs8ZihZ7i92x3OCwZMlAmVsZ8S8hxsZ2RPy2qpBALNKu3b6UXM3shPND/og5QyIWNNkzK8jaZLaw/iZ4zo+YqYG2rFV5zp7YXbxPkvcfvq7+fUkFmv1iT4mH1kwSOcJUfPaHti5CyXsG+1mysRYIG+rDGmTdAypHCz+EUuba909QAv6QR/4CQeiuRYAusF/oQUmZucja2k/75NkrjxhAkxF31oPIMBz/yUWhe7jPLq70giPv+HzOeIK4SlV8ldfkyeU8FPt16ydObeGejNaBXNeNLfJB+GGQNrUNEwrdeH5oS0x3TSq2rftdCEeoZf9F69THOIToH+4Qfej3jVz89e+atVPKkfruc4gnBZ/n3BuQBiDzDwZREaj+LfMkTx6cH8yxryQMsa/Y3rouDYkjB/ImTjRgvyLJu6ehPUGF8xd7fCRByMsYI4yIaboYKrllbe0m28ErwxjCHkTI6cUX4A64q6bMCHCqJf3MEk7LBbEKZ7XnwypV6oDkQtlI6rV27vQt9eAOv2bV47lA06gGgC7RjPWZh60xz56EAIbmlevvrU59JxyQeanDxBYsd6LEdMTHfWp/L5kFJFtKuUcN6oDu6dM5LBQfLkfAftLbfujuyWFuYh/yJVs4UIhOUq8pfw7gTAI/Z/5MDx04v15dTVor6yf6SHGxMYEwQ1K+lSk3tCRq8Az7W9FkffKm2vroK8beIp8KDdhM4myWcDzf7S63/mmpMDLPkLNp/+0Y7sB/cihq/mibDNOJ4lrtmlq110nfW8O89BVHJ7ZoijquAWzH+7qQON3rbfM+AB7RkDi3G2n5RwMyXZclPguyfcD30wE1vLzc7K2Q4Kh1BSyvIa97h2QfDJpaEOaOuhx4KzcCA4gGZKWSJqRp0L3vnp4SLxfSp8jZgZDGyPneyDCcJIR3sCH/9MaSMVGs97LqLs1DIj/rDYDE2LPD5/i/pgVOG93ZgFI5YBSn5ZO3j0Um4ECZkKzLzIj/yVB827bZ6ySccQO8mqlUOOuW+GLA6R3Tv3pw7gduwgu0CNAiy0H2ks5ulXaz9CWc7EoGYT23BYyys7U0PoDLGFfmEWPoC4JvnjJWALFW9UBf7ZamaNGea/6dSn/tRGLOpW8oTi+YkIolzXQtPR0RMRk98+XbFDDc2y2SZoKSjmXvSSU79fADJrDARYFko8EOwoSXOj4v5ZR3BfaSRIm0xzcnNk3Eq5WHq/d/eIED7ZI/ci1jSMw8nT72rKhCsV1ZVzFJFXcTlC7Tqkf98ju0gFmBKOEGRpkx8sL3EgxyI1Km2uTpYzE+OzUO980eFzkIFwVO0lPUf7u76Ft0gr4yMA3inwtfx+S3xpV/L/lohU8uRilfiD7dbTsWPuvjspR16/cfIV7ap//njuJ3VS7nWdhKLi2yLIFuDJfINTSQFU/k/xcKo8HDlhiviBf3CywypVjYlZH1jf35o2GSOcnuvh5Ttuz0kxLH2XAJsWcPgErn+zU60rIhYYUsDkgzjqG9QZv2gE8q2V2Jg0nnTI2HfwiCpE3hHXNwgJVHeIMe5LQmAsjmJVvFU6Xd5auPekFf8JzMMjf9G7jU5u002Ue7k0anCSCDxrPnJ5zr0pzaL90kpzjyScQKZ4ERNs0rcF8UMUfdXwHulRPGMPAo5GNjhshtYMeqa3xEQl2l2jY2dGMeKuXBIPKyHLIeSw4hERn/IPfl2cJTkp9gqB8Qorjocikgl82wZqHSg+/9umEcSZG7iWRFC0HX3EIOglLTM0vuDoP+VPGuv97zDH0oL5OY/M6d0bswFk6GEAqz67mJ5CHLdBknvSlqUWRDdKSvZS/DO0lbw8Zi3Zz/QJbmdSHB4mgH36Z3Tecf+SKqSBhtjXbGFc4siuPuIPbdUE5DPy+ex0YnWpmE+o9nJpBa81OxQpwejl9dKuv8ebY/2zUtNhMoe9I4FKESEnC8PXD+wbklP6TZEhog7+0XHuofcwhR5QiSYLJCQRjofYDgwXRSojVT+PhrhnJvE2hYoTKBq/pFLQO5sRB9TtBTUvVkts+/+qMBtKdraIAuehr30tB25IQkXISykqTS200YNsVe6FH9B3HdwLC/tzIPiLe15Nh/c/26OZwdMSWZ4k47apjAIJ59pzxxUWEJ/jQIZORUn3r03dWCjm4iM7ydRBely3ko+bb5J799V+ijjB/ZEnfyrhhW2XA9TppKkyHo1yk+SFP2OOG307dh+10Gp5vZsAtSp7Z9Ctt12A2v7IYxNsioXPM9r18xlZPbOa0tmNYi6xR0jfHH+5Xz9vDe9q7IZtgK4SztBo19Huru4MS5LS9Mcj8YOs8oUySdpmg38uXnEoXmJa2oe1/x+dysrikaCyPL/HOBytnHexz9NSZ9+RkWmcbD9PM0XIMNc/4ez7B9Gfg2aG3FZkHj3egZRtQEj/+c/2oNDCcmoYlKG/hxbmGRa4+SM8b3LJQg0yGE8q+8kCv2DbXq4wawETVnERmU2Ao/Kk2+7ah8AnRPkOh2pzbxroeLziDzjm7SmvjuFH6hsvTwqLIL0cWAB5e//xIl7uIAkPIRoea6l8OM+hgr/yDS/x5n6Rbyf787V+/Z7YmbwAGdgFHxOjzSRdy7VqWHxFcbUc96CtTV8itTV9QJgopO0nA/mK8P9XnXvfzdsCtZtUN//wxxilace69Kq6GnsYRGhzWU7zrZf0cM1kyweq9j0tELGzPXQVu1aInixYClMAWiyUQCEAARhOcVNdOnmTJ+gt2ikzw/wyVcwmM8fzuV2VrNrTKCXRDQ+yygpStbXzn7YTB+NhPZg8tHaYTYf6SylyEqpM3gMjqG+fauyWP7y0vsl29c2dP//xL6kKrerx8yf96iS5ffFPtmN409/Tx7aT7upSayHA3iiUejHrr8ZAQx8G539pviBV7GsH7z6laDchbQFUuXru4gHuFv7ICNT5nh9J07OWpDdKzdayc0g62QFc/Qz5MfFAgK6/bvi3GZ7mDXwPsO9eQRPyjaA6KhwzGH8CSZZdgHO/jEt0o0eVgXy94kcYxC3U/cAq+0M2yEU6DTP2zqhCp4GFUinXiVMyn8eFPwVV2jbGsyaoPSX0CLkfwRU66bj62uGqmllpFnpbFCGV9RujU8e/N+mBKkdtI9wu18J8TcUvVEOCtvWWwD/KJwf83i2QFmS6v7WWTSU4gXX87xC95xOdZmoH2qeeu7492NIGxTmaKX++fLZxZ5e4kcckwDtvls2cO6EDDv7/o/Md71nT7pnkmXYt094pL6tePl2bzC19E+bloTP4fJZTkk8US3v71mDOO8/PVyFVyR39Kmf12Uk4jD+ICREIRWNJ7LT8/ik0tWL+Iayue5IVsGOnnlqyQ2lYNbbncdNyZJIC/g5dxXu/BKMKqdEivLoUwqBpWC7eWAF+36ML9Pswki62sItJBGal41WjmbCYvlZ84aS2II858lvwuBKkdjdouu97Y0B7jedK8Ag9VJTox3dzev9ZAKzh6A85wVF+8lBaJf4dGBgj9DTGvtgzwWylfDng3QDKMOqbXmpLcoBXt9gODeLmya1wYKU2FHLAidm+bwi/iMeMwvnswSrUM3iOsOIaTfZolyOx3K1S7tnuEecbOhXRHCGxdmdE6mN29qILUlR7+fNSw/FkjmRbgpJZ6vZvy8AgICRSX1nAKSvLJNbN1UasIlNQB69z9DorWFPDDgRJxC3KPvJu//J2jQkRjdUw6aOlYxz98oN/lz+V6GNP9r2yGnAmDYh1YUGji0RPuGGD4UuAzjp3qD5V4dXn6Z/+R3fSuHGOqoDlNQ3HYcGUywdWl4jplvXIdQO9dyJVlDiUlLN3nOXJhdCYRfHHZxE1+Zbd7CKEznck4iRK9Ts9vT6/pQys6OD5thLdteNZEu7MmwERt9mP5UXiPMjdScjbJ/9L81jeAGhPtKnsYiPmFRz48JtBWohMzsFe2jxyxtn0pbT8+Uec0cuLFISQ2No43PQFIodlOWqlhl2SPYer/UYF1i1RsDAD7bdPDcJOcTQQIVCNs5NeTiF7k6LsOee+80r9/sgcC9YN263K5EJUUk87MpGvW1loxTtBWAtE8/FsIA54+wMd9V09wVHUNl99B8N2wrR1BdFmADhXzoYTPNVASSRglSZysLU4u7UPcx4HSYkJtj/Fp3md14cKAXbIEml0vUKYTUAFjErJTyr5asMSKzBL1Me/5xhvsY1Cg/VBW9IjwvFQueBKzuTVXF4vvZUQv794/b4+1VtdMeQM/04BeVnmhsAwTbf2t5tQxwyrtYuGJ6OZnUN+NQXbuIkJES1FU8hO9aX20+7c253qkdZmO7lMEr7BBGcsuZ2d4O/ZYDiBW73cxmXPM0mrZjZaQI2daAtoR05i/goJqIoOmK/wnjCeqncZ3HpxonEIOKSysIvm3xxinISy2gObzYo/GCeyFuceqMbzJfleA6j0QGF9uj/9qHlkxDvbSQA+fwpyhukvNMex7Du73ayN3S0ayEuiKUOX0Za+N25WFvet+mArVlOIXHCLg3vIB34gwPQnVNwgUzoUhAFgYc73YpsGIPgVcfvTMT5QMHsRuAAPD/v/0f1idO2KnWaIuFGsab3pnvuRAWVd3Khx+CI8RQU56XeCwyM8mb9HRfwByydPDedAZAsjNm2U6OcF+AbTKeQL+qpocPjefXXdekr3IAv7AK+QxVK1LIvXbV22a1PScGA+HQwis0JL3pHtBpulgZFtCV5d8OCF8tT5hvql3bawy2QX8iJE473KWYCiYyZKiSDpbVl8VlpEw75h2aKxYkOqxwR6EOmbfx1HW+SBljJ9vtEcbiRFW7jEvJU/I5BL3t3BjHkQWBb9/fOT3VIThSGKZzeOFFy7fRc1tAxdjjqiYrTLGxRo1mbWrNHx/QBzI3fcxLMiObEukhJubDcr6FOLSYYLTUW8yNaX3UuyvrPHGYABEwZy39MAwtyUNz7BwtJdT41F4kwolHoCa5SaLYKKOtUIBA0eQa6B5HXvW5/MuSCShAYIdRQ6vzSozmJgeaUN4lHba/1GUbInb4il/CNMcjpHmzGs613D9bL1nVtJ9Wh+gdCyGBRrjeceBDGITqCNaYUm36FtLxD/+c6KaF8X7hlpvAYmAE1FsAHhCVifeGGHu9AEfV6iG++hZzvPKzT089RXgyOQkSetnwEAP5eNaGR8aPW9Y1D5VDckh1MHxeiYzBIOZSeEnsalJyU/QR/u5KP8fpDVM219LKv/FLnv+X1V0MxPxZRq4thuWkqgz96uyxOGpF/KgyAiO+QmKdkO5bBODGfCq+8ZlyatPBUBeQYiLv6Hm3ZklAld4TGTVvlF3Zmx5aBXosWx6W3i3Rb1gK5m4WRhaD3tXGUYq0vAgeXM+E65SDkdFVZYBVKP1rpZIBPYPq3rv6OG8oVZTSZRoitvOth/2hnQRd95gstGHGW3IENK89KHtUEaGcD2lWtCkIGWBz3RwOJUePIfQ3oQ8GaAKPa8w+vDkExarpQ1uDLedcoe4HMHw4cfRtOyzFm6iGci+WV5EdzhHBDwqhlvKnAkSYTZyeb5EvuTLpRivb8dY0/uf4MV48YgtRm3fM4iZ/JWCRhfOplVXfCX6dsurRu7L+N8PbRvf2mMMgzjvHQ27uhS9KpJQoJX48bbTpZBlKCJfKH9fq6DC7gQ36coWas9czDDpOTx++Ogj5yVaOteRCAAmZ8v05W5D7BbroUBXdsTcLQqSGQFj3TN+7vJGR12yKxsVs4V/Ci+tZsPZksKEl6BZbEJfXzSpkW7fFVssacZNDnGjm9ZE4IPaXTCSQ1RNlgBxXJqjEts7Pwx2xsNRxhwx/SuDNId152+QcOJ6hKo6bD0rGgUyCciCX0awQJzLxudAqel3DXV9v4bw2yD9a4WN/YIgDmpuCZJHFH7/25Y829pk73Wo8yUW74tRKiB5kEaemLf5z9GIgztV65cRZraY63NXFA5qW+0E1+FFBVDTkBfToEuKZKycbTehpydiuX8AgSh4xDjZAigAD7+5gMT4G7AKQAAAA=","c6":"data:image/webp;base64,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","caixa":"data:image/webp;base64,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","clear":"data:image/webp;base64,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","genial":"data:image/webp;base64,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","inter":"data:image/webp;base64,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","interempresas":"data:image/webp;base64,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","ion":"data:image/webp;base64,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","itau":"data:image/webp;base64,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","mercadopago":"data:image/webp;base64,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","modal":"data:image/webp;base64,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","neon":"data:image/webp;base64,UklGRnQOAABXRUJQVlA4IGgOAADQSACdASoAAQABPikUiUMhoSESCgRQGAKEsbdv8gLP9JAbn/z/hYRIfjd4r4hPAfjN/Uv+j/ouqN4Q7hf0L/i/6XtjMA83Xw38g/of9c/Z/+0f//7Yc4B+jP9x/MD+7///vAeYD9ev8f/lfaG/pvsQ/Y7+oe4B/GP596KvsT+gH/Mv7H6R3/h/xf7//RN+xP/E/1P7//Qn/Mv7X/2fz/+QD0AOqn6u/4PwD/q39O5Zf2A0Cf439XPyPCDwAvxX+cbraADqXv4D0N7kPiKaAf5x86z/t/0vnr+jPRW9ND2ZegmKdkAHAJQ+LNRy0WxPcvXLYKb1VyAexzJfFd0TF+PCvSs++++6uQ98DUi8PFHPpYmKlJ99999999s7pWb2bRb22G3OuJoTqQKj8q7gSrQ5cLO02zws7N+yc22dvZtFvYbc7enFTjTtRVGDRygbUEi07YPJH4Zzb+0i6dFI2cNVZii3MEIHPyTlx2b0qKEpVsbe8n4I9N0Kvly6f17cEknQ5mxYwVCsI0m3YhN4Va9ktmxsT9KYqErGlXb1dyAVCCQvcu3tcFBi/AzU92aJfZ/CKjolqQE8eDucUbSYQP8CH+OsCr226EX8IsfniQSDFPI/l+8aFgVMyAGICVFRqcTyvHIiUb7sSmxvOTWC4D6zINJIRtHM9dheLI0xhySEegVzZ+v77hJrJ7pRtCZJuYSO4BIB23uDEj1dz/BVAF+Ur43sWUq9ir1BnfpeU37UJHZ4SEAJ23Qj03QvLol6BGyFFFFFFFExiEKoo5jSZgAA/uw/EGdEmtKN/S2FPgDtIMPfbUWigFRuQW95B8scNjYTOeOpwnJCsDoi66aEaYGHUOnr5FGmHVKUSpzjVLi2T1Q/mXgK8WNGoD0ZhHkiaOuHUKCf15ek2jvlhOFpYWM37jy7bt9mu95DTGNSFFT+x7CUxWkjp5hpJsCAZylODmEz3IfFO56FIiVe6h5g6xv4sW/whkr94C5C4ycM3WCCAFO/iOgjz2GAH9BOVbqoPnqhGyqKPxjK0LCZZI5SgykhWFbv02SC5U2aUflzDFPaIje40qXcNGpmtspulT7plAjcHWF8lvPUiUYpJT2tLKDoxpJabWb3dn7kIU2KiP8+0brJQ9ipuT4RS0F0tsUz0BFk91oksdj3inq3uhoQeJL8XEOyt0tpf25reWup9kgRFe1aMIf/WbovIYMAmXX6s9aAqv/8W4KNFCumUmlPf82oRmGoqP8bRs4wIm9K5F20ZxLvxWO7DfK9AX0A0OxkgXTBVpV5fiWm1lilTapAW/PHNKCGcba7ek/TclrYguScb9zCXplOrFT9OcXVYrk+KCAyJlIUyEH6S19omYFI8u5TZ36pE5Lm6fnXxJ2hIn/uoBhwnCHG/ygwgwo3finXYs9i2W2iDijvgWnFSZu1QIpLyCQD6XG+vwBD6ABQ7PCxnjvdd7a7JRMLIKQPqeCvMGa6ONdVMePAUuto9EuJ0fPmALaJtxhWi7q3xhBHDxKln4vZkKINQekbxLgv3arOe9hOM8ZK6Jy1e7w5B+2gpcbAOrzPB5AAmigQ/z+u84r/roTqFrxgCuEpXcIhdyoLGf/XsiDvLTf+MAN2pfSEGmOhzeSg2EeV5f+emn9bnjfx6V09rc3y+Gl/Gdu8fRXsy10HtiTAGearOUG9/YzxaIKvoChpNTs6zbB7IFcA+rfqtehdAQEymBfVjQzBKfnAJMSw+KRj5JKc6jGb9VEGjLNHxK2hgkEG5+2PORSy0rVW1f6rInFVXJXt3wqbd3xbt9txmuhw2KbAE/8YLn5VKS/L1deRh+O9VCdeS/J7dydoJZwZtTD6xJ4PMfsJuMSQBFtzQzKgzFxUFb+F3Babjn27yJU4MN4NW2dRt1pr7X/u54xMrcJ4XYjsldQ6AhuM2zU+SjL2FGRIx1qGtNDCb/Zpb0vRhM08SFXPJ9wmbPCPVv/lQaEHD4GEaWFP+u+jVuZYnvypUEyZe9pbHqn6g7b9iUtSY8wMUms2urxigqjguJ2Pj8vpDE0XIj+adyg09/WKTrnCu0JcWB9N6wcQRRMs28s7VFAWvx4qNaF/W0oTcQzGOcp/VddBIr4HBi3Qrd72z7Urv8n530/Ri0qO2bkrJrmjalQuVRe0ZWBBx6gRhoSjtrWcWlhVAxF/glAJRsd/FSmuKv5jWCQrKrUAxprdw32IyemkFUACkzxFJtyUnASCG84P0HkclGCMqv4Sl/c/t8sdabMHl9f12fcj/1I/Id+0aaft2r9EQpSaDDsrxuzZ2d9YDUggnAQErhCb0h+di/3iW/k5/f7O5/GBf5mYO0f/g+d7EZx/9sUVEIOciqbIogNyJGRjr5NVJ5v22hxqYFJ9G2CcSrn3Oi7JlIb8ntAkUkqCEklYOTmDqxv3uxLSHP6VySYB9ks1oCKO9O89XdoH+tt4//EmR3jg4SqZbgxSCn4titPIcP1O5tPQ0zVi39VV5CGfGYEqobS1OElHCqnolNosZ4RqK25dC97llSgeayFvrc7WFUPtuiUZZeusDaX1VFZcRAPL5g3Sdt35rrneg+oYFA+NL6WTdjEqpu10DwUsCztyhX8PbJQkG3ThI3nOrJeXswjfwEplMe6ojOOIBUt3ktTeaknTd0Z346Fl70z3kPYtEbdeMa9xJ7y1uRFqnojmfD7KFzLsVTNX5utbWk6/p77HqVX0SJmt5d4DLMNqrWYf+CXhkzN625vg6BWttjkL5YqBF1S0iQGdswwx9K7q0NvrDZvAhbmDakojw67lOiLs8a1IzMxpKbmZ2qhGnxPLp6B1lWOkD4WipckY4MbClIZ+P3dxQre+kM2CDhCXrUra/3MvrqI0ID5TOzf3xONeXHhJv8tC1d5alr5Pt56gpskyo0DSSnIJ1c//7QFNn6CIP3d+sCo/mcFpDUufpuH4622mA4bkQMqies1wvYtg0dGGROVLWDXjw119cLMWraeATe9wkGOUq0J14YNfGL7bwChVt0PAYLzstOesV4yF+PwqXkDBeNgJDj+23Uz7iHnKw0AgDsoWT6Q1oRCNCI9nWfMeK8os1jZwL2NNe8tWoZD0xYycthyls0CQbrXvKo967in7S780ANnTiHpv1oWhmkcQOTcavUAtQzJnMDgYVOSXiFaIi+oPMm0tl+wYPcFa2H91Jybz8w2ZYrvFUoiCgmMzt8AYV/TagpUIO/4kMqqnHZrK5WuOYeOhxODAAAqP+kXgQbcA0esEVBPRKy71eQBYxsLzUCixt+Eo4feTcqhkHd+87FelGOaSjDbsakTUpZnpjQ4aUkMzGMb8dtLQdh7DDuOMRgoIBgfmjsqv22hpqGkoXQeVc6V4hytJmnOtfIicP6qLQ+6F1lPJoi4fDcgW2vrYivkv0BCkjKoLUxNr9WplINfSujkfp6FoNgWsxpbuiDYg3NwmZj4RNQ1KISJrmkrymgiO98NnrXF04vqRU5YroDdlpwk+HOIiFqJnpHkxEw1FaemPeJXHRAJOEPUq6MbcwfYHPsGPe3/IWtPaTaz63z6qIvuV/Fg+CchLZnwicfySmvnMl5ckaI0Q3Ar5HZpbHdTJv3l0bBnrTYMssjWDs9/ILvNiPGIg93MzzF0K3zi282GNzlmJwTH/ZGVJimFtNJdvHDfGVrbsnbo9fY7xkG4tAj/XGUpe0NcHBp78GmmExqWyOnjKNQv1D5feMCVKAIYUTpsTftuFtbs5smXGKfkfW6tx4POg9ArDEXSHoDsdIJmsnhP0YGTCj4UuVVPjfqfES86DH7mO5uIm3/UEsUfWoZxz/TfmfCTzFD0opKbfk2wMobtuPdpYnhQn+y9TS33H3GRx0Mx3AAgpEnpmne7OVwOSgXKxhusNNiCcXqRJovaIxi8U65XFA2U8k/yF/3U44Abcafzs/goI4O8gvV8EC3/rVGZgWxUNIndWEzebMAxe7K99othZQPSCENtZfFZBVE/rIkVSUgCO0OjswF+KJaZ2tDDM5SHUC62cQgiJNmR7imRc7cOfKR9HLmkLYA+98Or21nn6d9XGu5XAA+JlZaWngTlAoHCZk/pnGvOrI9nciH0//S95pfSm8ulG7GC4A2IV3RbPPJd/mieJ3Jmw6zZbSvQ9a8z/fpjN27tR2X5eSL12ghVIRFwo2KxoV5cxRWQP4GpsRIdrqxQ5SwHvmWXXoeL2+Pc03epITJgwCKvkU8cPiHsD4f+kuGWG2ntHaeofGtjfmwDMxEEUHCbxWWIbEE2dgDuRnd7ox+dfOxA6+rONedVPtn2CmUliJH5ETWBfChFtcqPCoFymuZhBcC3jqH1vuyfCtXVG61zbtL9kc1D5xj0yZX0VGbcHThxoCzy9XBpojXamu8re8hKVpbgKV+itmFOaXVxt/OovUpEOsJ+W2f8vy6++mA6FIoJZOSj81hQ4fyiwkzINmmJLsQBYEnj5ainUYLRz1i9zDi995tPPd7PJU2WLsH9FUSS6GJ/1aGVDXlOUUQuE7R+vp0C1DKIb6m9/e2N/Zg0b6fiRx2wvKTflYT+7CIaWQAlPAQHt3jnwQ4JQegQOUNO0VkdbR1kZqefso8jofmfyF+gqJm3dyJGq/QlmTWqWRLeepWqER8xpeyNeVG7+adDICkyPNhfTexbruPJ4qdxeMS2MdLQv3x28XyH8TO/Bpys9oOf9G+QfA0uZeTT+H81SZBaHqVMRz2r9AIH9bfJxaHUWzGiW03c5dQsy1EJ1KudZ3EOQc685vyH/3CIKsD88FExO4hzb/DfDCkU7+01HnUT9qrgAd2VJh5ZBfsaoVtX9RC2OrxakieWPYIJkFgaimuZ7sX34R1nA+LliEC/Badn3yuuQ2iU8okGFIDcOMY3WYMrRWXExkN5wfoPCwkxGuKhTEByswBG4Pe9TDCqY5ewkhtPAAAAA","next":"data:image/webp;base64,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","nomad":"data:image/webp;base64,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","nubank":"data:image/webp;base64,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","pagbank":"data:image/webp;base64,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","picpay":"data:image/webp;base64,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","rico":"data:image/webp;base64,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","santander":"data:image/webp;base64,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","sofisa":"data:image/webp;base64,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","toro":"data:image/webp;base64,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","wise":"data:image/webp;base64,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","xp":"data:image/webp;base64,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"};
/* Nome que a sugestão preenche ao digitar a conta e termos de busca.
   Ex.: digitar "ita" mostra o ícone com "Banco Itaú" embaixo do campo. */
const FIN_CONTA_SUGESTOES = {
  itau: ["Banco Itaú", "banco itau"],
  ion: ["Íon Itaú", "ion itau investimentos"],
  nubank: ["Nubank", "nubank nu"],
  inter: ["Inter", "banco inter"],
  interempresas: ["Inter Empresas", "inter empresas banco pj cnpj mei"],
  c6: ["C6 Bank", "c6 bank banco"],
  btg: ["BTG Pactual", "btg pactual banco investimentos"],
  xp: ["XP Investimentos", "xp investimentos corretora"],
  rico: ["Rico", "rico investimentos corretora"],
  clear: ["Clear", "clear corretora investimentos"],
  bb: ["Banco do Brasil", "bb banco brasil"],
  caixa: ["Caixa", "caixa economica federal banco"],
  bradesco: ["Bradesco", "banco bradesco"],
  santander: ["Santander", "banco santander"],
  picpay: ["PicPay", "picpay banco"],
  mercadopago: ["Mercado Pago", "mercado pago banco"],
  pagbank: ["PagBank", "pagbank pagseguro banco"],
  neon: ["Neon", "banco neon"],
  next: ["Next", "banco next"],
  sofisa: ["Sofisa Direto", "sofisa direto banco"],
  modal: ["Modal", "modal banco corretora"],
  genial: ["Genial Investimentos", "genial investimentos corretora"],
  toro: ["Santander Corretora", "toro santander corretora investimentos"],
  avenue: ["Avenue", "avenue investimentos corretora"],
  nomad: ["Nomad", "nomad banco investimentos"],
  wise: ["Wise", "wise banco"],
  carteira: ["Carteira", "carteira dinheiro"]
};
const finNorm = t => String(t || "").toLowerCase()
  .normalize("NFD").replace(/[̀-ͯ]/g, "");
function finSugestoesConta(texto) {
  const busca = finNorm(texto).trim().replace(/\s+/g, " ");
  if (!busca) return [];
  return FIN_LOGOS.map((logo, ordem) => {
    const [id, nome] = logo;
    const [preenche, termos] = FIN_CONTA_SUGESTOES[id] || [nome, nome];
    const alvo = finNorm(nome + " " + preenche + " " + termos);
    const palavras = alvo.split(" ");
    let nota = -1;
    if (palavras.some(p => p === busca)) nota = 0;
    else if (palavras.some(p => p.startsWith(busca))) nota = 1;
    else if (alvo.includes(busca)) nota = 2;
    return { id, nome, preenche, nota, ordem };
  }).filter(s => s.nota >= 0)
    .sort((a, b) => a.nota - b.nota || a.ordem - b.ordem)
    .slice(0, 5);
}
function finLogoDaConta(conta) {
  const porId = FIN_LOGOS.find(l => l[0] === (conta && conta.logo));
  if (porId) return porId;
  const nome = finNorm(conta && conta.nome);
  if (!nome) return null;
  if (nome.includes("inter") && nome.includes("empresas")) return FIN_LOGOS.find(l => l[0] === "interempresas") || null;
  if (nome.includes("ion")) return FIN_LOGOS[1];
  if (nome.includes("itau")) return FIN_LOGOS[0];
  return FIN_LOGOS.find(l => nome.includes(finNorm(l[1]).split(" ")[0])) || null;
}
function finLogoHTML(conta) {
  const logo = finLogoDaConta(conta);
  if (!logo) {
    const letra = esc((String(conta.nome || "?").trim()[0] || "?").toUpperCase());
    return `<span class="fin-logo fin-logo-letra" aria-hidden="true">${letra}</span>`;
  }
  const [id, nome, arquivo] = logo;
  const fonte = (window.FIN_LOGOS_DATA && window.FIN_LOGOS_DATA[id]) || arquivo;
  if (!fonte) return `<span class="fin-logo fin-logo-letra" role="img" aria-label="${esc(nome)}">R$</span>`;
  return `<span class="fin-logo" role="img" aria-label="${esc(nome)}"><img src="${fonte}" alt="" loading="lazy" decoding="async"></span>`;
}

function finMovimentoConta(f, contaId, incluirPendentes) {
  const agg = finAgg(f);
  return (incluirPendentes ? agg.movContaTotal : agg.movContaEfet)
    .get(contaId) || 0;
}
const finSaldoConta = (f, conta) => conta.saldoInicial + finMovimentoConta(f, conta.id, false);
const finSaldoPrevistoConta = (f, conta) => conta.saldoInicial + finMovimentoConta(f, conta.id, true);
/* Patrimonial não se digita: é o saldo da conta mais o valor atual dos
   investimentos ligados a ela (ações, FIIs, renda fixa). A área de
   Investimentos preenche f.investimentos depois; sem ela, é o saldo. */
const finPatrimonialConta = (f, conta) => finSaldoConta(f, conta) +
  (Array.isArray(f.investimentos) ? f.investimentos : [])
    .filter(i => i.contaId === conta.id)
    .reduce((soma, i) => soma + (Number(i.valorAtual) || 0), 0);
/* Conta arquivada sai do uso (seletores, Resumo, saldo) sem apagar
   nada: transações, objetivo e relatórios continuam apontando pra ela
   pelo nome, e desarquivar devolve tudo como estava. */
const finContasAtivas = f => f.contas.filter(c => !c.arquivada);
const finContaNoResumo = c => c.incluirResumo && !c.arquivada;
function finSaldoTotal(f, incluirPendentes = false) {
  const agg = finAgg(f);
  const mov = incluirPendentes ? agg.movContaTotal : agg.movContaEfet;
  const contas = f.contas.filter(finContaNosTotais)
    .reduce((s, c) => s + c.saldoInicial + (mov.get(c.id) || 0), 0);
  return contas + (incluirPendentes ? agg.semContaTotal : agg.semContaEfet);
}
const finContaNome = (f, id) => (finAgg(f).contaPorId.get(id) || {}).nome || "";
/* saldo no início do mês em foco: saldos iniciais + efetivadas anteriores */
function finSaldoInicialMes(f, mes) {
  const agg = finAgg(f);
  const chave = mes + "|" + (f.configResumo.considerarSaldoInicial ? 1 : 0);
  if (agg.saldoInicialMes.has(chave)) return agg.saldoInicialMes.get(chave);
  const contas = f.configResumo.considerarSaldoInicial
    ? f.contas.filter(finContaNosTotais).reduce((s, c) => s + c.saldoInicial, 0) : 0;
  const idsResumo = agg.idsResumo;
  const antes = f.transacoes
    .filter(t => finDataEfetivacao(t).slice(0, 7) < mes && finJaEfetivou(t))
    .reduce((s, t) => {
      if (t.tipo === "transferencia") {
        if (idsResumo.has(t.contaId) && !idsResumo.has(t.contaDestinoId)) return s - t.valor;
        if (idsResumo.has(t.contaDestinoId) && !idsResumo.has(t.contaId)) return s + t.valor;
        return s;
      }
      if (t.contaId && !idsResumo.has(t.contaId)) return s;
      return s + (t.tipo === "receita" ? t.valor : -t.valor);
    }, 0);
  const total = contas + antes;
  agg.saldoInicialMes.set(chave, total);
  return total;
}
/* saldo de cada dia do mês: acumulado das efetivadas a partir do inicial */
function finSaldoDiario(f, mes) {
  const agg = finAgg(f);
  const chave = mes + "|" + agg.hoje + "|" +
    (f.configResumo.apenasVariaveis ? 1 : 0) + "|" +
    (f.configResumo.considerarSaldoInicial ? 1 : 0);
  if (agg.diarioMes.has(chave)) return agg.diarioMes.get(chave);
  const [a, m] = mes.split("-").map(Number);
  const diasNoMes = new Date(a, m, 0).getDate();
  const idsResumo = agg.idsResumo;
  const porDia = new Map();
  for (const t of f.transacoes) {
    const dia = finJaEfetivou(t) ? finDataEfetivacao(t) : t.data;
    if (!dia.startsWith(mes)) continue;
    if (t.status === "pendente" && dia <= agg.hoje) continue;
    if (f.configResumo.apenasVariaveis && t.recorrente) continue;
    let delta = 0;
    if (t.tipo === "transferencia") {
      if (idsResumo.has(t.contaId) && !idsResumo.has(t.contaDestinoId)) delta = -t.valor;
      else if (idsResumo.has(t.contaDestinoId) && !idsResumo.has(t.contaId)) delta = t.valor;
    } else if (!t.contaId || idsResumo.has(t.contaId)) {
      delta = t.tipo === "receita" ? t.valor : -t.valor;
    }
    if (delta) porDia.set(dia, (porDia.get(dia) || 0) + delta);
  }
  let saldo = finSaldoInicialMes(f, mes);
  const diario = Array.from({ length: diasNoMes }, (_, i) => {
    const dia = mes + "-" + String(i + 1).padStart(2, "0");
    saldo += porDia.get(dia) || 0;
    return { dia: i + 1, saldo };
  });
  agg.diarioMes.set(chave, diario);
  return diario;
}
/* opções de categoria em hierarquia: principal primeiro, subs logo
   embaixo dela — nunca lista plana misturada (correção dele 30/12) */
function finOpcoesCategoria(f, tipo, opcoes = {}) {
  const arquivada = c => c.arquivada ||
    (c.paiId && (f.categorias.find(p => p.id === c.paiId) || {}).arquivada);
  const visivel = c => c.tipo === tipo &&
    (!arquivada(c) || opcoes.incluirId === c.id);
  const meta = c => ({ principal: !c.paiId, paiId: c.paiId || "", nome: c.nome, tipo: c.tipo,
    paiNome: c.paiId ? (f.categorias.find(p => p.id === c.paiId) || {}).nome || "" : "",
    simboloHTML: finSimboloHTML(c) });
  const rotulo = c => finCategoriaNome(f, c.id) + (arquivada(c) ? " · arquivada" : "");
  const principais = f.categorias.filter(c => visivel(c) && !c.paiId)
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const saida = opcoes.vazio ? [["", opcoes.vazio]] : [];
  for (const pai of principais) {
    saida.push([pai.id, rotulo(pai), meta(pai)]);
    for (const sub of f.categorias.filter(c => visivel(c) && c.paiId === pai.id)
        .sort((a, b) => a.nome.localeCompare(b.nome)))
      saida.push([sub.id, rotulo(sub), meta(sub)]);
  }
  /* sub órfã (pai apagado/arquivado fora da lista) não some: entra
     como principal dela mesma, sem fingir pai */
  for (const c of f.categorias.filter(c => visivel(c) && c.paiId &&
      !principais.some(p => p.id === c.paiId)))
    saida.push([c.id, rotulo(c), { ...meta(c), principal: true, paiId: "" }]);
  return saida;
}
const FIN_SELETOR_CATEGORIA = { hierarquiaCategoria: true };
function finCategoriaNome(f, id) {
  const agg = finAgg(f);
  const c = agg.catPorId.get(id);
  if (!c) return "";
  const pai = c.paiId ? agg.catPorId.get(c.paiId) : null;
  return pai ? pai.nome + " › " + c.nome : c.nome;
}
/* gasto do mês numa categoria, somando as subcategorias (Mobills) */
function finGastoCategoria(f, categoriaId, mes) {
  const mapa = finAgg(f).gastoCatMes.get(mes + "|despesa");
  if (!mapa) return 0;
  let total = mapa.get(categoriaId) || 0;
  for (const c of f.categorias)
    if (c.paiId === categoriaId) total += mapa.get(c.id) || 0;
  return total;
}
/* patrimônio = saldo livre + objetivos + investimentos.
   Guardar num objetivo debita a conta, então somar o guardado de
   volta não conta duas vezes: só devolve o que saiu do saldo. */
function finPatrimonio(f) {
  const saldo = finSaldoTotal(f);
  const objetivosTotal = objetivos().reduce((s, o) => s + o.guardado, 0);
  const investimentos = (f.investimentos || [])
    .reduce((s, i) => s + (Number(i.valorAtual) || 0), 0);
  return { saldo, objetivos: objetivosTotal, investimentos,
    total: saldo + objetivosTotal + investimentos };
}

/* ===== Cofre v133: motor P1/P2 (correções do existente) ===== */
const finCent = v => Math.round((Number(v) || 0) * 100);
const finDeCent = c => c / 100;
/* conta fora dos totais é separada de fora do Resumo: aparece marcada,
   mas não entra no saldo — e o detalhamento explica a diferença */
const finContaNosTotais = c => c.incluirResumo && !c.arquivada && !c.ignorarTotais;
function finPendentesVencidas(f, hoje = diaChave()) {
  return f.transacoes.filter(t => t.status === "pendente" &&
    !t.objetivoId && t.dataVencimento < hoje)
    .sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento));
}
/* livre = saldo agora − comprometido a pagar até o fim do mês
   (despesa pendente + efetivada futura + transferência saindo dos
   totais). Fórmula declarada na tela; receita futura NÃO entra. */
function finLivreMes(f, mes) {
  const agg = finAgg(f), fimMes = mes + "-31";
  let comprometido = 0;
  for (const t of f.transacoes) {
    const ref = t.status === "pendente" ? t.dataVencimento : finDataEfetivacao(t);
    if (ref > fimMes) continue;
    if (t.status !== "pendente" && finDataEfetivacao(t) <= agg.hoje) continue;
    if (t.tipo === "despesa" && (!t.contaId || agg.idsResumo.has(t.contaId)))
      comprometido += t.valor;
    else if (t.tipo === "transferencia" && agg.idsResumo.has(t.contaId) &&
        !agg.idsResumo.has(t.contaDestinoId)) comprometido += t.valor;
  }
  const saldo = finSaldoTotal(f);
  return { saldo, comprometido, livre: saldo - comprometido };
}
/* composição tocável dos números do Resumo (renovação Cofre):
   todo número mostra de onde veio, em linhas curtas, sem frase.
   A soma das linhas fecha com o motor (finSaldoPrevistoMes/finLivreMes). */
function finLivreDetalhe(f, mes) {
  const agg = finAgg(f), fimMes = mes + "-31";
  const itens = [];
  for (const t of f.transacoes) {
    const ref = t.status === "pendente" ? t.dataVencimento : finDataEfetivacao(t);
    if (ref > fimMes) continue;
    if (t.status !== "pendente" && finDataEfetivacao(t) <= agg.hoje) continue;
    if (t.tipo === "despesa" && (!t.contaId || agg.idsResumo.has(t.contaId)))
      itens.push({ rotulo: t.descricao || "Despesa", valor: t.valor, data: ref });
    else if (t.tipo === "transferencia" && agg.idsResumo.has(t.contaId) &&
        !agg.idsResumo.has(t.contaDestinoId))
      itens.push({ rotulo: t.descricao || "Transferência", valor: t.valor, data: ref });
  }
  itens.sort((a, b) => a.data.localeCompare(b.data));
  const saldo = finSaldoTotal(f);
  const comprometido = itens.reduce((s, i) => s + i.valor, 0);
  return { saldo, comprometido, livre: saldo - comprometido, itens };
}
function finPrevistoDetalhe(f, mes) {
  const cfg = f.configResumo, agg = finAgg(f), fimMes = mes + "-31";
  let receber = 0, pagar = 0, transferencias = 0;
  const candidatas = f.transacoes
    .filter(t => t.status === "pendente" || finDataEfetivacao(t) > agg.hoje)
    .map(t => [t, t.status === "pendente" ? t.data : finDataEfetivacao(t)]);
  for (const [t, ref] of candidatas) {
    if (!(cfg.acumularFuturo ? ref <= fimMes : ref.slice(0, 7) === mes)) continue;
    if (t.tipo === "transferencia") {
      if (agg.idsResumo.has(t.contaId) && !agg.idsResumo.has(t.contaDestinoId))
        transferencias -= t.valor;
      else if (agg.idsResumo.has(t.contaDestinoId) && !agg.idsResumo.has(t.contaId))
        transferencias += t.valor;
      continue;
    }
    if (t.contaId && !agg.idsResumo.has(t.contaId)) continue;
    if (t.tipo === "receita") receber += t.valor; else pagar += t.valor;
  }
  let orcamentos = 0;
  if (cfg.orcamentosNoPrevisto && cfg.deduzOrcamentosMarcados) {
    const cobertas = new Set();
    for (const o of f.orcamentos.filter(o => o.deduzirPrevisto && !o.arquivado && o.tipo !== "evento")) {
      const ids = finIdsCategoriaComSubs(f, o.categoriaId);
      if ([...ids].some(id => cobertas.has(id))) continue;
      ids.forEach(id => cobertas.add(id));
      const pend = finTransMes(f, mes)
        .filter(t => t.status === "pendente" && !t.ignorarOrcamento)
        .reduce((x, t) => x + finValorAssinadoNasCategorias(f, t, ids), 0);
      orcamentos += Math.max(0, finOrcamentoLimiteMes(o, mes) -
        finOrcamentoGasto(f, o, mes) - pend);
    }
  }
  const saldo = finSaldoTotal(f);
  return { saldo, receber, pagar, transferencias, orcamentos,
    previsto: saldo + receber - pagar + transferencias - orcamentos };
}
const finLinhaValor = (rotulo, valor, sinal = "") =>
  [rotulo, (sinal === "-" ? "− " : sinal === "+" ? "+ " : "") +
    (valor < 0 ? "− " : "") + "R$ " + brl(Math.abs(valor))];
function finAbrirComposicao(titulo, linhas, extrasHTML = "", ligarExtras = null) {
  /* da tela, composição é folha; de dentro de pop-up, subpop-up */
  if (!folhaAberta) {
    abrirFolha(`<h2 class="folha-titulo">${esc(titulo)}</h2>` +
      subLinhasHTML(linhas) + extrasHTML + subProntoHTML(), caixa => {
      caixa.onclick = e => {
        if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharFolha(); }
      };
      if (ligarExtras) ligarExtras(caixa);
    }, null, { titulo });
    return;
  }
  abrirSubPopup(titulo, caixa => {
    caixa.innerHTML = subLinhasHTML(linhas) + extrasHTML + subProntoHTML();
    caixa.onclick = e => {
      if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
    };
    if (ligarExtras) ligarExtras(caixa);
  });
}
/* extrato por conta: saldo corrido ao fim de cada dia do mês.
   Passado só efetivado; pendente entra como previsto do dia, rotulado. */
function finExtratoConta(f, contaId, mes) {
  const conta = f.contas.find(c => c.id === contaId);
  if (!conta) return { abertura: 0, dias: [] };
  const lado = t => t.tipo === "transferencia"
    ? (t.contaId === contaId ? -t.valor : t.contaDestinoId === contaId ? t.valor : 0)
    : t.contaId === contaId ? (t.tipo === "receita" ? t.valor : -t.valor) : 0;
  let abertura = conta.saldoInicial;
  const porDia = new Map();
  for (const t of f.transacoes) {
    const v = lado(t); if (!v) continue;
    if (finJaEfetivou(t)) {
      const dia = finDataEfetivacao(t);
      if (dia.slice(0, 7) < mes) abertura += v;
      else if (dia.startsWith(mes)) {
        const d = porDia.get(dia) || { efetivado: 0, pendente: 0 };
        d.efetivado += v; porDia.set(dia, d);
      }
    } else if (t.data.startsWith(mes)) {
      const d = porDia.get(t.data) || { efetivado: 0, pendente: 0 };
      d.pendente += v; porDia.set(t.data, d);
    }
  }
  let saldo = abertura, previsto = abertura;
  const dias = [...porDia.keys()].sort().map(dia => {
    const d = porDia.get(dia);
    saldo += d.efetivado; previsto += d.efetivado + d.pendente;
    return { dia, deltaEfetivado: d.efetivado, deltaPendente: d.pendente,
      saldo, previsto };
  });
  return { abertura, dias, saldo, previsto };
}
/* motor de filtro único: Transações, drill-down e relatórios leem daqui */
function finBuscaTexto(f, t) {
  return finNorm([t.descricao, t.descricaoPix, t.observacoes,
    finCategoriaNome(f, t.categoriaId), finContaNome(f, t.contaId),
    finContaNome(f, t.contaDestinoId),
    (t.tags || []).map(x => "#" + x).join(" "),
    (t.itens || []).map(i => i.nome + " " +
      finCategoriaNome(f, i.categoriaId)).join(" "),
    (t.categoriasDivisao || []).map(d => finCategoriaNome(f, d.categoriaId)).join(" "),
    brl(t.valor), String(t.valor).replace(".", ",")].join(" "));
}
function finFiltrarTransacoes(f, filtro = {}) {
  const termo = finNorm(filtro.termo || "").trim();
  const base = filtro.global ? f.transacoes
    : filtro.mes ? finTransMes(f, filtro.mes) : f.transacoes;
  const idsCat = filtro.categoriaId
    ? finIdsCategoriaComSubs(f, filtro.categoriaId) : null;
  return base.filter(t =>
    (!filtro.tipo || filtro.tipo === "todas" ||
      (filtro.tipo === "pendentes" ? t.status === "pendente" : t.tipo === filtro.tipo)) &&
    (!filtro.estado || t.status === filtro.estado) &&
    (!filtro.contaId || t.contaId === filtro.contaId ||
      t.contaDestinoId === filtro.contaId) &&
    (!idsCat || idsCat.has(t.categoriaId) ||
      (t.categoriasDivisao || []).some(d => idsCat.has(d.categoriaId))) &&
    (!(filtro.valorMin > 0) || t.valor >= filtro.valorMin) &&
    (!(filtro.valorMax > 0) || t.valor <= filtro.valorMax) &&
    (!filtro.tag || (t.tags || []).includes(filtro.tag)) &&
    (!termo || finBuscaTexto(f, t).includes(termo)));
}
function finMediaMeses(f, mes, n = 3) {
  const meses = Array.from({ length: n }, (_, i) => finSomarMes(mes, i - n));
  const soma = meses.reduce((acc, m) => {
    const t = finTotaisMes(f, m);
    acc.receita += t.receita; acc.despesa += t.despesa; return acc;
  }, { receita: 0, despesa: 0 });
  return { meses, receita: soma.receita / n, despesa: soma.despesa / n };
}
/* limite versionado: mudar hoje não reescreve mês passado */
function finOrcamentoLimiteMes(o, mes) {
  const hist = (o.historicoLimites || []).filter(h => h.mes <= mes)
    .sort((a, b) => a.mes.localeCompare(b.mes));
  return hist.length ? hist[hist.length - 1].limite : o.limite;
}
function finOrcamentoRitmo(f, o, mes) {
  if (o.tipo === "evento" || mes !== finMesAtual()) return null;
  const limite = finOrcamentoLimiteMes(o, mes);
  const comprometido = finOrcamentoGasto(f, o, mes) + finOrcamentoPendentes(f, o, mes);
  const hoje = new Date(), dia = hoje.getDate();
  const diasMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  if (!limite || dia < 2 || comprometido <= 0) return null;
  const projecao = comprometido / dia * diasMes;
  const diaEstouro = projecao > limite
    ? Math.min(diasMes, Math.ceil(limite / (comprometido / dia))) : 0;
  return { projecao, diaEstouro, limite, comprometido };
}
function finCategoriaImpacto(f, categoriaId) {
  const ids = finIdsCategoriaComSubs(f, categoriaId);
  return {
    transacoes: f.transacoes.filter(t => ids.has(t.categoriaId) ||
      (t.categoriasDivisao || []).some(d => ids.has(d.categoriaId))).length,
    itens: f.transacoes.reduce((n, t) => n +
      (t.itens || []).filter(i => ids.has(i.categoriaId)).length, 0),
    orcamentos: f.orcamentos.filter(o => ids.has(o.categoriaId)).length,
    subcategorias: f.categorias.filter(c => c.paiId === categoriaId).length
  };
}
/* fundir categoria: histórico inteiro migra, nada órfão */
function finFundirCategoria(f, origemId, destinoId) {
  if (!origemId || !destinoId || origemId === destinoId) return 0;
  const origem = f.categorias.find(c => c.id === origemId);
  const destino = f.categorias.find(c => c.id === destinoId);
  if (!origem || !destino || origem.tipo !== destino.tipo) return 0;
  let migradas = 0;
  for (const t of f.transacoes) {
    if (t.categoriaId === origemId) { t.categoriaId = destinoId; migradas++; }
    if (t.encargoCategoriaId === origemId) t.encargoCategoriaId = destinoId;
    for (const d of t.categoriasDivisao || [])
      if (d.categoriaId === origemId) d.categoriaId = destinoId;
    t.categoriasDivisao = finDivisaoFundir(t.categoriasDivisao || []);
    for (const i of t.itens || [])
      if (i.categoriaId === origemId) i.categoriaId = destinoId;
  }
  for (const o of f.orcamentos)
    if (o.categoriaId === origemId) o.categoriaId = destinoId;
  for (const c of f.categorias)
    if (c.paiId === origemId) c.paiId = destino.paiId ? destino.paiId : destinoId;
  f.categorias = f.categorias.filter(c => c.id !== origemId);
  return migradas;
}
/* linhas duplicadas da mesma categoria viram uma, ao centavo */
function finDivisaoFundir(divisao) {
  const mapa = new Map();
  for (const d of divisao || []) {
    if (!d.categoriaId || !(d.valor > 0)) continue;
    mapa.set(d.categoriaId, (mapa.get(d.categoriaId) || 0) + finCent(d.valor));
  }
  return [...mapa].map(([categoriaId, cent]) =>
    ({ categoriaId, valor: finDeCent(cent) })).filter(d => d.valor > 0);
}
function finComprovantesTamanho(f) {
  return f.transacoes.reduce((n, t) => n +
    (t.comprovante && t.comprovante.dados ? t.comprovante.dados.length : 0), 0);
}
/* série fixa não acaba: mantém janela à frente de hoje no período
   dela (30 dias, 12 semanas, 12 meses ou 5 anos).
   Só estende série viva (com pendente) e completa (nenhuma ocorrência
   apagada no fim) — apagar futuras/esta última é decisão dele e não
   ressuscita. Roda antes da efetivação automática pra série esquecida
   com pendentes vencidas se renovar antes de efetivar. */
const FIN_FIXA_JANELA = { dias: 30, semanas: 12, meses: 12, anos: 5 };
function finDataSomarPeriodo(data, periodo, n, ancora) {
  if (periodo === "meses") return finDataSomarMeses(data, n, ancora);
  if (periodo === "anos") return finDataSomarMeses(data, n * 12, ancora);
  const [a, m, d] = data.split("-").map(Number);
  const dt = new Date(a, m - 1, d);
  dt.setDate(dt.getDate() + (periodo === "semanas" ? n * 7 : n));
  return diaChave(dt);
}
function finEstenderSeriesFixas(f) {
  const series = new Map();
  for (const t of f.transacoes)
    if (t.serieId && t.serieTipo === "fixa") {
      if (!series.has(t.serieId)) series.set(t.serieId, []);
      series.get(t.serieId).push(t);
    }
  let geradas = 0;
  for (const ocorrencias of series.values()) {
    ocorrencias.sort((a, b) => a.parcelaAtual - b.parcelaAtual);
    const ultima = ocorrencias[ocorrencias.length - 1];
    if (!ultima || ultima.parcelaAtual < ultima.parcelaTotal) continue;
    if (!ocorrencias.some(t => t.status === "pendente")) continue;
    const ancora = ocorrencias.find(t => t.serieDiaAncora)?.serieDiaAncora ||
      Number(ocorrencias[0].data.slice(8, 10));
    const periodo = ultima.seriePeriodo || "meses";
    const horizonte = finDataSomarPeriodo(diaChave(), periodo,
      FIN_FIXA_JANELA[periodo] || 12, Number(diaChave().slice(8, 10)));
    let atual = ultima, indice = ultima.parcelaAtual;
    while (atual.data < horizonte && geradas < 240) {
      indice++;
      const venc = finDataSomarPeriodo(ultima.data, periodo,
        indice - ultima.parcelaAtual, ancora);
      const nova = { ...ultima, id: uid(), data: venc, dataVencimento: venc,
        dataLancamento: venc, dataEfetivacao: "", horaEfetivacao: "",
        status: "pendente", itens: [], comprovante: null, cupom: null,
        reembolsoDeId: "", parcelaAtual: indice, serieDiaAncora: ancora };
      f.transacoes.push(nova); ocorrencias.push(nova);
      atual = nova; geradas++;
    }
    if (indice > ultima.parcelaTotal)
      for (const t of ocorrencias) t.parcelaTotal = indice;
  }
  return geradas;
}
/* efetivação automática: pendente automática vencida efetiva sozinha
   na data do vencimento. Manual espera ele marcar pago/recebido. */
function finEfetivarAutomaticas() {
  let f; try { f = financas(); } catch (e) { return; }
  const hoje = diaChave(); let mudou = finEstenderSeriesFixas(f), efetivadas = 0;
  for (const t of f.transacoes) {
    if (t.status === "pendente" && t.efetivacaoAutomatica !== false &&
        t.dataVencimento <= hoje && !t.objetivoId) {
      t.status = "efetivada";
      t.dataEfetivacao = t.dataVencimento;
      mudou++; efetivadas++;
    }
  }
  if (mudou) {
    salvarFinancas(f);
    if (efetivadas)
      toast(efetivadas === 1 ? "Transação efetivada." : efetivadas + " transações efetivadas.",
        "Vencimento chegou e a efetivação era automática.");
    if ((location.hash || "").startsWith("#/financas")) redesenharRota();
  }
}
setTimeout(finEfetivarAutomaticas, 2500);
setInterval(finEfetivarAutomaticas, 60 * 1000);
/* v117: valor sempre verde (receita) ou vermelho (despesa), mesmo
   pendente — pendente quem marca é só o relógio amarelo. */
const finValorHTML = (v, tipo, chave = "") => finPrivadoAtivo
  ? `<span class="fin-valor">R$ •••</span>`
  : `<span class="fin-valor ${tipo || (v < 0 ? "despesa" : "")}"${chave
    ? ` data-fin-num="${chave}" data-valor="${v}" data-formato="brl-sinal"` : ""}>${v < 0 ? "−" : tipo === "receita" ? "+" : ""}R$ ${brl(Math.abs(v))}</span>`;

function finTopo(titulo, sub = "") {
  return `<div class="kick">Finanças</div>
    <h1 class="big titulo${titulo.length > 11 ? " titulo-longo" : ""}">${titulo}</h1>
    ${sub ? `<p class="fin-sub">${sub}</p>` : ""}`;
}
function finMesNavHTML() {
  const mes = finMesFoco();
  return `<div class="fin-mes-nav">
    <button data-fin-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
    <span class="fin-mes-nome">${finMesNome(mes)}</span>
    <button data-fin-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
  </div>`;
}
/* v131 item 11: troca de mês com direção da seta, nome do mês
   acompanhando, números contando do velho pro novo e gráfico
   interpolando — sem cascata diagonal junto (uma camada manda). */
function finSnapshotBarras() {
  const mapa = new Map();
  app.querySelectorAll("[data-fin-barra]").forEach(el =>
    mapa.set("b:" + el.dataset.finBarra, Number(el.dataset.p)));
  app.querySelectorAll("[data-fin-coluna]").forEach(el =>
    mapa.set("c:" + el.dataset.finColuna, Number(el.dataset.h)));
  return mapa;
}
function finAnimarBarras(antes) {
  if (!antes || !antes.size || finMovReduzido()) return;
  const curva = "cubic-bezier(.22,1,.36,1)";
  app.querySelectorAll("[data-fin-barra]").forEach(el => {
    const velho = antes.get("b:" + el.dataset.finBarra);
    const novo = Number(el.dataset.p);
    if (velho === undefined || Math.abs(novo - velho) < 0.001) return;
    el.getAnimations().forEach(a => a.cancel());
    el.animate([{ transform: `scaleX(${velho})` },
      { transform: `scaleX(${novo})` }], { duration: 420, easing: curva });
  });
  app.querySelectorAll("[data-fin-coluna]").forEach(el => {
    const velho = antes.get("c:" + el.dataset.finColuna);
    const novo = Number(el.dataset.h);
    if (velho === undefined || !novo || Math.abs(novo - velho) < 0.1) return;
    el.getAnimations().forEach(a => a.cancel());
    el.animate([{ transform: `scaleY(${Math.max(0.02, velho / novo)})` },
      { transform: "scaleY(1)" }], { duration: 420, easing: curva });
  });
}
/* v131 item 17: salvar redesenha no FIM do fecho da folha (400ms,
   não aos 200ms atrás dela fechando), sem replay de cascata e com
   os números contando do valor de antes pro novo. */
function finRedesenharAposFechar(aoMudar) {
  const antes = finSnapshotNumeros();
  const barrasAntes = finSnapshotBarras();
  const graficoAntes = finGraficoCapturar();
  app.classList.add("fin-sem-replay");
  /* v136: espera o fecho real (240ms) + 1 frame; render integral
     nunca no handler do salvar nem atrás da folha saindo */
  setTimeout(() => requestAnimationFrame(() => {
    aoMudar();
    finContarNumeros(antes);
    finContarSaldoGrande(antes);
    finAnimarBarras(barrasAntes);
    finGraficoAnimar(graficoAntes);
    setTimeout(() => app.classList.remove("fin-sem-replay"), 480);
  }), TEMPO_FECHO_FOLHA + 40);
}
function ligarFinMesNav(aoMudar) {
  app.querySelectorAll("[data-fin-mes]").forEach(b =>
    b.addEventListener("click", () => {
      vibrar("leve");
      const dir = Number(b.dataset.finMes) || 1;
      const antes = finSnapshotNumeros();
      const barrasAntes = finSnapshotBarras();
      const graficoAntes = finGraficoCapturar();
      finMes = finSomarMes(finMesFoco(), dir);
      app.classList.add("fin-mes-trocando");
      /* v136 Atlas: render integral fora do handler síncrono; o toque
         pinta primeiro, a troca entra no frame seguinte. Toque rápido
         coalesce: só o último mês renderiza. */
      const genMes = (ligarFinMesNav._gen = (ligarFinMesNav._gen || 0) + 1);
      requestAnimationFrame(() => {
        if (genMes !== ligarFinMesNav._gen) return;
        aoMudar();
        if (!finMovReduzido()) {
          const curva = "cubic-bezier(.22,1,.36,1)";
          app.querySelectorAll(":scope > *:not(.acesso-rapido)" +
            ":not(.fin-resumo-mais):not(.kick):not(.titulo)" +
            ":not(.fin-resumo-titulo):not(.fin-resumo-topo)" +
            ":not(.fin-saldo-bloco)" +
            ":not(.fin-mes-nav)").forEach(el => el.animate(
            [{ opacity: 0.35, transform: `translate3d(${dir * 22}px,0,0)` },
             { opacity: 1, transform: "none" }],
            { duration: 340, easing: curva }));
          const rotulo = app.querySelector(".fin-mes-nome");
          if (rotulo) rotulo.animate(
            [{ opacity: 0, transform: `translate3d(${dir * 16}px,0,0)` },
             { opacity: 1, transform: "none" }],
            { duration: 300, easing: curva });
          finGraficoAnimar(graficoAntes);
        }
        finContarNumeros(antes);
        finContarSaldoGrande(antes);
        finAnimarBarras(barrasAntes);
        setTimeout(() => app.classList.remove("fin-mes-trocando"), 460);
      });
      return;
    }));
}
function finCupomSelosHTML(t){
  if(!t.cupom)return "";
  const selos=[];
  if(t.cupom.cpfNaNota)selos.push('<span class="fin-selo cpf">CPF na nota</span>');
  selos.push(t.cupom.estado==="pendente"
    ? '<span class="fin-selo pendente">'+(t.cupom.desistiu?"Nota não lida":"Nota pendente")+'</span>'
    : '<span class="fin-selo lida">Nota lida</span>');
  return '<span class="fin-selos">'+selos.join("")+'</span>';
}
function finCategoriaDaTransacao(f, t) {
  const agg = finAgg(f);
  const c = agg.catPorId.get(t.categoriaId);
  if (!c) return null;
  return c.paiId ? (agg.catPorId.get(c.paiId) || c) : c;
}
function finTransacaoItemHTML(f, t, idx, mascarar = false, opcoes = {}) {
  const contas = t.tipo === "transferencia"
    ? [finContaNome(f, t.contaId), finContaNome(f, t.contaDestinoId)].filter(Boolean).join(" → ")
    : finContaNome(f, t.contaId);
  const relogioPendente = '<span class="fin-pendente-relogio" role="img" aria-label="pendente" title="Pendente">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12h3.2"/></svg></span>';
  const cat = finCategoriaDaTransacao(f, t);
  const divisao = (t.categoriasDivisao || []).length > 1
    ? t.categoriasDivisao.length + " categorias" : "";
  const parcela = t.parcelaTotal > 1
    ? (t.serieTipo === "parcelada" ? "parcela " : "") + t.parcelaAtual + "/" + t.parcelaTotal : "";
  const segmentos = [[finDataBR(t.data), t.hora || ""].filter(Boolean).join(" · "),
    t.descricaoPix ? "Pix · " + t.descricaoPix : "",
    t.objetivoId ? "Objetivo" : t.tipo === "transferencia" ? "Transferência"
      : divisao || finCategoriaNome(f, t.categoriaId) || "Sem categoria",
    parcela, contas,
    t.comprovante ? "comprovante" : "",
    t.reembolsoDeId ? "reembolso" : "",
    t.status === "pendente" ? relogioPendente : "",
    ...(t.tags || []).map(x => "#" + x)].filter(Boolean);
  const detalhe = segmentos.map(x => x === relogioPendente ? x
    : `<span class="meta-seg">${esc(x)}</span>`).join('<span class="meta-sep" aria-hidden="true"> · </span>');
  const rotulo = t.tipo === "transferencia" ? "Transferência"
    : t.tipo === "receita" ? "Receita" : "Despesa";
  const lote = opcoes.lote
    ? `<span class="fin-lote-check ${opcoes.selecionada ? "on" : ""}" aria-hidden="true">${opcoes.selecionada ? "✓" : ""}</span>` : "";
  return `<button class="item fin-item fin-item-grade ${opcoes.lote ? "com-lote" : ""} ${opcoes.selecionada ? "fin-item-sel" : ""}" style="--i:${idx}" data-fin-transacao="${esc(t.id)}"
      ${opcoes.lote ? `aria-pressed="${!!opcoes.selecionada}"` : ""}>
    ${lote}${t.tipo === "transferencia"
      ? `<span class="fin-simbolo-vazio" aria-hidden="true"></span>` : finSimboloHTML(cat)}
    <span class="fin-item-texto"><span class="nome">${esc(t.descricao || rotulo)}</span></span>
    ${mascarar ? `<span class="fin-valor">R$ •••</span>`
      : t.tipo === "transferencia"
      ? `<span class="fin-valor transferencia" data-fin-num="trans-${t.id}" data-valor="${t.valor}" data-formato="brl">R$ ${brl(t.valor)}</span>`
      : finValorHTML(t.tipo === "receita" ? t.valor : -t.valor, t.tipo, "trans-" + t.id)}
    <span class="quando">${detalhe}</span>${finCupomSelosHTML(t)}
  </button>`;
}
function ligarFinTransacoes(f, aoMudar, raiz = app, aoLote = null) {
  raiz.querySelectorAll("[data-fin-transacao]").forEach(el =>
    el.addEventListener("click", () => {
      const t = f.transacoes.find(x => x.id === el.dataset.finTransacao);
      if (finModoLote) {
        if (t && t.objetivoId) { toast("Movimento de objetivo.", "Não entra no lote."); return; }
        const selecionada = !finLoteSel.has(el.dataset.finTransacao);
        selecionada ? finLoteSel.add(el.dataset.finTransacao)
          : finLoteSel.delete(el.dataset.finTransacao);
        vibrar("leve");
        /* v131: seleção no lugar, sem redesenhar a lista */
        el.classList.toggle("fin-item-sel", selecionada);
        el.setAttribute("aria-pressed", String(selecionada));
        const check = el.querySelector(".fin-lote-check");
        if (check) {
          check.classList.toggle("on", selecionada);
          check.textContent = selecionada ? "✓" : "";
        }
        if (aoLote) aoLote(); else aoMudar();
        return;
      }
      if (t && t.objetivoId) {
        toast("Movimento de objetivo.", "Guarde ou resgate em Objetivos para o saldo bater.");
        return;
      }
      abrirFormTransacao(el.dataset.finTransacao, aoMudar);
    }));
}
const finVoltarHome = ""; /* v128: voltar pra Home é pelo menu de cima */

/* ---------- Resumo ---------- */
function finSuavePath(pts, inicio, fim) {
  if (!pts.length) return "";
  inicio = Math.max(0, Math.min(inicio, pts.length - 1));
  fim = Math.max(inicio, Math.min(fim, pts.length - 1));
  let d = `M${pts[inicio][0].toFixed(1)} ${pts[inicio][1].toFixed(1)}`;
  for (let i = inicio; i < fim; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i],
      p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const limiteY = v => Math.max(Math.min(p1[1], p2[1]),
      Math.min(Math.max(p1[1], p2[1]), v));
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = limiteY(p1[1] + (p2[1] - p0[1]) / 6);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = limiteY(p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)}` +
      ` ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}
const finGraficoUltimo = {};
function finGraficoCapturar() {
  const svg = app.querySelector(".fin-linha-svg[data-pts]");
  if (!svg) return null;
  try {
    return { pts: JSON.parse(svg.dataset.pts),
      idxHoje: Number(svg.dataset.idxHoje) || 0,
      h: Number(svg.dataset.h) || 132 };
  } catch { return null; }
}
/* morph entre meses: interpola os pontos velhos nos novos (rAF
   curto, só atributo d/cx/cy — sem layout) */
function finGraficoAnimar(antes) {
  if (!antes || !antes.pts || antes.pts.length < 2 || finMovReduzido()) return;
  const svg = app.querySelector(".fin-linha-svg[data-pts]");
  if (!svg) return;
  let novos;
  try { novos = JSON.parse(svg.dataset.pts); } catch { return; }
  if (!novos || novos.length < 2) return;
  const idxHoje = Number(svg.dataset.idxHoje) || 0;
  const H = Number(svg.dataset.h) || 132;
  const velhos = novos.map((_, i) => {
    const pos = i * (antes.pts.length - 1) / (novos.length - 1);
    const a = Math.floor(pos), b = Math.min(antes.pts.length - 1, a + 1);
    const t = pos - a;
    return [antes.pts[a][0] + (antes.pts[b][0] - antes.pts[a][0]) * t,
            antes.pts[a][1] + (antes.pts[b][1] - antes.pts[a][1]) * t];
  });
  const area = svg.querySelector(".fin-linha-area");
  const passado = svg.querySelector(".fin-linha-passado");
  const futuro = svg.querySelector(".fin-linha-futuro");
  const hoje = svg.querySelector(".fin-linha-hoje");
  const anel = svg.querySelector(".fin-linha-hoje-anel");
  const final = svg.querySelector(".fin-linha-final");
  [area, passado, futuro].forEach(el =>
    el && el.getAnimations().forEach(a => a.cancel()));
  if (passado) passado.style.strokeDashoffset = "0";
  if (svg._finMorph) cancelAnimationFrame(svg._finMorph);
  const t0 = performance.now(), dur = 400;
  const passo = agora => {
    const t = Math.min(1, (agora - t0) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    const pts = novos.map((p, i) => [
      velhos[i][0] + (p[0] - velhos[i][0]) * e,
      velhos[i][1] + (p[1] - velhos[i][1]) * e]);
    if (area) area.setAttribute("d", finSuavePath(pts, 0, pts.length - 1) +
      ` L${pts[pts.length - 1][0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z`);
    if (passado && idxHoje > 0)
      passado.setAttribute("d", finSuavePath(pts, 0, idxHoje));
    if (futuro && idxHoje < pts.length - 1)
      futuro.setAttribute("d", finSuavePath(pts, idxHoje, pts.length - 1));
    if (hoje) { hoje.setAttribute("cx", pts[idxHoje][0]);
      hoje.setAttribute("cy", pts[idxHoje][1]); }
    if (anel) { anel.setAttribute("cx", pts[idxHoje][0]);
      anel.setAttribute("cy", pts[idxHoje][1]); }
    if (final) { final.setAttribute("cx", pts[pts.length - 1][0]);
      final.setAttribute("cy", pts[pts.length - 1][1]); }
    svg._finMorph = t < 1 ? requestAnimationFrame(passo) : 0;
  };
  svg._finMorph = requestAnimationFrame(passo);
}
function finGraficoLinhaHTML(f, mes, grande = false) {
  const cfg = f.configResumo;
  const diario = finSaldoDiario(f, mes).map(d => ({ ...d }));
  const previsto = finSaldoPrevistoMes(f, mes);
  const mesAtual = finMesAtual();
  const ehMesAtual = mes === mesAtual;
  const ehFuturo = mes > mesAtual;
  const hojeDia = ehMesAtual ? new Date().getDate() : 0;
  /* v131 item 13: a janela de 9 dias do Resumo agora sempre termina
     no ponto certo — mês atual: passado recente + futuro até o
     previsto (ponto final É o previsto); mês passado: últimos 9
     dias fechando no saldo do fim do mês; futuro: últimos 9
     fechando no previsto. A escala usa só os pontos da janela
     (previsto fora dela achatava a curva). */
  let pontos;
  if (grande) {
    pontos = diario;
    if (mes >= mesAtual && pontos.length)
      pontos[pontos.length - 1] = { ...pontos[pontos.length - 1], saldo: previsto };
  } else if (ehMesAtual) {
    const idxHojeDiario = Math.max(0, hojeDia - 1);
    pontos = diario.slice(Math.max(0, idxHojeDiario - 5), idxHojeDiario + 1);
    if (idxHojeDiario < diario.length - 1) {
      const diaMeio = Math.round((hojeDia + diario.length) / 2);
      if (diaMeio > hojeDia && diaMeio < diario.length)
        pontos.push({ ...diario[diaMeio - 1] });
      pontos.push({ dia: diario.length, saldo: previsto });
    }
  } else {
    pontos = diario.slice(-9);
    if (ehFuturo && pontos.length)
      pontos[pontos.length - 1] = { ...pontos[pontos.length - 1], saldo: previsto };
  }
  if (!pontos.length) pontos = [{ dia: 1, saldo: previsto }];
  const idxHoje = ehMesAtual
    ? Math.max(0, pontos.findIndex(d => d.dia === hojeDia))
    : ehFuturo ? 0 : pontos.length - 1;
  const valores = pontos.map(d => d.saldo);
  let min = Math.min(...valores), max = Math.max(...valores);
  const amplitude = max - min;
  const amplitudeMinima = Math.max(1,
    Math.max(Math.abs(min), Math.abs(max)) * 0.08);
  if (amplitude < amplitudeMinima) {
    const centro = (min + max) / 2;
    min = centro - amplitudeMinima * 0.62;
    max = centro + amplitudeMinima * 0.38;
  } else {
    max += amplitude * 0.03;
    min -= amplitude * 0.03;
  }
  const W = 386, H = grande ? 210 : 132, pad = grande ? 8 : 4;
  const x = i => pad + i * (W - pad * 2) / Math.max(1, pontos.length - 1);
  const y = v => 3 + (1 - (v - min) / (max - min)) * (H - 9);
  const ptsBrutos = pontos.map((d, i) => [x(i), y(d.saldo)]);
  const sigma = grande ? 1.5 : 1.55;
  const pts = ptsBrutos.map((pt, i) => {
    if (i === 0 || i === ptsBrutos.length - 1) return pt;
    let soma = 0, pesos = 0;
    for (let j = Math.max(0, i - 4); j <= Math.min(ptsBrutos.length - 1, i + 4); j++) {
      const peso = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma));
      soma += ptsBrutos[j][1] * peso;
      pesos += peso;
    }
    let ySuave = soma / pesos;
    if (!grande && ehMesAtual && i > idxHoje && idxHoje < ptsBrutos.length - 1) {
      const t = (i - idxHoje) / (ptsBrutos.length - 1 - idxHoje);
      const curva = t * t * (3 - 2 * t);
      const yPrevisto = ptsBrutos[idxHoje][1] +
        (ptsBrutos[ptsBrutos.length - 1][1] - ptsBrutos[idxHoje][1]) * curva;
      ySuave = ySuave * 0.3 + yPrevisto * 0.7;
    }
    return [pt[0], ySuave];
  });
  const area = finSuavePath(pts, 0, pts.length - 1) +
    ` L${x(pontos.length - 1).toFixed(1)} ${H} L${x(0).toFixed(1)} ${H} Z`;
  const rotulos = grande
    ? pontos.filter((d, i) => i === 0 || i === pontos.length - 1 ||
        d.dia === hojeDia || d.dia % 7 === 0)
    : [0, 2, 4, 6, pontos.length - 1]
        .filter((i, pos, lista) => i >= 0 && i < pontos.length && lista.indexOf(i) === pos)
        .map(i => pontos[i]);
  /* desenho da linha (dashoffset) só na primeira entrada da tela;
     troca de mês usa morph, redesenho do mesmo mês não repete */
  const chaveGrafico = grande ? "g" : "r";
  const desenha = finGraficoUltimo[chaveGrafico] !== mes;
  finGraficoUltimo[chaveGrafico] = mes;
  const ptsAttr = JSON.stringify(pts.map(p =>
    [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]));
  return `<svg class="fin-linha-svg" viewBox="0 0 ${W} ${H}" fill="none"
      data-pts='${ptsAttr}' data-idx-hoje="${idxHoje}" data-h="${H}"
      role="img" aria-label="Gráfico do saldo de ${finMesNome(mes)}">
    <defs><linearGradient id="fin-area-${grande ? "g" : "r"}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".30"/>
      <stop offset=".48" stop-color="#fff" stop-opacity=".10"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient></defs>
    <path class="fin-linha-area" d="${area}" fill="url(#fin-area-${grande ? "g" : "r"})"/>
    ${idxHoje < pts.length - 1 ? `<path class="fin-linha-futuro" d="${finSuavePath(pts, idxHoje, pts.length - 1)}"
      stroke="#8a8a8a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 7"/>` : ""}
    ${idxHoje > 0 ? `<path class="fin-linha-passado${desenha ? " desenha" : ""}" pathLength="1" d="${finSuavePath(pts, 0, idxHoje)}" stroke="#fff"
      stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
    ${ehMesAtual ? `<circle class="fin-linha-hoje-anel" cx="${pts[idxHoje][0].toFixed(1)}"
      cy="${pts[idxHoje][1].toFixed(1)}" r="11" stroke="#fff" stroke-opacity=".3"/>
    <circle class="fin-linha-hoje" cx="${pts[idxHoje][0].toFixed(1)}"
      cy="${pts[idxHoje][1].toFixed(1)}" r="5" fill="#fff"/>` : ""}
    <circle class="fin-linha-final" cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}"
      r="4" fill="#000" stroke="#aaa" stroke-width="2"/>
  </svg>
  ${(!grande || cfg.mostrarEixo) ? `<div class="fin-linha-datas">${rotulos.map(d =>
    `<span>${String(d.dia).padStart(2, "0")}/${mes.slice(5, 7)}</span>`).join("")}</div>` : ""}`;
}
const finSaldoGrandeHTML = (v, privado) => {
  if (privado) return `<span class="fin-saldo-moeda">R$</span><span class="fin-saldo-inteiro">•••</span>`;
  const txt = brl(Math.abs(v)), [inteiro, centavos] = txt.split(",");
  return `<span class="fin-saldo-moeda">${v < 0 ? "−" : ""}R$</span>` +
    `<span class="fin-saldo-inteiro${inteiro.length > 9 ? " muito-longo" : inteiro.length > 6 ? " longo" : ""}">${inteiro}</span>` +
    `<span class="fin-saldo-centavos">,${centavos}</span>`;
};

function telaFinResumo() {
  app.className = "fin-resumo-tela";
  const f = financas();
  const cfg = f.configResumo;
  const mes = finMesFoco();
  const saldo = finSaldoTotal(f);
  const previsto = finSaldoPrevistoMes(f, mes);
  const mascara = v => cfg.privadoAtivo ? "R$ •••" : "R$ " + brl(v);
  const nomeMes = FIN_MESES[Number(mes.slice(5, 7)) - 1];
  const livre = finLivreMes(f, mes);
  const vencidas = finPendentesVencidas(f);
  const outroMes = mes !== finMesAtual();
  const recentes = finTransMes(f, mes)
    .map((t, i) => [t, i])
    .sort((a, b) => (b[0].data + b[0].hora).localeCompare(a[0].data + a[0].hora) || b[1] - a[1])
    .slice(0, 5).map(([t]) => t);
  app.innerHTML = `
    <div class="fin-resumo-topo">
      <button type="button" class="fin-olho" id="fin-olho"
        aria-label="${cfg.privadoAtivo ? "Mostrar valores" : "Ocultar valores"}"
        aria-pressed="${cfg.privadoAtivo}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="3"/>${cfg.privadoAtivo ? '<path d="m4 4 16 16"/>' : ""}</svg></button>
      <div class="fin-resumo-mes">
        <button data-fin-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
        <strong class="fin-mes-nome">${nomeMes[0].toUpperCase() + nomeMes.slice(1)}</strong>
        <button data-fin-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
      </div>
    </div>
    <h1 class="fin-resumo-titulo">Resumo.</h1>
    <div class="fin-saldo-bloco" id="fin-saldo-bloco"
      ${cfg.privadoSegurar ? `title="Segure para ${cfg.privadoAtivo ? "mostrar" : "ocultar"} o saldo"` : ""}>
      <button type="button" class="fin-livre-heroi" id="fin-livre"
        aria-label="Livre. Ver composição">
        <span class="fin-resumo-rotulo">Livre</span>
        <span class="fin-saldo-grande ${livre.livre < 0 ? "negativo" : ""}"${cfg.privadoAtivo ? "" : ` data-fin-livre="${livre.livre}"`}>${finSaldoGrandeHTML(livre.livre, cfg.privadoAtivo)}</span>
      </button>
      <button type="button" class="fin-previsto-linha fin-numero-linha" id="fin-saldo-agora">
        <span>Saldo agora</span>
        <strong class="${saldo < 0 ? "negativo" : ""}"${cfg.privadoAtivo ? "" : ` data-fin-saldo="${saldo}"`}>${cfg.privadoAtivo ? mascara(saldo) : finNumHTML("saldo-agora", saldo, "brl-neg")}</strong>
        <span class="fin-numero-chev" aria-hidden="true">›</span>
      </button>
      <button type="button" class="fin-previsto-linha fin-numero-linha" id="fin-previsto">
        <span>Previsto</span>
        <strong class="${previsto < 0 ? "negativo" : ""}">${cfg.privadoAtivo ? mascara(previsto) : finNumHTML("previsto", previsto, "brl-neg")}</strong>
        <span class="fin-numero-chev" aria-hidden="true">›</span>
      </button>
      ${vencidas.length ? `<button type="button" class="fin-vencidas" id="fin-vencidas">
        ${vencidas.length} vencida${vencidas.length === 1 ? "" : "s"}<span aria-hidden="true"> ›</span></button>` : ""}
    </div>
    <button class="fin-grafico-resumo" id="fin-grafico-resumo"
        aria-label="Abrir página de gráficos">
        ${finGraficoLinhaHTML(f, mes)}
      </button>
    <section class="fin-contas-resumo fin-cascata">
      <h2>Contas</h2>
      ${(() => { const doResumo = f.contas.filter(finContaNoResumo);
        const semConta = finAgg(f).semContaEfet;
        const linhas = doResumo.map((c, i) => `
          <button class="fin-conta-resumo" style="--i:${i}" data-fin-conta-resumo="${esc(c.id)}">
            ${finLogoHTML(c)}
            <span class="fin-conta-texto"><span class="fin-conta-nome">${esc(c.nome)}</span>
            <span class="fin-conta-tipo">${esc(c.tipo)}${c.ignorarTotais ? " · fora dos totais" : ""}</span></span>
            <strong>${cfg.privadoAtivo ? mascara(finSaldoConta(f, c)) : finNumHTML("conta-" + c.id, finSaldoConta(f, c), "brl-neg")}</strong>
          </button>`);
        /* transação sem conta entra no saldo: aparece pra soma fechar */
        if (Math.abs(semConta) > 0.004) linhas.push(`
          <button class="fin-conta-resumo" style="--i:${linhas.length}" id="fin-sem-conta">
            <span class="fin-logo fin-logo-letra" aria-hidden="true">?</span>
            <span class="fin-conta-texto"><span class="fin-conta-nome">Sem conta</span>
            <span class="fin-conta-tipo">Fora de conta</span></span>
            <strong>${cfg.privadoAtivo ? mascara(semConta) : finNumHTML("conta-sem-conta", semConta, "brl-neg")}</strong>
          </button>`);
        return linhas.length ? linhas.join("")
          : `<div class="fin-resumo-vazio fin-cascata-item" style="--i:0">${f.contas.length
              ? "Sem conta no Resumo." : "Sem conta."}</div>`;
      })()}
    </section>
    <section class="fin-transacoes-resumo fin-cascata">
      <h2>Transações</h2>
      ${recentes.length
        ? `<div class="lista fin-lista-resumo">${recentes.map((t, i) =>
            finTransacaoItemHTML(f, t, i, cfg.privadoAtivo)).join("")}</div>`
        : `<div class="fin-resumo-vazio fin-cascata-item" style="--i:0">Sem transações.</div>`}
    </section>
    `;
  ligarFinMesNav(telaFinResumo);
  const alternarPrivado = () => {
    const atual = financas();
    atual.configResumo.privadoAtivo = !atual.configResumo.privadoAtivo;
    salvarFinancas(atual); vibrar("medio"); telaFinResumo();
  };
  $("#fin-olho").addEventListener("click", alternarPrivado);
  const btnLivre = $("#fin-livre");
  if (btnLivre) btnLivre.addEventListener("click", () => {
    const l = finLivreDetalhe(financas(), mes);
    finAbrirComposicao("Livre · " + nomeMes, [
      finLinhaValor("Saldo agora", l.saldo),
      ...l.itens.map(i => finLinhaValor(
        i.rotulo + " · " + finDataBR(i.data).slice(0, 5), i.valor, "-")),
      finLinhaValor("Comprometido", l.comprometido, "-"),
      finLinhaValor("Livre", l.livre)
    ]);
  });
  const btnSaldo = $("#fin-saldo-agora");
  if (btnSaldo) btnSaldo.addEventListener("click", () => {
    const atual = financas();
    const linhas = atual.contas.filter(finContaNoResumo)
      .map(c => finLinhaValor(c.nome, finSaldoConta(atual, c)));
    const semConta = finAgg(atual).semContaEfet;
    if (Math.abs(semConta) > 0.004)
      linhas.push(finLinhaValor("Sem conta", semConta));
    linhas.push(finLinhaValor("Saldo agora", finSaldoTotal(atual)));
    finAbrirComposicao("Saldo agora", linhas);
  });
  const btnPrevisto = $("#fin-previsto");
  if (btnPrevisto) btnPrevisto.addEventListener("click", () => {
    const abrir = () => {
      const atual = financas();
      const d = finPrevistoDetalhe(atual, mes);
      const cfgAtual = atual.configResumo;
      const linhas = [finLinhaValor("Saldo agora", d.saldo)];
      if (d.receber) linhas.push(finLinhaValor("A receber", d.receber, "+"));
      if (d.pagar) linhas.push(finLinhaValor("A pagar", d.pagar, "-"));
      if (d.transferencias)
        linhas.push(finLinhaValor("Transferências", d.transferencias,
          d.transferencias < 0 ? "" : "+"));
      if (d.orcamentos) linhas.push(finLinhaValor("Orçamentos", d.orcamentos, "-"));
      linhas.push(finLinhaValor("Previsto", d.previsto));
      finAbrirComposicao("Previsto · " + nomeMes, linhas,
        `<div class="dock-linhas">
          <button type="button" class="dock-linha" data-prev-orcamentos>
            <span>Orçamentos no Previsto</span>
            <strong>${cfgAtual.orcamentosNoPrevisto ? "Sim" : "Não"}</strong></button>
          <button type="button" class="dock-linha" data-prev-futuro>
            <span>Meses seguintes</span>
            <strong>${cfgAtual.acumularFuturo ? "Sim" : "Não"}</strong></button>
        </div>`,
        caixa => {
          const alternar = chave => {
            const a = financas();
            a.configResumo[chave] = !a.configResumo[chave];
            salvarFinancas(a); vibrar("leve");
            telaFinResumo(); abrir();
          };
          caixa.querySelector("[data-prev-orcamentos]")
            .addEventListener("click", () => alternar("orcamentosNoPrevisto"));
          caixa.querySelector("[data-prev-futuro]")
            .addEventListener("click", () => alternar("acumularFuturo"));
        });
    };
    abrir();
  });
  const btnVencidas = $("#fin-vencidas");
  if (btnVencidas) btnVencidas.addEventListener("click", () => {
    finFiltro = "pendentes"; finBuscaGlobal = true; finBusca = "";
    finContaFiltro = ""; finSemContaFiltro = false;
    location.hash = "#/financas/transacoes";
  });
  $("#fin-grafico-resumo").addEventListener("click", () => {
    vibrar("leve");
    location.hash = "#/financas/analisar";
  });
  const btnSemConta = $("#fin-sem-conta");
  if (btnSemConta) btnSemConta.addEventListener("click", () => {
    finSemContaFiltro = true; finContaFiltro = ""; finBuscaGlobal = true;
    finFiltro = "todas"; finBusca = "";
    location.hash = "#/financas/transacoes";
  });
  if (cfg.privadoSegurar) {
    const bloco = $("#fin-saldo-bloco");
    let timer = null;
    const comecar = () => {
      timer = setTimeout(alternarPrivado, 500);
    };
    const cancelar = () => clearTimeout(timer);
    bloco.addEventListener("pointerdown", comecar);
    bloco.addEventListener("pointerup", cancelar);
    bloco.addEventListener("pointerleave", cancelar);
    bloco.addEventListener("pointercancel", cancelar);
  }
  app.querySelectorAll("[data-fin-conta-resumo]").forEach(b =>
    b.addEventListener("click", () => {
      finContaFiltro = b.dataset.finContaResumo;
      finSemContaFiltro = false; finBuscaGlobal = false;
      location.hash = "#/financas/transacoes";
    }));
  ligarFinTransacoes(f, telaFinResumo);
  definirFab({ id: "fin-nova-transacao", classe: "fin-resumo-mais", popup: true,
    rotulo: "Adicionar receita, despesa ou transferência",
    acao: e => abrirOpcoesNovaTransacao(telaFinResumo, e.currentTarget,
      { data: finDataBR(finMesFoco() === finMesAtual() ? diaChave() : finMesFoco() + "-01") }) });
}
/* teclado de valor próprio em TODO campo de valor (real ou %):
   mesmo dock de receita/despesa — números soltos sem quadrado,
   apagar e OK/Salvar na última fileira, valor grande animando,
   sem teclado do sistema e sem foco automático. Tocar no campo
   sobe o teclado; OK confirma e ele some, voltando o formulário. */
function fecharTecladosValor(animar = false) {
  document.querySelectorAll(".fin-valor-teclado").forEach(p => {
    if (p._limparExterno) p._limparExterno();
    const concluir = () => {
      if (p._campo) p._campo.classList.remove("valor-oculto");
      if (p._input) {
        delete p._input.dataset.tecladoValor;
        p._input.readOnly = false; /* readOnly nunca ficava pra sempre */
      }
      p.remove();
    };
    if (animar && !reduzMovimento() && p.animate && p.isConnected) {
      p.classList.add("saindo");
      const a = p.animate(
        [{ opacity: 1, transform: "none" },
         { opacity: 0, transform: "translate3d(0,10px,0)" }],
        { duration: 200, easing: "cubic-bezier(.32,.72,.24,1)" });
      a.onfinish = concluir; a.oncancel = concluir;
      setTimeout(concluir, 260); /* rede de segurança */
    } else concluir();
  });
}
function ligarTecladoValor() {
  document.addEventListener("click", e => {
    const input = e.target.closest('input[inputmode="decimal"]');
    if (!input) return;
    if (input.dataset.tecladoValor) return;
    fecharTecladosValor();
    input.dataset.tecladoValor = "1";
    input.readOnly = true;
    input.blur();
    const percentual = /poupanca|alerta/.test(input.id);
    let centavos = percentual
      ? Math.min(100, Math.round(parseValor(input.value) || 0))
      : Math.round((parseValor(input.value) || 0) * 100);
    let comecou = false;
    const painel = document.createElement("div");
    painel.className = "fin-valor-teclado";
    /* dock compacto de Finanças/Objetivo: Salvar na última tecla
       salva de verdade; nos outros campos a última tecla é OK,
       que só fecha o teclado e devolve o formulário */
    const dockFin = ((input.id === "ft-valor" &&
        folha.classList.contains("fin-transacao-dock")) ||
      (input.id === "o-valor" &&
        folha.classList.contains("dock-objetivo-movimento"))) &&
      !folha.classList.contains("maximizada");
    const campo = input.closest("div");
    const rotuloEl = campo ? campo.querySelector("label") : null;
    const rotulo = rotuloEl ? rotuloEl.textContent.trim() : "";
    painel.innerHTML = `<div class="fin-valor-display" aria-live="polite"></div>
      <div class="horario-teclado" role="group" aria-label="Teclado de valor">
      ${["1","2","3","4","5","6","7","8","9","apagar","0","ok"].map((t, i) =>
        t === "apagar"
          ? `<button type="button" class="horario-tecla apagar" data-valor-tecla="apagar" style="--i:${i}" aria-label="Apagar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/><path d="m12 9.5 5 5M17 9.5l-5 5"/></svg></button>`
          : t === "ok"
          ? `<button type="button" class="horario-tecla fin-valor-ok" data-valor-tecla="ok" style="--i:${i}">${dockFin ? "Salvar" : "OK"}</button>`
          : `<button type="button" class="horario-tecla" data-valor-tecla="${t}" style="--i:${i}">${t}</button>`).join("")}
      </div>`;
    /* v131 item 5: no dock de transação o teclado nasce no slot
       reservado do próprio dock (altura já contada no slide),
       não inserido via clique simulado mudando a altura no meio */
    const slot = input.id === "ft-valor"
      ? document.getElementById("ft-teclado-slot") : null;
    if (slot) slot.replaceChildren(painel);
    else campo.after(painel);
    painel._input = input;
    painel._campo = dockFin ? null : campo;
    /* fora do dock compacto o campo some enquanto digita: fica só
       o rótulo + valor grande + teclado, igual ao dock, sem valor
       duplicado na tela */
    if (!dockFin) campo.classList.add("valor-oculto");
    const display = painel.querySelector(".fin-valor-display");
    /* v131 item 10: estrutura do display nasce uma vez; digitar só
       troca texto (sem innerHTML, sem offsetWidth, sem reiniciar
       animação CSS a cada tecla) e o pulso é WAAPI cancelável. */
    display.innerHTML =
      (rotulo && !dockFin ? `<span class="fin-valor-rotulo">${esc(rotulo)}</span>` : "") +
      (percentual
        ? `<span class="fin-valor-inteiro"></span><span class="fin-saldo-centavos">%</span>`
        : `<span class="fin-saldo-moeda">R$</span>` +
          `<span class="fin-valor-inteiro"></span>` +
          `<span class="fin-saldo-centavos"></span>`);
    const elInteiro = display.querySelector(".fin-valor-inteiro");
    const elCentavos = display.querySelector(".fin-saldo-centavos");
    let pulso = null, pulsoCab = null;
    const desenhar = animar => {
      const txt = brl(centavos / 100), [inteiro, cents] = txt.split(",");
      elInteiro.textContent = percentual ? String(centavos) : inteiro;
      if (!percentual) elCentavos.textContent = "," + cents;
      const cab = document.querySelector(
        input.id === "ft-valor" ? "#ft-dock-valor" : "#o-dock-valor");
      if (cab && (input.id === "ft-valor" || input.id === "o-valor")) {
        if (cab.firstChild && cab.firstChild.nodeType === 3)
          cab.firstChild.textContent = inteiro;
        const small = cab.querySelector("small");
        if (small) small.textContent = "," + cents;
        cab.classList.toggle("longo", inteiro.length > 5 && inteiro.length <= 8);
        cab.classList.toggle("muito-longo", inteiro.length > 8);
      }
      if (animar && !finMovReduzido()) {
        const dy = animar === "desce" ? -5 : 5;
        if (pulso) pulso.cancel();
        pulso = display.animate(
          [{ opacity: 0.45, transform: `translate3d(0,${dy}px,0)` },
           { opacity: 1, transform: "none" }],
          { duration: 180, easing: "cubic-bezier(.22,1,.36,1)" });
        if (cab) {
          if (pulsoCab) pulsoCab.cancel();
          pulsoCab = cab.animate(
            [{ opacity: 0.5, transform: `translate3d(0,${dy}px,0)` },
             { opacity: 1, transform: "none" }],
            { duration: 180, easing: "cubic-bezier(.22,1,.36,1)" });
        }
      }
      /* resolve o campo pelo id: o formulário completo pode montar
         depois (idle) e trocar o input — o teclado acompanha */
      const inp = document.getElementById(input.id) || input;
      inp.value = centavos ? (percentual ? String(centavos) : txt) : "";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    };
    desenhar(false);
    /* cupom lido preenche o valor por fora: teclado acompanha.
       Listener removido ao fechar (antes acumulava um por abertura) */
    const aoExterno = e => {
      if (!painel.isConnected || e.target.id !== input.id) return;
      centavos = Math.round((parseValor(e.target.value) || 0) * 100);
      comecou = true; desenhar("sobe");
    };
    document.addEventListener("valor-externo", aoExterno);
    painel._limparExterno = () =>
      document.removeEventListener("valor-externo", aoExterno);
    if (!dockFin) {
      /* rolagem suave única até o painel, sem salto seco */
      const r = painel.getBoundingClientRect();
      if (r.bottom > innerHeight - 12 || r.top < 12)
        painel.scrollIntoView({
          behavior: reduzMovimento() ? "auto" : "smooth", block: "nearest" });
    }
    painel.addEventListener("click", ev => {
      const b = ev.target.closest("[data-valor-tecla]");
      if (!b) return;
      const t = b.dataset.valorTecla;
      vibrar("tecla");
      if (t === "ok") {
        if ((input.id === "ft-valor" || input.id === "o-valor") &&
            !folha.classList.contains("maximizada")) {
          const salvar = document.querySelector(
            input.id === "ft-valor" ? "#ft-salvar" : "#o-adicionar-salvar");
          if (salvar) { salvar.click(); return; }
        }
        /* campo volta junto com a saída animada, sem pulo no fim */
        fecharTecladosValor(true);
        return;
      }
      if (!comecou) { centavos = 0; comecou = true; }
      if (t === "apagar") centavos = Math.floor(centavos / 10);
      else centavos = Math.min(percentual ? 100 : 999999999,
        centavos * 10 + Number(t));
      desenhar(t === "apagar" ? "desce" : "sobe");
    });
  });
}
ligarTecladoValor();
/* ---------- Contas ---------- */
function telaFinContas() {
  app.className = "";
  const f = financas();
  const ativas = finContasAtivas(f);
  const arquivadas = f.contas.filter(c => c.arquivada);
  const itemConta = (c, i) => `
      <button class="item fin-item fin-item-grade fin-conta-item ${c.arquivada ? "fin-conta-arquivada" : ""}" style="--i:${i}" data-fin-conta="${esc(c.id)}">
        ${finLogoHTML(c)}
        <span class="fin-item-texto"><span class="nome">${esc(c.nome)}</span>
        <span class="fin-conta-tipo">${esc(c.tipo)}${c.agencia || c.numeroConta
          ? " · " + [c.agencia ? "Ag. ••••" : "",
              c.numeroConta ? "C/C •••" + esc(c.numeroConta.slice(-4)) : ""].filter(Boolean).join(" · ")
          : ""}${c.arquivada ? " · arquivada"
          : c.ignorarTotais ? " · fora dos totais"
          : c.incluirResumo ? "" : " · fora do Resumo"}${c.conferidoEm
            ? " · conferido " + c.conferidoEm : ""}</span></span>
        <span class="fin-conta-valores">${f.configResumo.privadoAtivo
          ? `<span class="fin-valor">R$ •••</span>`
          : finValorHTML(finSaldoConta(f, c), "", "conta-" + c.id)}
          ${!c.arquivada && !f.configResumo.privadoAtivo &&
            finSaldoPrevistoConta(f, c) !== finSaldoConta(f, c)
            ? `<span class="fin-conta-previsto">Previsto ${finNumHTML("previsto-conta-" + c.id, finSaldoPrevistoConta(f, c), "brl-neg")}</span>` : ""}</span>
      </button>`;
  app.innerHTML = `
    ${finTopo("Contas.")}
    <button type="button" class="fin-previsto-linha fin-numero-linha" id="fin-contas-saldo">
      <span>Saldo</span>
      <strong>${f.configResumo.privadoAtivo ? "R$ •••" : finNumHTML("pat-saldo", finSaldoTotal(f), "brl-neg")}</strong>
      <span class="fin-numero-chev" aria-hidden="true">›</span>
    </button>
    ${ativas.length ? `<div class="lista fin-cascata">${ativas.map(itemConta).join("")}</div>`
    : `<div class="vazio vazio-composto fin-cascata-item" style="--i:0"><span class="vazio-simbolo" aria-hidden="true">◉</span><strong>${f.contas.length
        ? "Nenhuma conta ativa." : "Nenhuma conta cadastrada."}</strong></div>`}
    ${arquivadas.length ? `<div class="fin-secao fin-arquivadas">
      <div class="fin-secao-topo"><span>Arquivadas</span></div>
      <div class="lista fin-cascata">${arquivadas.map(itemConta).join("")}</div></div>` : ""}
    ${finVoltarHome}`;
  $("#fin-contas-saldo").addEventListener("click", () => {
    const atual = financas(), pat = finPatrimonio(atual);
    finAbrirComposicao("Saldo", [
      finLinhaValor("Livre", pat.saldo),
      finLinhaValor("Objetivos", pat.objetivos),
      finLinhaValor("Investimentos", pat.investimentos),
      finLinhaValor("Patrimônio", pat.total)
    ]);
  });
  app.querySelectorAll("[data-fin-conta]").forEach(el =>
    el.addEventListener("click", () => abrirFormConta(el.dataset.finConta, telaFinContas)));
  definirFab({ id: "fin-criar-conta", rotulo: "Criar conta", classe: "tk-fab",
    acao: () => abrirFormConta("", telaFinContas) });
}
function abrirFormConta(id, aoMudar = telaFinContas) {
  const f = financas();
  const conta = f.contas.find(c => c.id === id) || null;
  let tipo = conta ? conta.tipo : "Corrente";
  let logo = conta ? (finLogoDaConta(conta) || [])[0] || "" : "";
  let incluirResumo = conta ? conta.incluirResumo : true;
  let ignorarTotais = conta ? !!conta.ignorarTotais : false;
  const tipos = ["Corrente", "Poupança", "Investimento", "Dinheiro", "Outro"];
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Contas</div>
      <div class="folha-titulo">${conta ? "Editar conta." : "Criar conta."}</div></div>
    </div>
    <div class="form">
      <div><label for="fc-nome">Nome</label>
        <div class="fin-conta-nome-campo${logo ? " com-logo" : ""}" id="fc-nome-campo">
          <span class="fin-conta-logo-selecionado" id="fc-logo-selecionado" ${logo ? "" : "hidden"}>${logo ? finLogoHTML({ logo, nome: conta.nome }) : ""}</span>
          <input id="fc-nome" autocomplete="off"
            aria-autocomplete="list" aria-controls="fc-sugestoes"
            value="${esc(conta ? conta.nome : "")}">
        </div>
        <div class="fin-conta-sugestoes" id="fc-sugestoes" role="listbox" hidden></div></div>
      ${conta ? "" : `<button type="button" class="fin-botao-claro" id="fc-mais">Mais</button>`}
      <div class="fc-mais-bloco" ${conta ? "" : "hidden"}><label>Tipo</label><div class="capsulas fin-capsulas" id="fc-tipo">
        ${tipos.map(t => `<button data-valor="${t}" class="${t === tipo ? "on" : ""}">${t}</button>`).join("")}
      </div></div>
      <div class="form-dupla fc-mais-bloco" ${conta ? "" : "hidden"}>
        <div><label for="fc-agencia">Agência</label>
          <input id="fc-agencia" inputmode="numeric" autocomplete="off"
            value="${esc(conta ? conta.agencia || "" : "")}"></div>
        <div><label for="fc-numero-conta">Conta corrente</label>
          <input id="fc-numero-conta" autocomplete="off"
            value="${esc(conta ? conta.numeroConta || "" : "")}"></div>
      </div>
      <div class="fc-mais-bloco" ${conta ? "" : "hidden"}><label>Visibilidade</label><div class="capsulas fin-capsulas" id="fc-visibilidade">
        <button data-valor="totais" class="${incluirResumo && !ignorarTotais ? "on" : ""}">Nos totais</button>
        <button data-valor="fora-totais" class="${ignorarTotais ? "on" : ""}">Fora dos totais</button>
        <button data-valor="fora-resumo" class="${!incluirResumo && !ignorarTotais ? "on" : ""}">Fora do Resumo</button>
      </div></div>
      <div class="form-dupla">
      <div><label for="fc-saldo">Saldo inicial</label>
        <input id="fc-saldo" inputmode="decimal" autocomplete="off"
          value="${conta && conta.saldoInicial ? brl(conta.saldoInicial) : ""}"></div>
      <div><label for="fc-saldo-data">Saldo inicial desde</label>
        <input id="fc-saldo-data" inputmode="numeric" autocomplete="off"
          value="${conta && conta.saldoInicialData ? finDataBR(conta.saldoInicialData) : ""}"></div>
      </div>
    </div>
    <button class="salvar" id="fc-salvar">Salvar</button>
    ${conta ? `<button class="fin-botao-claro" id="fc-extrato">Extrato da conta</button>
             <button class="fin-botao-claro" id="fc-conciliar">Conciliar com o banco</button>` : ""}
    ${conta ? `<button class="fin-botao-claro" id="fc-arquivar">${conta.arquivada
        ? "Desarquivar conta" : "Arquivar conta"}</button>
             <button class="fin-apagar" id="fc-apagar">Apagar conta</button>` : ""}`, () => {
    const btnMaisConta = $("#fc-mais");
    if (btnMaisConta) btnMaisConta.addEventListener("click", () => {
      folhaConteudo.querySelectorAll(".fc-mais-bloco")
        .forEach(el => el.hidden = false);
      btnMaisConta.hidden = true; vibrar("leve");
    });
    const campoNome = $("#fc-nome");
    const campoNomeCaixa = $("#fc-nome-campo");
    const logoSelecionado = $("#fc-logo-selecionado");
    const sugestoes = $("#fc-sugestoes");
    const mostrarLogoSelecionado = () => {
      campoNomeCaixa.classList.toggle("com-logo", !!logo);
      logoSelecionado.hidden = !logo;
      logoSelecionado.innerHTML = logo
        ? finLogoHTML({ logo, nome: campoNome.value }) : "";
      if (logo) {
        logoSelecionado.classList.remove("entrou");
        void logoSelecionado.offsetWidth;
        logoSelecionado.classList.add("entrou");
      }
    };
    const mostrarSugestoes = () => {
      const busca = finNorm(campoNome.value).trim();
      const lista = finSugestoesConta(campoNome.value).filter(s =>
        !(logo === s.id && (busca === finNorm(s.nome) || busca === finNorm(s.preenche))));
      sugestoes.hidden = !lista.length;
      sugestoes.innerHTML = lista.map((s, i) => `
        <button type="button" role="option" data-sugestao="${esc(s.id)}" style="--i:${i}"
          aria-label="Usar ${esc(s.preenche)}">
          ${finLogoHTML({ logo: s.id, nome: s.nome })}
          <span>${esc(s.preenche)}</span>${iconeSeta("direita")}
        </button>`).join("");
      sugestoes.querySelectorAll("[data-sugestao]").forEach(b =>
        b.addEventListener("click", () => {
          const escolhida = finSugestoesConta(campoNome.value)
            .find(s => s.id === b.dataset.sugestao);
          if (!escolhida) return;
          campoNome.value = escolhida.preenche;
          logo = escolhida.id;
          sugestoes.hidden = true;
          sugestoes.innerHTML = "";
          mostrarLogoSelecionado();
          campoNome.blur();
          vibrar("leve");
        }));
    };
    campoNome.addEventListener("input", () => {
      const atual = finSugestoesConta(campoNome.value)
        .find(s => s.id === logo && finNorm(campoNome.value).trim() === finNorm(s.preenche));
      if (logo && !atual && campoNome.value.trim()) {
        logo = "";
        mostrarLogoSelecionado();
      }
      mostrarSugestoes();
    });
    folhaConteudo.querySelectorAll("#fc-tipo button").forEach(b =>
      b.addEventListener("click", () => {
        tipo = b.dataset.valor;
        folhaConteudo.querySelectorAll("#fc-tipo button").forEach(x =>
          x.classList.toggle("on", x.dataset.valor === tipo));
      }));
    folhaConteudo.querySelectorAll("#fc-visibilidade button").forEach(b =>
      b.addEventListener("click", () => {
        /* uma decisão, três opções: nos totais soma; fora dos totais
           aparece sem somar; fora do Resumo soma sem aparecer */
        incluirResumo = b.dataset.valor !== "fora-resumo";
        ignorarTotais = b.dataset.valor === "fora-totais";
        folhaConteudo.querySelectorAll("#fc-visibilidade button").forEach(x =>
          x.classList.toggle("on", x === b));
      }));
    $("#fc-salvar").addEventListener("click", () => {
      const nome = $("#fc-nome").value.trim();
      const agencia = $("#fc-agencia").value.trim();
      const numeroConta = $("#fc-numero-conta").value.trim();
      const saldoTxt = $("#fc-saldo").value.trim();
      const saldoInicial = saldoTxt ? parseValor(saldoTxt) : 0;
      if (!nome) { toast("Informe o nome."); return; }
      if (!isFinite(saldoInicial)) { toast("Informe o saldo inicial."); return; }
      const saldoInicialData = finParseData($("#fc-saldo-data").value) || diaChave();
      const atual = financas();
      let ajuste = 0;
      if (conta) {
        const c = atual.contas.find(x => x.id === id);
        if (c) {
          /* mudar saldo inicial com histórico não reescreve o passado:
             a diferença vira ajuste identificado, sem categoria
             inventada (categoriza em lote quando quiser) */
          const diff = Math.round((saldoInicial - c.saldoInicial) * 100) / 100;
          const temMovimento = atual.transacoes.some(t =>
            t.contaId === id || t.contaDestinoId === id);
          Object.assign(c, { nome, tipo, logo, agencia, numeroConta,
            incluirResumo, ignorarTotais, saldoInicialData });
          delete c.valorPatrimonial;
          if (diff && temMovimento) {
            ajuste = diff;
            atual.transacoes.push({ id: uid(),
              tipo: diff > 0 ? "receita" : "despesa",
              descricao: "Ajuste de saldo · " + nome, valor: Math.abs(diff),
              valorBase: Math.abs(diff), encargos: 0, desconto: 0,
              descricaoPix: "", observacoes: "Diferença do saldo inicial, lançada como ajuste.",
              itens: [], comprovante: null, data: diaChave(), hora: "",
              dataLancamento: diaChave(), dataVencimento: diaChave(),
              dataEfetivacao: diaChave(), status: "efetivada",
              efetivacaoAutomatica: false, contaId: id, contaDestinoId: "",
              categoriaId: "", categoriasDivisao: [], tags: ["ajuste"],
              recorrente: false, serieId: "", serieTipo: "",
              parcelaAtual: 0, parcelaTotal: 0, reembolsoDeId: "",
              objetivoId: "", objetivoMovimento: "", cupom: null });
          } else c.saldoInicial = saldoInicial;
        }
      } else atual.contas.push({ id: uid(), nome, tipo, logo, agencia, numeroConta, saldoInicial,
        saldoInicialData, incluirResumo, ignorarTotais, arquivada: false, padrao: false });
      salvarFinancas(atual);
      fecharFolha();
      toast(conta ? "Conta salva." : "Conta criada.",
        ajuste ? nome + " · ajuste de R$ " + brl(ajuste) + " lançado, sem mexer no passado" : nome);
      finRedesenharAposFechar(aoMudar);
    });
    const extrato = $("#fc-extrato");
    if (extrato) extrato.addEventListener("click", () => {
      finContaFiltro = conta.id; fecharFolha();
      location.hash = "#/financas/transacoes";
    });
    const conciliar = $("#fc-conciliar");
    if (conciliar) conciliar.addEventListener("click", () => {
      const fAtual = financas();
      const saldoSynapse = finSaldoConta(fAtual, conta);
      const daConta = fAtual.transacoes.filter(t =>
        t.contaId === conta.id || t.contaDestinoId === conta.id);
      const naoConferidas = daConta.filter(t => !t.conferida && finJaEfetivou(t));
      abrirSubPopup("Conciliação · " + conta.nome, caixa => {
        caixa.innerHTML = subLinhasHTML([
          ["Saldo no Synapse", "R$ " + brl(saldoSynapse)],
          ["Efetivadas não conferidas", String(naoConferidas.length)]
        ]) + subRotuloHTML("Saldo no banco") +
        `<div class="form sub-form"><div>
           <input id="fco-banco" inputmode="decimal" autocomplete="off"
             value="${conta.saldoBanco !== null && conta.saldoBanco !== undefined ? brl(conta.saldoBanco) : ""}">
         </div></div>
         <p class="sub-nota" id="fco-diferenca"></p>
         <div id="fco-candidatas"></div>
         <button type="button" class="fin-botao-claro" id="fco-conferir-todas">Marcar efetivadas como conferidas</button>
         <button type="button" class="fin-botao-claro" id="fco-ajuste" hidden>Lançar ajuste da diferença</button>
         <button type="button" class="salvar dock-data-pronto" id="fco-salvar">Salvar conferência</button>`;
        const mostrar = () => {
          const banco = parseValor(caixa.querySelector("#fco-banco").value);
          const dif = isFinite(banco) ? Math.round((banco - saldoSynapse) * 100) / 100 : NaN;
          caixa.querySelector("#fco-diferenca").textContent = isFinite(dif)
            ? "Diferença R$ " + brl(dif) +
              (Math.abs(dif) < 0.005 ? " · conciliado" : " · conferir lançamentos")
            : "";
          caixa.querySelector("#fco-ajuste").hidden = !(isFinite(dif) && Math.abs(dif) >= 0.005);
          /* candidatas: mesmo valor da diferença ou possível duplicada */
          const cand = isFinite(dif) && Math.abs(dif) >= 0.005
            ? daConta.filter(t => Math.abs(t.valor - Math.abs(dif)) < 0.005).slice(0, 6) : [];
          const dup = daConta.filter((t, i) => daConta.some((u, j) => j < i &&
            u.valor === t.valor && u.data === t.data && u.tipo === t.tipo &&
            u.descricao === t.descricao)).slice(0, 4);
          const linhas = [...cand.map(t => ["Mesmo valor da diferença",
              (t.descricao || "Transação") + " · R$ " + brl(t.valor) + " · " + finDataBR(t.data)]),
            ...dup.map(t => ["Possível duplicada",
              (t.descricao || "Transação") + " · R$ " + brl(t.valor) + " · " + finDataBR(t.data)])];
          caixa.querySelector("#fco-candidatas").innerHTML = linhas.length
            ? subLinhasHTML(linhas) +
              subNotaHTML("Conferir") : "";
        };
        caixa.querySelector("#fco-banco").addEventListener("input", mostrar); mostrar();
        caixa.querySelector("#fco-conferir-todas").addEventListener("click", () => {
          const atual = financas();
          let n = 0;
          for (const t of atual.transacoes)
            if ((t.contaId === conta.id || t.contaDestinoId === conta.id) &&
                !t.conferida && finJaEfetivou(t)) { t.conferida = true; n++; }
          salvarFinancas(atual); vibrar("leve");
          toast(n ? n + " transação(ões) conferida(s)." : "Nada pra conferir.");
        });
        caixa.querySelector("#fco-ajuste").addEventListener("click", () => {
          const banco = parseValor(caixa.querySelector("#fco-banco").value);
          const dif = Math.round((banco - saldoSynapse) * 100) / 100;
          if (!isFinite(dif) || !dif) return;
          const atual = financas();
          atual.transacoes.push({ id: uid(), tipo: dif > 0 ? "receita" : "despesa",
            descricao: "Ajuste de conciliação · " + conta.nome, valor: Math.abs(dif),
            valorBase: Math.abs(dif), encargos: 0, desconto: 0, descricaoPix: "",
            observacoes: "Diferença banco × Synapse em " + finDataBR(diaChave()) + ".",
            itens: [], comprovante: null, data: diaChave(), hora: "",
            dataLancamento: diaChave(), dataVencimento: diaChave(),
            dataEfetivacao: diaChave(), status: "efetivada",
            efetivacaoAutomatica: false, contaId: conta.id, contaDestinoId: "",
            categoriaId: "", categoriasDivisao: [], tags: ["ajuste", "conciliacao"],
            recorrente: false, serieId: "", serieTipo: "", parcelaAtual: 0,
            parcelaTotal: 0, reembolsoDeId: "", objetivoId: "",
            objetivoMovimento: "", cupom: null, conferida: true });
          const c = atual.contas.find(x => x.id === conta.id);
          if (c) { c.saldoBanco = banco; c.conferidoEm = finDataBR(diaChave()); }
          salvarFinancas(atual);
          fecharSubPopup(); fecharFolha();
          toast("Ajuste lançado.", conta.nome + " · R$ " + brl(dif) + " · sem categoria, pra categorizar em lote");
          finRedesenharAposFechar(aoMudar);
        });
        caixa.querySelector("#fco-salvar").addEventListener("click", () => {
          const banco = parseValor(caixa.querySelector("#fco-banco").value);
          if (!isFinite(banco)) { toast("Informe o saldo do banco."); return; }
          const atual = financas();
          const c = atual.contas.find(x => x.id === conta.id);
          if (c) { c.saldoBanco = banco; c.conferidoEm = finDataBR(diaChave()); }
          salvarFinancas(atual);
          fecharSubPopup(); fecharFolha();
          toast(Math.abs(banco - saldoSynapse) < 0.005 ? "Conciliado." : "Conferência salva.",
            conta.nome + " · diferença R$ " + brl(banco - saldoSynapse));
          finRedesenharAposFechar(aoMudar);
        });
      });
    });
    const arquivar = $("#fc-arquivar");
    if (arquivar) arquivar.addEventListener("click", () => {
      const atual = financas();
      const c = atual.contas.find(x => x.id === id);
      if (!c) return;
      c.arquivada = !c.arquivada;
      salvarFinancas(atual);
      fecharFolha();
      toast(c.arquivada ? "Conta arquivada." : "Conta desarquivada.",
        c.arquivada
          ? "Sai do Resumo e dos seletores. O histórico continua como está."
          : "Voltou pro Resumo e pros seletores.");
      finRedesenharAposFechar(aoMudar);
    });
    const apagar = $("#fc-apagar");
    if (apagar) apagar.addEventListener("click", () => {
      const atualUso = financas();
      const emUso = atualUso.transacoes
        .filter(t => t.contaId === id || t.contaDestinoId === id).length +
        (atualUso.investimentos || []).filter(i => i.contaId === id).length;
      if (emUso) { toast("Conta em uso não apaga.",
        emUso + " transação(ões) apontam pra ela. Arquive pra tirar do uso sem perder o histórico."); return; }
      abrirConfirmarApagarFin(
      "Apagar conta.", conta.nome + " sai da lista.",
      () => {
        const atual = financas();
        atual.contas = atual.contas.filter(c => c.id !== id);
        atual.transacoes.forEach(t => {
          if (t.contaId === id) t.contaId = "";
          if (t.contaDestinoId === id) t.contaDestinoId = "";
        });
        salvarFinancas(atual);
        toast("Conta apagada.");
        finRedesenharAposFechar(aoMudar);
      });
    });
  }, null, { classe: "dock-area" });
}

/* ---------- Transações ---------- */
function telaFinTransacoes() {
  app.className = "";
  const f = financas();
  const mes = finMesFoco();
  const [ano, mesNum] = mes.split("-").map(Number);
  const primeiroDiaSemana = new Date(ano, mesNum - 1, 1).getDay();
  const diasNoMes = new Date(ano, mesNum, 0).getDate();
  const hojeISO = diaChave();
  const marcas = {};
  finTransMes(f, mes).forEach(t => {
    const m = marcas[t.data] || (marcas[t.data] = new Set());
    m.add(t.status === "pendente" ? "pendente" : t.tipo);
  });
  const celulas = [];
  for (let i = 0; i < primeiroDiaSemana; i++) celulas.push(`<span class="fin-cal-dia fora"></span>`);
  for (let d = 1; d <= diasNoMes; d++) {
    const iso = mes + "-" + String(d).padStart(2, "0");
    const pontos = [...(marcas[iso] || [])].slice(0, 3)
      .map(m => `<i class="fin-cal-ponto ${m}"></i>`).join("");
    celulas.push(`<button class="fin-cal-dia${iso === finDiaSel ? " sel" : ""}${iso === hojeISO ? " hoje" : ""}"
      data-fin-dia="${iso}" aria-label="Dia ${d}"><span>${d}</span>
      <span class="fin-cal-pontos">${pontos}</span></button>`);
  }
  const contaFiltroNome = finContaNome(f, finContaFiltro);
  const semCategoria = f.transacoes.filter(t => t.tipo !== "transferencia" &&
    !t.objetivoId && !t.categoriaId).length;
  /* v131 item 16: filtro/busca/lote NÃO redesenham a tela inteira.
     O campo de busca fica montado (foco e teclado intactos, sem
     refocus brigando) e só o resultado troca, com cascata curta. */
  const calcularLista = () => finFiltrarTransacoes(financas(), {
      mes, global: finBuscaGlobal, tipo: finFiltro, estado: finEstadoFiltro,
      contaId: finContaFiltro, categoriaId: finCategoriaFiltro,
      valorMin: finValorMinFiltro, valorMax: finValorMaxFiltro, termo: finBusca })
    .filter(t => !finSemContaFiltro || (!t.contaId && !t.contaDestinoId))
    .sort((a, b) => a.data.localeCompare(b.data) ||
      String(a.hora || "99").localeCompare(String(b.hora || "99")));
  const resultadoHTML = lista => {
    const atual = financas();
    if (!lista.length)
      return `<div class="vazio fin-cascata-item" style="--i:0">Nenhuma transação${finBuscaGlobal ? " encontrada" : " em " + finMesNome(mes)}.</div>`;
    const grupos = [];
    lista.forEach(t => {
      let g = grupos[grupos.length - 1];
      if (!g || g.data !== t.data) grupos.push(g = { data: t.data, itens: [] });
      g.itens.push(t);
    });
    const privado = atual.configResumo.privadoAtivo;
    const extrato = finContaFiltro && !finBuscaGlobal
      ? finExtratoConta(atual, finContaFiltro, mes) : null;
    const saldoDia = new Map(extrato ? extrato.dias.map(d => [d.dia, d]) : []);
    const agenda = grupos.map((g, gi) => {
      const dt = new Date(g.data + "T12:00:00");
      /* total do dia: efetivadas; no extrato, transferência conta
         pelo lado desta conta; pendente vai separado, rotulado */
      const lado = t => finContaFiltro
        ? (t.tipo === "transferencia"
            ? (t.contaId === finContaFiltro ? -t.valor : t.valor)
            : t.tipo === "receita" ? t.valor : -t.valor)
        : (t.tipo === "receita" ? t.valor : t.tipo === "despesa" ? -t.valor : 0);
      const total = g.itens.filter(t => t.status !== "pendente")
        .reduce((soma, t) => soma + lado(t), 0);
      const pend = g.itens.filter(t => t.status === "pendente")
        .reduce((soma, t) => soma + lado(t), 0);
      const corrido = saldoDia.get(g.data);
      return `<section class="fin-agenda-grupo${g.data === finDiaSel ? " sel" : ""}" data-fin-grupo="${g.data}" style="--i:${gi}">
        <div class="fin-agenda-data"><span class="num">${dt.getDate()}</span>
          <span class="sem">${dt.toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "")}</span></div>
        <div class="fin-agenda-itens">
          ${g.itens.map((t, i) => finTransacaoItemHTML(atual, t, i, privado,
            { lote: finModoLote, selecionada: finLoteSel.has(t.id) })).join("")}
          <div class="fin-agenda-total"><span>Dia${pend ? " · pendente " + (privado ? "R$ •••" : (pend < 0 ? "−" : "+") + "R$ " + brl(Math.abs(pend))) : ""}</span>
            <b class="${total < 0 ? "despesa" : "receita"}">${privado ? "R$ •••" : finNumHTML("dia-" + g.data, total, "brl-sinal")}</b></div>
          ${corrido ? `<div class="fin-agenda-total"><span>Saldo${corrido.deltaPendente ? " · previsto " + (privado ? "R$ •••" : "R$ " + brl(corrido.previsto)) : ""}</span>
            <b>${privado ? "R$ •••" : finNumHTML("corrido-" + g.data, corrido.saldo, "brl-neg")}</b></div>` : ""}
        </div></section>`;
    }).join("");
    return `<div class="fin-agenda fin-cascata">${agenda}</div>`;
  };
  const totaisHTML = () => {
    const atual = financas();
    if (atual.configResumo.privadoAtivo) return "Oculto";
    const tot = finTotaisMes(atual, mes);
    return `<span>Receitas <strong class="receita">${finNumHTML("trans-receita", tot.receita)}</strong></span>
      <span>Despesas <strong class="despesa">${finNumHTML("trans-despesa", tot.despesa)}</strong></span>
      <span>Balanço <strong>${finNumHTML("trans-balanco", tot.balanco, "brl-neg")}</strong></span>`;
  };
  const filtrosAtivos = () => {
    const atual = financas();
    const lista = [];
    if (finFiltro !== "todas") lista.push(["tipo",
      { receita: "Receitas", despesa: "Despesas",
        transferencia: "Transferências", pendentes: "Pendentes" }[finFiltro]]);
    if (finContaFiltro) lista.push(["conta", finContaNome(atual, finContaFiltro)]);
    if (finSemContaFiltro) lista.push(["sem-conta", "Sem conta"]);
    if (finEstadoFiltro) lista.push(["estado",
      finEstadoFiltro === "pendente" ? "Pendentes" : "Efetivadas"]);
    if (finCategoriaFiltro)
      lista.push(["categoria", finCategoriaNome(atual, finCategoriaFiltro)]);
    if (finValorMinFiltro) lista.push(["min", "≥ R$ " + brl(finValorMinFiltro)]);
    if (finValorMaxFiltro) lista.push(["max", "≤ R$ " + brl(finValorMaxFiltro)]);
    if (finBuscaGlobal) lista.push(["global", "Tudo"]);
    return lista;
  };
  const chipsHTML = () => filtrosAtivos().map(([chave, rotulo]) =>
    `<button type="button" class="fin-chip-ativo" data-remover-filtro="${chave}">
      ${esc(rotulo)}<span aria-hidden="true"> ×</span></button>`).join("");
  const limparFiltro = chave => {
    if (chave === "tipo") finFiltro = "todas";
    else if (chave === "conta") finContaFiltro = "";
    else if (chave === "sem-conta") finSemContaFiltro = false;
    else if (chave === "estado") finEstadoFiltro = "";
    else if (chave === "categoria") finCategoriaFiltro = "";
    else if (chave === "min") finValorMinFiltro = 0;
    else if (chave === "max") finValorMaxFiltro = 0;
    else if (chave === "global") finBuscaGlobal = false;
  };
  const loteWrapHTML = () => (finModoLote ? `<div class="fin-lote-barra">
      <span id="fin-lote-conta">${finLoteSel.size} selecionada${finLoteSel.size === 1 ? "" : "s"}</span>
      ${[["categorizar", "Categorizar"], ["efetivar", "Efetivar"], ["tags", "Tags"],
         ["conta", "Conta"], ["ignorar", "Ignorar no orçamento"], ["excluir", "Excluir"]]
        .map(([acao, rotulo]) => `<button data-lote-acao="${acao}" ${finLoteSel.size ? "" : "disabled"}>${rotulo}</button>`).join("")}
      <button id="fin-lote-limpar">Limpar</button></div>` : "") +
    (finDesfazerLote ? `<div class="fin-lote-barra">
      <span>${esc(finDesfazerLote.rotulo)}</span>
      <button id="fin-lote-desfazer">Desfazer</button></div>` : "");
  const filtrosSalvosHTML = () => {
    const atual = financas();
    return atual.filtrosSalvos.length ? `<div class="capsulas fin-capsulas" id="fin-filtros-salvos">
      ${atual.filtrosSalvos.map(x => `<button data-filtro-salvo="${esc(x.id)}">${esc(x.nome)}</button>
        <button data-apagar-filtro="${esc(x.id)}" aria-label="Apagar filtro ${esc(x.nome)}">×</button>`).join("")}
    </div>` : "";
  };
  app.innerHTML = `
    ${finTopo(finContaFiltro ? "Extrato." : finSemContaFiltro ? "Sem conta." : "Transações.",
      finContaFiltro ? contaFiltroNome : "")}
    ${finContaFiltro ? `<div class="fin-extrato-topo">
      <span>Saldo <strong>${f.configResumo.privadoAtivo ? "R$ •••" :
        finNumHTML("extrato-saldo", finSaldoConta(f,
          f.contas.find(c => c.id === finContaFiltro) ||
          { saldoInicial: 0, id: finContaFiltro }), "brl-neg")}</strong></span>
      <button type="button" class="fin-botao-claro" id="fin-editar-conta">Editar conta</button>
    </div>` : ""}
    ${finMesNavHTML()}
    <div class="fin-cal-semana">${["D","S","T","Q","Q","S","S"].map(d => `<span>${d}</span>`).join("")}</div>
    <div class="fin-cal-grade">${celulas.join("")}</div>
    <div class="fin-agenda-topo">
      <div class="form fin-busca-form"><div>
        <label for="fin-busca">Buscar</label>
        <input id="fin-busca" autocomplete="off" value="${esc(finBusca)}">
      </div></div>
      <button type="button" class="fin-filtrar" id="fin-filtrar">
        Filtrar<span class="fin-filtrar-selo" id="fin-filtrar-selo" hidden></span></button>
      <button type="button" class="fin-filtrar ${finModoLote ? "on" : ""}" id="fin-modo-lote">
        ${finModoLote ? "Sair" : "Selecionar"}</button>
    </div>
    <div class="fin-chips-ativos" id="fin-chips-ativos"></div>
    <div class="fin-atalhos"><button type="button" class="fin-chip-ativo"
      id="fin-atalho-pendentes" aria-label="Pendentes">Pendentes</button></div>
    ${semCategoria ? `<button type="button" class="fin-fila-sem-categoria" id="fin-sem-categoria">
      ${semCategoria} sem categoria<span aria-hidden="true"> ›</span></button>` : ""}
    <div id="fin-lote-wrap">${loteWrapHTML()}</div>
    <div class="fin-totais-linha" id="fin-totais-linha">${totaisHTML()}</div>
    <div class="fin-selo-referencia">Vencimento · efetivadas</div>
    <div id="fin-resultado"></div>
    ${finVoltarHome}`;
  const listaInicial = calcularLista();
  if (!finDiaSel.startsWith(mes))
    finDiaSel = hojeISO.startsWith(mes) ? hojeISO : (listaInicial[0]?.data || mes + "-01");
  const atualizarLoteBarra = () => {
    const conta = $("#fin-lote-conta");
    if (conta) conta.textContent =
      finLoteSel.size + " selecionada" + (finLoteSel.size === 1 ? "" : "s");
    app.querySelectorAll("[data-lote-acao]").forEach(b =>
      b.disabled = !finLoteSel.size);
  };
  const atualizarResultado = (animar = true) => {
    const antes = finSnapshotNumeros();
    const resultado = $("#fin-resultado");
    if (!resultado) return;
    resultado.innerHTML = resultadoHTML(calcularLista());
    if (!animar) resultado.classList.add("fin-sem-cascata");
    else resultado.classList.remove("fin-sem-cascata");
    $("#fin-totais-linha").innerHTML = totaisHTML();
    const chips = $("#fin-chips-ativos");
    if (chips) {
      chips.innerHTML = chipsHTML();
      chips.querySelectorAll("[data-remover-filtro]").forEach(b =>
        b.addEventListener("click", () => {
          limparFiltro(b.dataset.removerFiltro); vibrar("leve");
          atualizarResultado();
        }));
    }
    const selo = $("#fin-filtrar-selo");
    if (selo) {
      const n = filtrosAtivos().length;
      selo.hidden = !n; selo.textContent = n || "";
    }
    ligarFinTransacoes(financas(), telaFinTransacoes, resultado,
      atualizarLoteBarra);
    /* segurar uma transação entra em lote com ela selecionada */
    resultado.querySelectorAll("[data-fin-transacao]").forEach(el => {
      let timer = null;
      el.addEventListener("pointerdown", () => {
        timer = setTimeout(() => {
          if (finModoLote) return;
          finModoLote = true;
          finLoteSel = new Set([el.dataset.finTransacao]);
          vibrar("medio");
          telaFinTransacoes();
        }, 450);
      });
      const cancelar = () => clearTimeout(timer);
      el.addEventListener("pointerup", cancelar);
      el.addEventListener("pointerleave", cancelar);
      el.addEventListener("pointercancel", cancelar);
    });
    finContarNumeros(antes);
  };
  const ligarLoteWrap = () => {
    const limpar = $("#fin-lote-limpar");
    if (limpar) limpar.addEventListener("click", () => {
      finLoteSel.clear();
      app.querySelectorAll(".fin-item-sel").forEach(el => {
        el.classList.remove("fin-item-sel");
        el.setAttribute("aria-pressed", "false");
        const check = el.querySelector(".fin-lote-check");
        if (check) { check.classList.remove("on"); check.textContent = ""; }
      });
      atualizarLoteBarra();
    });
    const desfazer = $("#fin-lote-desfazer");
    if (desfazer) desfazer.addEventListener("click", () => {
      if (!finDesfazerLote) return;
      const atual = financas();
      const ids = new Set(finDesfazerLote.antes.map(t => t.id));
      atual.transacoes = atual.transacoes.filter(t => !ids.has(t.id));
      atual.transacoes.push(...JSON.parse(JSON.stringify(finDesfazerLote.antes)));
      salvarFinancas(atual);
      finDesfazerLote = null;
      toast("Lote desfeito.");
      telaFinTransacoes();
    });
    const aplicarLote = (rotulo, mutar) => {
      const atual = financas();
      const antes = atual.transacoes.filter(t => finLoteSel.has(t.id));
      if (!antes.length) return;
      finDesfazerLote = { rotulo: rotulo + " · " + antes.length + " transação(ões)",
        antes: JSON.parse(JSON.stringify(antes)) };
      mutar(atual, antes);
      salvarFinancas(atual);
      finLoteSel.clear(); finModoLote = false;
      toast(rotulo + ".", "Dá pra desfazer na tela de Transações.");
      telaFinTransacoes();
    };
    app.querySelectorAll("[data-lote-acao]").forEach(b =>
      b.addEventListener("click", () => {
        const acao = b.dataset.loteAcao;
        if (acao === "categorizar") return; /* handler próprio abaixo */
        const atualF = financas();
        const sel = atualF.transacoes.filter(t => finLoteSel.has(t.id));
        if (!sel.length) return;
        const total = sel.reduce((x, t) => x + t.valor, 0);
        const previa = extra => subLinhasHTML([
          ...sel.slice(0, 12).map(t => [t.descricao || "Transação",
            "R$ " + brl(t.valor) + " · " + finDataBR(t.data)]),
          ...(sel.length > 12 ? [["…", sel.length - 12 + " a mais"]] : []),
          ["Total", "R$ " + brl(total)], ...(extra || [])]);
        if (acao === "efetivar") {
          const pend = sel.filter(t => t.status === "pendente");
          if (!pend.length) { toast("Nenhuma pendente selecionada."); return; }
          abrirSubPopup("Efetivar " + pend.length, caixa => {
            caixa.innerHTML = previa() + 
              `<button type="button" class="salvar dock-data-pronto" data-lote-confirma>Efetivar</button>`;
            caixa.onclick = e => {
              if (!e.target.closest("[data-lote-confirma]")) return;
              fecharSubPopup();
              aplicarLote("Lote efetivado", atual => {
                for (const t of atual.transacoes)
                  if (finLoteSel.has(t.id) && t.status === "pendente") {
                    t.status = "efetivada"; t.dataEfetivacao = t.dataVencimento;
                  }
              });
            };
          });
        } else if (acao === "ignorar") {
          aplicarLote("Ignorado no orçamento", atual => {
            for (const t of atual.transacoes)
              if (finLoteSel.has(t.id)) t.ignorarOrcamento = true;
          });
        } else if (acao === "excluir") {
          const comDivisao = sel.filter(t => (t.categoriasDivisao || []).length).length;
          abrirSubPopup("Excluir " + sel.length, caixa => {
            caixa.innerHTML = previa(comDivisao
              ? [["Com divisão multicategorias", String(comDivisao)]] : []) +
              subNotaHTML("Desfazer disponível") +
              `<button type="button" class="salvar dock-data-pronto" data-lote-confirma>Excluir</button>`;
            caixa.onclick = e => {
              if (!e.target.closest("[data-lote-confirma]")) return;
              fecharSubPopup();
              aplicarLote("Lote excluído", atual => {
                atual.transacoes = atual.transacoes.filter(t => !finLoteSel.has(t.id));
              });
            };
          });
        } else if (acao === "tags") {
          abrirSubPopup("Tags do lote", caixa => {
            caixa.innerHTML = previa() + subRotuloHTML("Adicionar tags (separadas por vírgula)") +
              `<div class="sub-criar"><input id="fl-tags" autocomplete="off" aria-label="mercado, casa"></div>` +
              `<button type="button" class="salvar dock-data-pronto" data-lote-confirma>Aplicar tags</button>`;
            caixa.onclick = e => {
              if (!e.target.closest("[data-lote-confirma]")) return;
              const novas = caixa.querySelector("#fl-tags").value.split(",")
                .map(x => x.trim().replace(/^#/, "")).filter(Boolean);
              if (!novas.length) { toast("Informe ao menos uma tag."); return; }
              fecharSubPopup();
              aplicarLote("Tags aplicadas", atual => {
                for (const t of atual.transacoes)
                  if (finLoteSel.has(t.id))
                    t.tags = [...new Set([...(t.tags || []), ...novas])];
              });
            };
          });
        } else if (acao === "conta") {
          if (sel.some(t => t.tipo === "transferencia")) {
            toast("Transferência fora do lote de conta.", "Origem e destino mudam uma a uma."); return;
          }
          const contas = finContasAtivas(atualF);
          if (!contas.length) { toast("Nenhuma conta ativa."); return; }
          abrirSubPopup("Conta do lote", caixa => {
            caixa.innerHTML = previa() + subGrupoHTML(
              contas.map(c => [c.id, c.nome]), "", "lote-conta");
            caixa.onclick = e => {
              const op = e.target.closest("[data-lote-conta]");
              if (!op) return;
              const contaId = op.dataset.loteConta;
              fecharSubPopup();
              aplicarLote("Conta do lote trocada", atual => {
                for (const t of atual.transacoes)
                  if (finLoteSel.has(t.id)) t.contaId = contaId;
              });
            };
          });
        }
      }));
    const categorizar = app.querySelector('[data-lote-acao="categorizar"]');
    if (categorizar) categorizar.addEventListener("click", () => {
      const atualF = financas();
      const selecionadas = atualF.transacoes.filter(t => finLoteSel.has(t.id));
      const tipos = new Set(selecionadas.map(t => t.tipo));
      if (tipos.size !== 1 || tipos.has("transferencia")) {
        toast("Lote de um tipo só.", "Selecione só despesas ou só receitas."); return;
      }
      const tipoLote = selecionadas[0].tipo;
      const cats = atualF.categorias.filter(c => c.tipo === tipoLote && !c.arquivada);
      if (!cats.length) { toast("Nenhuma categoria ainda.", "Crie uma em Categorias primeiro."); return; }
      const totalLote = selecionadas.reduce((x, t) => x + t.valor, 0);
      abrirFolha(`
        <div class="folha-topo"><div><div class="kick">Finanças · Lote</div>
        <div class="folha-titulo">Categorizar ${selecionadas.length}.</div></div></div>
        <div class="dock-linhas">
          <button type="button" class="dock-linha" id="fl-previa">
            <span>Prévia do lote</span><strong>R$ ${brl(totalLote)}</strong></button>
        </div>
        <div class="form">${seletorHTML("fl-categoria",
          "Categoria · " + (tipoLote === "receita" ? "Receita" : "Despesa"),
          finOpcoesCategoria(atualF, tipoLote), cats[0].id, FIN_SELETOR_CATEGORIA)}</div>
        <button class="salvar" id="fl-aplicar">Aplicar</button>`, () => {
        finAoCriarCategoria = paiId =>
          abrirFormCategoria("", tipoLote, paiId, telaFinTransacoes);
        $("#fl-previa").addEventListener("click", () => {
          abrirSubPopup("Prévia do lote", caixa => {
            const comDivisao = selecionadas.filter(t =>
            (t.categoriasDivisao || []).length).length;
          caixa.innerHTML = subLinhasHTML([
              ...selecionadas.map(t => [t.descricao || "Transação", "R$ " + brl(t.valor)]),
              ["Total", "R$ " + brl(totalLote)],
              ...(comDivisao ? [["Divisão apagada ao categorizar", comDivisao + " transação(ões)"]] : [])
            ]) + (comDivisao ? subNotaHTML("Divisão apagada · desfazer disponível") : "") + subProntoHTML();
            caixa.onclick = e => {
              if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
            };
          });
        });
        $("#fl-aplicar").addEventListener("click", () => {
          const categoriaId = $("#fl-categoria").value;
          fecharFolha();
          aplicarLote("Lote categorizado", atual => {
            atual.transacoes.forEach(t => {
              if (finLoteSel.has(t.id)) { t.categoriaId = categoriaId; t.categoriasDivisao = []; }
            });
          });
        });
      }, null, { classe: "dock-area" });
    });
  };
  const abrirFiltrar = () => {
    abrirSubPopup("Filtrar", caixa => {
      const atual = financas();
      const grupo = (titulo, opcoes, valorAtual, atributo) =>
        subRotuloHTML(titulo) + `<div class="capsulas fin-capsulas">` +
        opcoes.map(([v, r]) => `<button type="button" data-${atributo}="${esc(v)}"
          class="${String(v) === String(valorAtual) ? "on" : ""}">${esc(r)}</button>`).join("") +
        `</div>`;
      const cats = [["", "Todas"],
        ...finOpcoesCategoria(atual, "despesa"),
        ...finOpcoesCategoria(atual, "receita")];
      caixa.innerHTML =
        grupo("Tipo", [["todas", "Todas"], ["receita", "Receitas"],
          ["despesa", "Despesas"], ["transferencia", "Transferências"],
          ["pendentes", "Pendentes"]], finFiltro, "f-tipo") +
        grupo("Conta", [["", "Todas as contas"],
          ...finContasAtivas(atual).map(c => [c.id, c.nome])],
          finContaFiltro, "f-conta") +
        grupo("Estado", [["", "Todas"], ["efetivada", "Efetivadas"],
          ["pendente", "Pendentes"]], finEstadoFiltro, "f-estado") +
        subRotuloHTML("Categoria") +
        `<div class="fin-filtro-categorias">${cats.map(([v, r, meta]) =>
          `<button type="button" data-f-categoria="${esc(v)}"
            class="${meta && !meta.principal ? "sub" : ""} ${v === finCategoriaFiltro ? "on" : ""}">
            ${meta ? meta.simboloHTML : ""}<span>${esc(r)}</span></button>`).join("")}</div>` +
        subRotuloHTML("Valor") +
        `<div class="form-dupla">
          <div><label for="f-valor-min">Mínimo</label>
            <input id="f-valor-min" inputmode="decimal" autocomplete="off"
              value="${finValorMinFiltro ? brl(finValorMinFiltro) : ""}"></div>
          <div><label for="f-valor-max">Máximo</label>
            <input id="f-valor-max" inputmode="decimal" autocomplete="off"
              value="${finValorMaxFiltro ? brl(finValorMaxFiltro) : ""}"></div>
        </div>` +
        grupo("Período", [["mes", "Este mês"], ["tudo", "Tudo"]],
          finBuscaGlobal ? "tudo" : "mes", "f-escopo") +
        (atual.filtrosSalvos.length ? subRotuloHTML("Salvos") +
          `<div class="capsulas fin-capsulas">${atual.filtrosSalvos.map(x =>
            `<button type="button" data-f-salvo="${esc(x.id)}">${esc(x.nome)}</button>
             <button type="button" data-f-apagar-salvo="${esc(x.id)}"
               aria-label="Apagar filtro ${esc(x.nome)}">×</button>`).join("")}</div>` : "") +
        `<div class="dock-linhas">
          <button type="button" class="dock-linha" data-f-salvar>
            <span>Filtro atual</span><strong>Salvar</strong></button>
          <button type="button" class="dock-linha" data-f-limpar>
            <span>Filtros</span><strong>Limpar</strong></button>
        </div>` + subProntoHTML();
      const marcar = (atributo, valor) =>
        caixa.querySelectorAll("[data-" + atributo + "]").forEach(b =>
          b.classList.toggle("on", b.dataset[
            atributo.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] === String(valor)));
      caixa.querySelector("#f-valor-min").addEventListener("input", e => {
        finValorMinFiltro = parseValor(e.target.value) || 0;
        atualizarResultado();
      });
      caixa.querySelector("#f-valor-max").addEventListener("input", e => {
        finValorMaxFiltro = parseValor(e.target.value) || 0;
        atualizarResultado();
      });
      caixa.onclick = e => {
        const tipo = e.target.closest("[data-f-tipo]");
        if (tipo) { finFiltro = tipo.dataset.fTipo; marcar("f-tipo", finFiltro);
          vibrar("leve"); atualizarResultado(); return; }
        const conta = e.target.closest("[data-f-conta]");
        if (conta) { finContaFiltro = conta.dataset.fConta;
          if (finContaFiltro) finSemContaFiltro = false;
          marcar("f-conta", finContaFiltro);
          vibrar("leve"); atualizarResultado(); return; }
        const estado = e.target.closest("[data-f-estado]");
        if (estado) { finEstadoFiltro = estado.dataset.fEstado;
          marcar("f-estado", finEstadoFiltro);
          vibrar("leve"); atualizarResultado(); return; }
        const cat = e.target.closest("[data-f-categoria]");
        if (cat) { finCategoriaFiltro = cat.dataset.fCategoria;
          marcar("f-categoria", finCategoriaFiltro);
          vibrar("leve"); atualizarResultado(); return; }
        const escopo = e.target.closest("[data-f-escopo]");
        if (escopo) { finBuscaGlobal = escopo.dataset.fEscopo === "tudo";
          marcar("f-escopo", escopo.dataset.fEscopo);
          vibrar("leve"); atualizarResultado(); return; }
        const salvo = e.target.closest("[data-f-salvo]");
        if (salvo) {
          const x = financas().filtrosSalvos.find(y => y.id === salvo.dataset.fSalvo);
          if (!x) return;
          finFiltro = x.filtro; finBusca = x.termo;
          finContaFiltro = x.contaId; finBuscaGlobal = x.global;
          finCategoriaFiltro = x.categoriaId || "";
          finEstadoFiltro = x.estado || "";
          finValorMinFiltro = x.valorMin || 0;
          finValorMaxFiltro = x.valorMax || 0;
          finSemContaFiltro = false;
          fecharSubPopup(); telaFinTransacoes(); return;
        }
        const apagarSalvo = e.target.closest("[data-f-apagar-salvo]");
        if (apagarSalvo) {
          const a = financas();
          a.filtrosSalvos = a.filtrosSalvos
            .filter(x => x.id !== apagarSalvo.dataset.fApagarSalvo);
          salvarFinancas(a); vibrar("leve"); abrirFiltrar(); return;
        }
        if (e.target.closest("[data-f-salvar]")) {
          const a = financas();
          const nome = [finFiltro === "todas" ? "" : finFiltro, finBusca.trim(),
            finContaNome(a, finContaFiltro),
            finCategoriaNome(a, finCategoriaFiltro),
            finEstadoFiltro].filter(Boolean).join(" · ") || "Filtro";
          a.filtrosSalvos.push({ id: uid(), nome, filtro: finFiltro,
            termo: finBusca, contaId: finContaFiltro, global: finBuscaGlobal,
            categoriaId: finCategoriaFiltro, estado: finEstadoFiltro,
            valorMin: finValorMinFiltro, valorMax: finValorMaxFiltro });
          salvarFinancas(a); vibrar("leve");
          toast("Filtro salvo.", nome); abrirFiltrar(); return;
        }
        if (e.target.closest("[data-f-limpar]")) {
          finFiltro = "todas"; finContaFiltro = ""; finSemContaFiltro = false;
          finEstadoFiltro = ""; finCategoriaFiltro = "";
          finValorMinFiltro = 0; finValorMaxFiltro = 0; finBuscaGlobal = false;
          vibrar("leve"); atualizarResultado(); abrirFiltrar(); return;
        }
        if (e.target.closest("[data-sub-pronto]")) {
          vibrar("leve"); fecharSubPopup();
        }
      };
    });
  };
  atualizarResultado(false);
  app.querySelectorAll("[data-fin-dia]").forEach(b =>
    b.addEventListener("click", () => {
      const jaSel = finDiaSel === b.dataset.finDia;
      finDiaSel = b.dataset.finDia; vibrar("leve");
      app.querySelectorAll(".fin-cal-dia.sel").forEach(e => e.classList.remove("sel"));
      b.classList.add("sel");
      app.querySelectorAll(".fin-agenda-grupo.sel").forEach(e => e.classList.remove("sel"));
      const grupo = app.querySelector(`[data-fin-grupo="${finDiaSel}"]`);
      if (grupo) {
        grupo.classList.add("sel");
        grupo.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (jaSel) {
        /* segundo toque no dia vazio: lançar já datado nele */
        abrirOpcoesNovaTransacao(telaFinTransacoes, b,
          { ...finContextoLancamento(), data: finDataBR(finDiaSel) });
      }
    }));
  ligarFinMesNav(telaFinTransacoes);
  $("#fin-filtrar").addEventListener("click", abrirFiltrar);
  const atalhoPendentes = $("#fin-atalho-pendentes");
  const pintarAtalho = () => atalhoPendentes.classList
    .toggle("on", finFiltro === "pendentes");
  pintarAtalho();
  atalhoPendentes.addEventListener("click", () => {
    finFiltro = finFiltro === "pendentes" ? "todas" : "pendentes";
    vibrar("leve"); pintarAtalho(); atualizarResultado();
  });
  const filaSemCategoria = $("#fin-sem-categoria");
  if (filaSemCategoria) filaSemCategoria.addEventListener("click", () => {
    const atual = financas();
    finModoLote = true; finBuscaGlobal = true;
    finLoteSel = new Set(atual.transacoes
      .filter(t => t.tipo !== "transferencia" && !t.objetivoId && !t.categoriaId)
      .map(t => t.id));
    vibrar("leve");
    telaFinTransacoes();
  });
  const editarConta = $("#fin-editar-conta");
  if (editarConta) editarConta.addEventListener("click", () =>
    abrirFormConta(finContaFiltro, telaFinTransacoes));
  $("#fin-modo-lote").addEventListener("click", e => {
    finModoLote = !finModoLote;
    if (!finModoLote) finLoteSel.clear();
    e.currentTarget.classList.toggle("on", finModoLote);
    e.currentTarget.textContent = finModoLote ? "Sair" : "Selecionar";
    $("#fin-lote-wrap").innerHTML = loteWrapHTML();
    ligarLoteWrap();
    atualizarResultado();
  });
  ligarLoteWrap();
  definirFab({ id: "fin-criar-transacao", classe: "fin-resumo-mais", popup: true,
    rotulo: "Nova transação",
    acao: e => abrirOpcoesNovaTransacao(telaFinTransacoes, e.currentTarget) });
  let buscaTimer = null;
  $("#fin-busca").addEventListener("input", e => {
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => {
      finBusca = e.target.value;
      atualizarResultado();
    }, 200);
  });
}
/* Acesso rápido de Finanças: três pontos; as opções nascem do botão,
   subindo em cascata acima dele, sem folha nem pop-up solto. Receita
   branca com +, despesa preta com traço branco e transferência preta com
   setas e borda amarelas. */
/* v123: contexto da página entra no lançamento — conta filtrada, dia
   selecionado, filtro pendentes/receita/despesa, mês em foco */
function finContextoLancamento() {
  const mes = finMesFoco();
  const data = finDiaSel && finDiaSel.startsWith(mes) ? finDiaSel
    : mes === finMesAtual() ? diaChave() : mes + "-01";
  return { contaId: finContaFiltro || undefined, data: finDataBR(data),
    status: finFiltro === "pendentes" ? "pendente" : undefined,
    tipo: ["receita", "despesa", "transferencia"].includes(finFiltro) ? finFiltro : undefined };
}
function abrirOpcoesNovaTransacao(aoMudar = telaFinTransacoes, origem = null, contexto = null) {
  const ctx = contexto || finContextoLancamento();
  /* filtro já diz o tipo: direto no pop-up, sem escolher de novo */
  if (ctx.tipo) { abrirFormTransacao("", aoMudar, { ...ctx }); return; }
  document.querySelector(".fin-rapido")?.remove();
  const opcoes = [
    ["transferencia", "Transferência", 2,
      `<svg viewBox="0 0 30 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h20M18 2l5 5-5 5"/><path d="M27 17H7M12 12l-5 5 5 5"/></svg>`],
    ["despesa", "Despesa", 1,
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>`],
    ["receita", "Receita", 0,
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`]
  ];
  /* frequentes ja nas opcoes (4 toques): loja recente traz titulo,
     categoria e conta; falta so o valor e o ok */
  const frequentesOpcoes = finLojasRecentes(financas(), "despesa", 6)
    .filter(t => t.categoriaId && t.status !== "pendente").slice(0, 3);
  const camada = document.createElement("div");
  camada.className = "fin-rapido";
  camada.innerHTML = `
    <button class="fin-rapido-veu" aria-label="Fechar opções"></button>
    <div class="fin-rapido-opcoes" role="menu" aria-label="Tipo de lançamento">
      ${frequentesOpcoes.map((t, i) => `
        <button type="button" role="menuitem" class="fin-rapido-frequente"
          data-fin-frequente="${esc(t.id)}" style="--ordem:${3 + i};--volta:0">
          <span class="fin-rapido-nome">${esc(t.descricao)}</span>
        </button>`).join("")}
      ${opcoes.map(([tipo, nome, ordem, icone]) => `
        <button type="button" role="menuitem" class="fin-rapido-opcao ${tipo}"
          data-fin-nova-tipo="${tipo}" style="--ordem:${ordem};--volta:${2 - ordem}">
          <span class="fin-rapido-nome">${nome}</span>
          <span class="fin-rapido-disco" aria-hidden="true">${icone}</span>
        </button>`).join("")}
    </div>
    <button class="fin-rapido-fechar acesso-rapido" aria-label="Fechar opções">
      ${iconeTresPontos()}
      <svg class="fin-rapido-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
    </button>`;
  document.body.appendChild(camada);
  const fecharBotao = camada.querySelector(".fin-rapido-fechar");
  const opcoesEl = camada.querySelector(".fin-rapido-opcoes");
  const rect = origem?.getBoundingClientRect();
  const largura = innerWidth, altura = innerHeight;
  const centroX = rect ? (rect.width > 90 ? rect.right - 30 : rect.left + rect.width / 2) : largura - 50;
  const centroY = rect ? rect.top + rect.height / 2 : altura - 84;
  const tamanho = rect && rect.width <= 90 ? Math.max(56, Math.min(64, rect.width)) : 60;
  fecharBotao.style.width = fecharBotao.style.height = tamanho + "px";
  fecharBotao.style.left = (centroX - tamanho / 2) + "px";
  fecharBotao.style.top = (centroY - tamanho / 2) + "px";
  opcoesEl.style.right = Math.max(12, largura - (centroX + 29)) + "px";
  opcoesEl.style.bottom = Math.max(12, altura - centroY + tamanho / 2 + 16) + "px";
  origem?.setAttribute("aria-expanded", "true");
  /* o FAB original some sob o clone (nada de botão dobrado) */
  if (origem) origem.style.visibility = "hidden";
  document.body.classList.add("fin-rapido-aberto");
  vibrar("leve");
  requestAnimationFrame(() => requestAnimationFrame(() => camada.classList.add("on")));
  let fechando = false, escolhendo = false;
  const fechar = (depois = null) => {
    if (fechando) return;
    fechando = true;
    camada.classList.add("fechando");
    camada.classList.remove("on");
    origem?.setAttribute("aria-expanded", "false");
    document.body.classList.remove("fin-rapido-aberto");
    setTimeout(() => {
      camada.remove();
      if (origem) origem.style.visibility = "";
      depois?.();
    }, 230);
  };
  camada.querySelector(".fin-rapido-veu").addEventListener("click", () => fechar());
  fecharBotao.addEventListener("click", () => fechar());
  camada.addEventListener("keydown", e => { if (e.key === "Escape") fechar(); });
  camada.querySelectorAll("[data-fin-frequente]").forEach(botao =>
    botao.addEventListener("click", () => {
      if (escolhendo || fechando) return;
      const t = frequentesOpcoes.find(x => x.id === botao.dataset.finFrequente);
      if (!t) return;
      escolhendo = true;
      vibrar("leve");
      fechar();
      abrirFormTransacao("", aoMudar, { ...ctx, tipo: "despesa",
        descricao: t.descricao, categoriaId: t.categoriaId,
        contaId: t.contaId || ctx.contaId });
    }));
  camada.querySelectorAll("[data-fin-nova-tipo]").forEach(botao =>
    botao.addEventListener("click", () => {
      if (escolhendo || fechando) return;
      escolhendo = true;
      botao.classList.add("escolhida");
      camada.querySelectorAll("[data-fin-nova-tipo]").forEach(outro =>
        outro.classList.toggle("apagada", outro !== botao));
      vibrar("leve");
      const tipo = botao.dataset.finNovaTipo;
      /* v131 item 1: o pop-up monta/abre EM PARALELO ao fechamento
         das opções — sem os 170+340ms de espera que faziam ~1s até
         assentar. A camada desvanece por cima, sem bloquear toque. */
      fechar();
      abrirFormTransacao("", aoMudar, { ...ctx, tipo });
    }));
  /* sem foco programado: nada rouba o foco 360ms depois */
}
/* Cupom NFC-e: QR -> SEFAZ -> itens, mecânico no aparelho, sem token. */
function cupomNumero(txt){const m=String(txt||"").replace(/\./g,"").replace(",",".").match(/-?\d+(?:\.\d+)?/);return m?Number(m[0]):NaN}
function cupomDadosQR(texto){
  const bruto=String(texto||"").trim();let chave=(bruto.match(/\b\d{44}\b/)||[])[0]||"";
  let total=NaN,data="";
  try{const u=new URL(bruto);const par=(u.searchParams.get("p")||"").split("|");
    if(/^\d{44}$/.test(par[0]||""))chave=par[0];
    if(par[3]&&/^\d{1,2}$/.test(par[3])&&chave.length===44)
      data="20"+chave.slice(2,4)+"-"+chave.slice(4,6)+"-"+String(Number(par[3])).padStart(2,"0");
    if(par[4])total=cupomNumero(par[4]);}catch(e){}
  return {bruto,chave,total,data};
}
function cupomParseHTML(html,qr){
  const doc=new DOMParser().parseFromString(html,"text/html");
  const texto=(doc.body?doc.body.innerText:doc.documentElement.textContent||"").replace(/\u00a0/g," ");
  const limpo=x=>String(x||"").replace(/\s+/g," ").trim();
  let emitente=limpo(doc.querySelector(".txtTopo,.emitente,#u20,.txtCenter")?.textContent);
  if(!emitente){const m=texto.match(/Emitente[:\s]+([^\n]{3,80})/i);emitente=m?limpo(m[1]):""}
  const itens=[];
  const linhasCupom=doc.querySelectorAll("table tr").length
    ? doc.querySelectorAll("table tr") : doc.querySelectorAll(".item,li");
  linhasCupom.forEach(linha=>{
    const t=limpo(linha.textContent);if(!/R\$\s*[\d.]+,\d{2}/.test(t))return;
    const nome=limpo(linha.querySelector(".txtTit,.descricao,.nome")?.textContent)||limpo(t.split(/Qtde|Qtd|UN:|Vl\.|R\$/i)[0]);
    const valores=[...t.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map(m=>cupomNumero(m[1]));
    const qtdM=t.match(/(?:Qtde|Qtd)[:\s]*([\d.,]+)/i);
    const unM=t.match(/UN[:\s]*([A-Za-z]{1,4})/i);
    if(nome&&nome.length>2&&valores.length&&!/total|subtotal|troco|pagamento/i.test(nome))
      itens.push({nome,quantidade:qtdM?cupomNumero(qtdM[1]):1,
        unidade:unM?unM[1].toLowerCase():"",valor:valores[valores.length-1]});
  });
  const unicos=itens; /* repetido legítimo fica: 2x o mesmo produto é compra, não duplicidade */
  let total=qr.total;
  const tm=texto.match(/Valor(?:\s+total)?(?:\s+a\s+pagar)?[:\s]*R\$\s*([\d.]+,\d{2})/i)||texto.match(/TOTAL[:\s]*R\$\s*([\d.]+,\d{2})/i);
  if(tm)total=cupomNumero(tm[1]);
  if(!isFinite(total)&&unicos.length)total=unicos.reduce((a,i)=>a+i.valor,0);
  let data=qr.data;const dm=texto.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if(dm)data=dm[3]+"-"+dm[2]+"-"+dm[1];
  const cpfNaNota=/CPF\s*(?:do\s*)?(?:consumidor|destinat[aá]rio)?[:\s]*\d{3}\.?\d{3}\.?\d{3}-?\d{2}/i.test(texto)
    ||/consumidor\s+identificado/i.test(texto);
  return {emitente,itens:unicos,total,data,chave:qr.chave,link:qr.bruto,
    estado:"lida",cpfNaNota,lidaEm:Date.now()};
}
async function cupomConsultar(texto){
  const qr=cupomDadosQR(texto);
  if(!qr.chave&&!/^https?:\/\//i.test(qr.bruto))throw new Error("QR sem chave de acesso.");
  let url="https://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p="+encodeURIComponent(qr.chave+"|2|1");
  if(/^https?:\/\//i.test(qr.bruto)){
    /* QR/link colado só busca na SEFAZ: https em domínio .gov.br.
       Link de outro host não vira requisição da rede dele. */
    let u; try{u=new URL(qr.bruto)}catch(e){throw new Error("Link do cupom inválido.")}
    if(u.protocol!=="https:"||!(u.hostname==="gov.br"||u.hostname.endsWith(".gov.br")))
      throw new Error("Este link não é da SEFAZ. Cole o link oficial do cupom.");
    url=u.href;
  }
  const r=await fetchComPrazo(url,{credentials:"omit",redirect:"follow"},12000);
  if(!r.ok)throw new Error("SEFAZ respondeu "+r.status+".");
  const html=await r.text();
  if(html.length>2000000)throw new Error("A SEFAZ devolveu uma página grande demais.");
  const dados=cupomParseHTML(html,qr);
  if(!dados.itens.length&&!isFinite(dados.total))throw new Error("A SEFAZ não devolveu os itens ainda.");
  return dados;
}

/* Nota pendente: guarda link/chave e tenta de novo em 10 min, sem token.
   Sobrevive a fechar o app: proximaTentativa fica salvo na transação e
   a varredura roda na abertura e a cada minuto. */
async function cupomRetentarPendentes(){
  let f;try{f=financas()}catch(e){return}
  const agora=Date.now();let mudou=false;
  for(const t of f.transacoes){
    const c=t.cupom;
    if(!c||c.estado!=="pendente"||c.desistiu||!c.link||(c.proximaTentativa||0)>agora)continue;
    try{const dados=await cupomConsultar(c.link);
      t.cupom={...c,...dados,estado:"lida",tentativas:(c.tentativas||0)+1};
      if(!t.descricao&&dados.emitente)t.descricao=dados.emitente;
      if(!(t.itens||[]).length&&dados.itens.length)
        t.itens=dados.itens.map(i=>({...i,categoriaId:"",
          precoUnitario:i.quantidade?i.valor/i.quantidade:i.valor}));
      mudou=true;
      const dif=isFinite(dados.total)?Math.round((dados.total-t.valor)*100)/100:0;
      toast("Nota fiscal lida.",(dados.emitente||"Itens guardados na despesa.")+
        (dif?" Valor da nota difere R$ "+brl(dif)+" do lançamento; confira.":""));
    }catch(e){
      const tentativas=(c.tentativas||0)+1;
      /* teto de tentativas com espera crescente; depois desiste e
         avisa, sem gastar rede/bateria para sempre */
      t.cupom=tentativas>=8
        ? {...c,tentativas,estado:"falhou",desistiu:true,proximaTentativa:0}
        : {...c,tentativas,
            proximaTentativa:agora+Math.min(10*60*1000*2**(tentativas-1),6*60*60*1000)};
      mudou=true;
      if(tentativas>=8)toast("Não li a nota fiscal.",
        "Parei de tentar sozinho. Abra a despesa e tente de novo pelo QR.");
    }
  }
  if(mudou)salvarFinancas(f);
}
setTimeout(cupomRetentarPendentes,4000);
setInterval(cupomRetentarPendentes,60*1000);
/* lançamento rápido (renovação Cofre): frequentes por uso dele,
   memória de loja/Pix confirmável — sugere marcado, nunca em silêncio */
function finCategoriasFrequentes(f, tipo, limite = 8) {
  const pontos = new Map();
  f.transacoes.forEach((t, i) => {
    if (t.tipo !== tipo) return;
    const ids = new Set();
    if (t.categoriaId) ids.add(t.categoriaId);
    for (const d of t.categoriasDivisao || []) ids.add(d.categoriaId);
    for (const id of ids)
      pontos.set(id, (pontos.get(id) || 0) + 10 + i / Math.max(1, f.transacoes.length));
  });
  const arquivada = c => c.arquivada ||
    (c.paiId && (f.categorias.find(p => p.id === c.paiId) || {}).arquivada);
  return f.categorias
    .filter(c => c.tipo === tipo && !arquivada(c) && pontos.has(c.id))
    .sort((a, b) => pontos.get(b.id) - pontos.get(a.id))
    .slice(0, limite);
}
function finMemoriaLoja(f, tipo, texto) {
  const alvo = finNorm(texto || "").trim();
  if (!alvo) return null;
  for (let i = f.transacoes.length - 1; i >= 0; i--) {
    const t = f.transacoes[i];
    if (t.tipo !== tipo || t.objetivoId) continue;
    if (finNorm(t.descricao).trim() === alvo ||
        finNorm(t.descricaoPix).trim() === alvo)
      return { categoriaId: t.categoriaId || "", contaId: t.contaId || "",
        descricao: t.descricao || "" };
  }
  return null;
}
function finLojasRecentes(f, tipo, limite = 5) {
  const vistos = new Map();
  for (let i = f.transacoes.length - 1; i >= 0 && vistos.size < limite; i--) {
    const t = f.transacoes[i];
    if (t.tipo !== tipo || !t.descricao || t.objetivoId) continue;
    const chave = finNorm(t.descricao).trim();
    if (!vistos.has(chave)) vistos.set(chave, t);
  }
  return [...vistos.values()];
}
/* próximas ocorrências da recorrência (prévia antes de salvar) */
function finProximasOcorrencias(dataISO, periodo, vezes, total, parcelada) {
  if (!dataISO) return [];
  const ancora = Number(dataISO.slice(8, 10));
  const centavos = Math.round((total || 0) * 100);
  return Array.from({ length: Math.min(3, Math.max(1, vezes)) }, (_, i) => ({
    data: finDataSomarPeriodo(dataISO, periodo, i, ancora),
    valor: parcelada && vezes > 0
      ? (Math.floor(centavos / vezes) + (i < centavos % vezes ? 1 : 0)) / 100
      : total || 0
  }));
}
function abrirFormTransacao(id, aoMudar = telaFinTransacoes, rascunho = null) {
  const f = financas();
  const trans = f.transacoes.find(t => t.id === id) || null;
  let tipo = rascunho?.tipo || (trans ? trans.tipo : "despesa");
  let status = rascunho?.status || (trans ? trans.status : "efetivada");
  let recorrencia = "nao"; let cupom = rascunho?.cupom || (trans ? trans.cupom : null);
  let efetivacaoAutomatica = rascunho?.efetivacaoAutomatica ??
    (trans ? trans.efetivacaoAutomatica !== false : true);
  let escopoSerie = "esta";
  let salvarContinuar = false;
  let categoriaSugerida = false, contaSugerida = false;
  let salvarAposCategoria = false;
  let comprovante = rascunho?.comprovante || (trans ? trans.comprovante : null);
  let hora = rascunho?.hora ?? (trans ? (trans.hora || "") : "");
  const contaPadrao = finContasAtivas(f).find(c => c.padrao) ||
    finContasAtivas(f)[0] || null;
  const catArquivada = c => c.arquivada ||
    (c.paiId && (f.categorias.find(p => p.id === c.paiId) || {}).arquivada);
  /* categoria obrigatória (receita/despesa): sem categoria não salva */
  const opcoesCategoria = () => finOpcoesCategoria(f, tipo,
    { vazio: "Escolha a categoria", incluirId: trans ? trans.categoriaId : "" });
  const opcoesConta = [["", "Sem conta"],
    ...f.contas.filter(c => !c.arquivada ||
        (trans && (trans.contaId === c.id || trans.contaDestinoId === c.id)))
      .map(c => [c.id, c.nome + (c.arquivada ? " · arquivada" : "")])];
  const rotuloStatus = () => tipo === "receita"
    ? [["efetivada", "Recebido"], ["pendente", "A receber"]]
    : tipo === "despesa" ? [["efetivada", "Pago"], ["pendente", "A pagar"]]
    : [["efetivada", "Efetivada"], ["pendente", "Pendente"]];
  const tituloTipo = () => tipo === "receita" ? "Nova receita."
    : tipo === "despesa" ? "Nova despesa." : "Nova transferência.";
  /* cabeçalho do dock igual ao mockup aprovado (sem pontinho):
     ponto do tipo + nome, título em duas linhas, valor à direita e
     chips categoria/conta/data/QR. Arrastar pra cima maximiza. */
  const corTipo = () => tipo === "receita" ? "#34d399"
    : tipo === "transferencia" ? "#ffd60a" : "#ff5a4e";
  const nomeTipo = () => tipo === "receita" ? "Receita"
    : tipo === "transferencia" ? "Transferência" : "Despesa";
  const tituloDock = () => trans ? "Editar<br>transação"
    : tipo === "receita" ? "Nova<br>receita"
    : tipo === "transferencia" ? "Nova<br>transferência" : "Nova<br>despesa";
  const valorInicial = parseValor(rascunho?.valor ??
    (trans ? brl(trans.valorBase ?? trans.valor) : "")) || 0;
  const itensTexto = (rascunho?.itensTexto ?? (trans ? (trans.itens || []).map(i =>
    [i.nome, i.quantidade + (i.unidade ? " " + i.unidade : ""), brl(i.valor),
     i.categoriaId ? finCategoriaNome(f, i.categoriaId) : ""].join(" | ")).join("\n") : ""));
  const divisaoInicial = rascunho?.categoriasDivisao ||
    (trans ? (trans.categoriasDivisao || []) : []);
  const [valorInteiro, valorCentavos] = brl(valorInicial).split(",");
  /* v131 itens 2/3/5: abertura monta SÓ o dock + teclado no slot
     reservado + estado oculto com os valores. O formulário completo
     (seções, reembolso com 30 opções, cupom com <video>) monta sob
     demanda: primeiro toque que precisa dele ou idle após assentar.
     Salvar/detalhes/itens/divisão/recorrência chamam
     garantirFormulario() antes de ler os campos. */
  const inicial = {
    descricao: rascunho?.descricao ?? (trans ? trans.descricao : ""),
    valor: rascunho?.valor ?? (trans ? brl(trans.valorBase ?? trans.valor) : ""),
    categoriaId: rascunho?.categoriaId ?? (trans ? trans.categoriaId : ""),
    contaId: rascunho?.contaId ?? (trans ? trans.contaId : (contaPadrao ? contaPadrao.id : "")),
    contaDestinoId: rascunho?.contaDestinoId ?? (trans ? trans.contaDestinoId : ""),
    data: rascunho?.data ?? finDataBR(trans ? trans.data : diaChave()),
    dataLancamento: rascunho?.dataLancamento ?? finDataBR(trans ? trans.dataLancamento : diaChave()),
    dataEfetivacao: rascunho?.dataEfetivacao ?? (trans && trans.dataEfetivacao ? finDataBR(trans.dataEfetivacao) : ""),
    descricaoPix: rascunho?.descricaoPix ?? (trans ? trans.descricaoPix : ""),
    tags: rascunho?.tags ?? (trans ? (trans.tags || []).join(", ") : ""),
    encargos: rascunho?.encargos ?? (trans && trans.encargos ? brl(trans.encargos) : ""),
    desconto: rascunho?.desconto ?? (trans && trans.desconto ? brl(trans.desconto) : ""),
    reembolsoDeId: rascunho?.reembolsoDeId ?? (trans ? trans.reembolsoDeId : ""),
    observacoes: rascunho?.observacoes ?? (trans ? trans.observacoes : ""),
    encargoCategoriaId: rascunho?.encargoCategoriaId ?? (trans ? trans.encargoCategoriaId : "")
  };
  const frequentes = (() => {
    const vistos = new Map();
    for (const t of [...f.transacoes].reverse())
      if (t.tipo === tipo && t.descricao && !vistos.has(finNorm(t.descricao)))
        vistos.set(finNorm(t.descricao), t);
    return [...vistos.values()].slice(0, 5);
  })();
  const dockHTML = `
    <div class="ft-dock-topo">
      <div class="ft-dock-k"><span class="ft-dock-ponto" id="ft-dock-ponto"
        style="background:${corTipo()}"></span><span id="ft-dock-tipo">${nomeTipo()}</span>
        <button type="button" class="ft-dock-status" id="ft-dock-status"
          aria-label="Alternar status"></button></div>
      <div class="ft-dock-linha">
        <input class="ft-dock-titulo" id="ft-dock-titulo" autocomplete="off"
          aria-label="Título (loja)"
          value="${esc(rascunho?.descricao ?? (trans ? trans.descricao : ""))}">
        <div class="ft-dock-valor-bloco">
          <div class="ft-dock-valor" id="ft-dock-valor" aria-live="polite">${valorInteiro}<small>,${valorCentavos}</small></div>
          <div class="ft-dock-total" id="ft-dock-total" hidden></div>
        </div>
      </div>
      <div class="ft-dock-chips">
        <button type="button" class="ft-chip" id="ft-chip-categoria">Categoria</button>
        <button type="button" class="ft-chip" id="ft-chip-conta">Conta</button>
        <button type="button" class="ft-chip" id="ft-chip-destino" hidden>Destino</button>
        <button type="button" class="ft-chip" id="ft-chip-data">Hoje</button>
        <button type="button" class="ft-chip" id="ft-chip-pix" hidden>Pix</button>
        <button type="button" class="ft-chip ft-chip-qr" id="ft-chip-qr"
          aria-label="Ler cupom pelo QR Code"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M18 18h3v3h-3z"/></svg></button>
      </div>
      <div class="ft-dock-chips ft-dock-chips-novos">
        <button type="button" class="ft-chip ft-chip-novo" id="ft-chip-efetivacao">Efetivação automática</button>
        <button type="button" class="ft-chip ft-chip-novo" id="ft-chip-recorrencia">Não repete</button>
        <button type="button" class="ft-chip ft-chip-novo" id="ft-chip-detalhes">Detalhes</button>
      </div>
      <div class="ft-frequentes" id="ft-frequentes"></div>
      <div class="ft-dock-dica" id="ft-dock-dica" hidden></div>
      <div class="ft-aba" id="ft-aba" hidden>
        <div class="ft-aba-tabs" role="tablist">
          <button type="button" data-aba="itens" class="on">Itens</button>
          <button type="button" data-aba="divisao">Divisão</button>
          <button type="button" data-aba="pix">Pix e anexo</button>
          <button type="button" data-aba="mais">Mais</button>
        </div>
        <div class="ft-aba-corpo" id="ft-aba-corpo"></div>
      </div>
    </div>
    <div class="ft-teclado-slot" id="ft-teclado-slot" aria-hidden="false"></div>`;
  const estadoHTML = `<div id="ft-estado" hidden>
    <input id="ft-descricao" value="${esc(inicial.descricao)}">
    <div class="ft-valor-campo"><input id="ft-valor" inputmode="decimal" value="${esc(inicial.valor)}"></div>
    <input type="hidden" id="ft-categoria" value="${esc(inicial.categoriaId)}">
    <input type="hidden" id="ft-conta" value="${esc(inicial.contaId)}">
    <input type="hidden" id="ft-destino" value="${esc(inicial.contaDestinoId)}">
    <input id="ft-data" value="${esc(inicial.data)}">
    <span id="ft-hora-texto">${hora || "Sem hora"}</span>
    <input type="hidden" id="ft-hora" value="${esc(hora)}">
    <input id="ft-lancamento" value="${esc(inicial.dataLancamento)}">
    <input id="ft-efetivacao" value="${esc(inicial.dataEfetivacao)}">
    <input id="ft-descricao-pix" value="${esc(inicial.descricaoPix)}">
    <input id="ft-tags" value="${esc(inicial.tags)}">
    <input id="ft-observacoes" value="${esc(inicial.observacoes)}">
    <input type="hidden" id="ft-encargo-categoria" value="${esc(inicial.encargoCategoriaId)}">
    <input id="ft-encargos" inputmode="decimal" value="${esc(inicial.encargos)}">
    <input id="ft-desconto" inputmode="decimal" value="${esc(inicial.desconto)}">
    <textarea id="ft-itens">${esc(itensTexto)}</textarea>
    <input id="ft-vezes" inputmode="numeric" value="12">
    <input type="hidden" id="ft-periodo" value="meses">
    <input type="hidden" id="ft-reembolso" value="${esc(inicial.reembolsoDeId)}">
    <p id="ft-total-linha"></p>
    <div id="ft-divisao-linhas"></div>
    <button type="button" id="ft-salvar" hidden>Salvar</button>
  </div>`;
  let criarCategoriaRapidaRef = null;
  const formularioHTML = () => `
    <div class="folha-topo">
      <div><div class="kick">Finanças · Transações</div>
      <div class="folha-titulo" id="ft-titulo">${trans ? "Editar transação." : tituloTipo()}</div></div>
    </div>
    <div class="capsulas fin-capsulas" id="ft-tipo">
      <button data-valor="despesa" class="${tipo === "despesa" ? "on" : ""}">Despesa</button>
      <button data-valor="receita" class="${tipo === "receita" ? "on" : ""}">Receita</button>
      <button data-valor="transferencia" class="${tipo === "transferencia" ? "on" : ""}">Transferência</button>
    </div>
    <div id="ft-cupom-bloco" ${tipo === "despesa" ? "" : "hidden"}>
      <button class="fin-cupom-botao" id="ft-cupom-abrir" type="button" aria-label="Ler cupom pelo QR Code">
        <span class="fin-cupom-icone" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M18 18h3v3h-3z"/></svg></span>
      </button>
      <div class="fin-cupom-painel" id="ft-cupom-painel" hidden>
        <video id="ft-cupom-video" playsinline muted></video>
        <div class="fin-cupom-status" id="ft-cupom-status">Aponte para o QR do cupom.</div>
        <label for="ft-cupom-link">Ou cole o link / chave</label>
        <input id="ft-cupom-link" autocomplete="off" aria-label="Link do QR ou chave de 44 dígitos">
        <div class="fin-cupom-acoes">
          <button type="button" id="ft-cupom-camera">Câmera</button>
          <label class="fin-cupom-foto">Foto<input type="file" id="ft-cupom-foto" accept="image/*" capture="environment" hidden></label>
          <button type="button" id="ft-cupom-ler">Ler link</button>
        </div>
        <div class="fin-cupom-itens" id="ft-cupom-itens">${cupom&&cupom.itens?cupom.itens.map((i,n)=>'<div style="--i:'+n+'"><span>'+esc(i.nome)+'<small>'+i.quantidade+' un.</small></span><strong>R$ '+brl(i.valor)+'</strong></div>').join(""):""}</div>
        <div id="ft-cupom-selos">${cupom?finCupomSelosHTML({cupom}):""}</div>
      </div>
    </div>
    <div class="form">
      <div class="fin-form-secao fin-completo"><span>Principal</span></div>
      <div class="ft-descricao-campo"><label for="ft-descricao">Título (loja)</label>
        <input id="ft-descricao" autocomplete="off"
          value="${esc(rascunho?.descricao ?? (trans ? trans.descricao : ""))}"></div>
      ${!trans && frequentes.length ? `<div class="fin-completo"><label>Recentes</label>
        <div class="capsulas fin-capsulas" id="ft-frequentes">${frequentes.map(t =>
          `<button type="button" data-frequente="${esc(t.id)}">${esc(t.descricao)}</button>`).join("")}</div></div>` : ""}
      <div class="ft-valor-campo"><label for="ft-valor">Valor</label>
        <input id="ft-valor" inputmode="decimal" autocomplete="off"
          value="${esc(rascunho?.valor ?? (trans ? brl(trans.valorBase ?? trans.valor) : ""))}"></div>
      <div class="fin-completo" id="ft-categoria-bloco" ${tipo === "transferencia" ? "hidden" : ""}>
        ${seletorHTML("ft-categoria",
          "Categoria · " + (tipo === "receita" ? "Receita" : "Despesa"),
          opcoesCategoria(),
          rascunho?.categoriaId ?? (trans ? trans.categoriaId : ""), FIN_SELETOR_CATEGORIA)}</div>
      <div class="fin-completo" id="ft-conta-bloco">${seletorHTML("ft-conta",
        tipo === "transferencia" ? "Conta de origem" : "Conta", opcoesConta,
        rascunho?.contaId ?? (trans ? trans.contaId : (contaPadrao ? contaPadrao.id : "")))}</div>
      <div class="fin-completo" id="ft-destino-bloco" ${tipo === "transferencia" ? "" : "hidden"}>
        ${seletorHTML("ft-destino", "Conta de destino", opcoesConta,
          rascunho?.contaDestinoId ?? (trans ? trans.contaDestinoId : ""))}</div>
      <div class="fin-completo"><label>Status</label><div class="capsulas fin-capsulas" id="ft-status">
        ${rotuloStatus().map(([v, r]) =>
          `<button data-valor="${v}" class="${v === status ? "on" : ""}">${r}</button>`).join("")}
      </div></div>
      <div class="fin-form-secao fin-completo"><span>Datas e efetivação</span></div>
      <div class="fin-completo"><label for="ft-data">Vencimento</label>
        <input id="ft-data" inputmode="numeric" autocomplete="off"
          value="${esc(rascunho?.data ?? finDataBR(trans ? trans.data : diaChave()))}">
        <div class="capsulas fin-capsulas fin-data-rapida">
          <button data-data-rapida="0">Hoje</button><button data-data-rapida="-1">Ontem</button>
        </div></div>
      <div class="fin-completo"><label>Hora</label>
        <button type="button" class="seletor" id="ft-hora-botao">
          <span class="seletor-texto" id="ft-hora-texto">${hora || "Sem hora"}</span>
          <span class="seletor-seta" aria-hidden="true">${iconeSeta("baixo")}</span></button>
        <input type="hidden" id="ft-hora" value="${esc(hora)}"></div>
      <div class="form-dupla fin-completo">
        <div><label for="ft-lancamento">Lançamento</label>
          <input id="ft-lancamento" inputmode="numeric" autocomplete="off"
            value="${esc(rascunho?.dataLancamento ?? finDataBR(trans ? trans.dataLancamento : diaChave()))}"></div>
        <div><label for="ft-efetivacao">Efetivação</label>
          <input id="ft-efetivacao" inputmode="numeric" autocomplete="off"
            value="${esc(rascunho?.dataEfetivacao ?? (trans && trans.dataEfetivacao ? finDataBR(trans.dataEfetivacao) : ""))}"></div>
      </div>
      <div class="fin-completo"><label>Efetivação</label>
        <div class="capsulas fin-capsulas" id="ft-efetivacao-modo">
          <button data-valor="automatica" class="${efetivacaoAutomatica ? "on" : ""}">Automática</button>
          <button data-valor="manual" class="${efetivacaoAutomatica ? "" : "on"}">Manual</button>
        </div>
        </div>
      <div class="fin-form-secao fin-completo"><span>Detalhes</span></div>
      <div class="fin-completo"><label for="ft-descricao-pix">Pix</label>
        <input id="ft-descricao-pix" autocomplete="off"
          value="${esc(rascunho?.descricaoPix ?? (trans ? trans.descricaoPix : ""))}"></div>
      <div class="fin-completo"><label for="ft-observacoes">Observações</label>
        <textarea id="ft-observacoes" rows="2" autocomplete="off">${esc(inicial.observacoes)}</textarea></div>
      <div class="fin-completo"><label for="ft-tags">Tags</label>
        <input id="ft-tags" autocomplete="off"
          value="${esc(rascunho?.tags ?? (trans ? (trans.tags || []).join(", ") : ""))}"></div>
      <div class="form-dupla fin-completo">
        <div><label for="ft-encargos">Encargos</label>
          <input id="ft-encargos" inputmode="decimal" autocomplete="off"
            value="${esc(rascunho?.encargos ?? (trans && trans.encargos ? brl(trans.encargos) : ""))}"></div>
        <div><label for="ft-desconto">Desconto</label>
          <input id="ft-desconto" inputmode="decimal" autocomplete="off"
            value="${esc(rascunho?.desconto ?? (trans && trans.desconto ? brl(trans.desconto) : ""))}"></div>
      </div>
      <div class="fin-completo" id="ft-encargo-cat-bloco">${seletorHTML("ft-encargo-categoria",
        "Categoria da taxa",
        finOpcoesCategoria(f, "despesa", { vazio: "Mesma categoria do lançamento" }),
        inicial.encargoCategoriaId, FIN_SELETOR_CATEGORIA)}</div>
      <p class="fin-sub fin-completo" id="ft-total-linha"></p>
      <div class="fin-form-secao fin-completo" id="ft-divisao-secao" ${tipo === "transferencia" ? "hidden" : ""}><span>Divisão e itens</span></div>
      <div class="fin-completo" id="ft-divisao-bloco" ${tipo === "transferencia" ? "hidden" : ""}>
        <label>Divisão</label>
        <div id="ft-divisao-linhas"></div>
        <button type="button" class="fin-botao-claro" id="ft-divisao-add">+ Dividir em outra categoria</button>
        </div>
      <div class="fin-completo"><label>Itens</label>
        <textarea id="ft-itens" hidden>${esc(itensTexto)}</textarea>
        <div id="ft-itens-completo"></div></div>
      <div class="fin-form-secao fin-completo"><span>Anexo e recorrência</span></div>
      <div class="fin-completo" id="ft-comprovante-bloco"><label>Comprovante</label>
        <div class="fin-comprovante-linha">
          <label class="fin-botao-claro fin-comprovante-botao">Anexar
            <input type="file" id="ft-comprovante" accept="image/*,application/pdf" hidden></label>
          <span id="ft-comprovante-nome" class="fin-sub">${comprovante ? esc(comprovante.nome) : "Nenhum anexo"}</span>
          <button type="button" class="fin-botao-claro" id="ft-comprovante-ver" ${comprovante ? "" : "hidden"}>Ver</button>
          <button type="button" class="fin-botao-claro" id="ft-comprovante-remover" ${comprovante ? "" : "hidden"}>Remover</button>
        </div></div>
      <div class="fin-completo" id="ft-reembolso-bloco" ${tipo === "receita" ? "" : "hidden"}>
        ${seletorHTML("ft-reembolso", "Reembolso de (opcional)",
          [["", "Não é reembolso"], ...f.transacoes
            .filter(t => t.tipo === "despesa" && !t.objetivoId)
            .sort((a, b) => b.data.localeCompare(a.data)).slice(0, 30)
            .map(t => [t.id, (t.descricao || "Despesa") + " · R$ " + brl(t.valor) +
              " · " + finDataBR(t.data)])],
          rascunho?.reembolsoDeId ?? (trans ? trans.reembolsoDeId : ""))}</div>
      ${trans && trans.serieId ? `<div class="fin-completo"><label>Editar série (${trans.serieTipo} ${trans.parcelaAtual}/${trans.parcelaTotal})</label>
        <div class="capsulas fin-capsulas" id="ft-escopo-serie">
          <button data-valor="esta" class="on">Esta</button>
          <button data-valor="futuras">Futuras</button>
          <button data-valor="todas">Todas</button>
        </div>
        <p class="fin-sub">Efetivada intacta</p></div>` : ""}
      ${trans ? "" : `<div class="fin-completo"><label>Recorrência</label>
        <div class="capsulas fin-capsulas" id="ft-recorrencia">
          <button data-valor="nao" class="on">Não repete</button>
          <button data-valor="fixa">Fixa</button>
          <button data-valor="repetida">Repetida</button>
          <button data-valor="parcelada">Parcelada</button>
        </div>
        <div id="ft-repetida-bloco" hidden>
          <div class="form-dupla" style="margin-top:18px">
            <div id="ft-vezes-campo"><label for="ft-vezes" id="ft-vezes-rotulo">Vezes</label>
              <input id="ft-vezes" inputmode="numeric" autocomplete="off" value="12"></div>
            ${seletorHTML("ft-periodo", "Período",
              [["meses", "Meses"], ["semanas", "Semanas"], ["dias", "Dias"], ["anos", "Anos"]],
              "meses")}
          </div>
        </div></div>`}
    </div>
    <button class="fin-botao-claro fin-completo" id="ft-nova-categoria" ${tipo === "transferencia" ? "hidden" : ""}>+ Nova categoria</button>
    <button class="salvar" id="ft-salvar">Salvar</button>
    ${trans ? `<button class="fin-botao-claro fin-completo" id="ft-duplicar">Duplicar transação</button>
               <button class="fin-apagar fin-completo" id="ft-apagar">Apagar transação</button>`
      : `<button class="fin-botao-claro fin-completo" id="ft-salvar-continuar">Salvar e lançar outra</button>`}`;
  abrirFolha(dockHTML + estadoHTML, () => {
    const ligarCapsulas = (seletor, aoEscolher) => {
      folhaConteudo.querySelectorAll(seletor + " button").forEach(b =>
        b.addEventListener("click", () => {
          folhaConteudo.querySelectorAll(seletor + " button").forEach(x =>
            x.classList.toggle("on", x === b));
          aoEscolher(b.dataset.valor);
        }));
    };
    /* chips do dock refletem categoria/conta/data escolhidas;
       tocar em categoria/conta maximiza pra configuração completa */
    const rotuloStatusAtual = () =>
      (rotuloStatus().find(([v]) => v === status) || [])[1] || status;
    const _cacheHTML = new WeakMap(), _cacheTexto = new WeakMap();
    const setHTML = (el, html) => {
      if (_cacheHTML.get(el) !== html) { _cacheHTML.set(el, html); el.innerHTML = html; }
    };
    const setTexto = (el, txt) => {
      if (el && _cacheTexto.get(el) !== txt) { _cacheTexto.set(el, txt); el.textContent = txt; }
    };
    let _assinaturaFrequentes = "";
    const definirCategoria = (catId, sugerida) => {
      const campo = $("#ft-categoria");
      if (campo) campo.value = catId;
      categoriaSugerida = !!sugerida;
      const def = seletores.get("ft-categoria");
      const op = def && def.opcoes.find(([v]) => v === catId);
      const botao = folhaConteudo.querySelector(
        '[data-seletor="ft-categoria"] .seletor-texto');
      if (op && botao) botao.textContent = op[1];
    };
    const definirConta = (contaId, sugerida) => {
      const campo = $("#ft-conta");
      if (campo && contaId) campo.value = contaId;
      contaSugerida = !!sugerida;
      const def = seletores.get("ft-conta");
      const op = def && def.opcoes.find(([v]) => v === contaId);
      const botao = folhaConteudo.querySelector(
        '[data-seletor="ft-conta"] .seletor-texto');
      if (op && botao) botao.textContent = op[1];
    };
    const aplicarMemoria = texto => {
      if (trans || tipo === "transferencia") return;
      const memoria = finMemoriaLoja(financas(), tipo, texto);
      const catAtual = $("#ft-categoria") ? $("#ft-categoria").value : "";
      if (memoria && memoria.categoriaId &&
          (!catAtual || categoriaSugerida)) {
        definirCategoria(memoria.categoriaId, true);
      } else if (!memoria && categoriaSugerida) {
        definirCategoria("", false);
      }
      if (memoria && memoria.contaId &&
          (contaSugerida || !$("#ft-conta").value ||
           (contaPadrao && $("#ft-conta").value === contaPadrao.id)))
        definirConta(memoria.contaId, true);
    };
    const desenharFrequentes = () => {
      const caixa = $("#ft-frequentes");
      if (!caixa) return;
      const titulo = $("#ft-descricao") ? $("#ft-descricao").value.trim() : "";
      const catAtual = $("#ft-categoria") ? $("#ft-categoria").value : "";
      const aba = $("#ft-aba");
      const abaAbertaAgora = !!(aba && !aba.hidden);
      const assinatura = [tipo, catAtual, titulo ? "com-titulo" : "sem-titulo",
        trans ? "editando" : "novo", abaAbertaAgora ? "aba" : ""].join("|");
      if (assinatura === _assinaturaFrequentes) return;
      _assinaturaFrequentes = assinatura;
      if (tipo === "transferencia" || abaAbertaAgora) {
        caixa.innerHTML = ""; caixa.hidden = true; return;
      }
      caixa.hidden = false;
      const frequentes = finCategoriasFrequentes(financas(), tipo);
      const recentes = !trans && !titulo ? finLojasRecentes(financas(), tipo) : [];
      /* uma fileira só: lojas recentes + categorias frequentes */
      caixa.innerHTML = (recentes.length || frequentes.length)
        ? `<div class="ft-frequentes-linha">
          ${recentes.map(t => `<button type="button" class="ft-chip ft-chip-loja"
            data-loja-recente="${esc(t.id)}">${esc(t.descricao)}</button>`).join("")}
          ${frequentes.map(c => `<button type="button"
            class="ft-frequente ${c.id === catAtual ? "on" : ""}"
            data-categoria-frequente="${esc(c.id)}" data-fin-frequente="${esc(c.id)}"
            aria-label="${esc(finCategoriaNome(f, c.id))}">
            ${finSimboloHTML(c)}<span>${esc(c.nome)}</span></button>`).join("")}
          ${frequentes.length ? `<button type="button"
            class="ft-frequente ft-frequente-todas"
            data-categorias-todas><span>Todas</span></button>` : ""}
        </div>` : "";
    };
    let _assinaturaChips = "";
    const atualizarDock = () => {
      /* chips que somem/aparecem mudam a altura da folha: anima a
         altura em vez de pular (item 8), só quando a assinatura muda */
      const assinatura = [tipo, status, recorrencia, efetivacaoAutomatica].join("|");
      const mudou = assinatura !== _assinaturaChips;
      const animar = mudou && _assinaturaChips &&
        folha.classList.contains("on") && !finMovReduzido();
      _assinaturaChips = assinatura;
      /* v141: chips mudam a altura de uma vez; o topo do dock entra
         em fade/deslize (transform/opacity), sem animate(height) */
      if (mudou) {
        /* chip ativado nasce visível: topo volta ao início em vez de
           ficar rolado onde Detalhes/abas deixou (chip fora da tela) */
        const topo0 = folha.querySelector(".ft-dock-topo");
        if (topo0) topo0.scrollTop = 0;
      }
      if (animar) {
        const topo = folha.querySelector(".ft-dock-topo");
        atualizarDockCorpo();
        if (topo && topo.animate)
          topo.animate([{ opacity: .45, transform: "translate3d(0,5px,0)" },
                        { opacity: 1, transform: "translate3d(0,0,0)" }],
            { duration: 260, easing: "cubic-bezier(.22,1,.36,1)" });
      } else atualizarDockCorpo();
    };
    const atualizarDockCorpo = () => {
      $("#ft-dock-ponto").style.background = corTipo();
      $("#ft-dock-tipo").textContent = nomeTipo();
      const tituloInput = $("#ft-dock-titulo");
      if (document.activeElement !== tituloInput)
        tituloInput.value = $("#ft-descricao").value;
      const pill = $("#ft-dock-status");
      pill.textContent = rotuloStatusAtual();
      pill.classList.toggle("pendente", status === "pendente");
      pill.style.setProperty("--cor-tipo", corTipo());
      const catId = $("#ft-categoria") ? $("#ft-categoria").value : "";
      const cat = f.categorias.find(c => c.id === catId);
      const chipCat = $("#ft-chip-categoria");
      chipCat.hidden = tipo === "transferencia";
      setHTML(chipCat, cat
        ? finSimboloHTML(cat, "ft-chip-simbolo") + "<span>" + esc(finCategoriaNome(f, catId)) + "</span>" +
          (categoriaSugerida ? '<span class="ft-sugerido">sugerido</span>' : "")
        : "<span>Escolher categoria</span>");
      chipCat.classList.toggle("on", !!cat);
      chipCat.classList.toggle("falta", !cat && tipo !== "transferencia");
      const contaId = $("#ft-conta") ? $("#ft-conta").value : "";
      const conta = f.contas.find(c => c.id === contaId);
      const chipConta = $("#ft-chip-conta");
      setHTML(chipConta, conta
        ? finLogoHTML(conta) + "<span>" + esc(conta.nome) + "</span>" : "Conta");
      chipConta.classList.toggle("on", !!conta);
      const chipDestino = $("#ft-chip-destino");
      const destinoId = $("#ft-destino") ? $("#ft-destino").value : "";
      const destino = f.contas.find(c => c.id === destinoId);
      chipDestino.hidden = tipo !== "transferencia";
      setHTML(chipDestino, destino
        ? finLogoHTML(destino) + "<span>→ " + esc(destino.nome) + "</span>"
        : "<span>→ Destino</span>");
      chipDestino.classList.toggle("on", !!destino);
      chipDestino.classList.toggle("falta", !destino);
      const dataTxt = $("#ft-data") ? $("#ft-data").value : "";
      const hoje = finDataBR(diaChave());
      const ontemD = new Date(); ontemD.setDate(ontemD.getDate() - 1);
      const amanhaD = new Date(); amanhaD.setDate(amanhaD.getDate() + 1);
      const rotuloData = status === "pendente"
        ? (dataTxt === hoje ? "Vence hoje"
          : dataTxt === finDataBR(diaChave(ontemD)) ? "Venceu ontem"
          : dataTxt === finDataBR(diaChave(amanhaD)) ? "Vence amanhã"
          : "Vence " + (dataTxt || "hoje"))
        : (dataTxt === hoje ? "Hoje"
          : dataTxt === finDataBR(diaChave(ontemD)) ? "Ontem"
          : dataTxt === finDataBR(diaChave(amanhaD)) ? "Amanhã"
          : (dataTxt || "Hoje"));
      setTexto($("#ft-chip-data"), hora ? rotuloData + " · " + hora : rotuloData);
      const horaTexto = $("#ft-hora-texto");
      if (horaTexto) horaTexto.textContent = hora || "Sem hora";
      const horaCampo = $("#ft-hora");
      if (horaCampo) horaCampo.value = hora;
      $("#ft-chip-qr").hidden = tipo !== "despesa";
      const chipPix = $("#ft-chip-pix");
      if (chipPix) {
        const temPix = $("#ft-descricao-pix") &&
          $("#ft-descricao-pix").value.trim();
        chipPix.hidden = tipo === "transferencia" ||
          !($("#ft-descricao").value.trim() || temPix);
        chipPix.classList.toggle("on", !!temPix);
        setTexto(chipPix, temPix ? "Pix ✓" : "Pix");
      }
      desenharFrequentes();
      const chipEfet = $("#ft-chip-efetivacao");
      /* v132: chip sempre alcançável no dock (antes nascia hidden
         no padrão = 0x0, sem toque pra mudar a efetivação) */
      chipEfet.hidden = false;
      chipEfet.textContent = efetivacaoAutomatica
        ? "Efetivação automática" : "Efetivação manual";
      chipEfet.setAttribute("aria-label",
        chipEfet.textContent + ". Toque para mudar status e efetivação");
      chipEfet.classList.toggle("on", !efetivacaoAutomatica);
      const chipRec = $("#ft-chip-recorrencia");
      if (trans && trans.serieId) {
        chipRec.hidden = false;
        chipRec.textContent = "Série " + trans.parcelaAtual + "/" + trans.parcelaTotal;
        chipRec.setAttribute("aria-label",
          chipRec.textContent + ". Toque para editar a série");
        chipRec.classList.add("on");
      } else if (trans) {
        /* editar avulsa não vira série: sem função, sem chip morto */
        chipRec.hidden = true;
      } else {
        /* v132: "Não repete" alcançável no dock (antes hidden = 0x0) */
        chipRec.hidden = false;
        const vezes = $("#ft-vezes") ? (parseInt($("#ft-vezes").value, 10) || 12) : 12;
        const periodoRec = ($('#ft-periodo') || {}).value || "meses";
        const rotuloPeriodo = { dias: "diária", semanas: "semanal",
          meses: "mensal", anos: "anual" }[periodoRec] || "mensal";
        chipRec.textContent = recorrencia === "fixa"
          ? "Fixa · " + rotuloPeriodo
          : recorrencia === "parcelada"
            ? "Parcelada " + vezes + "x · " + rotuloPeriodo
          : recorrencia === "repetida"
            ? "Repetida " + vezes + "x · " + rotuloPeriodo
          : "Não repete";
        chipRec.classList.toggle("on", recorrencia !== "nao");
        chipRec.setAttribute("aria-label",
          "Recorrência: " + chipRec.textContent + ". Toque para mudar");
      }
      const nItens = ($("#ft-itens") ? $("#ft-itens").value : "")
        .split("\n").filter(l => l.trim()).length;
      const nDiv = folhaConteudo.querySelectorAll("[data-divisao-linha]").length;
      const extras = [];
      if (nItens) extras.push(nItens + (nItens === 1 ? " item" : " itens"));
      if (nDiv) extras.push("dividida");
      if (comprovante) extras.push("comprovante");
      if ($("#ft-descricao-pix") && $("#ft-descricao-pix").value.trim()) extras.push("Pix");
      const chipDet = $("#ft-chip-detalhes");
      setTexto(chipDet, extras.length ? "Detalhes · " + extras.join(" · ") : "Detalhes");
      chipDet.classList.toggle("on", extras.length > 0);
      const dica = $("#ft-dock-dica");
      if (status === "pendente") {
        dica.hidden = false;
        dica.textContent = rotuloStatusAtual() + " · " + rotuloData.toLowerCase() +
          (hora ? " · " + hora : "") + " · " +
          (efetivacaoAutomatica ? "efetiva no vencimento" : "efetivação manual, você confirma");
      } else if (!trans && recorrencia === "parcelada") {
        dica.hidden = false;
        const n = Math.max(1, parseInt(($("#ft-vezes")||{}).value, 10) || 12);
        dica.textContent = "Parcelada em " + n + "x · primeira " + rotuloData.toLowerCase();
      } else dica.hidden = true;
    };
    /* chips do dock escolhem direto, sem maximizar:
       categoria e conta abrem a lista; data abre calendário + horário */
    /* monta o formulário completo uma única vez, preservando o que
       já foi digitado/escolhido no dock (estado oculto) e o teclado
       de valor aberto (o painel mora no slot, fora do estado) */
    let formMontado = false;
    const garantirFormulario = () => {
      if (formMontado) return;
      const estado = document.getElementById("ft-estado");
      if (!estado) { formMontado = true; return; }
      formMontado = true;
      const valores = {};
      estado.querySelectorAll("input,textarea").forEach(el => {
        if (el.id) valores[el.id] = el.value;
      });
      const painel = folhaConteudo.querySelector(".fin-valor-teclado");
      const tmp = document.createElement("div");
      tmp.innerHTML = formularioHTML();
      const frag = document.createDocumentFragment();
      while (tmp.firstChild) frag.appendChild(tmp.firstChild);
      estado.replaceWith(frag);
      for (const [idCampo, valor] of Object.entries(valores)) {
        const el = document.getElementById(idCampo);
        if (el && el.value !== valor) el.value = valor;
      }
      for (const idCampo of ["ft-categoria", "ft-conta", "ft-destino",
          "ft-reembolso", "ft-periodo"]) {
        const def = seletores.get(idCampo);
        const botao = folhaConteudo.querySelector(`[data-seletor="${idCampo}"]`);
        const campo = document.getElementById(idCampo);
        if (!def || !botao || !campo) continue;
        const op = def.opcoes.find(([v]) => v === campo.value);
        if (op) botao.querySelector(".seletor-texto").textContent = op[1];
      }
      if (painel) {
        const novoValor = document.getElementById("ft-valor");
        if (novoValor) {
          painel._input = novoValor;
          novoValor.dataset.tecladoValor = "1";
          novoValor.readOnly = true;
        }
      }
      ligarFormulario();
      sincronizarStatus();
      sincronizarRecorrencia();
      atualizarDock();
    };
    const criarCategoriaRapida = () => {
      garantirFormulario();
      abrirSubPopup("Nova categoria", caixa => {
        caixa.innerHTML = `<div class="sub-criar"><input id="sub-cat-nome" autocomplete="off" aria-label="Nome da categoria">
           <button type="button" class="sub-opcao" data-sub-cat-criar>Criar</button></div>
           <button type="button" class="sub-opcao sub-completa" data-sub-cat-completa>Símbolo, cor e subcategoria</button>`;
        caixa.onclick = e => {
          if (e.target.closest("[data-sub-cat-completa]")) { abrirCategoriaCompleta(); return; }
          if (!e.target.closest("[data-sub-cat-criar]")) return;
          const nome = caixa.querySelector("#sub-cat-nome").value.trim();
          if (!nome) { toast("Informe o nome."); return; }
          const atual = financas();
          let nova = atual.categorias.find(c => c.tipo === tipo && !c.paiId &&
            c.nome.toLowerCase() === nome.toLowerCase());
          if (!nova) {
            nova = { id: uid(), nome, tipo, paiId: "", cor: FIN_CORES[1],
              simbolo: finSimboloSugerido(nome), arquivada: false };
            atual.categorias.push(nova);
            salvarFinancas(atual);
          }
          if (!f.categorias.some(c => c.id === nova.id)) f.categorias.push(nova);
          $("#ft-categoria-bloco").innerHTML =
            seletorHTML("ft-categoria",
              "Categoria · " + (tipo === "receita" ? "Receita" : "Despesa"),
              opcoesCategoria(), nova.id, FIN_SELETOR_CATEGORIA);
          vibrar("leve"); fecharSubPopup(); atualizarDock();
          toast("Categoria criada.", nome);
          if (salvarAposCategoria) {
            salvarAposCategoria = false;
            setTimeout(() => $("#ft-salvar").click(), 80);
          }
        };
      });
    };
    criarCategoriaRapidaRef = criarCategoriaRapida;
    const criarContaRapida = () => {
      garantirFormulario();
      let tipoConta = "Corrente";
      abrirSubPopup("Nova conta", caixa => {
        const desenharSub = () => {
          caixa.innerHTML = `<div class="sub-criar">
              <input id="sub-conta-nome" autocomplete="off" aria-label="Nome da conta">
              <div class="form-dupla">
                <input id="sub-conta-agencia" inputmode="numeric" autocomplete="off" aria-label="Agência">
                <input id="sub-conta-numero" autocomplete="off" aria-label="Conta corrente">
              </div></div>` +
            subRotuloHTML("Tipo") +
            subGrupoHTML(["Corrente", "Poupança", "Investimento", "Dinheiro", "Outro"]
              .map(t => [t, t]), tipoConta, "sub-conta-tipo") +
            `<button type="button" class="salvar dock-data-pronto" data-sub-conta-criar>Criar conta</button>`;
        };
        caixa.onclick = e => {
          const op = e.target.closest("[data-sub-conta-tipo]");
          if (op) {
            tipoConta = op.dataset.subContaTipo; vibrar("leve");
            caixa.querySelectorAll("[data-sub-conta-tipo]").forEach(x =>
              x.classList.toggle("on", x === op));
            return;
          }
          if (!e.target.closest("[data-sub-conta-criar]")) return;
          const nome = caixa.querySelector("#sub-conta-nome").value.trim();
          if (!nome) { toast("Informe o nome."); return; }
          const atual = financas();
          const nova = { id: uid(), nome, tipo: tipoConta, logo: "",
            agencia: caixa.querySelector("#sub-conta-agencia").value.trim(),
            numeroConta: caixa.querySelector("#sub-conta-numero").value.trim(),
            saldoInicial: 0, incluirResumo: true, arquivada: false, padrao: false };
          atual.contas.push(nova);
          salvarFinancas(atual);
          if (!f.contas.some(c => c.id === nova.id)) f.contas.push(nova);
          opcoesConta.push([nova.id, nome]);
          $("#ft-conta-bloco").innerHTML = seletorHTML("ft-conta",
            tipo === "transferencia" ? "Conta de origem" : "Conta", opcoesConta, nova.id);
          $("#ft-destino-bloco").innerHTML =
            seletorHTML("ft-destino", "Conta de destino", opcoesConta, "");
          vibrar("leve"); fecharSubPopup(); atualizarDock();
          toast("Conta criada.", nome);
        };
        desenharSub();
      });
    };
    $("#ft-chip-categoria").addEventListener("click", () => {
      garantirFormulario();
      if (opcoesCategoria().length > 1) {
        abrirSeletor("ft-categoria"); finPrePosicionarSeletor();
      } else criarCategoriaRapida();
    });
    $("#ft-chip-conta").addEventListener("click", () => {
      garantirFormulario();
      if (opcoesConta.length > 1) {
        abrirSeletor("ft-conta"); finPrePosicionarSeletor();
      } else criarContaRapida();
    });
    $("#ft-chip-destino").addEventListener("click", () => {
      garantirFormulario();
      if (opcoesConta.length > 1) {
        abrirSeletor("ft-destino"); finPrePosicionarSeletor();
      } else criarContaRapida();
    });
    folhaConteudo.addEventListener("change", e => {
      if (e.target.id === "ft-categoria") {
        categoriaSugerida = false;
        atualizarDock();
        if (salvarAposCategoria && e.target.value) {
          salvarAposCategoria = false;
          setTimeout(() => { garantirFormulario(); $("#ft-salvar").click(); }, 80);
        }
        return;
      }
      if (["ft-conta", "ft-destino"].includes(e.target.id)) {
        if (e.target.id === "ft-conta") contaSugerida = false;
        atualizarDock();
      }
    });
    folhaConteudo.addEventListener("click", e => {
      const freq = e.target.closest("[data-categoria-frequente]");
      if (freq) {
        definirCategoria(freq.dataset.categoriaFrequente, false);
        vibrar("leve"); atualizarDock(); return;
      }
      if (e.target.closest("[data-categorias-todas]")) {
        $("#ft-chip-categoria").click(); return;
      }
      const loja = e.target.closest("[data-loja-recente]");
      if (loja) {
        const t = financas().transacoes.find(x => x.id === loja.dataset.lojaRecente);
        if (!t) return;
        $("#ft-descricao").value = t.descricao;
        $("#ft-dock-titulo").value = t.descricao;
        if (t.categoriaId) definirCategoria(t.categoriaId, true);
        if (t.contaId) definirConta(t.contaId, true);
        if (t.descricaoPix) $("#ft-descricao-pix").value = t.descricaoPix;
        vibrar("leve"); atualizarDock();
      }
    });
    let mesDock = (finParseData($("#ft-data").value) || diaChave()).slice(0, 7);
    const abrirDataHora = () => {
      vibrar("leve");
      empilharSubAtual(); /* veio do sub de status: voltar restaura ele */
      seletorAbertoId = "__dock-data";
      seletorOverlay.querySelector(".seletor-titulo").textContent = "Data e hora";
      const caixa = seletorOverlay.querySelector(".seletor-opcoes");
      const meses = ["janeiro","fevereiro","março","abril","maio","junho","julho",
        "agosto","setembro","outubro","novembro","dezembro"];
      /* v131 item 7: esqueleto monta uma vez (teclado de horário
         fica montado); dia só alterna .on e mês redesenha só a
         grade, deslizando na direção da seta */
      caixa.innerHTML = `
        <div class="tf-opcoes">
          <button type="button" class="tf-opcao" data-dock-dia="${diaChave()}">Hoje</button>
          <button type="button" class="tf-opcao" data-dock-dia="${somarDias(diaChave(), -1)}">Ontem</button>
          <button type="button" class="tf-opcao" data-dock-dia="${somarDias(diaChave(), 1)}">Amanhã</button>
        </div>
        <div class="tf-mes-topo">
          <button type="button" data-dock-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
          <span id="dock-mes-nome"></span>
          <button type="button" data-dock-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
        </div>
        <div class="tf-semana"><span>seg</span><span>ter</span><span>qua</span><span>qui</span><span>sex</span><span>sáb</span><span>dom</span></div>
        <div class="tf-mes" id="dock-mes-grade"></div>
        <div class="dock-data-hora" id="dock-data-hora">${horarioHTML(hora, "Sem hora", "ft-hora")}</div>
        <button type="button" class="salvar dock-data-pronto" id="dock-data-pronto">Pronto</button>`;
      ligarHorario(caixa.querySelector("#dock-data-hora"),
        novo => { hora = novo; atualizarDock(); },
        novo => { hora = novo; atualizarDock(); fecharSeletor(); },
        () => { hora = ""; atualizarDock(); });
      caixa.querySelector("#dock-data-pronto").addEventListener("click", () => {
        vibrar("leve"); fecharSeletor();
      });
      const grade = caixa.querySelector("#dock-mes-grade");
      const nomeMes = caixa.querySelector("#dock-mes-nome");
      const desenharGrade = direcao => {
        const [ano, mes] = mesDock.split("-").map(Number);
        const primeiro = new Date(ano, mes - 1, 1, 12);
        const vazios = (primeiro.getDay() + 6) % 7;
        const total = new Date(ano, mes, 0).getDate();
        const hojeChave = diaChave();
        const sel = finParseData($("#ft-data").value);
        let dias = "";
        for (let i = 0; i < vazios; i++) dias += "<span></span>";
        for (let d = 1; d <= total; d++) {
          const chave = ano + "-" + String(mes).padStart(2, "0") + "-" + String(d).padStart(2, "0");
          dias += `<button type="button" class="tf-dia ${chave === sel ? "on" : ""} ${chave === hojeChave ? "hoje" : ""}" data-dock-dia="${chave}">${d}</button>`;
        }
        grade.innerHTML = dias;
        nomeMes.textContent = meses[mes - 1] + " " + ano;
        if (direcao && !finMovReduzido()) {
          const curva = "cubic-bezier(.22,1,.36,1)";
          grade.animate(
            [{ opacity: 0.3, transform: `translate3d(${direcao * 18}px,0,0)` },
             { opacity: 1, transform: "none" }],
            { duration: 280, easing: curva });
          nomeMes.animate(
            [{ opacity: 0, transform: `translate3d(${direcao * 12}px,0,0)` },
             { opacity: 1, transform: "none" }],
            { duration: 240, easing: curva });
        }
      };
      const marcarSelecionado = () => {
        const sel = finParseData($("#ft-data").value);
        caixa.querySelectorAll("[data-dock-dia]").forEach(b =>
          b.classList.toggle("on", b.dataset.dockDia === sel));
      };
      desenharGrade(0);
      marcarSelecionado();
      caixa.onclick = e => {
        const dia = e.target.closest("[data-dock-dia]");
        if (dia) {
          $("#ft-data").value = finDataBR(dia.dataset.dockDia);
          vibrar("leve"); atualizarDock();
          if (dia.dataset.dockDia.slice(0, 7) !== mesDock) {
            mesDock = dia.dataset.dockDia.slice(0, 7);
            desenharGrade(0);
          }
          marcarSelecionado();
          return;
        }
        const mesBtn = e.target.closest("[data-dock-mes]");
        if (mesBtn) {
          const direcao = Number(mesBtn.dataset.dockMes);
          const [a, m] = mesDock.split("-").map(Number);
          const dt = new Date(a, m - 1 + direcao, 1, 12);
          mesDock = diaChave(dt).slice(0, 7);
          vibrar("leve"); desenharGrade(direcao); marcarSelecionado();
        }
      };
      seletorOverlay.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() =>
        seletorOverlay.classList.add("on")));
    };
    $("#ft-chip-data").addEventListener("click", abrirDataHora);
    $("#ft-chip-qr").addEventListener("click", () => {
      garantirFormulario();
      $("#ft-cupom-abrir").click();
    });
    $("#ft-dock-titulo").addEventListener("input", e => {
      $("#ft-descricao").value = e.target.value;
      aplicarMemoria(e.target.value);
      atualizarDock();
    });
    /* v121: pop-up dinâmico — chips abrem subpop-up próprio
       (status/vencimento, recorrência/parcelas) e Detalhes abre
       aba dentro do pop-up, sem maximizar nem atrito. */
    const abrirSub = abrirSubPopup;
    /* total = valor + encargos − desconto; parcelada divide o total */
    const atualizarTotal = () => {
      const base = parseValor($("#ft-valor").value) || 0;
      const enc = parseValor($("#ft-encargos").value) || 0;
      const desc = parseValor($("#ft-desconto").value) || 0;
      const total = Math.max(0, base + enc - desc);
      let txt = "Total R$ " + brl(total);
      if (!trans && recorrencia === "parcelada") {
        const n = Math.max(1, Math.min(120, parseInt($("#ft-vezes").value, 10) || 1));
        txt += " · " + n + "x de R$ " + brl(Math.round(total / n * 100) / 100);
      }
      $("#ft-total-linha").textContent = txt;
      const dockTotal = $("#ft-dock-total");
      if (dockTotal) {
        const mostrar = enc > 0 || desc > 0 ||
          (!trans && recorrencia !== "nao");
        dockTotal.hidden = !mostrar;
        dockTotal.textContent = mostrar ? txt : "";
      }
    };
    /* multicategorias: linhas categoria + valor, cada parte a sua */
    let divisaoSeq = 0;
    const desenharDivisao = (linhas) => {
      const caixa = $("#ft-divisao-linhas"); if (!caixa) return;
      caixa.innerHTML = linhas.map(d => {
        const n = divisaoSeq++;
        return `<div class="ft-divisao-linha" data-divisao-linha>
          ${seletorHTML("ft-div-cat-" + n, "Categoria da parte", opcoesCategoria(), d.categoriaId || "", FIN_SELETOR_CATEGORIA)}
          <div><label>Valor da parte</label>
            <input class="ft-div-valor" inputmode="decimal" autocomplete="off"
              value="${d.valor ? brl(d.valor) : ""}"></div>
          <button type="button" class="fin-botao-claro ft-div-remover" aria-label="Remover parte">Remover</button>
        </div>`;
      }).join("");
      caixa.querySelectorAll(".ft-div-remover").forEach(b =>
        b.addEventListener("click", () => { b.closest("[data-divisao-linha]").remove(); vibrar("leve"); }));
    };
    const lerDivisao = () => [...folhaConteudo.querySelectorAll("[data-divisao-linha]")]
      .map(linha => ({ categoriaId: linha.querySelector("input[type=hidden]")?.value || "",
        valor: parseValor(linha.querySelector(".ft-div-valor").value) || 0 }))
      .filter(d => d.categoriaId || d.valor > 0);
    ["ft-valor", "ft-encargos", "ft-desconto", "ft-vezes"].forEach(idCampo => {
      const el = $("#" + idCampo);
      if (el) el.addEventListener("input", atualizarTotal);
    });
    const sincronizarStatus = () => {
      folhaConteudo.querySelectorAll("#ft-status button").forEach(b =>
        b.classList.toggle("on", b.dataset.valor === status));
      folhaConteudo.querySelectorAll("#ft-efetivacao-modo button").forEach(b =>
        b.classList.toggle("on",
          (b.dataset.valor === "automatica") === efetivacaoAutomatica));
      atualizarDock();
    };
    const abrirStatus = () => abrirSub(
      tipo === "receita" ? "Recebimento" : tipo === "despesa" ? "Pagamento" : "Status",
      caixa => {
        const rotPend = rotuloStatus().find(([v]) => v === "pendente")[1];
        /* v131 item 6: monta uma vez; toque só alterna .on e
           mostra/esconde a seção pendente com altura animada */
        caixa.innerHTML = `
          <div class="ft-sub-grupo">
            ${rotuloStatus().map(([v, r]) =>
              `<button type="button" class="ft-sub-opcao" data-sub-status="${v}">${r}</button>`).join("")}
          </div>
          <div id="sub-status-pendente">
            <div class="ft-sub-rotulo" id="sub-status-vencimento"></div>
            <div class="ft-sub-grupo">
              ${[[0, "Hoje"], [1, "Amanhã"], [7, "+7 dias"], [30, "+30 dias"]].map(([d, r]) =>
                `<button type="button" class="ft-sub-opcao" data-sub-vence="${d}">${r}</button>`).join("")}
              <button type="button" class="ft-sub-opcao" data-sub-calendario>Calendário e hora</button>
            </div>
            <div class="ft-sub-rotulo">Quando ${rotPend.toLowerCase()} vira saldo</div>
            <div class="ft-sub-grupo">
              <button type="button" class="ft-sub-opcao" data-sub-efet="automatica">Automático no vencimento</button>
              <button type="button" class="ft-sub-opcao" data-sub-efet="manual">Manual, eu confirmo</button>
            </div>
          </div>
          <button type="button" class="salvar dock-data-pronto" data-sub-pronto>Pronto</button>`;
        const atualizar = animarAltura => {
          const pend = status === "pendente";
          const aplicar = () => {
            caixa.querySelectorAll("[data-sub-status]").forEach(b =>
              b.classList.toggle("on", b.dataset.subStatus === status));
            caixa.querySelectorAll("[data-sub-efet]").forEach(b =>
              b.classList.toggle("on",
                (b.dataset.subEfet === "automatica") === efetivacaoAutomatica));
            caixa.querySelector("#sub-status-pendente").hidden = !pend;
            caixa.querySelector("#sub-status-vencimento").textContent =
              "Vencimento · " + $("#ft-data").value + (hora ? " · " + hora : "");
          };
          if (animarAltura) finAnimarAltura(caixa, aplicar);
          else aplicar();
        };
        caixa.onclick = e => {
          const st = e.target.closest("[data-sub-status]");
          if (st) {
            const mudou = status !== st.dataset.subStatus;
            status = st.dataset.subStatus; vibrar("leve");
            sincronizarStatus(); atualizar(mudou); return;
          }
          const vc = e.target.closest("[data-sub-vence]");
          if (vc) {
            $("#ft-data").value = finDataBR(somarDias(diaChave(), Number(vc.dataset.subVence)));
            vibrar("leve"); atualizarDock(); atualizar(false); return;
          }
          if (e.target.closest("[data-sub-calendario]")) { abrirDataHora(); return; }
          const ef = e.target.closest("[data-sub-efet]");
          if (ef) {
            efetivacaoAutomatica = ef.dataset.subEfet === "automatica";
            vibrar("leve"); sincronizarStatus(); atualizar(false); return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSeletor(); }
        };
        atualizar(false);
      });
    const sincronizarRecorrencia = () => {
      folhaConteudo.querySelectorAll("#ft-recorrencia button").forEach(b =>
        b.classList.toggle("on", b.dataset.valor === recorrencia));
      const bloco = $("#ft-repetida-bloco");
      if (bloco) bloco.hidden = recorrencia === "nao";
      const campoVezes = $("#ft-vezes-campo");
      if (campoVezes) campoVezes.hidden = recorrencia === "fixa";
      const rot = $("#ft-vezes-rotulo");
      if (rot) rot.textContent = recorrencia === "parcelada" ? "Parcelas" : "Vezes";
      atualizarTotal(); atualizarDock();
    };
    const abrirRecorrencia = () => {
      if (trans) {
        if (!trans.serieId) return;
        abrirSub("Editar série", caixa => {
          caixa.innerHTML = subNotaHTML(
            (trans.serieTipo === "parcelada" ? "Parcelada" : "Série") +
            " · parcela " + trans.parcelaAtual + " de " + trans.parcelaTotal + ".") +
            subRotuloHTML("Salvar e apagar valem pra") +
            subGrupoHTML([["esta", "Só esta"],
              ["futuras", "Esta e as futuras não efetivadas"],
              ["todas", "Todas as não efetivadas"]], escopoSerie, "sub-escopo") +
            subNotaHTML("Efetivada não muda em série.") +
            `<div class="dock-linhas">
              <button type="button" class="dock-linha" data-serie-pular>
                <span>Próxima</span><strong>Pular próxima</strong></button>
              <button type="button" class="dock-linha perigo" data-serie-encerrar>
                <span>Série</span><strong>Encerrar série</strong></button>
            </div>` + subProntoHTML();
          caixa.onclick = e => {
            if (e.target.closest("[data-serie-pular]") ||
                e.target.closest("[data-serie-encerrar]")) {
              const encerrar = !!e.target.closest("[data-serie-encerrar]");
              const futuras = financas().transacoes
                .filter(t => t.serieId === trans.serieId &&
                  t.status === "pendente" && t.data >= hojeISO())
                .sort((a, b) => a.data.localeCompare(b.data));
              const alvo = encerrar ? futuras : futuras.slice(0, 1);
              if (!alvo.length) { toast("Sem próxima."); return; }
              abrirSub(encerrar ? "Encerrar série" : "Pular próxima", sub => {
                sub.innerHTML = alvo.slice(0, 5).map(t =>
                  `<div class="sub-linha"><span>${finDataBR(t.data)}</span>
                   <strong>R$ ${brl(t.valor)}</strong></div>`).join("") +
                  (alvo.length > 5
                    ? `<div class="sub-linha"><span>…</span><strong>${alvo.length} no total</strong></div>` : "") +
                  `<div class="dock-linhas">
                    <button type="button" class="dock-linha perigo" data-serie-confirmar>
                      <span>${encerrar ? "Encerrar" : "Pular"}</span>
                      <strong>${alvo.length} ${alvo.length === 1 ? "ocorrência" : "ocorrências"}</strong></button>
                  </div>` + subProntoHTML();
                sub.onclick = ev => {
                  if (ev.target.closest("[data-serie-confirmar]")) {
                    const a = financas();
                    const ids = new Set(alvo.map(t => t.id));
                    a.transacoes = a.transacoes.filter(t => !ids.has(t.id));
                    salvarFinancas(a); vibrar("medio");
                    toast(encerrar ? "Série encerrada." : "Próxima pulada.");
                    fecharFolha(); aoMudar();
                    return;
                  }
                  if (ev.target.closest("[data-sub-pronto]")) fecharSeletor();
                };
              });
              return;
            }
            const op = e.target.closest("[data-sub-escopo]");
            if (op) {
              escopoSerie = op.dataset.subEscopo; vibrar("leve");
              caixa.querySelectorAll("[data-sub-escopo]").forEach(x =>
                x.classList.toggle("on", x === op));
              folhaConteudo.querySelectorAll("#ft-escopo-serie button").forEach(b =>
                b.classList.toggle("on", b.dataset.valor === escopoSerie));
              return;
            }
            if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSeletor(); }
          };
        });
        return;
      }
      abrirSub("Recorrência", caixa => {
        const opcoes = [["nao", "Não repete"], ["fixa", "Fixa"],
          ["parcelada", "Parcelada"], ["repetida", "Repetida"]];
        /* v131 item 6: monta uma vez com todas as seções; toque só
           alterna .on/textos e mostra/esconde com altura animada */
        caixa.innerHTML = `
          <div class="ft-sub-grupo">
            ${opcoes.map(([v, r]) =>
              `<button type="button" class="ft-sub-opcao" data-sub-rec="${v}">${r}</button>`).join("")}
          </div>
          <div id="sub-rec-detalhe">
            <div id="sub-rec-vezes-bloco">
            <div class="ft-sub-rotulo" id="sub-rec-rotulo">Parcelas</div>
            <div class="ft-sub-passo">
              <button type="button" data-sub-vezes="-1" aria-label="Menos">−</button>
              <strong id="sub-rec-vezes"></strong>
              <button type="button" data-sub-vezes="1" aria-label="Mais">+</button>
            </div>
            <div class="ft-sub-grupo">
              ${[2, 3, 6, 10, 12].map(n =>
                `<button type="button" class="ft-sub-opcao" data-sub-vezes-n="${n}">${n}x</button>`).join("")}
            </div>
            </div>
            <div class="ft-sub-rotulo">Período</div>
            <div class="ft-sub-grupo">
              ${[["meses", "Meses"], ["semanas", "Semanas"], ["dias", "Dias"], ["anos", "Anos"]].map(([v, r]) =>
                `<button type="button" class="ft-sub-opcao" data-sub-periodo="${v}">${r}</button>`).join("")}
            </div>
          </div>
          <div class="sub-rec-previa" id="sub-rec-previa"></div>
          <p class="ft-sub-nota" id="sub-rec-nota" hidden></p>
          <button type="button" class="salvar dock-data-pronto" data-sub-pronto>Pronto</button>`;
        const atualizar = animarAltura => {
          const vezes = Math.max(1, Math.min(120, parseInt(($("#ft-vezes") || {}).value, 10) || 12));
          const periodo = ($("#ft-periodo") || {}).value || "meses";
          const base = parseValor($("#ft-valor").value) || 0;
          const total = Math.max(0, base + (parseValor($("#ft-encargos").value) || 0) -
            (parseValor($("#ft-desconto").value) || 0));
          const detalhe = recorrencia !== "nao";
          const aplicar = () => {
            caixa.querySelectorAll("[data-sub-rec]").forEach(b =>
              b.classList.toggle("on", b.dataset.subRec === recorrencia));
            caixa.querySelectorAll("[data-sub-vezes-n]").forEach(b =>
              b.classList.toggle("on", Number(b.dataset.subVezesN) === vezes));
            caixa.querySelectorAll("[data-sub-periodo]").forEach(b =>
              b.classList.toggle("on", b.dataset.subPeriodo === periodo));
            caixa.querySelector("#sub-rec-detalhe").hidden = !detalhe;
            caixa.querySelector("#sub-rec-vezes-bloco").hidden =
              recorrencia === "fixa";
            caixa.querySelector("#sub-rec-rotulo").textContent =
              recorrencia === "parcelada" ? "Parcelas" : "Vezes";
            caixa.querySelector("#sub-rec-vezes").textContent = vezes + "x";
            const nota = caixa.querySelector("#sub-rec-nota");
            nota.hidden = true; nota.textContent = "";
            const previa = caixa.querySelector("#sub-rec-previa");
            if (previa) {
              if (recorrencia === "nao") previa.innerHTML = "";
              else {
                const ocorrencias = finProximasOcorrencias(
                  finParseData($("#ft-data").value) || hojeISO(), periodo,
                  recorrencia === "fixa" ? 3 : vezes, total,
                  recorrencia === "parcelada");
                previa.innerHTML = subRotuloHTML("Próximas") +
                  `<div class="sub-rec-datas">${ocorrencias.map(o =>
                    `<span>${finDataBR(o.data).slice(0, 5)} · R$ ${brl(o.valor)}</span>`)
                    .join("")}</div>` +
                  (recorrencia === "parcelada"
                    ? `<div class="sub-linha"><span>${vezes}x</span>
                       <strong>Total R$ ${brl(total)}</strong></div>` : "");
              }
            }
          };
          if (animarAltura) finAnimarAltura(caixa, aplicar);
          else aplicar();
        };
        caixa.onclick = e => {
          const rec = e.target.closest("[data-sub-rec]");
          if (rec) {
            const mudou = recorrencia !== rec.dataset.subRec;
            recorrencia = rec.dataset.subRec; vibrar("leve");
            sincronizarRecorrencia(); atualizar(mudou); return;
          }
          const passo = e.target.closest("[data-sub-vezes]");
          const direto = e.target.closest("[data-sub-vezes-n]");
          if (passo || direto) {
            const campo = $("#ft-vezes");
            const atual = parseInt(campo.value, 10) || 12;
            campo.value = direto ? direto.dataset.subVezesN
              : Math.max(1, Math.min(120, atual + Number(passo.dataset.subVezes)));
            vibrar("leve"); sincronizarRecorrencia(); atualizar(false); return;
          }
          const per = e.target.closest("[data-sub-periodo]");
          if (per) {
            const campo = $("#ft-periodo"); campo.value = per.dataset.subPeriodo;
            const botao = folhaConteudo.querySelector('[data-seletor="ft-periodo"] .seletor-texto');
            if (botao) botao.textContent = per.textContent;
            vibrar("leve"); sincronizarRecorrencia(); atualizar(false); return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSeletor(); }
        };
        atualizar(false);
      });
    };
    /* aba dentro do pop-up: itens/divisão/pix sem maximizar */
    /* ---------- itens visuais (sem pipe na tela) ---------- */
    const itensDeTexto = texto => String(texto || "").split("\n")
      .map(l => l.trim()).filter(Boolean).map(linha => {
        const partes = linha.split("|").map(x => x.trim());
        const nome = partes[0] || "";
        const qtd = partes.length >= 3 ? (parseFloat(partes[1].replace(",", ".")) || 1) : 1;
        const valorTxt = partes.length >= 3 ? partes[2] : partes[1];
        const catNome = partes.length >= 4 ? partes[3] : "";
        const cat = catNome ? financas().categorias.find(c =>
          finNorm(finCategoriaNome(financas(), c.id)) === finNorm(catNome) ||
          finNorm(c.nome) === finNorm(catNome)) : null;
        return { nome, qtd, valor: parseValor(valorTxt) || 0,
          categoriaId: cat ? cat.id : "" };
      }).filter(i => i.nome);
    let itensVisuais = itensDeTexto($("#ft-itens") ? $("#ft-itens").value : "");
    const sincronizarItens = () => {
      const campo = $("#ft-itens");
      if (campo) campo.value = itensVisuais
        .filter(i => i.nome.trim())
        .map(i => [i.nome.trim(), String(i.qtd || 1).replace(".", ","),
          brl(i.valor || 0),
          i.categoriaId ? finCategoriaNome(financas(), i.categoriaId) : ""]
          .join(" | ").replace(/ \|\s*$/, "")).join("\n");
    };
    const itensHTML = () => {
      const soma = itensVisuais.reduce((t, i) => t + (i.qtd || 1) * (i.valor || 0), 0);
      const total = parseValor($("#ft-valor").value) || 0;
      const dif = total - soma;
      return `<div class="ft-itens-lista">${itensVisuais.map((i, idx) => {
        const cat = i.categoriaId
          ? financas().categorias.find(c => c.id === i.categoriaId) : null;
        return `<div class="ft-item-linha" data-item="${idx}">
          <button type="button" class="ft-item-simbolo" data-item-categoria="${idx}"
            aria-label="Categoria do item">${cat ? finSimboloHTML(cat)
            : '<span class="ft-item-sem">?</span>'}</button>
          <input class="ft-item-nome" data-item-nome="${idx}" autocomplete="off"
            value="${esc(i.nome)}" aria-label="Item">
          <input class="ft-item-qtd" data-item-qtd="${idx}" inputmode="decimal"
            autocomplete="off" value="${i.qtd}" aria-label="Quantidade">
          <input class="ft-item-valor" data-item-valor="${idx}" inputmode="decimal"
            autocomplete="off" value="${i.valor ? brl(i.valor) : ""}" aria-label="Valor">
          <button type="button" class="ft-item-remover" data-item-remover="${idx}"
            aria-label="Remover item">×</button>
        </div>`;
      }).join("")}</div>
      <button type="button" class="ft-mais-item" data-item-adicionar>+ item</button>
      ${itensVisuais.length ? `<button type="button" class="ft-itens-soma" data-itens-soma>
        <span>Itens R$ ${brl(soma)} · Total R$ ${brl(total)}</span>
        <strong>${Math.abs(dif) < 0.005 ? "Fecha" :
          (dif > 0 ? "Encargos R$ " + brl(dif) : "Desconto R$ " + brl(-dif))}</strong>
      </button>` : ""}`;
    };
    const ligarItens = caixa => {
      if (!caixa) return;
      const redesenhar = () => { caixa.innerHTML = itensHTML(); ligarItens(caixa); };
      caixa.querySelectorAll("[data-item-nome]").forEach(inp =>
        inp.addEventListener("input", () => {
          itensVisuais[Number(inp.dataset.itemNome)].nome = inp.value;
          sincronizarItens(); atualizarDock();
        }));
      caixa.querySelectorAll("[data-item-qtd]").forEach(inp =>
        inp.addEventListener("input", () => {
          itensVisuais[Number(inp.dataset.itemQtd)].qtd =
            parseFloat(inp.value.replace(",", ".")) || 1;
          sincronizarItens();
        }));
      caixa.querySelectorAll("[data-item-valor]").forEach(inp =>
        inp.addEventListener("input", () => {
          itensVisuais[Number(inp.dataset.itemValor)].valor =
            parseValor(inp.value) || 0;
          sincronizarItens();
        }));
      caixa.querySelectorAll("[data-item-remover]").forEach(b =>
        b.addEventListener("click", () => {
          itensVisuais.splice(Number(b.dataset.itemRemover), 1);
          sincronizarItens(); vibrar("leve"); redesenhar(); atualizarDock();
        }));
      const adicionar = caixa.querySelector("[data-item-adicionar]");
      if (adicionar) adicionar.addEventListener("click", () => {
        itensVisuais.push({ nome: "", qtd: 1, valor: 0,
          categoriaId: $("#ft-categoria") ? $("#ft-categoria").value : "" });
        vibrar("leve"); redesenhar();
        const nomes = caixa.querySelectorAll("[data-item-nome]");
        if (nomes.length) nomes[nomes.length - 1].focus();
      });
      caixa.querySelectorAll("[data-item-categoria]").forEach(b =>
        b.addEventListener("click", () => {
          const idx = Number(b.dataset.itemCategoria);
          abrirSubPopup("Categoria do item", sub => {
            const atual = financas();
            sub.innerHTML = `<div class="fin-filtro-categorias">
              <button type="button" data-item-cat="">Sem categoria</button>
              ${finOpcoesCategoria(atual, "despesa").map(([v, r, meta]) =>
                `<button type="button" data-item-cat="${esc(v)}"
                  class="${meta && !meta.principal ? "sub" : ""}">
                  ${meta ? meta.simboloHTML : ""}<span>${esc(r)}</span></button>`).join("")}
              </div>` + subProntoHTML();
            sub.onclick = e => {
              const escolha = e.target.closest("[data-item-cat]");
              if (escolha) {
                itensVisuais[idx].categoriaId = escolha.dataset.itemCat;
                sincronizarItens(); vibrar("leve");
                fecharSubPopup(); redesenhar(); return;
              }
              if (e.target.closest("[data-sub-pronto]")) fecharSubPopup();
            };
          });
        }));
      const somaBtn = caixa.querySelector("[data-itens-soma]");
      if (somaBtn) somaBtn.addEventListener("click", () => {
        const total = parseValor($("#ft-valor").value) || 0;
        const soma = itensVisuais.reduce((t, i) => t + (i.qtd || 1) * (i.valor || 0), 0);
        const dif = total - soma;
        finAbrirComposicao("Itens", [
          ...itensVisuais.map(i => finLinhaValor(
            i.nome + (i.qtd > 1 ? " ×" + i.qtd : ""), (i.qtd || 1) * (i.valor || 0))),
          ...(Math.abs(dif) >= 0.005 ? [finLinhaValor(
            dif > 0 ? "Encargos" : "Desconto", Math.abs(dif),
            dif > 0 ? "+" : "-")] : []),
          finLinhaValor("Total", total)
        ]);
      });
    };
    const desenharItensEm = seletorCaixa => {
      const caixa = folhaConteudo.querySelector(seletorCaixa);
      if (caixa) { caixa.innerHTML = itensHTML(); ligarItens(caixa); }
    };

    let abaAberta = null;
    const resgatarBlocosAba = () => {
      const form = folhaConteudo.querySelector(".form");
      for (const id of ["ft-divisao-bloco", "ft-comprovante-bloco"]) {
        const bloco = document.getElementById(id);
        if (bloco && form && !form.contains(bloco)) form.appendChild(bloco);
      }
    };
    const desenharAba = () => {
      const aba = $("#ft-aba"), corpo = $("#ft-aba-corpo");
      /* divisão/pix-e-anexo/mais usam blocos do formulário completo */
      if (abaAberta && abaAberta !== "itens") garantirFormulario();
      finAnimarAltura(folha, () => desenharAbaCorpo(aba, corpo));
      if (abaAberta && !finMovReduzido())
        corpo.animate(
          [{ opacity: 0, transform: "translate3d(0,8px,0)" },
           { opacity: 1, transform: "none" }],
          { duration: 200, easing: "cubic-bezier(.22,1,.36,1)" });
    };
    const desenharAbaCorpo = (aba, corpo) => {
      resgatarBlocosAba();
      aba.hidden = !abaAberta;
      $("#ft-chip-detalhes").classList.toggle("on", !!abaAberta);
      if (!abaAberta) return;
      aba.querySelectorAll("[data-aba]").forEach(b =>
        b.classList.toggle("on", b.dataset.aba === abaAberta));
      if (abaAberta === "itens") {
        corpo.innerHTML = `<div id="ft-aba-itens"></div>`;
        desenharItensEm("#ft-aba-itens");
      } else if (abaAberta === "divisao") {
        corpo.innerHTML = "";
        const bloco = $("#ft-divisao-bloco");
        if (bloco) { bloco.hidden = tipo === "transferencia"; corpo.appendChild(bloco); }
      } else if (abaAberta === "mais") {
        corpo.innerHTML = `
          <div class="ft-sub-grupo">
          <button type="button" class="ft-sub-opcao" data-aba-tipo>Tipo · ${nomeTipo()}</button>
          <button type="button" class="ft-sub-opcao" data-aba-recorrencia>Recorrência · ${trans && trans.serieId ? "Série " + trans.parcelaAtual + "/" + trans.parcelaTotal : recorrencia === "nao" ? "Não repete" : recorrencia === "fixa" ? "Fixa" : recorrencia === "parcelada" ? "Parcelada" : "Repetida"}</button>
          <button type="button" class="ft-sub-opcao" data-aba-status>Status · ${esc(rotuloStatusAtual())}${status === "pendente" ? " · " + (efetivacaoAutomatica ? "efetiva no vencimento" : "efetivação manual") : ""}</button>
          ${tipo === "receita" ? `<button type="button" class="ft-sub-opcao" data-aba-reembolso>Reembolso de…</button>` : ""}
          ${tipo !== "transferencia" ? `<button type="button" class="ft-sub-opcao" data-aba-nova-cat>+ Nova categoria</button>` : ""}
          ${trans ? `<button type="button" class="ft-sub-opcao" data-aba-apagar>Apagar transação</button>` : ""}
          </div>
          ${trans && trans.serieId ? `<div class="ft-sub-rotulo">Editar série</div>
          <div class="ft-sub-grupo">${[["esta", "Esta"], ["futuras", "Futuras"], ["todas", "Todas"]].map(([v, r]) =>
            `<button type="button" class="ft-sub-opcao ${escopoSerie === v ? "on" : ""}" data-aba-escopo="${v}">${r}</button>`).join("")}</div>` : ""}
          <div class="ft-sub-rotulo">Datas</div>
          <div class="ft-aba-dupla">
            <label>Lançamento<input id="ft-aba-lancamento" inputmode="numeric" autocomplete="off" value="${esc($("#ft-lancamento").value)}"></label>
            <label>Efetivação<input id="ft-aba-efetivacao" inputmode="numeric" autocomplete="off" value="${esc($("#ft-efetivacao").value)}"></label>
          </div>
          <div class="ft-sub-rotulo">Tags, encargos e desconto</div>
          <input id="ft-aba-tags" autocomplete="off" aria-label="Tags separadas por vírgula" value="${esc($("#ft-tags").value)}">
          <div class="ft-aba-dupla">
            <label>Encargos<input id="ft-aba-encargos" inputmode="decimal" autocomplete="off" value="${esc($("#ft-encargos").value)}"></label>
            <label>Desconto<input id="ft-aba-desconto" inputmode="decimal" autocomplete="off" value="${esc($("#ft-desconto").value)}"></label>
          </div>`;
        const ligar = (sel, fn) => { const el = corpo.querySelector(sel);
          if (el) el.addEventListener("click", () => { vibrar("leve"); fn(); }); };
        ligar("[data-aba-recorrencia]", abrirRecorrencia);
        ligar("[data-aba-status]", abrirStatus);
        ligar("[data-aba-reembolso]", () => {
          garantirFormulario();
          abrirSeletor("ft-reembolso"); finPrePosicionarSeletor();
        });
        ligar("[data-aba-nova-cat]", () => criarCategoriaRapida());
        ligar("[data-aba-apagar]", () => {
          garantirFormulario();
          const b = $("#ft-apagar"); if (b) b.click();
        });
        ligar("[data-aba-tipo]", () => abrirSubPopup("Tipo", caixa => {
          caixa.innerHTML = subGrupoHTML(
            [["despesa", "Despesa"], ["receita", "Receita"], ["transferencia", "Transferência"]],
            tipo, "sub-ft-tipo") + subProntoHTML();
          caixa.onclick = e => {
            const op = e.target.closest("[data-sub-ft-tipo]");
            if (op) {
              garantirFormulario();
              const btn = folhaConteudo.querySelector(
                '#ft-tipo button[data-valor="' + op.dataset.subFtTipo + '"]');
              if (btn) btn.click();
              vibrar("leve"); fecharSubPopup(); desenharAba(); return;
            }
            if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
          };
        }));
        corpo.querySelectorAll("[data-aba-escopo]").forEach(b =>
          b.addEventListener("click", () => {
            escopoSerie = b.dataset.abaEscopo; vibrar("leve");
            corpo.querySelectorAll("[data-aba-escopo]").forEach(x =>
              x.classList.toggle("on", x === b));
            folhaConteudo.querySelectorAll("#ft-escopo-serie button").forEach(x =>
              x.classList.toggle("on", x.dataset.valor === escopoSerie));
          }));
        for (const [abaId, campoId] of [["ft-aba-lancamento", "ft-lancamento"],
            ["ft-aba-efetivacao", "ft-efetivacao"], ["ft-aba-tags", "ft-tags"],
            ["ft-aba-encargos", "ft-encargos"], ["ft-aba-desconto", "ft-desconto"]]) {
          corpo.querySelector("#" + abaId).addEventListener("input", e => {
            const campo = $("#" + campoId); campo.value = e.target.value;
            campo.dispatchEvent(new Event("input", { bubbles: true }));
            atualizarDock();
          });
        }
      } else {
        corpo.innerHTML = `<input id="ft-aba-pix" autocomplete="off" aria-label="Nome no Pix"
          value="${esc($("#ft-descricao-pix").value)}">`;
        corpo.querySelector("#ft-aba-pix").addEventListener("input", e => {
          $("#ft-descricao-pix").value = e.target.value;
          const memoria = finMemoriaLoja(financas(), tipo, e.target.value);
          if (memoria && memoria.descricao && !$("#ft-descricao").value.trim()) {
            $("#ft-descricao").value = memoria.descricao;
            $("#ft-dock-titulo").value = memoria.descricao;
          }
          aplicarMemoria(e.target.value);
          atualizarDock();
        });
        const bloco = $("#ft-comprovante-bloco");
        if (bloco) corpo.appendChild(bloco);
      }
    };
    $("#ft-aba").addEventListener("click", e => {
      const tab = e.target.closest("[data-aba]");
      if (tab) { abaAberta = tab.dataset.aba; vibrar("leve"); desenharAba(); }
    });
    $("#ft-dock-status").addEventListener("click", abrirStatus);
    $("#ft-chip-efetivacao").addEventListener("click", abrirStatus);
    $("#ft-chip-recorrencia").addEventListener("click", abrirRecorrencia);
    $("#ft-chip-detalhes").addEventListener("click", () => {
      abaAberta = abaAberta ? null : "itens";
      vibrar("leve"); desenharAba();
    });
    const chipPixBtn = $("#ft-chip-pix");
    if (chipPixBtn) chipPixBtn.addEventListener("click", () => {
      abaAberta = "pix"; vibrar("leve"); desenharAba();
    });
    atualizarDock();
    const abrirCategoriaCompleta = (paiId = "") => {
      const rasc = { tipo, status, descricao: $("#ft-descricao").value,
        valor: $("#ft-valor").value, data: $("#ft-data").value, hora,
        contaId: $("#ft-conta").value, contaDestinoId: $("#ft-destino").value,
        categoriaId: $("#ft-categoria") ? $("#ft-categoria").value : "",
        tags: $("#ft-tags").value, cupom,
        descricaoPix: $("#ft-descricao-pix").value,
        encargos: $("#ft-encargos").value, desconto: $("#ft-desconto").value,
        dataLancamento: $("#ft-lancamento").value,
        dataEfetivacao: $("#ft-efetivacao").value, efetivacaoAutomatica,
        itensTexto: $("#ft-itens").value, categoriasDivisao: lerDivisao(),
        comprovante,
        reembolsoDeId: $("#ft-reembolso") ? $("#ft-reembolso").value : "" };
      abrirFormCategoria("", tipo, paiId, () => abrirFormTransacao(id, aoMudar, rasc));
    };
    finAoCriarCategoria = paiId => { garantirFormulario(); abrirCategoriaCompleta(paiId); };
    /* formulário completo: liga tudo de uma vez quando monta */
    function ligarFormulario() {
    try { desenharItensEm("#ft-itens-completo"); } catch (e) {}
    folhaConteudo.querySelectorAll("[data-frequente]").forEach(b =>
      b.addEventListener("click", () => {
        const t = f.transacoes.find(x => x.id === b.dataset.frequente);
        if (!t) return;
        $("#ft-descricao").value = t.descricao;
        $("#ft-dock-titulo").value = t.descricao;
        if (t.categoriaId && $("#ft-categoria")) {
          $("#ft-categoria").value = t.categoriaId;
          const def = seletores.get("ft-categoria");
          const op = def && def.opcoes.find(([v]) => v === t.categoriaId);
          const botao = folhaConteudo.querySelector('[data-seletor="ft-categoria"] .seletor-texto');
          if (op && botao) botao.textContent = op[1];
        }
        if (t.contaId && $("#ft-conta")) $("#ft-conta").value = t.contaId;
        vibrar("leve"); atualizarDock();
      }));
    const duplicar = $("#ft-duplicar");
    if (duplicar) duplicar.addEventListener("click", () => {
      fecharFolha();
      setTimeout(() => abrirFormTransacao("", aoMudar, {
        tipo: trans.tipo, status: trans.status, descricao: trans.descricao,
        valor: brl(trans.valorBase ?? trans.valor), categoriaId: trans.categoriaId,
        contaId: trans.contaId, contaDestinoId: trans.contaDestinoId,
        data: finDataBR(diaChave()), descricaoPix: trans.descricaoPix,
        observacoes: trans.observacoes, tags: (trans.tags || []).join(", "),
        encargos: trans.encargos ? brl(trans.encargos) : "",
        desconto: trans.desconto ? brl(trans.desconto) : "",
        encargoCategoriaId: trans.encargoCategoriaId || "",
        itensTexto: (trans.itens || []).map(i => [i.nome,
          i.quantidade + (i.unidade ? " " + i.unidade : ""), brl(i.valor),
          i.categoriaId ? finCategoriaNome(f, i.categoriaId) : ""].join(" | ")).join("\n"),
        categoriasDivisao: trans.categoriasDivisao || []
      }), 60);
    });
    const salvarContinuarBtn = $("#ft-salvar-continuar");
    if (salvarContinuarBtn) salvarContinuarBtn.addEventListener("click", () => {
      salvarContinuar = true;
      $("#ft-salvar").click();
    });
    $("#ft-descricao").addEventListener("input", e => {
      $("#ft-dock-titulo").value = e.target.value;
    });
    $("#ft-hora-botao").addEventListener("click", abrirDataHora);
    ligarCapsulas("#ft-tipo", v => {
      tipo = v;
      if (!trans) $("#ft-titulo").textContent = tituloTipo();
      /* categorias de receita e despesa são separadas (Mobills);
         transferência não tem categoria, tem origem e destino */
      $("#ft-categoria-bloco").hidden = tipo === "transferencia";
      $("#ft-destino-bloco").hidden = tipo !== "transferencia";
      $("#ft-nova-categoria").hidden = tipo === "transferencia"; $("#ft-cupom-bloco").hidden = tipo !== "despesa";
      $("#ft-divisao-bloco").hidden = tipo === "transferencia";
      $("#ft-divisao-secao").hidden = tipo === "transferencia";
      $("#ft-reembolso-bloco").hidden = tipo !== "receita";
      desenharDivisao([]);
      if (tipo !== "transferencia")
        $("#ft-categoria-bloco").innerHTML =
          seletorHTML("ft-categoria",
            "Categoria · " + (tipo === "receita" ? "Receita" : "Despesa"),
            opcoesCategoria(), "", FIN_SELETOR_CATEGORIA);
      $("#ft-conta-bloco").innerHTML = seletorHTML("ft-conta",
        tipo === "transferencia" ? "Conta de origem" : "Conta", opcoesConta,
        $("#ft-conta") ? $("#ft-conta").value : "");
      $("#ft-status").innerHTML = rotuloStatus().map(([valor, rotulo]) =>
        `<button data-valor="${valor}" class="${valor === status ? "on" : ""}">${rotulo}</button>`).join("");
      ligarCapsulas("#ft-status", s => { status = s; atualizarDock(); });
      atualizarDock();
    });
    ligarCapsulas("#ft-status", s => { status = s; atualizarDock(); });
    if (!trans) ligarCapsulas("#ft-recorrencia", v => {
      recorrencia = v;
      $("#ft-repetida-bloco").hidden = v === "nao";
      $("#ft-vezes-rotulo").textContent = v === "parcelada" ? "Parcelas" : "Vezes";
      atualizarTotal(); atualizarDock();
    });
    ligarCapsulas("#ft-efetivacao-modo", v => { efetivacaoAutomatica = v === "automatica"; atualizarDock(); });
    if (trans && trans.serieId) ligarCapsulas("#ft-escopo-serie", v => { escopoSerie = v; });
    ["ft-valor", "ft-encargos", "ft-desconto", "ft-vezes"].forEach(idCampo => {
      const el = $("#" + idCampo);
      if (el) { el.addEventListener("input", atualizarTotal);
        el.addEventListener("valor-externo", atualizarTotal); }
    });
    atualizarTotal();
    desenharDivisao(divisaoInicial);
    $("#ft-itens").addEventListener("input", atualizarDock);
    $("#ft-descricao-pix").addEventListener("input", atualizarDock);
    $("#ft-divisao-add").addEventListener("click", () => {
      const atuais = lerDivisao(); atuais.push({ categoriaId: "", valor: 0 });
      desenharDivisao(atuais); vibrar("leve");
    });
    /* comprovante foto/PDF guardado na transação (imagem reduzida) */
    const mostrarComprovante = () => {
      const totalKB = Math.round(finComprovantesTamanho(financas()) / 1024);
      $("#ft-comprovante-nome").textContent = comprovante
        ? comprovante.nome + " · " + Math.round(comprovante.dados.length / 1024) +
          " KB · comprovantes no Synapse: " + totalKB + " KB"
        : "Nenhum anexo · comprovantes no Synapse: " + totalKB + " KB";
      $("#ft-comprovante-ver").hidden = !comprovante;
      $("#ft-comprovante-remover").hidden = !comprovante;
    };
    $("#ft-comprovante").addEventListener("change", async e => {
      const arq = e.target.files[0]; if (!arq) return;
      try {
        if (arq.type === "application/pdf") {
          if (arq.size > 1500000) { toast("PDF grande demais.", "Até 1,5 MB pra guardar no Synapse."); return; }
          comprovante = { nome: arq.name, tipo: arq.type,
            dados: await new Promise((ok, erro) => { const r = new FileReader();
              r.onload = () => ok(r.result); r.onerror = erro; r.readAsDataURL(arq); }) };
        } else if (arq.type.startsWith("image/")) {
          const bmp = await createImageBitmap(arq);
          /* reduz até caber: foto grande estourava a quota do aparelho
             e o sync subia megabytes a cada toque */
          let dados = "", lado = 1200, qualidade = 0.82;
          for (let i = 0; i < 5; i++) {
            const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
            const tela = document.createElement("canvas");
            tela.width = Math.max(1, Math.round(bmp.width * escala));
            tela.height = Math.max(1, Math.round(bmp.height * escala));
            tela.getContext("2d").drawImage(bmp, 0, 0, tela.width, tela.height);
            dados = tela.toDataURL("image/jpeg", qualidade);
            if (dados.length <= 700000) break;
            lado = Math.round(lado * 0.75); qualidade = Math.max(0.5, qualidade - 0.12);
          }
          comprovante = { nome: arq.name, tipo: "image/jpeg", dados };
        } else { toast("Anexo não aceito.", "Foto ou PDF."); return; }
        mostrarComprovante(); atualizarDock(); vibrar("leve");
        toast("Comprovante anexado.", comprovante.nome);
      } catch (err) { toast("Não consegui anexar.", "Tente outra foto ou PDF."); }
    });
    $("#ft-comprovante-ver").addEventListener("click", () => {
      if (!comprovante) return;
      const tiposOk = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
      if (!tiposOk.includes(comprovante.tipo)) {
        toast("Anexo não reconhecido.", "Foto ou PDF."); return;
      }
      const b64 = comprovante.dados.split(",")[1] || "";
      const bin = atob(b64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: comprovante.tipo }));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    $("#ft-comprovante-remover").addEventListener("click", () => {
      comprovante = null; mostrarComprovante(); atualizarDock(); vibrar("leve");
    });
    folhaConteudo.querySelectorAll("[data-data-rapida]").forEach(b =>
      b.addEventListener("click", () => {
        const d = new Date();
        d.setDate(d.getDate() + Number(b.dataset.dataRapida));
        $("#ft-data").value = finDataBR(diaChave(d));
      }));
    let cupomStream=null,cupomTimer=null;
    const cupomParar=()=>{clearInterval(cupomTimer);cupomTimer=null;
      if(cupomStream){cupomStream.getTracks().forEach(t=>t.stop());cupomStream=null}};
    const cupomStatus=t=>{$("#ft-cupom-status").textContent=t};
    const cupomAplicar=async texto=>{
      const qrAntes=cupomDadosQR(texto);
      if(qrAntes.chave&&financas().transacoes.some(t=>t.id!==id&&
          t.cupom&&t.cupom.chave===qrAntes.chave)){
        cupomStatus("Esse cupom já foi lançado. Não lancei de novo.");return;
      }
      cupomParar();cupomStatus("Consultando a SEFAZ…");
      try{cupom=await cupomConsultar(texto);
        if(cupom.emitente)$("#ft-descricao").value=cupom.emitente;
        else if(cupom.itens[0])$("#ft-descricao").value=cupom.itens[0].nome;
        if(isFinite(cupom.total)){$("#ft-valor").value=brl(cupom.total);$("#ft-valor").dispatchEvent(new Event("valor-externo", { bubbles: true }));}
        if(cupom.data){$("#ft-data").value=finDataBR(cupom.data);atualizarDock();}
        status="efetivada";
        folhaConteudo.querySelectorAll("#ft-status button").forEach(b=>b.classList.toggle("on",b.dataset.valor===status));
        if(cupom.itens.length&&!$("#ft-itens").value.trim())
          $("#ft-itens").value=cupom.itens.map(i=>[i.nome,
            i.quantidade+(i.unidade?" "+i.unidade:""),brl(i.valor),""].join(" | ")).join("\n");
        itensVisuais = itensDeTexto($("#ft-itens").value);
        desenharItensEm("#ft-itens-completo");
        if (abaAberta === "itens") desenharItensEm("#ft-aba-itens");
        $("#ft-cupom-itens").innerHTML=cupom.itens.map((i,n)=>
          '<div style="--i:'+n+'"><span>'+esc(i.nome)+'<small>'+i.quantidade+' un.</small></span><strong>R$ '+brl(i.valor)+'</strong></div>').join("");
        cupomStatus(cupom.itens.length?cupom.itens.length+" item(ns) lido(s). Confira e salve.":"Valor lido. Confira e salve.");
        vibrar("leve");
      }catch(e){
        const qr=cupomDadosQR(texto);
        if(qr.chave||/^https?:\/\//i.test(qr.bruto)){
          cupom={emitente:"",itens:[],total:qr.total,data:qr.data,chave:qr.chave,
            link:qr.bruto,estado:"pendente",cpfNaNota:false,
            tentativas:1,proximaTentativa:Date.now()+10*60*1000};
          if(isFinite(qr.total)){$("#ft-valor").value=brl(qr.total);$("#ft-valor").dispatchEvent(new Event("valor-externo", { bubbles: true }));}
          cupomStatus("Nota guardada como pendente. Tento ler de novo em 10 minutos.");
        }else cupomStatus("Não consegui ler agora: "+e.message);
      }
    };
    $("#ft-cupom-abrir").addEventListener("click",()=>{
      const painel=$("#ft-cupom-painel");painel.hidden=!painel.hidden;
      painel.classList.toggle("on",!painel.hidden);if(painel.hidden)cupomParar();});
    $("#ft-cupom-ler").addEventListener("click",()=>cupomAplicar($("#ft-cupom-link").value));
    $("#ft-cupom-foto").addEventListener("change",async e=>{
      const arq=e.target.files[0];if(!arq)return;
      if(!("BarcodeDetector" in window)){cupomStatus("Este aparelho não lê QR da foto. Cole o link.");return}
      try{const bmp=await createImageBitmap(arq);
        const cod=await new BarcodeDetector({formats:["qr_code"]}).detect(bmp);
        if(cod[0])cupomAplicar(cod[0].rawValue);else cupomStatus("QR não encontrado na foto.");
      }catch(err){cupomStatus("Não consegui ler a foto.");}});
    $("#ft-cupom-camera").addEventListener("click",async()=>{
      if(!navigator.mediaDevices?.getUserMedia||!("BarcodeDetector" in window)){
        cupomStatus("Câmera/QR não disponível aqui. Use Foto ou cole o link.");return}
      try{cupomStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
        const video=$("#ft-cupom-video");video.srcObject=cupomStream;video.classList.add("on");await video.play();
        const detector=new BarcodeDetector({formats:["qr_code"]});cupomStatus("Aponte para o QR do cupom.");
        cupomTimer=setInterval(async()=>{try{const cod=await detector.detect(video);
          if(cod[0])cupomAplicar(cod[0].rawValue)}catch(e){}},350);
      }catch(e){cupomStatus("Sem acesso à câmera. Use Foto ou cole o link.");}});
    $("#ft-nova-categoria").addEventListener("click", () => criarCategoriaRapida());
    $("#ft-salvar").addEventListener("click", () => {
      const descricao = $("#ft-descricao").value.trim();
      const valorBase = parseValor($("#ft-valor").value);
      const encargos = parseValor($("#ft-encargos").value) || 0;
      const desconto = parseValor($("#ft-desconto").value) || 0;
      const valor = tipo === "transferencia"
        ? Math.round(Math.max(0, valorBase || 0) * 100) / 100
        : Math.round(Math.max(0, (valorBase || 0) + encargos - desconto) * 100) / 100;
      const data = finParseData($("#ft-data").value);
      if (!isFinite(valorBase) || valorBase <= 0 || valor <= 0) { toast("Informe o valor."); return; }
      if (!data) { toast("Informe o vencimento.", "Use dd/mm/aaaa."); return; }
      const dataLancamento = finParseData($("#ft-lancamento").value) || diaChave();
      const dataEfetivacao = finParseData($("#ft-efetivacao").value);
      const contaId = $("#ft-conta").value;
      const contaDestinoId = tipo === "transferencia" ? $("#ft-destino").value : "";
      if (tipo === "transferencia" && (!contaId || !contaDestinoId || contaId === contaDestinoId)) {
        toast("Selecione origem e destino diferentes."); return;
      }
      const categoriaId = tipo === "transferencia" ? "" : $("#ft-categoria").value;
      if (tipo !== "transferencia" && !categoriaId) {
        salvarAposCategoria = true;
        $("#ft-chip-categoria").click(); return;
      }
      /* itens: nome | qtd | valor | categoria própria (opcional) */
      const atual = financas();
      const acharCategoria = nome => {
        const alvo = finNorm(nome).trim();
        if (!alvo) return "";
        const c = atual.categorias.find(x => x.tipo === tipo &&
          (finNorm(finCategoriaNome(atual, x.id)) === alvo ||
           finNorm(x.nome) === alvo));
        return c ? c.id : "";
      };
      sincronizarItens();
      const itens = $("#ft-itens").value.split("\n").map(linha => linha.trim())
        .filter(Boolean).map(linha => {
          const [nome, qtd, val, catNome] = linha.split("|").map(x => (x || "").trim());
          const qtdM = /^([\d.,]+)\s*([a-zA-ZÀ-ÿ%]*)$/.exec(qtd || "");
          const quantidade = (qtdM ? parseValor(qtdM[1]) : parseValor(qtd)) || 1;
          const unidade = qtdM ? qtdM[2].toLowerCase() : "";
          const valorItem = parseValor(val) || 0;
          return { nome, quantidade, unidade, valor: valorItem,
            precoUnitario: quantidade ? valorItem / quantidade : valorItem,
            categoriaId: acharCategoria(catNome) };
        }).filter(i => i.nome);
      /* divisão: linhas manuais mandam; senão nasce dos itens com
         categoria própria (resto vai pra categoria principal) */
      let categoriasDivisao = tipo === "transferencia" ? [] : finDivisaoFundir(lerDivisao());
      const encargoCategoriaId = $("#ft-encargo-categoria")
        ? $("#ft-encargo-categoria").value : "";
      if (tipo === "transferencia" && encargos > 0 && !encargoCategoriaId) {
        toast("Categoria da taxa.");
        abrirSeletor("ft-encargo-categoria"); finPrePosicionarSeletor();
        return;
      }
      if (categoriasDivisao.length) {
        if (categoriasDivisao.some(d => !d.categoriaId || !(d.valor > 0))) {
          toast("Complete a divisão.", "Cada parte precisa de categoria e valor."); return;
        }
        const soma = categoriasDivisao.reduce((x, d) => x + d.valor, 0);
        if (Math.abs(soma - valor) > 0.005) {
          toast("Divisão não fecha.", "Partes somam R$ " + brl(soma) +
            " e o total é R$ " + brl(valor) + "."); return;
        }
      } else if (tipo !== "transferencia" && itens.some(i => i.categoriaId && i.valor > 0)) {
        const porCat = new Map();
        let comCategoria = 0;
        for (const i of itens) if (i.categoriaId && i.valor > 0) {
          porCat.set(i.categoriaId, (porCat.get(i.categoriaId) || 0) + i.valor);
          comCategoria += i.valor;
        }
        const resto = Math.round((valor - comCategoria) * 100) / 100;
        if (resto > 0) porCat.set(categoriaId, (porCat.get(categoriaId) || 0) + resto);
        if (resto >= 0 && porCat.size > 1)
          categoriasDivisao = [...porCat].map(([cid, v]) =>
            ({ categoriaId: cid, valor: Math.round(v * 100) / 100 }));
      }
      if (tipo !== "transferencia" && encargos > 0 && encargoCategoriaId) {
        const baseLinhas = categoriasDivisao.length
          ? categoriasDivisao : [{ categoriaId, valor }];
        const alvoBase = Math.max(0, Math.round((valor - encargos) * 100));
        const somaBase = baseLinhas.reduce((x, d) => x + Math.round(d.valor * 100), 0) || 1;
        let acumulado = 0;
        const escaladas = baseLinhas.map((d, i) => {
          const cent = i === baseLinhas.length - 1
            ? alvoBase - acumulado
            : Math.round(Math.round(d.valor * 100) * alvoBase / somaBase);
          acumulado += cent;
          return { categoriaId: d.categoriaId, valor: cent / 100 };
        });
        categoriasDivisao = finDivisaoFundir([...escaladas,
          { categoriaId: encargoCategoriaId, valor: encargos }]);
      }
      const reembolsoDeId = tipo === "receita" && $("#ft-reembolso")
        ? $("#ft-reembolso").value : "";
      if (reembolsoDeId) {
        const original = atual.transacoes.find(t => t.id === reembolsoDeId);
        if (!original || original.tipo !== "despesa") {
          toast("Despesa do reembolso não existe mais.",
            "Escolha outra ou salve como receita comum."); return;
        }
        const jaReembolsado = atual.transacoes
          .filter(t => t.reembolsoDeId === reembolsoDeId && t.id !== id)
          .reduce((x, t) => x + t.valor, 0);
        if (jaReembolsado + valor > original.valor + 0.005) {
          toast("Reembolso maior que a despesa.",
            "Original R$ " + brl(original.valor) + ", já reembolsado R$ " +
            brl(jaReembolsado) + ". O que passar disso é receita comum."); return;
        }
      }
      if (trans && tipo === "despesa") {
        const ligado = atual.transacoes
          .filter(t => t.reembolsoDeId === id)
          .reduce((x, t) => x + t.valor, 0);
        if (ligado > valor + 0.005) {
          toast("Reembolso ligado maior que o novo valor.",
            "Já foram reembolsados R$ " + brl(ligado) + " desta despesa."); return;
        }
      }
      const agora = new Date();
      const horaAgora = String(agora.getHours()).padStart(2, "0") + ":" +
        String(agora.getMinutes()).padStart(2, "0");
      const dados = { tipo, descricao, valor, valorBase, encargos, desconto,
        descricaoPix: $("#ft-descricao-pix").value.trim(),
        observacoes: $("#ft-observacoes") ? $("#ft-observacoes").value.trim() : "",
        encargoCategoriaId,
        itens: tipo === "despesa" ? itens : [],
        comprovante,
        data, hora, dataLancamento,
        horaLancamento: trans ? trans.horaLancamento : horaAgora,
        dataVencimento: data,
        dataEfetivacao: status === "efetivada"
          ? (dataEfetivacao || data) : dataEfetivacao,
        horaEfetivacao: status === "efetivada" ? (hora || horaAgora) : "",
        efetivacaoAutomatica,
        status, contaId, contaDestinoId, categoriaId, categoriasDivisao,
        tags: [...new Set([...$("#ft-tags").value.split(",").map(x => x.trim().replace(/^#/, "")),
          ...($("#ft-observacoes") ? $("#ft-observacoes").value.match(/#[\p{L}\p{N}_-]+/gu) || [] : [])
            .map(x => x.slice(1))].filter(Boolean))],
        reembolsoDeId,
        recorrente: trans ? trans.recorrente : recorrencia !== "nao",
        cupom: tipo === "despesa" ? cupom : null };
      if (trans) {
        /* série: esta / futuras / todas. Editar SÓ esta com mudança
           substantiva desvincula da série (exceção de verdade, achado
           Lupa): futuras/todas depois não sobrescrevem nem apagam a
           exceção. Só efetivar/mudar status não desvincula — é o uso
           normal da ocorrência dentro da série. */
        const excecaoEsta = !!(trans.serieId && escopoSerie === "esta" &&
          (dados.descricao !== trans.descricao ||
           Math.abs(dados.valor - trans.valor) > 0.005 ||
           dados.data !== trans.data || dados.contaId !== trans.contaId ||
           dados.contaDestinoId !== (trans.contaDestinoId || "") ||
           dados.categoriaId !== (trans.categoriaId || "") ||
           dados.tipo !== trans.tipo));
        const alvos = trans.serieId && escopoSerie !== "esta"
          ? atual.transacoes.filter(x => x.serieId === trans.serieId &&
              !finJaEfetivou(x) &&
              (escopoSerie === "todas" || x.parcelaAtual >= trans.parcelaAtual))
          : atual.transacoes.filter(x => x.id === id);
        for (const t of alvos) {
          const ehEsta = t.id === id;
          Object.assign(t, dados, ehEsta ? {} : {
            data: t.data, dataVencimento: t.dataVencimento,
            dataLancamento: t.dataLancamento, horaLancamento: t.horaLancamento,
            status: t.status,
            dataEfetivacao: t.status === "efetivada"
              ? (t.dataEfetivacao || t.data) : "",
            itens: t.itens, comprovante: t.comprovante, cupom: t.cupom,
            reembolsoDeId: t.reembolsoDeId,
            /* parcelada: valor/divisão de cada parcela já fecham no
               total — editar em série não reescreve a divisão */
            ...(trans.serieTipo === "parcelada" ? {
              valor: t.valor, valorBase: t.valorBase,
              encargos: t.encargos, desconto: t.desconto,
              categoriasDivisao: t.categoriasDivisao } : {}) });
          if (ehEsta && excecaoEsta)
            Object.assign(t, { serieId: "", serieTipo: "", seriePeriodo: "",
              parcelaAtual: 0, parcelaTotal: 0, recorrente: false });
        }
      } else if (recorrencia === "nao") {
        atual.transacoes.push({ id: uid(), ...dados,
          serieId: "", serieTipo: "", parcelaAtual: 0, parcelaTotal: 0 });
      } else {
        /* fixa repete o valor no período escolhido (janela renovável);
           repetida repete o valor inteiro N vezes; parcelada DIVIDE. */
        const periodo = ($("#ft-periodo") || {}).value || "meses";
        const vezes = recorrencia === "fixa" ? (FIN_FIXA_JANELA[periodo] || 12)
          : Math.max(1, Math.min(120, parseInt($("#ft-vezes").value, 10) || 1));
        const serieId = uid();
        const [a, m, d] = data.split("-").map(Number);
        const centavosTotal = Math.round(valor * 100);
        for (let i = 0; i < vezes; i++) {
          let venc;
          if (periodo === "meses") venc = finDataSomarMeses(data, i, d);
          else if (periodo === "anos") venc = finDataSomarMeses(data, i * 12, d);
          else {
            const dt = new Date(a, m - 1, d);
            dt.setDate(dt.getDate() + (periodo === "semanas" ? i * 7 : i));
            venc = diaChave(dt);
          }
          const valorParcela = recorrencia === "parcelada"
            ? (Math.floor(centavosTotal / vezes) +
               (i < centavosTotal % vezes ? 1 : 0)) / 100
            : valor;
          const statusParcela = i === 0 ? status : "pendente";
          atual.transacoes.push({ id: uid(), ...dados,
            valor: valorParcela,
            valorBase: recorrencia === "parcelada" ? valorParcela : valorBase,
            /* fixa/repetida repetem o valor inteiro: encargo/desconto
               repetem junto pra base + encargos − desconto fechar.
               Parcelada já dividiu o total com eles dentro. */
            encargos: recorrencia === "parcelada" ? 0 : encargos,
            desconto: recorrencia === "parcelada" ? 0 : desconto,
            categoriasDivisao: recorrencia === "parcelada"
              ? finRatearDivisao(categoriasDivisao, valorParcela, valor, i, vezes)
              : categoriasDivisao,
            itens: i === 0 ? dados.itens : [],
            comprovante: i === 0 ? comprovante : null,
            cupom: i === 0 ? cupom : null,
            data: venc, dataVencimento: venc,
            dataLancamento: i === 0 ? dataLancamento : venc,
            dataEfetivacao: statusParcela === "efetivada" ? venc : "",
            status: statusParcela,
            serieId, serieTipo: recorrencia, seriePeriodo: periodo,
            serieDiaAncora: d,
            parcelaAtual: i + 1, parcelaTotal: vezes });
        }
      }
      /* taxa de transferência = despesa vinculada, uma por ocorrência */
      if (tipo === "transferencia") {
        const transferencias = trans
          ? atual.transacoes.filter(t => t.id === id)
          : atual.transacoes.filter(t => t.tipo === "transferencia" &&
              t.descricao === descricao && t.valor === valor &&
              !atual.transacoes.some(u => u.taxaDeId === t.id));
        for (const tr of transferencias) {
          const taxaExistente = atual.transacoes.find(t => t.taxaDeId === tr.id);
          if (encargos > 0) {
            const dadosTaxa = { tipo: "despesa",
              descricao: "Taxa · " + (descricao || "Transferência"),
              valor: encargos, valorBase: encargos, encargos: 0, desconto: 0,
              descricaoPix: "", observacoes: "Taxa da transferência vinculada.",
              itens: [], comprovante: null, data: tr.data, hora: tr.hora,
              dataLancamento: tr.dataLancamento, dataVencimento: tr.dataVencimento,
              dataEfetivacao: tr.status === "efetivada" ? tr.dataEfetivacao : "",
              status: tr.status, efetivacaoAutomatica: tr.efetivacaoAutomatica,
              contaId: tr.contaId, contaDestinoId: "",
              categoriaId: encargoCategoriaId, categoriasDivisao: [],
              tags: ["taxa"], recorrente: false, serieId: "", serieTipo: "",
              parcelaAtual: 0, parcelaTotal: 0, reembolsoDeId: "",
              objetivoId: "", objetivoMovimento: "", cupom: null,
              taxaDeId: tr.id };
            if (taxaExistente) Object.assign(taxaExistente, dadosTaxa);
            else atual.transacoes.push({ id: uid(), ...dadosTaxa });
          } else if (taxaExistente)
            atual.transacoes = atual.transacoes.filter(t => t.id !== taxaExistente.id);
        }
      }
      salvarFinancas(atual);
      fecharFolha();
      const somaItens = itens.reduce((x, i) => x + i.valor, 0);
      const difItens = itens.length ? Math.round((somaItens - valorBase) * 100) / 100 : 0;
      toast(trans ? "Transação salva." : "Transação criada.",
        (tipo === "receita" ? "+" : tipo === "despesa" ? "−" : "") + "R$ " + brl(valor) +
        (descricao ? " · " + descricao : "") +
        (difItens ? " · itens somam R$ " + brl(somaItens) +
          " (diferença R$ " + brl(difItens) + " do valor; desconto/encargo explica)" : ""));
      if (salvarContinuar && !trans) {
        salvarContinuar = false;
        setTimeout(() => abrirFormTransacao("", aoMudar,
          { tipo, contaId, categoriaId }), 80);
      } else finRedesenharAposFechar(aoMudar);
    });
    const apagar = $("#ft-apagar");
    if (apagar) apagar.addEventListener("click", () => abrirConfirmarApagarFin(
      trans.serieId && escopoSerie !== "esta" ? "Apagar série." : "Apagar transação.",
      (trans.descricao || "Transação") + " · R$ " + brl(trans.valor) +
        (trans.serieId && escopoSerie === "futuras"
          ? " · esta e as futuras não efetivadas (efetivada passada fica)."
          : trans.serieId && escopoSerie === "todas"
            ? " · todas as não efetivadas da série (efetivada passada fica)." : ".") +
        (() => { const n = financas().transacoes
            .filter(t => t.reembolsoDeId === id).length;
          return n ? " " + n + " reembolso(s) ligado(s) fica(m) sem original e volta(m) a contar como receita." : ""; })(),
      () => {
        const atual = financas();
        const apagadas = new Set(atual.transacoes.filter(t =>
          trans.serieId && escopoSerie === "todas"
            ? t.serieId === trans.serieId && !finJaEfetivou(t)
            : trans.serieId && escopoSerie === "futuras"
              ? t.serieId === trans.serieId && !finJaEfetivou(t) &&
                t.parcelaAtual >= trans.parcelaAtual
              : t.id === id).map(t => t.id));
        atual.transacoes = atual.transacoes.filter(t =>
          !apagadas.has(t.id) && !apagadas.has(t.taxaDeId));
        salvarFinancas(atual);
        toast("Transação apagada.");
        finRedesenharAposFechar(aoMudar);
      }));
    }
    /* Salvar do teclado antes do formulário montar: monta e salva */
    $("#ft-salvar").addEventListener("click", () => {
      garantirFormulario();
      const salvar = $("#ft-salvar");
      if (salvar) salvar.click();
    });
    atualizarDock();
    atualizarTotal();
    /* v131 itens 4/5: teclado nasce JUNTO com a folha (síncrono no
       aoMontar, no slot reservado) — sem clique simulado em rAF
       mudando a altura no meio do slide. Uma camada só anima. */
    const campoValor = $("#ft-valor");
    if (campoValor) campoValor.click();
    /* formulário completo monta no idle, depois da folha assentar */
    setTimeout(() => {
      const montar = () => {
        if (folhaAberta && document.getElementById("ft-estado"))
          garantirFormulario();
      };
      if (window.requestIdleCallback) requestIdleCallback(montar, { timeout: 900 });
      else montar();
    }, 560);
  }, null, { classe: "fin-transacao-dock" });
}

/* ---------- Orçamentos (Planejar) ---------- */
function finOrcamentoGasto(f, o, mes) {
  const agg = finAgg(f);
  if (!agg.orcGasto) agg.orcGasto = new Map();
  const chave = o.id + "|" + mes;
  if (agg.orcGasto.has(chave)) return agg.orcGasto.get(chave);
  const ids = o.categoriaId ? finIdsCategoriaComSubs(f, o.categoriaId) : null;
  const gasto = f.transacoes
    .filter(t => t.status !== "pendente" && !t.ignorarOrcamento &&
      (o.tipo === "evento"
        ? (!o.inicio || t.data >= o.inicio) && (!o.fim || t.data <= o.fim)
        : t.data.slice(0, 7) === mes) &&
      (!o.tag || (t.tags || []).includes(o.tag)))
    .reduce((x, t) => x + finValorAssinadoNasCategorias(f, t, ids), 0);
  agg.orcGasto.set(chave, gasto);
  return gasto;
}
function finOrcamentoPendentes(f, o, mes) {
  const agg = finAgg(f);
  if (!agg.orcPend) agg.orcPend = new Map();
  const chave = o.id + "|" + mes;
  if (agg.orcPend.has(chave)) return agg.orcPend.get(chave);
  const ids = o.categoriaId ? finIdsCategoriaComSubs(f, o.categoriaId) : null;
  const pend = finPendentes(f)
    .filter(t => !t.ignorarOrcamento && (o.tipo === "evento"
        ? (!o.inicio || t.data >= o.inicio) && (!o.fim || t.data <= o.fim)
        : t.data.slice(0, 7) === mes) &&
      (!o.tag || (t.tags || []).includes(o.tag)))
    .reduce((x, t) => x + finValorAssinadoNasCategorias(f, t, ids), 0);
  agg.orcPend.set(chave, pend);
  return pend;
}
function finOrcamentoHTML(f, o, mes, idx, mostrarPorcentagem = true) {
  const gasto = finOrcamentoGasto(f, o, mes);
  const pend = finOrcamentoPendentes(f, o, mes);
  /* restante honesto: pendente já compromete o teto */
  const comprometido = gasto + pend;
  const limite = finOrcamentoLimiteMes(o, mes);
  const pct = limite > 0 ? Math.min(100, Math.round(comprometido / limite * 100)) : 0;
  const restante = limite - comprometido;
  const ritmo = finOrcamentoRitmo(f, o, mes);
  const estourou = restante < 0;
  const alerta = !estourou && pct >= (o.alertaPct || f.planejamento.alertaPct || 80);
  const nome = o.tipo === "evento"
    ? (o.nome || "Evento")
    : (finCategoriaNome(f, o.categoriaId) || "Categoria");
  const periodo = o.tipo === "evento" && (o.inicio || o.fim)
    ? " · " + (o.inicio ? finDataBR(o.inicio) : "…") + " a " + (o.fim ? finDataBR(o.fim) : "…") +
      (o.fim && o.fim < diaChave() ? " · encerrado" : "")
    : "";
  const catOrc = f.categorias.find(c => c.id === o.categoriaId);
  return `<button class="fin-orcamento" style="--i:${idx}" data-fin-orcamento="${esc(o.id)}">
    <span class="fin-orcamento-topo">
      ${catOrc ? finSimboloHTML(catOrc) : `<span class="fin-simbolo-vazio" aria-hidden="true"></span>`}<span class="nome">${esc(nome)}</span>
      ${mostrarPorcentagem ? `<span class="fin-orcamento-pct ${estourou ? "despesa" : alerta ? "alerta" : ""}">${finNumHTML("orc-pct-" + o.id, pct, "pct")}</span>` : ""}
    </span>
    <span class="quando">${f.configResumo.privadoAtivo ? "R$ •••" : finNumHTML("orc-gasto-" + o.id, gasto) + " de R$ " + brl(limite)} ·
      ${f.configResumo.privadoAtivo ? "oculto" : (estourou ? "Passou " + finNumHTML("orc-restante-" + o.id, -restante) : "Restam " + finNumHTML("orc-restante-" + o.id, restante))}${o.arquivado ? " · arquivado" : ""}${periodo}</span>
    ${pend && !f.configResumo.privadoAtivo || ritmo && ritmo.diaEstouro && !estourou
      ? `<span class="fin-selos">${pend && !f.configResumo.privadoAtivo
          ? `<span class="fin-selo">Pendente R$ ${brl(pend)}</span>` : ""}${ritmo && ritmo.diaEstouro && !estourou
          ? `<span class="fin-selo pendente">Estoura dia ${ritmo.diaEstouro}</span>` : ""}</span>` : ""}
    <span class="fin-trilho"><span class="fin-barra ${estourou ? "estourou" : alerta ? "alerta" : ""}"
      data-fin-barra="orc-${o.id}" data-p="${pct / 100}" style="--p:${pct / 100}"></span></span>
  </button>`;
}
function telaFinOrcamentos() {
  app.className = "";
  const f = financas();
  const mes = finMesFoco();
  const mensais = f.orcamentos.filter(o => o.tipo !== "evento" && !o.arquivado);
  const eventos = f.orcamentos.filter(o => o.tipo === "evento" && !o.arquivado);
  const arquivados = f.orcamentos.filter(o => o.arquivado);
  const tetos = mensais.reduce((s, o) => s + finOrcamentoLimiteMes(o, mes), 0);
  const comprometidoOrc = mensais.reduce((s, o) =>
    s + finOrcamentoGasto(f, o, mes) + finOrcamentoPendentes(f, o, mes), 0);
  const semOrcamento = f.categorias.filter(c => c.tipo === "despesa" &&
    !c.paiId && !c.arquivada &&
    !mensais.some(o => o.categoriaId === c.id));
  app.innerHTML = `
    ${finTopo("Orçamentos.")}
    ${finMesNavHTML()}
    ${mensais.length ? `<div class="fin-orc-conjunto">
      <div class="sub-linha"><span>Tetos</span><strong>${f.configResumo.privadoAtivo ? "R$ •••" : finNumHTML("orc-tetos", tetos)}</strong></div>
      <div class="sub-linha"><span>Comprometido</span><strong>${f.configResumo.privadoAtivo ? "R$ •••" : finNumHTML("orc-comprometido", comprometidoOrc)}</strong></div>
      <div class="sub-linha"><span>Restante</span><strong>${f.configResumo.privadoAtivo ? "R$ •••" : finNumHTML("orc-restante-total", tetos - comprometidoOrc, "brl-neg")}</strong></div>
    </div>` : ""}
    <div class="fin-secao"><div class="fin-secao-topo"><span>Mensal</span></div>
    ${mensais.length
      ? `<div class="fin-lista-blocos">${mensais.map((o, i) => finOrcamentoHTML(f, o, mes, i)).join("")}</div>`
      : `<div class="vazio fin-cascata-item" style="--i:0">Nenhum orçamento mensal.</div>`}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Evento</span></div>
    ${eventos.length
      ? `<div class="fin-lista-blocos">${eventos.map((o, i) => finOrcamentoHTML(f, o, mes, i)).join("")}</div>`
      : `<div class="vazio fin-cascata-item" style="--i:0">Sem orçamento de evento</div>`}</div>
    ${arquivados.length ? `<div class="fin-secao"><div class="fin-secao-topo"><span>Arquivados</span></div>
    <div class="fin-lista-blocos">${arquivados.map((o, i) => finOrcamentoHTML(f, o, mes, i)).join("")}</div></div>` : ""}
    ${semOrcamento.length ? `<div class="fin-secao"><div class="fin-secao-topo"><span>Sem orçamento</span></div>
      <div class="lista fin-cascata">${semOrcamento.map((c, i) => `
        <button class="item fin-item fin-item-grade" style="--i:${i}" data-orc-novo-cat="${esc(c.id)}">
          ${finSimboloHTML(c)}
          <span class="fin-item-texto"><span class="nome">${esc(c.nome)}</span></span>
          <span class="fin-mais-orc">+ Orçamento</span>
        </button>`).join("")}</div></div>` : ""}
    ${finVoltarHome}`;
  ligarFinMesNav(telaFinOrcamentos);
  app.querySelectorAll("[data-fin-orcamento]").forEach(el =>
    el.addEventListener("click", () => {
      /* toque abre o que compõe; editar dentro */
      const atual = financas();
      const o = atual.orcamentos.find(x => x.id === el.dataset.finOrcamento);
      if (!o) return;
      const ids = o.categoriaId ? finIdsCategoriaComSubs(atual, o.categoriaId) : null;
      const lista = atual.transacoes.filter(t =>
        !t.ignorarOrcamento && (o.tipo === "evento"
          ? (!o.inicio || t.data >= o.inicio) && (!o.fim || t.data <= o.fim)
          : t.data.slice(0, 7) === mes) &&
        (!o.tag || (t.tags || []).includes(o.tag)) &&
        Math.abs(finValorAssinadoNasCategorias(atual, t, ids)) > 0.004)
        .sort((a, b) => a.data.localeCompare(b.data));
      const nomeOrc = o.tipo === "evento" ? (o.nome || "Evento")
        : finCategoriaNome(atual, o.categoriaId);
      finAbrirComposicao(nomeOrc, [
        finLinhaValor("Gasto", finOrcamentoGasto(atual, o, mes)),
        finLinhaValor("Pendente", finOrcamentoPendentes(atual, o, mes)),
        finLinhaValor("Limite", finOrcamentoLimiteMes(o, mes)),
        ...lista.map(t => finLinhaValor(
          (t.descricao || "Transação") + " · " + finDataBR(t.data).slice(0, 5) +
            (t.status === "pendente" ? " · pendente" : ""),
          finValorAssinadoNasCategorias(atual, t, ids)))
      ], `<div class="dock-linhas">
          <button type="button" class="dock-linha" data-orc-editar>
            <span>Orçamento</span><strong>Editar</strong></button>
        </div>`,
        caixa => caixa.querySelector("[data-orc-editar]")
          .addEventListener("click", () => {
            fecharSubPopup();
            setTimeout(() => abrirFormOrcamento(o.id), 60);
          }));
    }));
  app.querySelectorAll("[data-orc-novo-cat]").forEach(el =>
    el.addEventListener("click", () =>
      abrirFormOrcamento("", el.dataset.orcNovoCat)));
  definirFab({ id: "fin-criar-orcamento", rotulo: "Criar orçamento", classe: "tk-fab",
    acao: () => abrirFormOrcamento("") });
}
function abrirFormOrcamento(id, categoriaInicial = "") {
  const f = financas();
  const orc = f.orcamentos.find(o => o.id === id) || null;
  let tipo = orc ? orc.tipo : "mensal";
  let deduzirPrevisto = orc ? orc.deduzirPrevisto : false;
  const categorias = f.categorias.filter(c => c.tipo === "despesa" &&
    ((!c.arquivada && !(c.paiId &&
      (f.categorias.find(p => p.id === c.paiId) || {}).arquivada)) ||
     (orc && orc.categoriaId === c.id)));
  const participantes = orc && orc.tipo === "evento"
    ? f.transacoes.filter(t => t.tipo === "despesa" &&
        (!orc.inicio || t.data >= orc.inicio) && (!orc.fim || t.data <= orc.fim) &&
        (!orc.tag || (t.tags || []).includes(orc.tag)) &&
        (!orc.categoriaId ||
          finValorNasCategorias(t, finIdsCategoriaComSubs(f, orc.categoriaId)) > 0))
        .sort((a, b) => a.data.localeCompare(b.data))
    : [];
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Orçamentos</div>
      <div class="folha-titulo">${orc ? "Editar orçamento." : "Criar orçamento."}</div></div>
    </div>
    <div class="capsulas fin-capsulas" id="fo-tipo">
      <button data-valor="mensal" class="${tipo === "mensal" ? "on" : ""}">Mensal</button>
      <button data-valor="evento" class="${tipo === "evento" ? "on" : ""}">Evento</button>
    </div>
    <div class="form">
      <div id="fo-nome-bloco" ${tipo === "evento" ? "" : "hidden"}>
        <label for="fo-nome">Nome do evento</label>
        <input id="fo-nome" autocomplete="off" value="${esc(orc ? orc.nome : "")}"></div>
      <div id="fo-categoria-bloco">${seletorHTML("fo-categoria", "Categoria · Despesa",
        finOpcoesCategoria(f, "despesa", { vazio: tipo === "evento" ? "Todas as despesas" : "",
          incluirId: orc ? orc.categoriaId : "" }),
        orc ? orc.categoriaId : (categoriaInicial || (categorias[0] ? categorias[0].id : "")), FIN_SELETOR_CATEGORIA)}</div>
      <div id="fo-periodo-bloco" ${tipo === "evento" ? "" : "hidden"}>
        <label>Período do evento</label>
        <div class="dock-linhas sub-linhas-form">
          <button type="button" class="dock-linha" id="fo-linha-inicio"><span>Começa</span><strong id="fo-inicio-valor">${orc && orc.inicio ? finDataBR(orc.inicio) : "Escolher"}</strong></button>
          <button type="button" class="dock-linha" id="fo-linha-fim"><span>Termina</span><strong id="fo-fim-valor">${orc && orc.fim ? finDataBR(orc.fim) : "Escolher"}</strong></button>
        </div>
        <input type="hidden" id="fo-inicio" value="${orc && orc.inicio ? finDataBR(orc.inicio) : ""}">
        <input type="hidden" id="fo-fim" value="${orc && orc.fim ? finDataBR(orc.fim) : ""}">
      </div>
      <div id="fo-tag-bloco" ${tipo === "evento" ? "" : "hidden"}>
        <label for="fo-tag">Tag (opcional)</label>
        <input id="fo-tag" autocomplete="off" value="${esc(orc ? orc.tag : "")}"></div>
      <div><label for="fo-limite">Limite</label>
        <input id="fo-limite" inputmode="decimal" autocomplete="off" placeholder="0,00"
          value="${orc ? brl(orc.limite) : ""}">
        <div id="fo-limite-sugestao"></div></div>
      <div><label>Alertar ao atingir</label>
        <button type="button" class="seletor" id="fo-alerta-botao">
          <span class="seletor-texto" id="fo-alerta-valor">${orc ? orc.alertaPct : 80}% do limite</span>
          <span class="seletor-seta" aria-hidden="true">${iconeSeta("baixo")}</span></button>
        <input type="hidden" id="fo-alerta" value="${orc ? orc.alertaPct : 80}"></div>
      <div id="fo-deduzir-bloco" ${tipo === "mensal" ? "" : "hidden"}>
        <label>Descontar do Previsto</label>
        <div class="capsulas fin-capsulas" id="fo-deduzir">
          <button data-valor="sim" class="${deduzirPrevisto ? "on" : ""}">Sim</button>
          <button data-valor="nao" class="${deduzirPrevisto ? "" : "on"}">Não</button>
        </div></div>
    </div>
    ${participantes.length ? `<div class="dock-linhas">
      <button type="button" class="dock-linha" id="fo-participantes">
        <span>Transações do evento</span><strong>${participantes.length}</strong></button>
    </div>` : ""}
    <button class="salvar" id="fo-salvar">Salvar</button>
    ${orc ? `<button class="fin-botao-claro" id="fo-arquivar">${orc.arquivado ? "Desarquivar orçamento" : "Arquivar orçamento"}</button>
             <button class="fin-apagar" id="fo-apagar">Apagar orçamento</button>` : ""}`, () => {
    finAoCriarCategoria = paiId =>
      abrirFormCategoria("", "despesa", paiId, telaFinOrcamentos);
    folhaConteudo.querySelectorAll("#fo-tipo button").forEach(b =>
      b.addEventListener("click", () => {
        tipo = b.dataset.valor;
        folhaConteudo.querySelectorAll("#fo-tipo button").forEach(x =>
          x.classList.toggle("on", x.dataset.valor === tipo));
        $("#fo-nome-bloco").hidden = tipo !== "evento";
        $("#fo-periodo-bloco").hidden = tipo !== "evento";
        $("#fo-tag-bloco").hidden = tipo !== "evento";
        $("#fo-deduzir-bloco").hidden = tipo !== "mensal";
        const catAtual = $("#fo-categoria") ? $("#fo-categoria").value : "";
        $("#fo-categoria-bloco").innerHTML = seletorHTML("fo-categoria", "Categoria",
          finOpcoesCategoria(financas(), "despesa",
            { vazio: tipo === "evento" ? "Todas as despesas" : "",
              incluirId: orc ? orc.categoriaId : "" }),
          catAtual, FIN_SELETOR_CATEGORIA);
      }));
    const mostrarSugestaoLimite = () => {
      const caixaSug = $("#fo-limite-sugestao");
      if (!caixaSug || orc) return;
      const catId = $("#fo-categoria") ? $("#fo-categoria").value : "";
      if (!catId || $("#fo-limite").value.trim()) { caixaSug.innerHTML = ""; return; }
      const atual = financas();
      const media = [1, 2, 3].reduce((s, n) =>
        s + finGastoCategoria(atual, catId, finSomarMes(finMesFoco(), -n)), 0) / 3;
      caixaSug.innerHTML = media > 0
        ? `<button type="button" class="fin-botao-claro" id="fo-usar-media">
             Média R$ ${brl(media)} · Usar</button>` : "";
      const usar = caixaSug.querySelector("#fo-usar-media");
      if (usar) usar.addEventListener("click", () => {
        $("#fo-limite").value = brl(Math.round(media * 100) / 100);
        caixaSug.innerHTML = ""; vibrar("leve");
      });
    };
    folhaConteudo.addEventListener("change", e => {
      if (e.target.id === "fo-categoria") mostrarSugestaoLimite();
    });
    $("#fo-limite").addEventListener("input", mostrarSugestaoLimite);
    mostrarSugestaoLimite();
    folhaConteudo.querySelectorAll("#fo-deduzir button").forEach(b =>
      b.addEventListener("click", () => {
        deduzirPrevisto = b.dataset.valor === "sim";
        folhaConteudo.querySelectorAll("#fo-deduzir button").forEach(x =>
          x.classList.toggle("on", (x.dataset.valor === "sim") === deduzirPrevisto));
      }));
    const ligarPeriodo = (linhaId, campoId, valorId, titulo) => {
      const linha = $("#" + linhaId);
      if (linha) linha.addEventListener("click", () =>
        abrirCalendarioSub(titulo, finParseData($("#" + campoId).value), nova => {
          $("#" + campoId).value = nova ? finDataBR(nova) : "";
          $("#" + valorId).textContent = nova ? finDataBR(nova) : "Escolher";
        }));
    };
    ligarPeriodo("fo-linha-inicio", "fo-inicio", "fo-inicio-valor", "Começa");
    ligarPeriodo("fo-linha-fim", "fo-fim", "fo-fim-valor", "Termina");
    $("#fo-alerta-botao").addEventListener("click", () => {
      abrirSubPopup("Alertar ao atingir", caixa => {
        caixa.innerHTML = subGrupoHTML(
          [50, 70, 80, 90, 100].map(n => [n, n + "%"]),
          $("#fo-alerta").value, "sub-alerta") +
          subProntoHTML();
        caixa.onclick = e => {
          const op = e.target.closest("[data-sub-alerta]");
          if (op) {
            $("#fo-alerta").value = op.dataset.subAlerta;
            $("#fo-alerta-valor").textContent = op.dataset.subAlerta + "% do limite";
            vibrar("leve");
            caixa.querySelectorAll("[data-sub-alerta]").forEach(x =>
              x.classList.toggle("on", x === op));
            return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
      });
    });
    const participantesBtn = $("#fo-participantes");
    if (participantesBtn) participantesBtn.addEventListener("click", () => {
      abrirSubPopup("Transações do evento", caixa => {
        caixa.innerHTML = subLinhasHTML(participantes.map(t => {
          const parcial = orc.categoriaId
            ? finValorNasCategorias(t, finIdsCategoriaComSubs(f, orc.categoriaId))
            : t.valor;
          return [(t.descricao || "Despesa") + " · " + finDataBR(t.data) +
            (Math.abs(parcial - t.valor) > 0.004 ? " · parte no evento" : ""),
            "R$ " + brl(parcial)];
        })) + subProntoHTML();
        caixa.onclick = e => {
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
      });
    });
    $("#fo-salvar").addEventListener("click", () => {
      const limite = parseValor($("#fo-limite").value);
      if (!isFinite(limite) || limite <= 0) { toast("Informe o limite."); return; }
      const categoriaId = $("#fo-categoria").value;
      if (tipo === "mensal" && !categoriaId) {
        toast("Crie uma categoria primeiro.", "Orçamento mensal é por categoria."); return;
      }
      const inicio = finParseData($("#fo-inicio").value);
      const fim = finParseData($("#fo-fim").value);
      if (tipo === "evento" && (!inicio || !fim || fim < inicio)) {
        toast("Informe o período do evento.", "Começo e fim, dd/mm/aaaa."); return;
      }
      if (tipo === "evento" && !$("#fo-nome").value.trim()) {
        toast("Informe o nome do evento."); return;
      }
      const alertaPct = parseValor($("#fo-alerta").value);
      const dados = { tipo, nome: $("#fo-nome").value.trim(), categoriaId,
        categoriaIds: categoriaId ? [categoriaId] : [],
        tag: $("#fo-tag").value.trim().replace(/^#/, ""),
        inicio: tipo === "evento" ? inicio : "", fim: tipo === "evento" ? fim : "",
        limite, alertaPct: isFinite(alertaPct) && alertaPct > 0
          ? Math.min(100, alertaPct) : 80,
        deduzirPrevisto: tipo === "mensal" ? deduzirPrevisto : false };
      const atual = financas();
      if (tipo === "mensal" && atual.orcamentos.some(o => o.id !== id &&
          o.tipo === "mensal" && !o.arquivado && o.categoriaId === categoriaId)) {
        toast("Já existe orçamento mensal dessa categoria.",
          "Dois tetos na mesma categoria deduzem o previsto duas vezes."); return;
      }
      if (orc) {
        const o = atual.orcamentos.find(x => x.id === id);
        if (o) {
          const limiteAntes = finOrcamentoLimiteMes(o, finMesFoco());
          Object.assign(o, dados);
          if (Math.abs(limite - limiteAntes) > 0.004) {
            o.historicoLimites = (o.historicoLimites || [])
              .filter(h => h.mes !== finMesFoco());
            o.historicoLimites.push({ mes: finMesFoco(), limite });
          }
        }
      } else atual.orcamentos.push({ id: uid(), ...dados,
        historicoLimites: [{ mes: finMesFoco(), limite }] });
      salvarFinancas(atual);
      fecharFolha();
      toast(orc ? "Orçamento salvo." : "Orçamento criado.",
        (tipo === "evento" ? dados.nome || "Evento"
          : finCategoriaNome(atual, categoriaId)) + " · R$ " + brl(limite));
      finRedesenharAposFechar(telaFinOrcamentos);
    });
    const arquivarOrc = $("#fo-arquivar");
    if (arquivarOrc) arquivarOrc.addEventListener("click", () => {
      const atual = financas();
      const o = atual.orcamentos.find(x => x.id === id);
      if (o) o.arquivado = !o.arquivado;
      salvarFinancas(atual); fecharFolha();
      toast(o && o.arquivado ? "Orçamento arquivado." : "Orçamento desarquivado.",
        "Histórico continua como está.");
      finRedesenharAposFechar(telaFinOrcamentos);
    });
    const apagar = $("#fo-apagar");
    if (apagar) apagar.addEventListener("click", () => abrirConfirmarApagarFin(
      "Apagar orçamento.",
      (orc.tipo === "evento" ? orc.nome || "Evento"
        : finCategoriaNome(f, orc.categoriaId)) + " · R$ " + brl(orc.limite) + ".",
      () => {
        const atual = financas();
        atual.orcamentos = atual.orcamentos.filter(o => o.id !== id);
        salvarFinancas(atual);
        toast("Orçamento apagado.");
        finRedesenharAposFechar(telaFinOrcamentos);
      }));
  }, null, { classe: "dock-area" });
}

/* ---------- Categorias (Planejar) — modelo Mobills ---------- */
function telaFinCategorias() {
  app.className = "";
  const f = financas();
  const doTipo = f.categorias.filter(c => c.tipo === finCatTipo);
  const pais = doTipo.filter(c => !c.paiId);
  const mes = finMesAtual();
  const totalCategoria = c => {
    const mapaCat = finAgg(f).gastoCatMes.get(mes + "|" + finCatTipo);
    if (!mapaCat) return 0;
    let total = mapaCat.get(c.id) || 0;
    for (const sub of f.categorias)
      if (sub.paiId === c.id) total += mapaCat.get(sub.id) || 0;
    return total;
  };
  const itemHTML = (c, idx, sub) => {
    const qtd = finAgg(f).qtdCat.get(c.id) || 0;
    return `<div class="fin-categoria ${sub ? "sub" : ""} ${c.arquivada ? "arquivada" : ""}" style="--i:${idx}">
      <button class="fin-categoria-main" data-fin-categoria="${esc(c.id)}">
        ${finSimboloHTML(c)}
        <span class="fin-item-texto"><span class="nome">${esc(c.nome)}${c.arquivada ? " · arquivada" : ""}${c.herdado ? ' <span class="fin-selo-pai">do pai</span>' : ""}</span>
        <span class="quando">${finNumHTML("cat-qtd-" + c.id, qtd, "inteiro")} transaç${qtd === 1 ? "ão" : "ões"} · este mês ${finNumHTML("cat-mes-" + c.id, totalCategoria(c))}</span></span>
      </button>
      ${sub || c.arquivada ? "" : `<button class="fin-categoria-add" data-fin-subcategoria="${esc(c.id)}"
        aria-label="Nova subcategoria de ${esc(c.nome)}">+</button>`}
    </div>`;
  };
  let buscaCat = "";
  const listaHTMLDe = tipoAtual => {
    const doTipoAtual = f.categorias.filter(c => c.tipo === tipoAtual);
    const q = finNormSimbolo(buscaCat).trim();
    const casa = c => !q || finNormSimbolo(c.nome).includes(q) ||
      (c.paiId && finNormSimbolo(
        (f.categorias.find(p => p.id === c.paiId) || {}).nome).includes(q));
    const ativas = doTipoAtual.filter(c => !c.arquivada);
    const paisAtual = ativas.filter(c => !c.paiId &&
      (casa(c) || ativas.some(x => x.paiId === c.id && casa(x))));
    const arquivadas = doTipoAtual.filter(c => c.arquivada && casa(c));
    let idx = 0;
    const itens = paisAtual.map(p =>
      itemHTML(p, idx++, false) +
      ativas.filter(c => c.paiId === p.id && casa(c))
        .map(s => itemHTML(s, idx++, true)).join("")
    ).join("");
    const secaoArquivadas = arquivadas.length
      ? `<div class="fin-secao"><div class="fin-secao-topo"><span>Arquivadas</span></div>
         <div class="lista fin-categorias-lista">${arquivadas
           .map(c => itemHTML(c, idx++, !!c.paiId)).join("")}</div></div>` : "";
    if (!doTipoAtual.length)
      return `<div class="vazio fin-cascata-item" style="--i:0">Nenhuma categoria de ${tipoAtual} cadastrada.</div>
         <button class="fin-botao-claro" id="fin-categorias-sugeridas">Criar categorias sugeridas</button>`;
    return (itens ? `<div class="lista fin-categorias-lista">${itens}</div>`
      : `<div class="vazio fin-cascata-item" style="--i:0">Nada com esse nome.</div>`) +
      secaoArquivadas;
  };
  app.innerHTML = `
    ${finTopo("Categorias.")}
    <div class="capsulas fin-capsulas" id="fin-cat-tipo">
      <button data-valor="despesa" class="${finCatTipo === "despesa" ? "on" : ""}">Despesas</button>
      <button data-valor="receita" class="${finCatTipo === "receita" ? "on" : ""}">Receitas</button>
    </div>
    <div class="form fin-busca-form"><div>
      <label for="fin-cat-busca">Buscar</label>
      <input id="fin-cat-busca" autocomplete="off">
    </div></div>
    <div id="fin-cat-resultado">${listaHTMLDe(finCatTipo)}</div>
    ${finVoltarHome}`;
  /* v131 item 16: trocar despesa/receita troca só a lista */
  const ligarListaCategorias = () => {
    const raiz = $("#fin-cat-resultado");
    raiz.querySelectorAll("[data-fin-categoria]").forEach(el =>
      el.addEventListener("click", () =>
        abrirFormCategoria(el.dataset.finCategoria, finCatTipo, "", telaFinCategorias)));
    raiz.querySelectorAll("[data-fin-subcategoria]").forEach(el =>
      el.addEventListener("click", () =>
        abrirFormCategoria("", finCatTipo, el.dataset.finSubcategoria, telaFinCategorias)));
    const sug = raiz.querySelector("#fin-categorias-sugeridas");
    if (sug) sug.addEventListener("click", criarCategoriasSugeridas);
  };
  app.querySelectorAll("#fin-cat-tipo button").forEach(b =>
    b.addEventListener("click", () => {
      if (finCatTipo === b.dataset.valor) return;
      finCatTipo = b.dataset.valor;
      app.querySelectorAll("#fin-cat-tipo button").forEach(x =>
        x.classList.toggle("on", x.dataset.valor === finCatTipo));
      const resultado = $("#fin-cat-resultado");
      resultado.innerHTML = listaHTMLDe(finCatTipo);
      ligarListaCategorias();
    }));
  ligarListaCategorias();
  $("#fin-cat-busca").addEventListener("input", e => {
    buscaCat = e.target.value;
    $("#fin-cat-resultado").innerHTML = listaHTMLDe(finCatTipo);
    ligarListaCategorias();
  });
  definirFab({ id: "fin-criar-categoria", rotulo: "Criar categoria", classe: "tk-fab",
    acao: () => abrirFormCategoria("", finCatTipo, "", telaFinCategorias) });
}
function criarCategoriasSugeridas() {
  /* só nasce se ele tocar: nada semeado sozinho */
  const sugeridas = [
    ["despesa", "Moradia", "#60a5fa", ["Aluguel", "Condomínio", "Energia", "Água", "Internet"]],
    ["despesa", "Alimentação", "#fb923c", ["Mercado", "Restaurante", "Delivery"]],
    ["despesa", "Transporte", "#a78bfa", ["Combustível", "Transporte público", "Apps", "Manutenção"]],
    ["despesa", "Saúde", "#f87171", ["Plano", "Farmácia", "Consultas"]],
    ["despesa", "Educação", "#34d399", []],
    ["despesa", "Lazer", "#f472b6", ["Assinaturas", "Viagens", "Eventos"]],
    ["despesa", "Compras pessoais", "#ffffff", []],
    ["despesa", "Impostos e taxas", "#fbbf24", []],
    ["despesa", "Outros", "#ffffff", []],
    ["receita", "Salário", "#60a5fa", []],
    ["receita", "Renda extra", "#34d399", []],
    ["receita", "Comissões", "#a78bfa", []],
    ["receita", "Investimentos", "#fbbf24", []],
    ["receita", "Presentes", "#f472b6", []],
    ["receita", "Reembolsos", "#fb923c", []],
    ["receita", "Outros", "#ffffff", []]
  ];
  const f = financas();
  for (const [tipo, nome, cor, subs] of sugeridas) {
    let pai = f.categorias.find(c => c.tipo === tipo && !c.paiId &&
      c.nome.toLowerCase() === nome.toLowerCase());
    if (!pai) {
      pai = { id: uid(), nome, tipo, paiId: "", cor,
        simbolo: finSimboloSugerido(nome), arquivada: false };
      f.categorias.push(pai);
    }
    for (const sub of subs) {
      if (!f.categorias.some(c => c.paiId === pai.id &&
          c.nome.toLowerCase() === sub.toLowerCase()))
        f.categorias.push({ id: uid(), nome: sub, tipo, paiId: pai.id, cor,
          simbolo: finSimboloSugerido(sub), arquivada: false });
    }
  }
  salvarFinancas(f);
  toast("Categorias criadas.", "Você pode editar, arquivar ou apagar qualquer uma.");
  telaFinCategorias();
}
function abrirFormCategoria(id, tipoInicial, paiId, aoMudar = telaFinCategorias) {
  const f = financas();
  const cat = f.categorias.find(c => c.id === id) || null;
  const tipo = cat ? cat.tipo : tipoInicial;
  const pai = cat ? (cat.paiId ? f.categorias.find(c => c.id === cat.paiId) : null)
    : (paiId ? f.categorias.find(c => c.id === paiId) : null);
  const estadoSimbolo = {
    cor: cat ? cat.cor : (pai ? pai.cor : FIN_CORES[1]),
    simbolo: cat ? (cat.simbolo || finSimboloSugerido(cat.nome))
      : (pai ? (pai.simbolo || finSimboloSugerido(pai.nome)) : "outros"),
    imagem: cat ? (cat.imagem || "") : (pai ? (pai.imagem || "") : ""),
    herdado: !!(pai && (!cat || cat.herdado)),
    tocou: false, usarPai: false,
    nome: () => { const el = document.getElementById("fcat-nome");
      return el ? el.value.trim() : (cat ? cat.nome : ""); },
    sub: () => pai ? pai.nome : (tipo === "receita" ? "Receita" : "Despesa")
  };
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Categorias de ${tipo}</div>
      <div class="folha-titulo">${cat ? "Editar categoria." : pai ? "Nova subcategoria." : "Criar categoria."}</div></div>
    </div>
    ${pai ? `<p class="fin-sub">Dentro de ${esc(pai.nome)}.</p>` : ""}
    <div class="form">
      <div><label for="fcat-nome">Nome</label>
        <input id="fcat-nome" autocomplete="off" value="${esc(cat ? cat.nome : "")}"></div>
    </div>
    <div class="dock-linhas">
      <button type="button" class="dock-linha" id="fcat-linha-simbolo">
        <span>Símbolo e cor</span>
        <strong class="fcat-preview" id="fcat-preview">${finSimboloHTML({ nome: cat ? cat.nome : "Categoria", cor: estadoSimbolo.cor, simbolo: estadoSimbolo.simbolo, imagem: estadoSimbolo.imagem })}${estadoSimbolo.herdado ? '<span class="fin-selo-pai">do pai</span>' : ""}</strong>
      </button>
    </div>
    <button class="salvar" id="fcat-salvar">Salvar</button>
    ${cat ? `<p class="fin-sub">${(() => { const imp = finCategoriaImpacto(f, cat.id);
        return imp.transacoes + " transação(ões) · " + imp.itens + " item(ns) · " +
          imp.orcamentos + " orçamento(s) · " + imp.subcategorias + " subcategoria(s)"; })()}</p>
             <button class="fin-botao-claro" id="fcat-arquivar">${cat.arquivada ? "Desarquivar categoria" : "Arquivar categoria"}</button>
             <button class="fin-botao-claro" id="fcat-fundir">Fundir em outra categoria</button>
             <button class="fin-apagar" id="fcat-apagar">Apagar categoria</button>` : ""}`, () => {
    const redesenharPreview = () => {
      $("#fcat-preview").innerHTML = finSimboloHTML({
        nome: $("#fcat-nome").value || "Categoria",
        cor: estadoSimbolo.cor, simbolo: estadoSimbolo.simbolo,
        imagem: estadoSimbolo.imagem }) +
        (estadoSimbolo.herdado && !estadoSimbolo.tocou
          ? '<span class="fin-selo-pai">do pai</span>' : "");
    };
    $("#fcat-nome").addEventListener("input", redesenharPreview);
    $("#fcat-linha-simbolo").addEventListener("click", () => {
      abrirSubPopup("Símbolo e cor", caixa =>
        finLigarSeletorSimbolo(caixa, estadoSimbolo, redesenharPreview));
    });
    $("#fcat-salvar").addEventListener("click", () => {
      const nome = $("#fcat-nome").value.trim();
      if (!nome) { toast("Informe o nome."); return; }
      const atual = financas();
      /* subcategoria sem toque no seletor salva herdado (vazio);
         tocar símbolo/cor/imagem grava o dela */
      const herda = !!(pai && (estadoSimbolo.usarPai ||
        (!estadoSimbolo.tocou && (!cat || cat.herdado))));
      const visual = herda ? { cor: "", simbolo: "", imagem: "" }
        : { cor: estadoSimbolo.cor, simbolo: estadoSimbolo.simbolo,
            imagem: estadoSimbolo.imagem };
      if (cat) {
        const c = atual.categorias.find(x => x.id === id);
        if (c) Object.assign(c, { nome, ...visual });
      } else atual.categorias.push({ id: uid(), nome, tipo,
        paiId: pai ? pai.id : "", ...visual, arquivada: false });
      salvarFinancas(atual);
      fecharFolha();
      toast(cat ? "Categoria salva." : "Categoria criada.", nome);
      finRedesenharAposFechar(aoMudar);
    });
    const arquivar = $("#fcat-arquivar");
    if (arquivar) arquivar.addEventListener("click", () => {
      const atual = financas();
      const c = atual.categorias.find(x => x.id === id);
      if (!c) return;
      c.arquivada = !c.arquivada;
      let subs = 0;
      if (c.arquivada) for (const sub of atual.categorias)
        if (sub.paiId === id && !sub.arquivada) { sub.arquivada = true; subs++; }
      salvarFinancas(atual);
      fecharFolha();
      toast(c.arquivada ? "Categoria arquivada." : "Categoria desarquivada.",
        c.arquivada
          ? "Transações continuam como estão" + (subs ? "; " + subs + " subcategoria(s) arquivada(s) junto." : ".")
          : "Subcategorias continuam como estavam.");
      finRedesenharAposFechar(aoMudar);
    });
    const fundir = $("#fcat-fundir");
    if (fundir) fundir.addEventListener("click", () => {
      const atualF = financas();
      const destinos = finOpcoesCategoria(atualF, tipo)
        .filter(([v]) => v !== id);
      if (!destinos.length) { toast("Nenhuma outra categoria pra fundir."); return; }
      abrirFolha(`
        <div class="folha-topo"><div><div class="kick">Finanças · Categorias</div>
        <div class="folha-titulo">Fundir ${esc(cat.nome)}.</div></div></div>
        <p class="fin-sub">Migra pra escolhida</p>
        <div class="form">${seletorHTML("fcat-destino", "Fundir em", destinos,
          destinos[0][0], FIN_SELETOR_CATEGORIA)}</div>
        <button class="salvar" id="fcat-fundir-aplicar">Fundir</button>`, () => {
        finAoCriarCategoria = paiId =>
          abrirFormCategoria("", tipo, paiId, telaFinCategorias);
        $("#fcat-fundir-aplicar").addEventListener("click", () => {
          const destinoId = $("#fcat-destino").value;
          const atual = financas();
          const migradas = finFundirCategoria(atual, id, destinoId);
          salvarFinancas(atual);
          fecharFolha();
          toast("Categoria fundida.", migradas + " transação(ões) migrada(s) pra " +
            finCategoriaNome(atual, destinoId) + ".");
          finRedesenharAposFechar(aoMudar);
        });
      }, null, { classe: "dock-area" });
    });
    const apagar = $("#fcat-apagar");
    if (apagar) apagar.addEventListener("click", () => {
      const atual = financas();
      const removidas = new Set([id,
        ...atual.categorias.filter(c => c.paiId === id).map(c => c.id)]);
      const imp = finCategoriaImpacto(atual, id);
      if (imp.transacoes || imp.itens) {
        toast("Categoria em uso.", imp.transacoes + " transação(ões) e " + imp.itens +
          " item(ns) usam ela. Recategorize em lote, funda ou arquive, pra nenhuma ficar sem categoria.");
        return;
      }
      abrirConfirmarApagarFin("Apagar categoria.",
        cat.nome + " sai da lista" + (cat.paiId ? "" : ", com as subcategorias dela") +
        (imp.orcamentos ? ". " + imp.orcamentos + " orçamento(s) dela apaga(m) junto." : "") + ".",
        () => {
          const depois = financas();
          depois.categorias = depois.categorias.filter(c => !removidas.has(c.id));
          depois.orcamentos = depois.orcamentos.filter(o => !removidas.has(o.categoriaId));
          salvarFinancas(depois);
          toast("Categoria apagada.");
          finRedesenharAposFechar(aoMudar);
        });
    });
  });
}

/* ---------- Relatórios e Gráficos (Analisar) ---------- */
function finPorCategoria(f, mes, tipo) {
  const agg = finAgg(f);
  const chave = mes + "|" + tipo;
  if (agg.porCategoria.has(chave)) return agg.porCategoria.get(chave);
  const mapa = new Map();
  const somar = (raiz, valor) => {
    const k = raiz ? raiz.id : "";
    const atual = mapa.get(k) || { id: k,
      nome: raiz ? raiz.nome : "Sem categoria",
      cor: raiz ? raiz.cor : "#666666",
      simbolo: raiz ? raiz.simbolo : "outros", total: 0 };
    atual.total += valor;
    mapa.set(k, atual);
  };
  for (const t of finTransMes(f, mes)) {
    if (t.status === "pendente") continue;
    const original = finOriginalReembolso(f, t);
    if (original) {
      if (tipo === "despesa")
        for (const d of finDivisaoReembolso(original, t.valor)) {
          const cat = agg.catPorId.get(d.categoriaId);
          somar(cat && cat.paiId ? agg.catPorId.get(cat.paiId) : cat, -d.valor);
        }
      continue;
    }
    if (t.tipo !== tipo) continue;
    if ((t.categoriasDivisao || []).length) {
      for (const d of t.categoriasDivisao) {
        const cat = agg.catPorId.get(d.categoriaId);
        somar(cat && cat.paiId ? agg.catPorId.get(cat.paiId) : cat, d.valor);
      }
    } else {
      const cat = agg.catPorId.get(t.categoriaId);
      somar(cat && cat.paiId ? agg.catPorId.get(cat.paiId) : cat, t.valor);
    }
  }
  const lista = [...mapa.values()].filter(i => i.total > 0)
    .sort((a, b) => b.total - a.total);
  agg.porCategoria.set(chave, lista);
  return lista;
}
function finBarrasCategoriaHTML(itens, tipo) {
  if (!itens.length) return `<div class="vazio fin-cascata-item" style="--i:0">Nada neste mês.</div>`;
  const maior = Math.max(...itens.map(i => i.total), 1);
  const soma = itens.reduce((s, i) => s + i.total, 0);
  return `<div class="fin-lista-blocos">${itens.map((i, idx) => `
    <button type="button" class="fin-barra-item" style="--i:${idx}"
      data-fin-drill="${tipo}" data-fin-drill-cat="${esc(i.id)}" aria-label="Ver transações de ${esc(i.nome)}">
      <div class="fin-orcamento-topo">
        ${finSimboloHTML(i)}<span class="nome">${esc(i.nome)}</span>
        <span class="fin-valor ${tipo}">${finNumHTML("barra-pct-" + tipo + "-" + (i.id || "sem"), soma ? Math.round(i.total / soma * 100) : 0, "pct")} · ${finNumHTML("barra-" + tipo + "-" + (i.id || "sem"), i.total)}</span>
      </div>
      <div class="fin-trilho"><div class="fin-barra" data-fin-barra="cat-${tipo}-${i.id || "sem"}" data-p="${i.total / maior}" style="--p:${i.total / maior};background:${i.cor}"></div></div>
    </button>`).join("")}</div>`;
}
function finLigarDrillCategoria(mes) {
  app.querySelectorAll("[data-fin-drill]").forEach(b =>
    b.addEventListener("click", () => {
      const f = financas();
      const tipo = b.dataset.finDrill, catId = b.dataset.finDrillCat;
      const lista = finFiltrarTransacoes(f, { mes, tipo, estado: "efetivada",
        categoriaId: catId || undefined })
        .filter(t => catId || !t.categoriaId)
        .sort((a, b2) => a.data.localeCompare(b2.data));
      abrirSubPopup(finCategoriaNome(f, catId) || "Sem categoria", caixa => {
        caixa.innerHTML = (lista.length ? subLinhasHTML(lista.map(t => [
          (t.descricao || "Transação") + " · " + finDataBR(t.data) +
            (t.categoriaId && t.categoriaId !== catId
              ? " · " + finCategoriaNome(f, t.categoriaId) : ""),
          "R$ " + brl(catId ? finValorNasCategorias(t, finIdsCategoriaComSubs(f, catId)) : t.valor)
        ])) : subNotaHTML("Nenhuma efetivada")) +
        subProntoHTML();
        caixa.onclick = e => {
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
      });
    }));
}
/* saúde financeira com fórmula aberta, sem número mágico:
   balanço 30 + poupança 30 + orçamentos 20 + sem vencida 20 */
function finSaudeFinanceira(f, mes) {
  const tot = finTotaisMes(f, mes);
  const balancoPts = tot.balanco >= 0 ? 30 : 0;
  const taxa = tot.receita > 0 ? Math.max(0, tot.balanco) / tot.receita : 0;
  const poupancaPts = Math.round(Math.min(1, taxa / 0.2) * 30);
  const mensais = f.orcamentos.filter(o => o.tipo !== "evento" && !o.arquivado);
  const dentro = mensais.filter(o =>
    finOrcamentoGasto(f, o, mes) + finOrcamentoPendentes(f, o, mes) <=
      finOrcamentoLimiteMes(o, mes)).length;
  const orcamentoPts = mensais.length ? Math.round(dentro / mensais.length * 20) : null;
  const vencidas = f.transacoes.filter(t => t.status === "pendente" &&
    t.dataVencimento < diaChave()).length;
  const vencidaPts = vencidas === 0 ? 20 : Math.max(0, 20 - vencidas * 5);
  const partes = [
    ["Balanço do mês não negativo", balancoPts, 30],
    ["Poupou " + Math.round(taxa * 100) + "% da receita (meta 20%)", poupancaPts, 30],
    ...(orcamentoPts === null
      ? [["Sem orçamento mensal: componente fora da conta, total renormalizado", 0, 0]]
      : [[dentro + " de " + mensais.length + " orçamentos dentro do teto", orcamentoPts, 20]]),
    [vencidas ? vencidas + " pendente(s) vencida(s) hoje" : "Nenhuma pendente vencida hoje", vencidaPts, 20]
  ];
  const maximo = partes.reduce((x, [, , m]) => x + m, 0);
  const bruto = partes.reduce((x, [, pts]) => x + pts, 0);
  const semMovimento = tot.receita === 0 && tot.despesa === 0;
  return { total: semMovimento ? null : Math.round(bruto / maximo * 100), partes };
}
function finFixoVariavel(f, mes) {
  return finAgg(f).fixoVariavel.get(mes) || { fixo: 0, variavel: 0 };
}
/* Analisar fundido (renovação Cofre): Relatórios + Gráficos numa tela
   só — Mês, Categorias, Ritmo, 6 meses, Fixo × variável, Saúde.
   Todo número toca e abre as transações que compõem. Sem parágrafo. */
function finDrillTransacoes(titulo, lista, valorDe) {
  const f = financas();
  const ordenada = [...lista].sort((a, b) => a.data.localeCompare(b.data));
  finAbrirComposicao(titulo, ordenada.length
    ? ordenada.map(t => finLinhaValor(
        (t.descricao || "Transação") + " · " + finDataBR(t.data).slice(0, 5),
        valorDe ? valorDe(t) : t.valor))
    : [["Sem transações", "R$ 0,00"]]);
}
function telaFinAnalisar() {
  app.className = "";
  const f = financas();
  const mes = finMesFoco();
  const tot = finTotaisMes(f, mes);
  const anterior = finTotaisMes(f, finSomarMes(mes, -1));
  const delta = (atual, antes) => antes > 0
    ? Math.round((atual - antes) / antes * 100) : null;
  const deltaHTML = d => d === null ? "" :
    `<span class="fin-delta ${d > 0 ? "subiu" : d < 0 ? "caiu" : ""}">${d > 0 ? "+" : ""}${d}%</span>`;
  const meses6 = Array.from({ length: 6 }, (_, i) => finSomarMes(finMesAtual(), i - 5));
  const dados6 = meses6.map(m => ({ mes: m, ...finTotaisMes(f, m) }));
  const maior6 = Math.max(...dados6.flatMap(d => [d.receita, d.despesa]), 1);
  const fv = finFixoVariavel(f, mes);
  const somaFV = fv.fixo + fv.variavel;
  const saude = finSaudeFinanceira(f, mes);
  const livre = finLivreMes(f, mes);
  const previsto = finSaldoPrevistoMes(f, mes);
  const catsDespesa = finPorCategoria(f, mes, "despesa");
  const catsAntes = new Map(finPorCategoria(f, finSomarMes(mes, -1), "despesa")
    .map(i => [i.id, i.total]));
  const barrasComDelta = (itens, tipo) => {
    if (!itens.length)
      return `<div class="vazio fin-cascata-item" style="--i:0">Nada neste mês.</div>`;
    const maior = Math.max(...itens.map(i => i.total), 1);
    const soma = itens.reduce((s, i) => s + i.total, 0);
    return `<div class="fin-lista-blocos">${itens.map((i, idx) => `
      <button type="button" class="fin-barra-item" style="--i:${idx}"
        data-fin-drill="${tipo}" data-fin-drill-cat="${esc(i.id)}"
        aria-label="Ver transações de ${esc(i.nome)}">
        <div class="fin-orcamento-topo">
          ${finSimboloHTML(i)}<span class="nome">${esc(i.nome)}</span>
          <span class="fin-valor ${tipo}">${tipo === "despesa" ? deltaHTML(delta(i.total, catsAntes.get(i.id) || 0)) : ""}${finNumHTML("barra-pct-" + tipo + "-" + (i.id || "sem"), soma ? Math.round(i.total / soma * 100) : 0, "pct")} · ${finNumHTML("barra-" + tipo + "-" + (i.id || "sem"), i.total)}</span>
        </div>
        <div class="fin-trilho"><div class="fin-barra" data-fin-barra="cat-${tipo}-${i.id || "sem"}" data-p="${i.total / maior}" style="--p:${i.total / maior};background:${i.cor}"></div></div>
      </button>`).join("")}</div>`;
  };
  app.innerHTML = `
    ${finTopo("Analisar.")}
    ${finMesNavHTML()}
    <div class="fin-selo-referencia">Vencimento · efetivadas</div>
    <div class="fin-grade">
      <button type="button" class="fin-cartao" style="--i:0" data-analisar-drill="receita">
        <span class="fin-rotulo">Receitas ${deltaHTML(delta(tot.receita, anterior.receita))}</span>
        <span class="fin-numero receita">${finNumHTML("rel-receita", tot.receita)}</span></button>
      <button type="button" class="fin-cartao" style="--i:1" data-analisar-drill="despesa">
        <span class="fin-rotulo">Despesas ${deltaHTML(delta(tot.despesa, anterior.despesa))}</span>
        <span class="fin-numero despesa">${finNumHTML("rel-despesa", tot.despesa)}</span></button>
      <button type="button" class="fin-cartao" style="--i:2" data-analisar-drill="balanco">
        <span class="fin-rotulo">Balanço</span>
        <span class="fin-numero ${tot.balanco < 0 ? "despesa" : "receita"}">${finNumHTML("rel-balanco", tot.balanco, "brl-neg")}</span></button>
    </div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Despesas por categoria</span></div>
      ${barrasComDelta(catsDespesa, "despesa")}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Receitas por categoria</span></div>
      ${barrasComDelta(finPorCategoria(f, mes, "receita"), "receita")}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Ritmo</span></div>
      <div class="fin-grafico-mes">
        <button type="button" class="fin-previsto-linha fin-numero-linha" id="analisar-saldo">
          <span>Saldo agora</span><strong>${finNumHTML("saldo-agora", finSaldoTotal(f), "brl-neg")}</strong>
          <span class="fin-numero-chev" aria-hidden="true">›</span></button>
        <button type="button" class="fin-previsto-linha fin-numero-linha" id="analisar-livre">
          <span>Livre</span><strong>${finNumHTML("livre", livre.livre, "brl-neg")}</strong>
          <span class="fin-numero-chev" aria-hidden="true">›</span></button>
        <button type="button" class="fin-previsto-linha fin-numero-linha" id="analisar-previsto">
          <span>Previsto</span><strong>${finNumHTML("previsto", previsto, "brl-neg")}</strong>
          <span class="fin-numero-chev" aria-hidden="true">›</span></button>
        ${finGraficoLinhaHTML(f, mes, true)}
      </div></div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>6 meses</span></div>
      <div class="fin-grafico" role="img" aria-label="Receitas e despesas dos últimos 6 meses">
        ${dados6.map((d, i) => `
        <div class="fin-coluna" style="--i:${i}">
          <div class="fin-colunas">
            <div class="fin-coluna-barra receita" data-fin-coluna="6m-${d.mes}-r" data-h="${Math.max(2, d.receita / maior6 * 100)}" style="--h:${Math.max(2, d.receita / maior6 * 100)}%"></div>
            <div class="fin-coluna-barra despesa" data-fin-coluna="6m-${d.mes}-d" data-h="${Math.max(2, d.despesa / maior6 * 100)}" style="--h:${Math.max(2, d.despesa / maior6 * 100)}%"></div>
          </div>
          <div class="fin-coluna-rotulo">${FIN_MESES[Number(d.mes.slice(5, 7)) - 1].slice(0, 3)}</div>
        </div>`).join("")}
      </div>
      <div class="fin-legenda">
        <span><span class="fin-cor" style="background:#34d399"></span>Receitas</span>
        <span><span class="fin-cor" style="background:#f87171"></span>Despesas</span>
      </div></div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Fixo × variável</span></div>
      <div class="fin-lista-blocos">
        <button type="button" class="fin-barra-item" data-analisar-fv="fixo">
          <div class="fin-orcamento-topo"><span class="fin-simbolo-vazio" aria-hidden="true"></span><span class="nome">Fixo</span>
            <span class="fin-valor despesa">${finNumHTML("graf-fixo-pct", somaFV ? Math.round(fv.fixo / somaFV * 100) : 0, "pct")} · ${finNumHTML("graf-fixo", fv.fixo)}</span></div>
          <div class="fin-trilho"><div class="fin-barra" data-fin-barra="graf-fixo" data-p="${somaFV ? fv.fixo / somaFV : 0}" style="--p:${somaFV ? fv.fixo / somaFV : 0};background:#60a5fa"></div></div></button>
        <button type="button" class="fin-barra-item" data-analisar-fv="variavel">
          <div class="fin-orcamento-topo"><span class="fin-simbolo-vazio" aria-hidden="true"></span><span class="nome">Variável</span>
            <span class="fin-valor despesa">${finNumHTML("graf-variavel-pct", somaFV ? Math.round(fv.variavel / somaFV * 100) : 0, "pct")} · ${finNumHTML("graf-variavel", fv.variavel)}</span></div>
          <div class="fin-trilho"><div class="fin-barra" data-fin-barra="graf-variavel" data-p="${somaFV ? fv.variavel / somaFV : 0}" style="--p:${somaFV ? fv.variavel / somaFV : 0};background:#fb923c"></div></div></button>
      </div></div>
    <div class="fin-secao"><div class="fin-secao-topo">
      <span>Saúde · ${saude.total === null ? "sem movimento" : finNumHTML("rel-saude", saude.total, "inteiro") + "/100"}</span></div>
      <div class="fin-saude-linhas">${saude.partes.map(([rotulo, pts, max]) =>
        `<div class="sub-linha"><span>${esc(rotulo)}</span><strong>${pts}/${max}</strong></div>`).join("")}</div></div>
    ${finVoltarHome}`;
  ligarFinMesNav(telaFinAnalisar);
  finLigarDrillCategoria(mes);
  app.querySelectorAll("[data-analisar-drill]").forEach(b =>
    b.addEventListener("click", () => {
      const atual = financas();
      const tipo = b.dataset.analisarDrill;
      const lista = finTransMes(atual, mes)
        .filter(t => t.status !== "pendente" && t.tipo !== "transferencia" &&
          (tipo === "balanco" || t.tipo === tipo ||
            (tipo === "despesa" && finOriginalReembolso(atual, t))));
      finDrillTransacoes(
        tipo === "receita" ? "Receitas" : tipo === "despesa" ? "Despesas" : "Balanço",
        lista, t => finOriginalReembolso(atual, t) ? -t.valor
          : t.tipo === "receita" ? t.valor : -t.valor);
    }));
  app.querySelectorAll("[data-analisar-fv]").forEach(b =>
    b.addEventListener("click", () => {
      const atual = financas();
      const fixo = b.dataset.analisarFv === "fixo";
      const lista = finTransMes(atual, mes).filter(t => {
        if (t.status === "pendente") return false;
        const original = finOriginalReembolso(atual, t);
        const base = original || t;
        return base.tipo === "despesa" &&
          (!!(base.recorrente || base.serieId) === fixo);
      });
      finDrillTransacoes(fixo ? "Fixo" : "Variável", lista,
        t => finOriginalReembolso(atual, t) ? -t.valor : t.valor);
    }));
  $("#analisar-saldo").addEventListener("click", () => {
    const atual = financas();
    const linhas = atual.contas.filter(finContaNoResumo)
      .map(c => finLinhaValor(c.nome, finSaldoConta(atual, c)));
    const semConta = finAgg(atual).semContaEfet;
    if (Math.abs(semConta) > 0.004)
      linhas.push(finLinhaValor("Sem conta", semConta));
    linhas.push(finLinhaValor("Saldo agora", finSaldoTotal(atual)));
    finAbrirComposicao("Saldo agora", linhas);
  });
  $("#analisar-livre").addEventListener("click", () => {
    const l = finLivreDetalhe(financas(), mes);
    finAbrirComposicao("Livre", [
      finLinhaValor("Saldo agora", l.saldo),
      ...l.itens.map(i => finLinhaValor(
        i.rotulo + " · " + finDataBR(i.data).slice(0, 5), i.valor, "-")),
      finLinhaValor("Livre", l.livre)
    ]);
  });
  $("#analisar-previsto").addEventListener("click", () => {
    const d = finPrevistoDetalhe(financas(), mes);
    finAbrirComposicao("Previsto", [
      finLinhaValor("Saldo agora", d.saldo),
      ...(d.receber ? [finLinhaValor("A receber", d.receber, "+")] : []),
      ...(d.pagar ? [finLinhaValor("A pagar", d.pagar, "-")] : []),
      ...(d.orcamentos ? [finLinhaValor("Orçamentos", d.orcamentos, "-")] : []),
      finLinhaValor("Previsto", d.previsto)
    ]);
  });
}
const telaFinRelatorios = telaFinAnalisar;
const telaFinGraficos = telaFinAnalisar;
function abrirConfirmarApagarFin(titulo, texto, aoConfirmar) {
  abrirConfirmarSub(titulo.replace(/\.$/, ""), texto, "Apagar", () => {
    fecharFolha();
    aoConfirmar();
  });
}


/* linguagem natural pt-BR na captura, com revisão visível: o que foi
   entendido vira chip removível, nunca aplicado em silêncio (R13) */
function interpretarCaptura(textoOriginal) {
  let texto = " " + String(textoOriginal || "").trim() + " ";
  const out = { titulo: "", data: "", hora: "", recorrencia: "nenhuma", intervalo: 1, partes: [] };
  const diasSemana = { domingo: 0, segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6 };
  const tirar = (regex, fn) => {
    const m = texto.match(regex);
    if (!m) return false;
    fn(m); texto = texto.replace(regex, " "); return true;
  };
  tirar(/\b(?:a\s+cada|de)\s+(\d{1,2})\s+em\s+\1\s+dias\b|\ba\s+cada\s+(\d{1,2})\s+dias\b/i, m => {
    out.recorrencia = "apos-concluir"; out.intervalo = Number(m[1] || m[2]) || 1;
    out.partes.push({ chave: "recorrencia", rotulo: "a cada " + out.intervalo + " dias após concluir" });
  });
  if (out.recorrencia === "nenhuma") tirar(/\btod[oa]\s+(domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado)(?:-feira)?\b/i, m => {
    const alvo = diasSemana[normalizarBusca(m[1])];
    let d = diaChave();
    while (dataDe(d).getDay() !== alvo) d = somarDias(d, 1);
    out.data = d; out.recorrencia = "semanal";
    out.partes.push({ chave: "recorrencia", rotulo: "toda " + m[1].toLowerCase() });
  });
  if (out.recorrencia === "nenhuma") tirar(/\btodo\s+dia\b/i, () => {
    out.recorrencia = "diaria"; if (!out.data) out.data = diaChave();
    out.partes.push({ chave: "recorrencia", rotulo: "todo dia" });
  });
  tirar(/\bdepois\s+de\s+amanh[aã](?![a-zà-ÿ])/i, () => {
    if (!out.data) { out.data = somarDias(diaChave(), 2);
      out.partes.push({ chave: "data", rotulo: fmtData(out.data) }); }
  });
  tirar(/\bamanh[aã](?![a-zà-ÿ])/i, () => {
    if (!out.data) { out.data = somarDias(diaChave(), 1);
      out.partes.push({ chave: "data", rotulo: "amanhã" }); }
  });
  tirar(/\bhoje\b/i, () => {
    if (!out.data) { out.data = diaChave();
      out.partes.push({ chave: "data", rotulo: "hoje" }); }
  });
  if (!out.data) tirar(/\b(domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado)(?:-feira)?\b/i, m => {
    const alvo = diasSemana[normalizarBusca(m[1])];
    let d = somarDias(diaChave(), 1);
    while (dataDe(d).getDay() !== alvo) d = somarDias(d, 1);
    out.data = d;
    out.partes.push({ chave: "data", rotulo: fmtData(d) });
  });
  tirar(/\b(?:[aà]s\s+)?(\d{1,2})(?:[:h](\d{2}))?\s*h(?:oras?)?\b|\b(?:[aà]s\s+)(\d{1,2}):(\d{2})\b/i, m => {
    const hh = Number(m[1] || m[3]), mm = Number(m[2] || m[4] || 0);
    if (hh <= 23 && mm <= 59) {
      out.hora = String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
      out.partes.push({ chave: "hora", rotulo: out.hora });
    }
  });
  out.titulo = texto.replace(/\s+/g, " ").replace(/\s+([,.;])/g, "$1").trim();
  if (!out.titulo) { out.titulo = String(textoOriginal || "").trim(); out.partes = []; out.data = ""; out.hora = ""; out.recorrencia = "nenhuma"; }
  return out;
}
function abrirCaptura(tipoInicial = "pensamento") {
  let tipo = tipoInicial;
  /* v123: captura na página de tarefas herda lista/vista dela */
  const naTarefas = typeof rotaAtual === "function" && rotaAtual() === "rotina/tarefas";
  /* sem data falsa: só herda data de vista que é data (Hoje/Amanhã);
     Home, Todas, Atrasadas e Concluídas nascem sem data, na Entrada */
  let capturaData = naTarefas && tarefaVista === "hoje" ? diaChave()
    : naTarefas && tarefaVista === "amanha" ? somarDias(diaChave(), 1) : "";
  let capturaLista = naTarefas && tarefaListaFiltro !== "todas" ? tarefaListaFiltro : "entrada";
  const rotulos = { pensamento: "Pensamento", tarefa: "Nova tarefa" };
  abrirFolha(`
    ${dockCabecalho("#ffffff", "Capturar")}
    <div class="capsulas" id="c-tipos">
      ${Object.entries(rotulos).map(([id, rotulo]) =>
        `<button data-tipo="${esc(id)}" class="${id === tipo ? "on" : ""}">${rotulo}</button>`).join("")}
    </div>
    <textarea id="c-texto" class="dock-texto" aria-label="Capturar"></textarea>
    <div id="c-entendido" class="captura-entendido" hidden></div>
    <div class="dock-linhas" id="c-linhas" ${tipo === "tarefa" ? "" : "hidden"}>
      <button type="button" class="dock-linha" id="c-quando"><span>Quando</span><strong id="c-quando-valor">${!capturaData ? "Sem data" : capturaData === diaChave() ? "Hoje" : capturaData === somarDias(diaChave(), 1) ? "Amanhã" : fmtData(capturaData)}</strong></button>
      <button type="button" class="dock-linha" id="c-lista"><span>Lista</span><strong id="c-lista-valor">${esc(nomeLista(capturaLista))}</strong></button>
    </div>
    <button class="salvar" id="c-salvar">Salvar</button>`, () => {
    const texto = $("#c-texto");
    let entendido = null, removidos = new Set();
    const desenharEntendido = () => {
      const caixa = $("#c-entendido");
      entendido = tipo === "tarefa" ? interpretarCaptura(texto.value) : null;
      const partes = entendido ? entendido.partes.filter(x => !removidos.has(x.chave)) : [];
      caixa.hidden = !partes.length;
      caixa.innerHTML = partes.map(x =>
        `<button type="button" class="captura-chip" data-c-remover="${x.chave}" aria-label="Remover ${esc(x.rotulo)}">${esc(x.rotulo)}<span aria-hidden="true">✕</span></button>`).join("");
      caixa.querySelectorAll("[data-c-remover]").forEach(b => b.addEventListener("click", () => {
        removidos.add(b.dataset.cRemover); vibrar("leve"); desenharEntendido();
      }));
    };
    texto.addEventListener("input", desenharEntendido);
    folhaConteudo.querySelectorAll("#c-tipos button").forEach(b =>
      b.addEventListener("click", () => {
        tipo = b.dataset.tipo;
        folhaConteudo.querySelectorAll("#c-tipos button").forEach(x =>
          x.classList.toggle("on", x.dataset.tipo === tipo));
        removidos = new Set(); desenharEntendido();
        pulso(texto);
        mostrarBloco($("#c-linhas"), tipo === "tarefa");
      }));
    const rotuloCapturaData = () => !capturaData ? "Sem data"
      : capturaData === diaChave() ? "Hoje"
      : capturaData === somarDias(diaChave(), 1) ? "Amanhã" : fmtData(capturaData);
    $("#c-quando").addEventListener("click", () =>
      abrirCalendarioSub("Quando", capturaData, nova => {
        capturaData = nova;
        $("#c-quando-valor").textContent = rotuloCapturaData();
      }, { limpar: true }));
    $("#c-lista").addEventListener("click", () => {
      abrirSubPopup("Lista", caixa => {
        const desenharSub = () => {
          caixa.innerHTML = subGrupoHTML(
            listasVisiveis().map(l => [l.id, l.nome]), capturaLista, "sub-c-lista") +
            subProntoHTML();
        };
        caixa.onclick = e => {
          const op = e.target.closest("[data-sub-c-lista]");
          if (op) {
            capturaLista = op.dataset.subCLista;
            $("#c-lista-valor").textContent = nomeLista(capturaLista);
            caixa.querySelectorAll("[data-sub-c-lista]").forEach(b =>
              b.classList.toggle("on", b === op));
            vibrar("leve"); return;
          }
          if (e.target.closest("[data-sub-pronto]")) { vibrar("leve"); fecharSubPopup(); }
        };
        desenharSub();
      });
    });
    $("#c-salvar").addEventListener("click", () => {
      const v = texto.value.trim();
      if (!v) { toast("Escreva o texto."); return; }
      if (tipo === "tarefa") {
        const lido = interpretarCaptura(v);
        const usar = chave => lido.partes.some(x => x.chave === chave) && !removidos.has(chave);
        const lista = tarefas();
        lista.push(novaTarefaBase({
          titulo: lido.partes.length ? lido.titulo : v,
          data: usar("data") || usar("recorrencia") && lido.data ? lido.data : capturaData,
          hora: usar("hora") ? lido.hora : "",
          recorrencia: usar("recorrencia") ? lido.recorrencia : "nenhuma",
          intervalo: usar("recorrencia") ? lido.intervalo : 1,
          lista: capturaLista }));
        salvarTarefas(lista);
        fecharFolha();
        toast("Tarefa salva.", rotuloCapturaData() + " · " + nomeLista(capturaLista));
        if (rotaAtual() === "home") aposFecharFolha(telaHome);
        else if (rotaAtual() === "rotina/tarefas") aposFecharFolha(telaTarefas);
        return;
      }
      const salvas = store.get("capturas", []);
      const lista = Array.isArray(salvas) ? salvas : [];
      const agora = new Date();
      lista.unshift({ texto: v, quando: agora.toLocaleDateString("pt-BR") + " · " +
        String(agora.getHours()).padStart(2, "0") + ":" + String(agora.getMinutes()).padStart(2, "0") });
      store.set("capturas", lista);
      fecharFolha();
      toast("Pensamento salvo.");
      if (rotaAtual() === "home") aposFecharFolha(telaHome);
    });
  }, null, { classe: "dock-area dock-captura" });
}

/* vibração tátil em todo toque acionável do aplicativo: botões,
   opções, itens, interruptores e foto do cupom. O limitador em
   vibrar() impede vibração dobrada quando o handler também vibra. */
document.addEventListener("pointerdown", e => {
  if (e.target.closest("button,[role=button],.fin-cupom-foto,.seletor,.item,.cal-mes-dia,input[type=checkbox],input[type=radio]"))
    vibrar(e.target.closest("[data-valor-tecla],[data-horario-tecla]") ? "tecla" : "leve");
}, { passive: true });


/* ===== Configurações > Atualizações — 30/12 (v130)
   Ordem dele (16:40): configuração discreta no fim do menu, dentro
   só Atualizações; página pra verificar e clicar em atualizar.
   Verificar lê a versão direto do repositório no GitHub (fonte
   principal, sem fila do Pages), com o Pages só de reserva, sempre
   com cache-busting e valendo a maior versão encontrada. Atualizar:
   no APK novo chama a ponte nativa
   (SynapseAndroid.atualizarConteudo, baixa e recarrega); no
   navegador/PWA usa o service worker. No APK antigo, sem ponte,
   avisa o caminho manual em vez de fingir que atualizou. */
const FONTES_ATUALIZACAO = [
  "https://raw.githubusercontent.com/Phelly-mkr/synapse/main/",
  "https://phelly-mkr.github.io/synapse/",
  /* reservas independentes (DNS/AdGuard pode bloquear um domínio
     do GitHub): jsDelivr e githack servem o mesmo repo público */
  "https://cdn.jsdelivr.net/gh/Phelly-mkr/synapse@main/",
  "https://raw.githack.com/Phelly-mkr/synapse/main/"
];
/* v142 — OTA PELA PÁGINA (causa do 140→141 preso): no aparelho a
   WebView leu o servidor 141 e a sincronização estava em dia, mas
   o download NATIVO (HttpURLConnection, outro UID/pilha de rede)
   não respondeu nas duas fontes, repetido. Quem baixa agora é a
   página, pela pilha que comprovadamente funciona no aparelho;
   o nativo recebe em pedaços base64 e valida tudo igual
   (versão maior, conjunto válido, hash, marcador; APK cifrado:
   manifesto, SHA-256, pacote, assinatura). O caminho nativo
   continua de reserva. APK antigo sem o receptor usa o nativo. */
function ponteRecebimentoWeb() {
  return !!(window.SynapseAndroid &&
    SynapseAndroid.iniciarRecebimentoWeb &&
    SynapseAndroid.parteWeb && SynapseAndroid.concluirRecebimentoWeb);
}
async function baixarArquivoWeb(nome, prazoMs = 30000) {
  const falhas = [];
  for (const fonte of FONTES_ATUALIZACAO) {
    try {
      const r = await fetchComPrazo(fonte + nome + "?t=" + Date.now(),
        { cache: "no-store" }, prazoMs);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const texto = await r.text();
      if (!texto) throw new Error("resposta vazia");
      return texto;
    } catch (e) {
      falhas.push(new URL(fonte).host + ": " +
        (e && e.name === "AbortError" ? "tempo esgotado"
          : (e && e.message) || "sem resposta"));
    }
  }
  throw new Error(falhas.join(" · "));
}
function enviarPartesWeb(tipo, meta, arquivos) {
  /* arquivos: [[nome, texto], ...] — UTF-8 em pedaços de 48 KB */
  const inicio = SynapseAndroid.iniciarRecebimentoWeb(tipo, meta);
  if (inicio !== "ok") return "erro:inicio";
  const codificador = new TextEncoder();
  for (const [nome, texto] of arquivos) {
    const bytes = codificador.encode(texto);
    for (let i = 0; i < bytes.length; i += 49152) {
      const fatia = bytes.subarray(i, i + 49152);
      let binario = "";
      for (let j = 0; j < fatia.length; j += 32768)
        binario += String.fromCharCode.apply(null,
          fatia.subarray(j, j + 32768));
      const r = SynapseAndroid.parteWeb(nome, btoa(binario));
      if (r !== "ok") return r || "erro:parte";
    }
  }
  return SynapseAndroid.concluirRecebimentoWeb() || "erro:inesperado";
}
async function baixarConjuntoWeb(versaoAlvo) {
  const nomes = ["index.html", "app.js", "style.css",
    "manifest.webmanifest"];
  const arquivos = [];
  for (const nome of nomes)
    arquivos.push([nome, await baixarArquivoWeb(nome)]);
  const appJs = arquivos.find(([n]) => n === "app.js")[1];
  const m = /SYNAPSE_VERSAO:(\d+)/.exec(appJs.slice(0, 8192));
  if (!m || Number(m[1]) !== versaoAlvo)
    throw new Error("versão do conjunto não confere");
  return enviarPartesWeb("conteudo", String(versaoAlvo), arquivos);
}
/* ao abrir: se o servidor tem versão maior, baixa pela página e
   aplica sem ele precisar caçar o botão; digitando, só avisa.
   Uma tentativa por versão por sessão — sem loop se algo recusar. */
setTimeout(async () => {
  try {
    if (!ponteRecebimentoWeb() || !navigator.onLine) return;
    const lerFonte = async fonte => {
      const r = await fetchComPrazo(fonte + "app.js?verificar=" + Date.now(),
        { cache: "no-store", headers: { Range: "bytes=0-2047" } }, 10000);
      if (!r.ok && r.status !== 206) throw new Error("fonte " + r.status);
      const m = /SYNAPSE_VERSAO:(\d+)/.exec((await r.text()).slice(0, 8192));
      if (!m) throw new Error("sem versão");
      return Number(m[1]);
    };
    const respostas = await Promise.allSettled(FONTES_ATUALIZACAO.map(lerFonte));
    let maior = 0;
    for (const r of respostas)
      if (r.status === "fulfilled") maior = Math.max(maior, r.value);
    if (maior <= VERSAO_INSTALADA || maior > VERSAO_INSTALADA + 50) return;
    const chaveTentativa = "synapse:ota-web:" + maior;
    if (sessionStorage.getItem(chaveTentativa)) return;
    sessionStorage.setItem(chaveTentativa, "1");
    const resultado = await baixarConjuntoWeb(maior);
    if (resultado !== "atualizado") return;
    const ativo = document.activeElement;
    const digitando = ativo && /INPUT|TEXTAREA/.test(ativo.tagName) &&
      ativo.value;
    if (digitando || document.hidden) {
      try { toast("Atualização pronta.",
        "Aplique em Configurações > Atualizações."); } catch {}
    } else {
      try { toast("Atualizado para a versão " + maior + "."); } catch {}
      setTimeout(() => location.reload(), 700);
    }
  } catch { /* manual em Configurações mostra o erro com motivo */ }
}, 3500);
/* atualização baixada enquanto ele digitava: avisa, não recarrega
   por cima do texto; aplicar fica em Configurações > Atualizações */
addEventListener("synapse-atualizacao", e => {
  if (e.detail && e.detail.estado === "disponivel")
    try { toast("Atualização pronta.", "Aplique em Configurações > Atualizações."); } catch {}
});
/* ===== v133 ATLAS: diagnóstico de frame (escondido) =====
   Toque longo no número da versão (Configurações > Atualizações)
   liga/desliga a coleta de frame times por rAF: mediana/p95/p99,
   quadros >16,7ms e marcas de abertura de folha. Desligado por
   padrão, fora do caminho quente; é o número que fecha a
   discussão de fluidez/120 Hz no aparelho dele. */
const diagFrame = { ativo: false, quadros: [], marcas: [], raf: 0, ultimo: 0 };
function diagResumo() {
  const q = [...diagFrame.quadros].sort((a, b) => a - b);
  if (!q.length) return "Diagnóstico: nenhum quadro coletado.";
  const pct = p => q[Math.min(q.length - 1, Math.floor(q.length * p))];
  const f = v => v.toFixed(1).replace(".", ",");
  return `Diagnóstico de frame (${q.length} quadros): mediana ${f(pct(.5))}ms, ` +
    `p95 ${f(pct(.95))}ms, p99 ${f(pct(.99))}ms, ` +
    `acima de 16,7ms: ${q.filter(v => v > 16.7).length}, ` +
    `acima de 8,3ms: ${q.filter(v => v > 8.3).length}. ` +
    `Marcas: ${diagFrame.marcas.join("; ") || "nenhuma"}.`;
}
window.__synapseDiag = {
  iniciar() {
    if (diagFrame.ativo) return;
    diagFrame.ativo = true; diagFrame.quadros = []; diagFrame.marcas = [];
    diagFrame.ultimo = performance.now();
    const passo = agora => {
      if (!diagFrame.ativo) return;
      const d = agora - diagFrame.ultimo;
      diagFrame.ultimo = agora;
      if (d > 0 && d < 1000) diagFrame.quadros.push(d);
      if (diagFrame.quadros.length > 3600) diagFrame.quadros.shift();
      diagFrame.raf = requestAnimationFrame(passo);
    };
    diagFrame.raf = requestAnimationFrame(passo);
  },
  parar() {
    diagFrame.ativo = false;
    cancelAnimationFrame(diagFrame.raf);
    return diagResumo();
  },
  marcar(rotulo) {
    if (diagFrame.ativo)
      diagFrame.marcas.push(rotulo + "@" + Math.round(performance.now()));
  },
  resumo: diagResumo
};
function rotuloPermissaoNotificacao() {
  const e = estadoNotificacoes();
  if (e) return e.notificacao ? "Permitidas" : "Bloqueadas";
  if (window.SynapseAndroid) return "APK antigo · sem leitura";
  if (!("Notification" in window)) return "Não suportado";
  return Notification.permission === "granted" ? "Permitidas"
    : Notification.permission === "denied" ? "Bloqueadas" : "Não pedida";
}
function telaConfiguracoes() {
  const apk = versaoApkInfo();
  const snap = infoSnapshot();
  app.className = "";
  app.innerHTML = `
    <div class="kick">Synapse</div>
    <h1 class="big titulo titulo-longo">Configurações.</h1>
    <div class="lista config-lista config-lista-raiz fin-cascata">
      <button class="item config-item" style="--i:2" id="cfg-notificacoes">
        <span class="item-texto"><span class="nome">Notificações</span></span>
        <span class="config-estado">${esc(rotuloPermissaoNotificacao())}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
      <button class="item config-item" style="--i:1" id="cfg-copia">
        <span class="item-texto"><span class="nome">Cópia local</span></span>
        <span class="config-estado">${snap ? (snap.integro ? "Íntegra" : "Não confere") : "Nenhuma"}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
      <button class="item config-item" style="--i:0" id="cfg-atualizacoes">
        <span class="item-texto"><span class="nome">Atualizações</span></span>
        <span class="config-estado">Conteúdo ${VERSAO_INSTALADA}${apk ? " · APK " + esc(apk.versionName) : ""}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
    </div>`;
  $("#cfg-notificacoes").addEventListener("click", () => {
    vibrar("leve"); location.hash = "#/configuracoes/notificacoes";
  });
  $("#cfg-copia").addEventListener("click", () => {
    vibrar("leve"); location.hash = "#/configuracoes/copia";
  });
  $("#cfg-atualizacoes").addEventListener("click", () => {
    vibrar("leve"); location.hash = "#/configuracoes/atualizacoes";
  });
}
/* Notificações de verdade: estado real da permissão e dos canais
   (som/vibração quem manda é o Android depois do canal criado — a
   linha mostra e leva ao canal, nunca interruptor falso), regra de
   finanças, persistente por tipo, adiar, teste e próximos. */
function telaNotificacoes() {
  const pref = preferenciasNotificacao();
  const e = estadoNotificacoes();
  const canais = (e && e.canais) || {};
  const rotuloCanal = id => {
    const c = canais[id];
    if (!window.SynapseAndroid) return "navegador";
    if (!c) return "sem leitura";
    if (c.importancia === 0) return "Desligado";
    return (c.som ? "Som" : "Sem som") + " · " +
      (c.vibracao ? "vibra" : "sem vibração");
  };
  const linhaCanal = (id, nome, destino) => `
      <button class="item config-item cfg-linha" data-canal="${destino}">
        <span class="item-texto"><span class="nome">${nome}</span></span>
        <span class="config-estado">${esc(rotuloCanal(id))}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>`;
  const alternar = (chave, nome, ligado) => `
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">${nome}</span></span>
        <button class="cfg-alternar${ligado ? " on" : ""}" data-pref="${chave}"
          aria-pressed="${ligado}">${ligado ? "Ligado" : "Desligado"}</button>
      </div>`;
  const chips = (grupo, valores, atual, rotulo) => `
      <div class="cfg-chips" role="group" aria-label="${rotulo}">${
        valores.map(v => `<button class="cfg-chip${String(v) === String(atual) ? " on" : ""}"
          data-grupo="${grupo}" data-valor="${v}">${rotulo(v)}</button>`).join("")}
      </div>`;
  let proximos = [];
  try { proximos = montarLembretesAgendados().slice(0, 6); } catch {}
  const fmtQuando = ts => new Date(ts).toLocaleString("pt-BR",
    { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  app.className = "";
  app.innerHTML = `
    <div class="kick">Configurações</div>
    <h1 class="big titulo">Notificações.</h1>
    <div class="lista config-lista fin-cascata">
      <button class="item config-item cfg-linha" id="not-permissao">
        <span class="item-texto"><span class="nome">Permissão</span></span>
        <span class="config-estado">${esc(rotuloPermissaoNotificacao())}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
    </div>
    <h2 class="cfg-secao">Tipos · som e vibração no Android</h2>
    <div class="lista config-lista">
      ${linhaCanal("tarefas", "Tarefas", "canal-tarefas")}
      ${linhaCanal("habitos", "Hábitos", "canal-habitos")}
      ${linhaCanal("financas", "Finanças", "canal-financas")}
      ${linhaCanal("persistentes", "Persistentes", "canal-persistentes")}
    </div>
    <h2 class="cfg-secao">Persistente</h2>
    <div class="lista config-lista">
      ${alternar("persistenteTarefas", "Tarefas", pref.persistenteTarefas)}
      ${alternar("persistenteHabitos", "Hábitos", pref.persistenteHabitos)}
      ${alternar("persistenteFinancas", "Finanças", pref.persistenteFinancas)}
    </div>
    <h2 class="cfg-secao">Vencimento</h2>
    <div class="lista config-lista">
      ${alternar("financasAtivo", "Avisar", pref.financasAtivo)}
    </div>
    ${chips("financasDiasAntes", [0, 1, 2, 3, 7], pref.financasDiasAntes,
      v => v === 0 ? "No dia" : v === 1 ? "1 dia antes" : v + " dias antes")}
    ${chips("financasHora", ["07:00", "08:00", "09:00", "12:00", "18:00"],
      pref.financasHora, v => v.replace(":00", "h"))}
    <h2 class="cfg-secao">Adiar</h2>
    ${chips("adiarMin", [5, 10, 30, 60], pref.adiarMin, v => v + " min")}
    <h2 class="cfg-secao">Testar</h2>
    <div class="atu-acoes cfg-acoes">
      <button class="atu-botao" id="not-testar">Testar agora</button>
      <button class="atu-botao" id="not-testar-persistente">Testar persistente</button>
    </div>
    <h2 class="cfg-secao">Próximos lembretes</h2>
    <div class="lista config-lista">
      ${proximos.length ? proximos.map(i => `
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">${esc(i.titulo)}</span></span>
        <span class="config-estado">${fmtQuando(i.quando)}</span>
      </div>`).join("") : `
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Nenhum agendado</span></span>
      </div>`}
    </div>
    <h2 class="cfg-secao">Neste aparelho</h2>
    <div class="lista config-lista">
      <button class="item config-item cfg-linha" data-android="alarme-exato">
        <span class="item-texto"><span class="nome">Alarme exato</span></span>
        <span class="config-estado">${e ? (e.alarmeExato ? "Permitido" : "Pode atrasar") : "—"}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
      <button class="item config-item cfg-linha" data-android="sobreposicao">
        <span class="item-texto"><span class="nome">Pop-up sobre a tela</span></span>
        <span class="config-estado">${e ? (e.sobreposicao ? "Permitido" : "Desligado") : "—"}</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
      <button class="item config-item cfg-linha" data-android="detalhes">
        <span class="item-texto"><span class="nome">Início automático e bateria</span></span>
        <span class="config-estado">Conferir</span>
        <span class="config-chev" aria-hidden="true">${iconeSeta("direita")}</span>
      </button>
    </div>`;
  const redesenhar = () => { if (rotaAtual() === "configuracoes/notificacoes") telaNotificacoes(); };
  $("#not-permissao").addEventListener("click", () => {
    vibrar("leve");
    const estado = pedirPermissaoNotificacao();
    if (estado === "bloqueadas" || estado === "sem-ponte") {
      if (!abrirConfigAndroid("notificacoes"))
        toast("Permissão bloqueada.", "Libere nas configurações do Android.");
    }
    setTimeout(redesenhar, 700);
  });
  app.querySelectorAll("[data-canal]").forEach(b =>
    b.addEventListener("click", () => {
      vibrar("leve");
      if (!abrirConfigAndroid(b.dataset.canal))
        toast(window.SynapseAndroid
          ? "Este APK ainda não abre o canal."
          : "Som e vibração ficam no navegador.");
    }));
  app.querySelectorAll("[data-android]").forEach(b =>
    b.addEventListener("click", () => {
      vibrar("leve");
      if (!abrirConfigAndroid(b.dataset.android))
        toast(window.SynapseAndroid
          ? "Este APK ainda não abre essa tela."
          : "Só no aplicativo do aparelho.");
    }));
  app.querySelectorAll("[data-pref]").forEach(b =>
    b.addEventListener("click", () => {
      vibrar("leve");
      const chave = b.dataset.pref;
      salvarPreferenciasNotificacao({ [chave]: !preferenciasNotificacao()[chave] });
      redesenhar();
    }));
  app.querySelectorAll("[data-grupo]").forEach(b =>
    b.addEventListener("click", () => {
      vibrar("leve");
      const grupo = b.dataset.grupo;
      const valor = grupo === "financasHora" ? b.dataset.valor
        : Number(b.dataset.valor);
      salvarPreferenciasNotificacao({ [grupo]: valor });
      redesenhar();
    }));
  const testar = tipo => {
    vibrar("medio");
    try {
      if (window.SynapseAndroid && SynapseAndroid.testarNotificacao) {
        const est = estadoNotificacoes();
        if (est && !est.notificacao) {
          toast("Notificações bloqueadas.", "O teste não sairia. Libere a permissão primeiro.");
          return;
        }
        SynapseAndroid.testarNotificacao(tipo);
        toast("Teste enviado.");
        return;
      }
    } catch {}
    if (!window.SynapseAndroid && "Notification" in window &&
        Notification.permission === "granted") {
      try { new Notification("Synapse", { body: "Teste de lembrete" }); } catch {}
      toast("Teste enviado.");
      return;
    }
    toast(window.SynapseAndroid
      ? "Este APK ainda não testa daqui."
      : "Permita as notificações primeiro.");
  };
  $("#not-testar").addEventListener("click", () => testar("tarefa"));
  $("#not-testar-persistente").addEventListener("click", () => testar("persistente"));
  /* voltar das configurações do Android relê o estado na hora */
  if (window.__synapseNotifVisivel)
    removeEventListener("visibilitychange", window.__synapseNotifVisivel);
  const aoVoltar = () => {
    if (document.hidden) return;
    removeEventListener("visibilitychange", aoVoltar);
    window.__synapseNotifVisivel = null;
    redesenhar();
  };
  window.__synapseNotifVisivel = aoVoltar;
  addEventListener("visibilitychange", aoVoltar);
}
/* Cópia local: guardar, ensaiar a restauração sem aplicar e
   restaurar (toque duplo). Exportar/importar segue fora por ordem
   dele; a cópia fora do aparelho é rotina da Suky, não tela. */
function telaCopiaLocal() {
  const snap = infoSnapshot();
  const snapManual = infoSnapshot("synapse:snapshot-manual");
  const snapAuto = infoSnapshot("synapse:snapshot");
  const fmtQuando = ts => ts ? new Date(ts).toLocaleString("pt-BR") : "nunca";
  app.className = "";
  app.innerHTML = `
    <div class="kick">Configurações</div>
    <h1 class="big titulo">Cópia local.</h1>
    <div class="lista config-lista fin-cascata">
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Guardada por você</span></span>
        <span class="config-estado">${snapManual ? esc(fmtQuando(snapManual.quando)) : "Nenhuma"}</span>
      </div>
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Automática</span></span>
        <span class="config-estado">${snapAuto ? esc(fmtQuando(snapAuto.quando)) : "Nenhuma"}</span>
      </div>
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Conferência</span></span>
        <span class="config-estado">${snap ? (snap.integro ? "Íntegra" : "Não confere") : "—"}</span>
      </div>
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Espaço neste aparelho</span></span>
        <span class="config-estado">${Math.round(usoLocalBytes() / 1024)} KB</span>
      </div>
    </div>
    <div class="atu-status" id="copia-status" role="status" aria-live="polite"></div>
    <div class="atu-acoes cfg-acoes">
      <button class="atu-botao forte" id="copia-guardar">Guardar agora</button>
      <button class="atu-botao" id="copia-ensaiar">Testar restauração</button>
      <button class="atu-botao" id="copia-restaurar">Restaurar cópia local</button>
    </div>`;
  const status = $("#copia-status");
  $("#copia-guardar").addEventListener("click", () => {
    const r = snapshotLocal("manual");
    toast(r.ok ? "Cópia local guardada." : "Não consegui guardar a cópia.",
      r.ok ? "" : "Provável espaço cheio neste aparelho.");
    if (r.ok) telaCopiaLocal();
  });
  $("#copia-ensaiar").addEventListener("click", () => {
    vibrar("leve");
    const r = ensaioRestauracaoSnapshot();
    status.textContent = r.ok
      ? "Ensaio ok · " + r.colecoes.map(c =>
          ({ tarefas: "Tarefas", "listas-tarefas": "Listas", habitos: "Hábitos",
             journal: "Journal", objetivos: "Objetivos", capturas: "Capturas",
             "home-blocos": "Home", financas: "Finanças",
             "modelos-tarefas": "Modelos" }[c.nome] || c.nome) +
          " " + c.itens).join(" · ")
      : "Ensaio reprovado · " + r.problemas.join(" · ");
    registrarErro(r.ok ? "ensaio-restauracao-ok" : "ensaio-restauracao-falha",
      r.ok ? r.colecoes.map(c => c.nome).join(",") : r.problemas.join(";"));
  });
  let restaurarArmado = false;
  $("#copia-restaurar").addEventListener("click", ev => {
    if (!restaurarArmado) {
      restaurarArmado = true;
      ev.currentTarget.textContent = "Toque de novo para restaurar";
      setTimeout(() => { restaurarArmado = false;
        const b = $("#copia-restaurar");
        if (b) b.textContent = "Restaurar cópia local"; }, 6000);
      return;
    }
    restaurarArmado = false;
    if (restaurarSnapshot()) {
      toast("Cópia local restaurada.", "Ela volta a sincronizar.");
      agendarAlarmesNativos();
      telaCopiaLocal();
    }
  });
}
function telaAtualizacoes() {
  const apk = versaoApkInfo();
  app.className = "atu-tela";
  app.innerHTML = `
    <div class="kick">Configurações</div>
    <h1 class="big titulo">Atualizações.</h1>
    <div class="atu-versao lista config-lista">
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Conteúdo</span></span>
        <span class="config-estado atu-valor">${VERSAO_INSTALADA}</span>
      </div>
      ${window.SynapseAndroid ? `
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">APK</span></span>
        <span class="config-estado atu-valor">${apk
          ? esc(apk.versionName) + " (" + esc(apk.versionCode) + ")" : "—"}</span>
      </div>` : ""}
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Servidor</span></span>
        <span class="config-estado atu-valor" id="atu-servidor">—</span>
      </div>
      <div class="item config-item cfg-linha">
        <span class="item-texto"><span class="nome">Sincronização</span></span>
        <span class="config-estado atu-valor" id="atu-sync">—</span>
      </div>
    </div>
    <div class="atu-status" id="atu-status" role="status" aria-live="polite"></div>
    <div class="atu-trilho" id="atu-trilho" aria-hidden="true"><div class="atu-barra" id="atu-barra"></div></div>
    <div class="atu-acoes">
      <button class="atu-botao forte" id="atu-verificar">Verificar atualizações</button>
      <button class="atu-botao" id="atu-atualizar" hidden>Atualizar agora</button>
      <button class="atu-botao" id="atu-apk" hidden>Atualizar aplicativo</button>
    </div>
    <div class="atu-status" id="diag-status" role="status" aria-live="polite"></div>
    <div class="atu-acoes">
      <button class="atu-botao" id="diag-mais" aria-expanded="false">Mais</button>
      <button class="atu-botao" id="diag-copiar" hidden>Copiar diagnóstico</button>
    </div>`;
  const status = $("#atu-status"), trilho = $("#atu-trilho"), barra = $("#atu-barra");
  /* diagnóstico escondido: toque longo no número da versão liga a
     coleta; outro toque longo para, mostra e copia o resumo */
  const versaoEl = app.querySelector(".atu-versao");
  if (versaoEl) {
    let timerDiag = 0;
    const comecarDiag = () => {
      timerDiag = setTimeout(() => {
        vibrar("medio");
        if (!diagFrame.ativo) {
          window.__synapseDiag.iniciar();
          toast("Diagnóstico de frame ligado.",
            "Role e abra pop-ups; toque longo de novo pra parar.");
        } else {
          const resumo = window.__synapseDiag.parar();
          toast("Diagnóstico de frame parado.", resumo);
          try { navigator.clipboard?.writeText(resumo); } catch {}
        }
      }, 650);
    };
    const cancelarDiag = () => clearTimeout(timerDiag);
    versaoEl.addEventListener("pointerdown", comecarDiag);
    versaoEl.addEventListener("pointerup", cancelarDiag);
    versaoEl.addEventListener("pointerleave", cancelarDiag);
    versaoEl.addEventListener("pointercancel", cancelarDiag);
  }
  const btnVerificar = $("#atu-verificar"), btnAtualizar = $("#atu-atualizar");
  let versaoServidor = null, ocupado = false;
  /* barra com UM mecanismo (WAAPI): indeterminada varre, determinada
     assenta no progresso — sem transition+animação brigando no
     mesmo transform. Trilho reserva a altura: botões não pulam. */
  let barraAnim = null;
  const dizer = (texto, progresso) => {
    if (status.textContent !== texto) {
      status.textContent = texto;
      if (!finMovReduzido()) status.animate(
        [{ opacity: 0, transform: "translate3d(0,8px,0)" },
         { opacity: 1, transform: "none" }],
        { duration: 320, easing: "cubic-bezier(.22,1,.36,1)" });
    }
    if (progresso === undefined) {
      trilho.classList.remove("visivel");
      if (barraAnim) { barraAnim.cancel(); barraAnim = null; }
      barra.style.transform = "scaleX(0)";
      return;
    }
    trilho.classList.add("visivel");
    if (barraAnim) barraAnim.cancel();
    if (progresso === null) {
      barraAnim = finMovReduzido() ? null : barra.animate(
        [{ transform: "translateX(-100%) scaleX(.45)" },
         { transform: "translateX(240%) scaleX(.45)" }],
        { duration: 1150, easing: "cubic-bezier(.45,0,.55,1)",
          iterations: Infinity });
      if (finMovReduzido()) barra.style.transform = "scaleX(.45)";
    } else {
      const atual = barra.style.transform;
      barra.style.transform = `scaleX(${progresso})`;
      barraAnim = finMovReduzido() ? null : barra.animate(
        [{ transform: atual || "scaleX(0)" },
         { transform: `scaleX(${progresso})` }],
        { duration: 450, easing: "cubic-bezier(.22,1,.36,1)" });
    }
  };
  const travar = v => { ocupado = v; btnVerificar.disabled = v; btnAtualizar.disabled = v; };

  async function verificar() {
    if (ocupado) return;
    travar(true); btnAtualizar.hidden = true; versaoServidor = null;
    dizer("Verificando…", null);
    try {
      /* v131 item 19: as duas fontes em PARALELO (antes: sequência,
         baixando o app.js inteiro de cada uma) e com Range — a
         versão mora no topo do arquivo; quem não honra Range
         devolve o arquivo todo e o parse continua igual. Vale a
         maior versão que responder. */
      const lerFonte = async fonte => {
        const r = await fetchComPrazo(fonte + "app.js?verificar=" + Date.now(),
          { cache: "no-store", headers: { Range: "bytes=0-2047" } }, 10000);
        if (!r.ok && r.status !== 206) throw new Error("fonte " + r.status);
        const m = /SYNAPSE_VERSAO:(\d+)/.exec((await r.text()).slice(0, 8192));
        if (!m) throw new Error("sem versão");
        return Number(m[1]);
      };
      const respostas = await Promise.allSettled(
        FONTES_ATUALIZACAO.map(lerFonte));
      let maior = null;
      for (const r of respostas)
        if (r.status === "fulfilled" &&
            r.value > 0 && r.value <= VERSAO_INSTALADA + 50)
          maior = Math.max(maior || 0, r.value);
      if (maior === null) throw new Error("sem resposta");
      versaoServidor = maior;
      const servidorEl = $("#atu-servidor");
      if (servidorEl) servidorEl.textContent = String(maior);
      if (versaoServidor > VERSAO_INSTALADA) {
        dizer(`Versão ${versaoServidor} disponível. Você está na ${VERSAO_INSTALADA}.`);
        btnAtualizar.hidden = false;
        if (!finMovReduzido()) btnAtualizar.animate(
          [{ opacity: 0, transform: "translate3d(0,10px,0)" },
           { opacity: 1, transform: "none" }],
          { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" });
        vibrar("medio");
      } else if (versaoServidor === VERSAO_INSTALADA) {
        dizer("");
      } else {
        dizer(`O servidor ainda está servindo a versão ${versaoServidor}. ` +
          "A publicação ainda não chegou lá — tente verificar de novo em alguns minutos.");
      }
    } catch {
      dizer("Não consegui verificar. Confira a internet e tente de novo.");
      vibrar("erro");
    } finally { travar(false); }
  }

  async function atualizar() {
    if (ocupado || !versaoServidor || versaoServidor <= VERSAO_INSTALADA) return;
    travar(true);
    dizer("Baixando a versão " + versaoServidor + "…", null);
    /* v142: a página baixa (pilha da WebView, a que responde no
       aparelho) e o nativo valida/instala; se recusar, cai pro
       download nativo de reserva abaixo. */
    if (ponteRecebimentoWeb()) {
      try {
        const resultado = await baixarConjuntoWeb(versaoServidor);
        if (resultado === "atualizado") {
          dizer("Atualizado. Recarregando…", 1); vibrar("sucesso");
          setTimeout(() => location.reload(), 350);
          return;
        }
        if (resultado === "erro:sem-mudanca") {
          dizer("A versão " + versaoServidor + " já está instalada neste aparelho. Feche o Synapse de verdade e abra de novo.");
          travar(false);
          return;
        }
      } catch (e) {
        dizer("Não baixou pela página (" + ((e && e.message) || e) +
          "). Tentando pelo caminho do aplicativo…", null);
      }
      dizer("Baixando a versão " + versaoServidor + "…", null);
    }
    /* APK com ponte nativa: baixa pra dentro do aparelho e recarrega */
    if (window.SynapseAndroid && SynapseAndroid.atualizarConteudo) {
      const aoEvento = e => {
        const estado = e.detail && e.detail.estado;
        const motivo = e.detail && e.detail.motivo;
        if (estado === "atualizado") {
          dizer("Atualizado. Recarregando…", 1); vibrar("sucesso");
          removeEventListener("synapse-atualizacao", aoEvento);
          /* v140: já baixado em segundo plano sem recarregar a página
             antiga — aplicar agora, sem depender do nativo recarregar */
          if (motivo === "ja-baixado") setTimeout(() => location.reload(), 350);
        } else if (estado === "sem-mudanca") {
          dizer("A versão " + versaoServidor + " está no servidor, mas o aparelho não confirmou a troca. Feche o Synapse de verdade e abra de novo.");
          removeEventListener("synapse-atualizacao", aoEvento); travar(false);
        } else if (estado === "erro" && motivo === "em-andamento") {
          /* v142: download de fundo em curso; o manual ficou
             enfileirado no nativo — mantém o ouvinte até o desfecho */
          dizer("Já estou baixando a atualização. Aguarde alguns segundos.", null);
        } else if (estado === "erro") {
          const textos = {
            "em-andamento": "Já estou baixando a atualização. Aguarde alguns segundos.",
            "fonte-sem-resposta": "Nenhuma fonte respondeu ao download. Se o DNS/AdGuard estiver bloqueando o GitHub, libere raw.githubusercontent.com e phelly-mkr.github.io e tente de novo.",
            "conjunto-incompleto": "O download veio incompleto e foi recusado. Tente de novo.",
            "gravacao": "Não consegui gravar a atualização neste aparelho.",
            "marcador": "A atualização baixou, mas não passou na conferência e foi recusada."
          };
          dizer((textos[motivo] || "Não consegui baixar (" + motivo + ").") );
          vibrar("erro");
          removeEventListener("synapse-atualizacao", aoEvento); travar(false);
        }
      };
      addEventListener("synapse-atualizacao", aoEvento);
      try {
        try { SynapseAndroid.atualizarConteudo(VERSAO_INSTALADA); }
        catch { SynapseAndroid.atualizarConteudo(); }
      }
      catch { removeEventListener("synapse-atualizacao", aoEvento);
        dizer("Não consegui iniciar a atualização."); travar(false); }
      return;
    }
    /* navegador/PWA: service worker baixa e troca */
    if ("serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          const espera = reg.waiting || reg.installing;
          if (espera) {
            dizer("Instalando a versão " + versaoServidor + "…", null);
            navigator.serviceWorker.addEventListener("controllerchange",
              () => location.reload(), { once: true });
            const mandar = w => w && w.postMessage({ tipo: "SKIP_WAITING" });
            if (reg.waiting) mandar(reg.waiting);
            else espera.addEventListener("statechange", () => {
              if (espera.state === "installed") mandar(reg.waiting || espera);
            });
            return;
          }
        }
      } catch {}
    }
    if (!window.SynapseAndroid) {
      dizer("A versão " + versaoServidor + " está no servidor, mas este " +
        "navegador ainda não a instalou. Feche e reabra o Synapse com internet.");
      travar(false); return;
    }
    /* APK antigo, sem ponte: não fingir — caminho manual honesto */
    dizer("Neste aparelho a atualização entra ao fechar o Synapse de verdade " +
      "(forçar parada) e abrir de novo com internet. A versão " +
      versaoServidor + " já está no servidor.");
    travar(false);
  }

  btnVerificar.addEventListener("click", verificar);
  btnAtualizar.addEventListener("click", atualizar);
  /* Autoatualização do APK: o nativo verifica o manifesto, baixa o
     blob cifrado, confere hash/assinatura e abre o instalador. */
  const btnApk = $("#atu-apk");
  let manifestoApkWeb = null;
  if (btnApk && window.SynapseAndroid && SynapseAndroid.verificarApk) {
    const aoApk = e => {
      const d = e.detail || {};
      if (d.estado === "disponivel") {
        btnApk.hidden = false;
        btnApk.textContent = "Atualizar aplicativo" +
          (d.versionName ? " " + d.versionName : "");
        dizer("Aplicativo " + (d.versionName || "") + " disponível.");
      } else if (d.estado === "baixando") {
        btnApk.disabled = true; dizer("Baixando o aplicativo…", null);
      } else if (d.estado === "instalando") {
        dizer("Abrindo o instalador…", 1);
      } else if (d.estado === "permissao") {
        btnApk.disabled = false;
        dizer("Permita instalar pelo Synapse e toque de novo.");
      } else if (d.estado === "erro") {
        btnApk.disabled = false;
        const textos = {
          "fonte-sem-resposta": "Não consegui baixar o aplicativo. Confira a internet.",
          "hash": "O aplicativo baixado não passou na conferência e foi recusado.",
          "assinatura": "O aplicativo baixado não confere com este e foi recusado.",
          "em-andamento": "Já estou baixando o aplicativo.",
          "instalador": "Não consegui abrir o instalador."
        };
        dizer(textos[d.motivo] || "Não consegui atualizar o aplicativo.");
        vibrar("erro");
      }
    };
    addEventListener("synapse-apk-atualizacao", aoApk);
    btnApk.addEventListener("click", async () => {
      vibrar("medio");
      /* v142: blob cifrado baixado pela página, nativo decifra e
         confere hash/pacote/assinatura antes do instalador */
      if (manifestoApkWeb && ponteRecebimentoWeb()) {
        btnApk.disabled = true;
        dizer("Baixando o aplicativo…", null);
        try {
          const blob = await baixarArquivoWeb(manifestoApkWeb.arquivo, 60000);
          const resultado = enviarPartesWeb("apk",
            JSON.stringify(manifestoApkWeb), [["blob", blob]]);
          if (resultado === "instalando") {
            dizer("Abrindo o instalador…", 1);
          } else {
            btnApk.disabled = false;
            dizer("Não consegui atualizar o aplicativo (" +
              String(resultado).replace("erro:", "") + "). Tente de novo.");
            vibrar("erro");
          }
          return;
        } catch {
          btnApk.disabled = false;
          dizer("Não consegui baixar o aplicativo. Confira a internet.");
          vibrar("erro");
          return;
        }
      }
      try { SynapseAndroid.atualizarApk(); } catch { dizer("Não consegui iniciar."); }
    });
    /* manifesto pela página primeiro; nativo só se a web não ler
       (o erro nativo não pode apagar um "em dia" já confirmado) */
    (async () => {
      try {
        const texto = await baixarArquivoWeb("apk.json", 10000);
        const m = JSON.parse(texto);
        const apkAtual = versaoApkInfo();
        if (m && m.versionCode > 0 && apkAtual &&
            m.versionCode > apkAtual.versionCode) {
          manifestoApkWeb = m;
          btnApk.hidden = false;
          btnApk.textContent = "Atualizar aplicativo" +
            (m.versionName ? " " + m.versionName : "");
          dizer("Aplicativo " + (m.versionName || "") + " disponível.");
        }
      } catch {
        try { SynapseAndroid.verificarApk(); } catch {}
      }
    })();
  }
  /* estado curto na frente; detalhe atrás do Mais (sem segredo) */
  const diagEl = $("#diag-status");
  const fmtQuando = ts => ts ? new Date(ts).toLocaleString("pt-BR") : "nunca";
  let diagAberto = false;
  function desenharDiag() {
    let st = {};
    try { st = JSON.parse(localStorage.getItem("synapse:sync-status") || "{}"); } catch {}
    const pendentesLista = Array.isArray(st.pendentes) ? st.pendentes : [];
    const pendentes = pendentesLista.length;
    const syncEl = $("#atu-sync");
    if (syncEl) syncEl.textContent = pendentes ? "Pendente" : "Em dia";
    if (!diagAberto) { diagEl.textContent = ""; return; }
    let erros = [];
    try { erros = JSON.parse(localStorage.getItem("synapse:erros") || "[]"); } catch {}
    if (!Array.isArray(erros)) erros = [];
    erros = erros.filter(x => x && typeof x === "object");
    const snap = infoSnapshot();
    const e = estadoNotificacoes();
    const linhas = [
      apk ? "APK " + apk.versionName + " (" + apk.versionCode + ")" +
        (apk.conteudoEmbutido ? " · embutido " + apk.conteudoEmbutido : "") : "",
      e ? "Permissões: notificação " + (e.notificacao ? "ok" : "não") +
        " · alarme exato " + (e.alarmeExato ? "ok" : "não (lembrete pode atrasar)") +
        " · pop-up sobre a tela " + (e.sobreposicao ? "ok" : "não") : "",
      "Espaço usado neste aparelho: " + Math.round(usoLocalBytes() / 1024) + " KB",
      "Sincronização: " + (pendentes
        ? "pendente (" + pendentesLista.join(", ") + ")" : "em dia") +
        " · último ok " + fmtQuando(st.ultimoOkEm),
      st.ultimoErro ? "Último erro de sync: " + st.ultimoErro : "",
      snap ? "Cópia local: " + fmtQuando(snap.quando) + " (" + snap.motivo + ")" +
        (snap.integro ? "" : " — NÃO passou na conferência") : "Cópia local: nenhuma ainda",
      erros.length ? "Erros registrados: " + erros.length + " · último: " +
        erros[erros.length - 1].tipo + " — " + erros[erros.length - 1].detalhe
        : "Erros registrados: nenhum"
    ].filter(Boolean);
    diagEl.innerHTML = linhas.map(l => esc(l)).join("<br>");
  }
  desenharDiag();
  $("#diag-mais").addEventListener("click", ev => {
    diagAberto = !diagAberto;
    ev.currentTarget.textContent = diagAberto ? "Menos" : "Mais";
    ev.currentTarget.setAttribute("aria-expanded", String(diagAberto));
    $("#diag-copiar").hidden = !diagAberto;
    desenharDiag();
  });
  $("#diag-copiar").addEventListener("click", async () => {
    let st = {}, erros = [];
    try { st = JSON.parse(localStorage.getItem("synapse:sync-status") || "{}"); } catch {}
    try { erros = JSON.parse(localStorage.getItem("synapse:erros") || "[]"); } catch {}
    if (!Array.isArray(erros)) erros = [];
    erros = erros.filter(x => x && typeof x === "object");
    const snap = infoSnapshot();
    const texto = sanitizarDiagnostico(
      "Synapse conteúdo v" + VERSAO_INSTALADA +
      (apk ? " · APK " + apk.versionName + " (" + apk.versionCode + ")" : "") +
      " · sync pendente: " + ((Array.isArray(st.pendentes) ? st.pendentes : []).join(",") || "nenhum") +
      " · último ok: " + fmtQuando(st.ultimoOkEm) + " · cópia local: " +
      (snap ? fmtQuando(snap.quando) + " íntegra=" + snap.integro : "nenhuma") +
      " · erros: " + erros.slice(-10).map(e2 =>
        e2.quando + " " + e2.tipo + " " + e2.detalhe).join(" | "));
    try { await navigator.clipboard.writeText(texto); toast("Diagnóstico copiado."); }
    catch { toast("Não consegui copiar.", "O diagnóstico continua visível aqui."); }
  });
}

function rotaAtual() {
  const rota = (location.hash.replace("#/", "") || "home").split("?")[0];
  if (rota === "rotina") return "rotina/tarefas";
  if (rota === "financas") return "financas/resumo";
  if (rota.startsWith("financas/") &&
      !["resumo","contas","transacoes","orcamentos","objetivos","analisar","relatorios","graficos","categorias"]
        .includes(rota.slice(9))) return "financas/resumo";
  return rota;
}
/* redesenha a tela atual direto, sem fade e sem fechar folha:
   usado quando o sync traz dado novo */
const ROTAS_SYNAPSE = () => ({
    home: telaHome,
    "rotina/tarefas": telaTarefas,
    "rotina/calendario": telaCalendario,
    "rotina/habitos": telaHabitos,
    "rotina/journal": telaJournal,
    "financas/resumo": telaFinResumo,
    "financas/contas": telaFinContas,
    "financas/transacoes": telaFinTransacoes,
    "financas/orcamentos": telaFinOrcamentos,
    "financas/objetivos": telaObjetivos,
    "financas/analisar": telaFinAnalisar,
    "financas/relatorios": telaFinAnalisar,
    "financas/graficos": telaFinAnalisar,
    "financas/categorias": telaFinCategorias,
    configuracoes: telaConfiguracoes,
    "configuracoes/notificacoes": telaNotificacoes,
    "configuracoes/copia": telaCopiaLocal,
    "configuracoes/atualizacoes": telaAtualizacoes
  });
function redesenharRota() {
  fabDefinidoNaTela = false;
  const rota = rotaAtual();
  (ROTAS_SYNAPSE()[rota] || telaHome)();
  esconderFabSeNaoDefinido();
}
let primeiraRender = true, renderToken = 0, rotaAnterior = "", animacaoTela = null;
function render() {
  fecharMenu();
  /* hash mudou com folha aberta (voltar do sistema): fecha primeiro,
     troca a página depois — sem render concorrendo com a saída */
  if (folhaAberta) { fecharFolha(() => render()); return; }
  fecharFolha();
  const rota = rotaAtual();
  const desenhar = () => {
    fabDefinidoNaTela = false;
    if (rota === "captura") { telaHome(); setTimeout(() => abrirCaptura("pensamento"), 60); }
    else (ROTAS_SYNAPSE()[rota] || telaHome)();
    esconderFabSeNaoDefinido();
    app.scrollTop = 0;
    app.classList.remove("saindo");
  };
  /* troca de tela com motion suave sem pisca: o container desliza e
     clareia de 25% (nunca apaga pra preto) uma vez só. Redesenho da
     mesma tela (sync, marcar, expandir) não passa por aqui. */
  const trocou = !primeiraRender && rota !== rotaAnterior;
  /* direção do deslize: avançar entra da direita, voltar da esquerda */
  const ORDEM = Object.keys(ROTAS_SYNAPSE());
  const dir = voltarDirecaoPendente ? "back"
    : ORDEM.indexOf(rota) >= ORDEM.indexOf(rotaAnterior) ? "fwd" : "back";
  voltarDirecaoPendente = false;
  primeiraRender = false;
  rotaAnterior = rota;
  desenhar();
  if (trocou && !reduzMovimento()) {
    app.dataset.dir = dir;
    /* a classe só segura a cascata dos filhos e compensa o FAB;
       o deslize do container é WAAPI: reinicia sem reflow forçado
       pós-render e sem will-change permanente em tela cheia */
    app.classList.add("tela-entra");
    if (animacaoTela) animacaoTela.cancel();
    const token = ++renderToken;
    animacaoTela = app.animate([
      { opacity: .82, transform: `translate3d(${dir === "back" ? -14 : 14}px,0,0)` },
      { opacity: 1, transform: "translate3d(0,0,0)" }
    ], { duration: 300, easing: "cubic-bezier(.22,1,.36,1)" });
    const limpar = () => {
      if (token === renderToken) app.classList.remove("tela-entra");
    };
    animacaoTela.onfinish = limpar;
    animacaoTela.oncancel = limpar;
    setTimeout(limpar, 380); /* rede de segurança */
  }
}
addEventListener("hashchange", render);
render();


/* ===== sincronização Supabase (v132: sem perda silenciosa) =====
   Sem botão, sem tela de acesso. Pela chave pessoal: chega uma vez
   pelo fragmento do link privado (#chave=...), fica só neste aparelho
   e sai da URL na hora. Link com chave DIFERENTE da guardada é
   ignorado e avisado (antes trocava a conta em silêncio).
   Regras desta versão: só empurra coleção suja (edição persistida em
   sync-meta, sobrevive a fechar o app); timeout de 15 s; payload do
   servidor validado antes de sobrescrever; snapshot local antes de
   aplicar remoto; conflito (edição local não empurrada × remoto mais
   novo) preserva a cópia e avisa; meta só avança do que gravou;
   empurrão é conferido no servidor (a RPC retorna void: recusa por
   ts era invisível). Estado visível em Configurações > Atualizações. */
(function(){
  const CFG = window.SYNAPSE_CONFIG || {};
  const URLB = (CFG.supabaseUrl||"").replace(/\/$/, ""), ANON = CFG.supabaseAnonKey||"";
  const CHAVES = COLECOES_SYNAPSE;
  let empurrando=false, puxando=false, timer=null, tentativas=0, conferindo=false;
  const sujosMemoria = new Set(); /* reserva se salvar o meta falhar */
  const hostOk = (()=>{ try {
    const h = new URL(URLB).hostname;
    return h.endsWith(".supabase.co") || h === "localhost" || h === "127.0.0.1";
  } catch { return false; } })();
  if (URLB && !hostOk)
    registrarErro("sync-config", "host do servidor fora do esperado; sync desligado");

  (function capturarChave(){
    const m = /[#&]chave=([A-Za-z0-9_-]{32,256})(?![A-Za-z0-9_-])/.exec(location.hash||"");
    if(!m) return;
    const existente = store.get("chave-pessoal", null);
    if (existente && existente !== m[1]) {
      registrarErro("chave-link", "link com chave diferente ignorado");
      avisarFalha("Este link traz outra chave.", "Mantive a chave já guardada neste aparelho.");
    } else if (!existente) {
      try { localStorage.setItem("synapse:chave-pessoal", JSON.stringify(m[1])); }
      catch { registrarErro("chave-link", "não consegui guardar a chave do link");
        avisarFalha("Não consegui guardar a chave deste link."); }
    }
    try{ history.replaceState(null,"",location.pathname+location.search+"#/home"); }catch{}
  })();
  const chavePessoal=()=>store.get("chave-pessoal",null);
  /* meta local: {colecao:{ts,sujo}}; formato antigo {colecao:ts} é lido igual */
  function meta(){
    let bruto = {};
    try { bruto = JSON.parse(localStorage.getItem("synapse:sync-meta")||"{}") || {}; } catch {}
    const m = {};
    for (const k of CHAVES) {
      const v = bruto[k];
      if (typeof v === "number") m[k] = { ts: v, sujo: false };
      else if (v && typeof v === "object")
        m[k] = { ts: Number(v.ts)||0, sujo: !!v.sujo };
    }
    return m;
  }
  function salvarMeta(m){
    try { localStorage.setItem("synapse:sync-meta", JSON.stringify(m)); return true; }
    catch { registrarErro("sync-meta", "não consegui gravar o estado do sync"); return false; }
  }
  function gravarStatus(parcial){
    let st = {};
    try { st = JSON.parse(localStorage.getItem("synapse:sync-status")||"{}"); } catch {}
    st = { ...st, ...parcial, quando: Date.now() };
    window.__synapseSyncStatus = st;
    try { localStorage.setItem("synapse:sync-status", JSON.stringify(st)); } catch {}
  }
  const pendentes = m => CHAVES.filter(k => (m[k] && m[k].sujo) || sujosMemoria.has(k));
  /* jsonb do Postgres reordena chaves: comparar texto cru fazia
     ts-igual eterno (50 erros) e reempurrão em loop. Canônico = chaves
     ordenadas em toda a árvore, antes de comparar/hash. */
  const canonico = v => Array.isArray(v) ? v.map(canonico)
    : (v && typeof v === "object")
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonico(v[k])]))
      : v;
  const textoCanonico = v => JSON.stringify(canonico(v ?? null));
  let aguardandoBancoModelos = false;
  let ultimoAvisoSync = 0;
  try { ultimoAvisoSync = Number(localStorage.getItem("synapse:sync-ultimo-aviso")) || 0; } catch {}
  function avisarSync(msg, sub){
    /* um aviso por episódio, não a cada ciclo/reabertura */
    if (Date.now() - ultimoAvisoSync < 6*60*60*1000) return;
    ultimoAvisoSync = Date.now();
    try { localStorage.setItem("synapse:sync-ultimo-aviso", String(ultimoAvisoSync)); } catch {}
    avisarFalha(msg, sub);
  }
  function cabecalhos(){ return {"apikey":ANON,"Authorization":"Bearer "+ANON,"Content-Type":"application/json"}; }
  async function rpc(nome, corpo, opcoes){
    const corpoTxt = JSON.stringify(corpo);
    const ctrl = ("AbortController" in window) ? new AbortController() : null;
    const limite = ctrl ? setTimeout(()=>ctrl.abort(), 15000) : null;
    try {
      const r = await fetch(URLB+"/rest/v1/rpc/"+nome, { method:"POST",
        headers:cabecalhos(), body:corpoTxt,
        signal: ctrl ? ctrl.signal : undefined,
        /* keepalive tem teto de ~64 KB: coleção grande vai normal
           (o sujo persistido garante o empurrão na próxima abertura) */
        keepalive: !!(opcoes && opcoes.keepalive && corpoTxt.length < 60000) });
      if(!r.ok) { const e = new Error(nome+" "+r.status);
        e.statusHttp = r.status; throw e; }
      const t = await r.text();
      if (t.length > 16000000) throw new Error(nome+" resposta grande demais");
      return t ? JSON.parse(t) : null;
    } finally { if (limite) clearTimeout(limite); }
  }
  const podeSync = () => !!(ANON && hostOk && chavePessoal());

  async function puxar(){
    if (puxando || (empurrando && !conferindo) || !podeSync()) return;
    puxando = true;
    try {
      const linhas = await rpc("synapse_puxar", { p_chave: chavePessoal() });
      if (!Array.isArray(linhas) || linhas.length > 64)
        throw new Error("resposta inesperada do servidor");
      const m = meta(); let mudou=false, problema=false;
      const aplicaveis = [];
      /* servidor devolvendo a mesma coleção 2×: vale o maior ts, uma vez */
      const porColecao = new Map();
      for (const l of linhas)
        if (l && CHAVES.includes(l.colecao) &&
            (!porColecao.has(l.colecao) ||
             (Number(l.ts)||0) > (Number(porColecao.get(l.colecao).ts)||0)))
          porColecao.set(l.colecao, l);
      for (const l of porColecao.values()) {
        if (!l || !CHAVES.includes(l.colecao)) continue;
        const ts = Number(l.ts)||0;
        if (ts === ((m[l.colecao] && m[l.colecao].ts)||0) && ts > 0 &&
            colecaoValida(l.colecao, l.dados) &&
            textoCanonico(l.dados) !==
              textoCanonico(store.get(l.colecao, null))) {
          /* ts igual, dado diferente: servidor recusa empurrão igual;
             força ts+1 local para a próxima rodada resolver */
          const mm = meta();
          mm[l.colecao] = { ts: ts + 1, sujo: true };
          salvarMeta(mm); sujosMemoria.add(l.colecao);
          registrarErro("sync-ts-igual", l.colecao +
            ": mesmo ts, dado diferente; reempurrando com ts novo");
          continue;
        }
        if (ts <= ((m[l.colecao] && m[l.colecao].ts)||0)) continue;
        /* relógio adiantado de outro escritor não envenena a coleção:
           ts muito no futuro ou payload gigante não entra nem avança meta */
        if (ts > Date.now() + 7*24*3600000 ||
            JSON.stringify(l.dados ?? null).length > 4000000) {
          problema = true;
          registrarErro("sync-payload", l.colecao +
            " recusada (ts futuro ou tamanho); local mantido");
          continue;
        }
        if (!colecaoValida(l.colecao, l.dados)) {
          problema = true;
          registrarErro("sync-payload", l.colecao + " veio inválida do servidor; local mantido");
          continue; /* meta não avança: tenta de novo e não apaga o bom */
        }
        aplicaveis.push({ colecao: l.colecao, dados: l.dados, ts });
      }
      if (aplicaveis.length) {
        const snap = snapshotLocal("antes-puxar");
        const fundidas = new Set();
        for (const a of aplicaveis) {
          const mf = meta();
          const tinhaEdicaoLocal = !!(mf[a.colecao] && mf[a.colecao].sujo) || sujosMemoria.has(a.colecao);
          if (tinhaEdicaoLocal && !snap.ok) {
            problema = true;
            registrarErro("sync-conflito", a.colecao + ": sem cópia local, remoto não aplicado");
            avisarSync("Não apliquei a versão do servidor.",
              "Sua edição local de " + a.colecao + " foi mantida.");
            continue;
          }
          /* v141 modelos: os dois lados não-vazios fundem por id em vez
             de o remoto apagar os modelos deste aparelho (primeiro
             contato entre aparelhos é o caso típico). Fundiu algo que
             o servidor não tem => volta como sujo com ts novo. */
          let dadosAplicar = a.dados, fundiuAqui = false;
          if (a.colecao === "modelos-tarefas" && Array.isArray(a.dados) &&
              a.dados.length) {
            const local = store.get(a.colecao, null);
            if (Array.isArray(local) && local.length &&
                colecaoValida(a.colecao, local)) {
              const fundido = fundirModelosTarefas(local, a.dados);
              if (textoCanonico(fundido) !== textoCanonico(a.dados)) {
                dadosAplicar = fundido;
                fundiuAqui = true;
              }
            }
          }
          try { localStorage.setItem("synapse:"+a.colecao, JSON.stringify(dadosAplicar)); }
          catch (e) {
            problema = true;
            registrarErro("sync-puxar", a.colecao + ": gravar local falhou (" + (e && e.name || "quota") + ")");
            avisarSync("Não consegui guardar o que veio do servidor.", "Provável espaço cheio.");
            continue; /* meta não avança do que não gravou */
          }
          _storeCache.delete(a.colecao);
          if (fundiuAqui) fundidas.add(a.colecao);
          if (a.colecao === "financas") { try { finCacheBruto=null; finCacheValor=null; } catch {} }
          if (fundidas.has(a.colecao)) {
            registrarErro("sync-modelos-fundidos",
              "modelos deste aparelho e do servidor unidos por id");
            m[a.colecao] = { ts: Math.max(Date.now(), a.ts + 1), sujo: true };
            sujosMemoria.add(a.colecao);
            clearTimeout(timer); timer = setTimeout(()=>empurrar(), 800);
          } else {
            if (tinhaEdicaoLocal) {
              registrarErro("sync-conflito", a.colecao + ": remoto mais novo; edição local na cópia local");
              avisarSync("O servidor tinha versão mais nova de " + a.colecao + ".",
                "Sua edição local ficou guardada na cópia local (Configurações).");
            }
            m[a.colecao] = { ts: a.ts, sujo: false };
            sujosMemoria.delete(a.colecao);
          }
          mudou = true;
        }
        const mf = meta();
        for (const a of aplicaveis)
          if (m[a.colecao] && ((m[a.colecao].ts === a.ts && !m[a.colecao].sujo) ||
              fundidas.has(a.colecao)))
            mf[a.colecao] = m[a.colecao];
        salvarMeta(mf);
      }
      gravarStatus({ pendentes: pendentes(meta()),
        ...(problema ? { ultimoErro: "payload/gravação em " + new Date().toLocaleTimeString("pt-BR") }
                     : { ultimoOkEm: Date.now(), ultimoErro: "" }) });
      if (mudou) {
        if (folhaAberta || !folha.hidden) { syncRenderPendente = true; }
        else if (rotaAtual() === "home") {
          const espera = entradaHomeFeita ? 0 : 1800;
          setTimeout(()=>{ if(!folhaAberta && folha.hidden && rotaAtual() === "home") telaHome(); }, espera);
        } else redesenharRota();
      }
    } catch (e) {
      registrarErro("sync-puxar", (e && e.name === "AbortError") ? "tempo esgotado (15 s)" : (e && e.message));
      gravarStatus({ pendentes: pendentes(meta()), ultimoErro: "puxar falhou " + new Date().toLocaleTimeString("pt-BR") });
    } finally { puxando = false; }
  }

  async function empurrar(opcoes){
    if (empurrando || puxando || !podeSync()) return;
    const m = meta();
    const alvos = CHAVES.filter(k => (m[k] && m[k].sujo) || sujosMemoria.has(k) ||
      (!m[k] && store.get(k, null) !== null));
    if (!alvos.length) { gravarStatus({ pendentes: [] }); return; }
    empurrando = true;
    const empurrados = {}; let falhou = false;
    try {
      for (const colecao of alvos) {
        const valor = store.get(colecao, null);
        if (valor === null) { /* sem dado local: nada a empurrar, sem apagar o servidor */
          const mm = meta(); if (mm[colecao]) { mm[colecao].sujo=false; salvarMeta(mm); }
          sujosMemoria.delete(colecao); continue;
        }
        /* v141: aparelho que nunca sincronizou modelos e não tem nenhum
           não empurra [] com ts novo — na corrida do primeiro sync isso
           apagaria os modelos que o outro aparelho acabou de subir.
           Com meta (já sincronizou), [] é apagar-tudo legítimo e sobe. */
        if (colecao === "modelos-tarefas" && Array.isArray(valor) &&
            !valor.length && !m[colecao]) continue;
        if (!colecaoValida(colecao, valor) ||
            JSON.stringify(valor).length > 4000000) {
          falhou = true;
          registrarErro("sync-empurrar", colecao +
            " local inválida ou grande demais; não empurrada");
          avisarSync("Uma coleção ficou grande demais para sincronizar.",
            "Ela continua guardada neste aparelho.");
          continue;
        }
        const ts = (m[colecao] && m[colecao].ts) || Date.now();
        /* grava o meta antes: sem isso, coleção sem meta era
           re-empurrada em todo ciclo e o sujo nunca limpava */
        { const mm = meta(); mm[colecao] = { ts, sujo: true }; salvarMeta(mm); }
        try {
          await rpc("synapse_empurrar",
            { p_chave: chavePessoal(), p_colecao: colecao, p_dados: valor, p_ts: ts }, opcoes);
          empurrados[colecao] = { ts, hash: _checksumTexto(textoCanonico(valor)) };
          if (colecao === "modelos-tarefas") {
            aguardandoBancoModelos = false;
            gravarStatus({ aguardandoBanco: "" });
          }
          /* só limpa o sujo se ninguém editou durante o voo */
          const mm = meta();
          if (mm[colecao] && mm[colecao].ts === ts) {
            mm[colecao].sujo = false; salvarMeta(mm); sujosMemoria.delete(colecao);
          }
        } catch (e) {
          /* v141 modelos aguardando o banco: enquanto a migração SQL
             não libera a coleção, o check recusa (400). Isso não é
             falha do aparelho nem motivo de toast/retry em loop: o
             sujo fica pendente em silêncio (visível em Configurações
             > sincronização) e o ciclo normal de 60 s / voltar ao
             app tenta de novo; quando o SQL entrar, sobe sozinho. */
          const aguardandoBanco = colecao === "modelos-tarefas" &&
            e && [400, 409, 422].includes(e.statusHttp);
          if (aguardandoBanco) {
            aguardandoBancoModelos = true;
            gravarStatus({ aguardandoBanco: "modelos-tarefas" });
            registrarErro("sync-modelos-aguardando-banco",
              "banco ainda não aceita modelos-tarefas; pendente sem aviso");
          } else {
            falhou = true;
            registrarErro("sync-empurrar", colecao + ": " +
              ((e && e.name === "AbortError") ? "tempo esgotado (15 s)" : (e && e.message)));
          }
        }
      }
      /* conferência: a RPC não confirma; lê de volta o ts guardado */
      if (Object.keys(empurrados).length && !(opcoes && opcoes.keepalive)) {
        try {
          const linhas = await rpc("synapse_puxar", { p_chave: chavePessoal() }) || [];
          for (const [colecao, info] of Object.entries(empurrados)) {
            const ts = info.ts;
            const linha = linhas.find(l => l && l.colecao === colecao);
            const tsServidor = linha ? (Number(linha.ts)||0) : 0;
            if (tsServidor === ts && linha &&
                _checksumTexto(textoCanonico(linha.dados)) !== info.hash) {
              falhou = true;
              const mm = meta();
              mm[colecao] = { ts: ts + 1, sujo: true }; salvarMeta(mm);
              sujosMemoria.add(colecao);
              registrarErro("sync-ts-igual", colecao +
                ": servidor manteve outro dado no mesmo ts; reempurrando");
            }
            else if (tsServidor > ts) { conferindo = true;
              try { await puxar(); } finally { conferindo = false; } }
            else if (tsServidor < ts) {
              falhou = true;
              const mm = meta();
              if (mm[colecao]) { mm[colecao].sujo = true; salvarMeta(mm); }
              sujosMemoria.add(colecao);
              registrarErro("sync-sem-confirmacao",
                colecao + ": servidor não confirmou o empurrão; edição mantida como pendente");
              avisarSync("O servidor não confirmou a sincronização de " + colecao + ".",
                "Sua edição continua guardada e pendente aqui.");
            }
          }
        } catch (e) {
          registrarErro("sync-conferir", (e && e.message) || "falha ao conferir");
        }
      }
      if (falhou) {
        tentativas++;
        gravarStatus({ pendentes: pendentes(meta()),
          ultimoErro: "empurrar falhou " + new Date().toLocaleTimeString("pt-BR") });
        avisarSync("Sincronização pendente.", "Sua edição está guardada neste aparelho e tenta de novo sozinha.");
        clearTimeout(timer);
        timer = setTimeout(()=>empurrar(), Math.min(15000 * Math.pow(2, tentativas-1), 120000));
      } else {
        tentativas = 0;
        gravarStatus({ pendentes: pendentes(meta()), ultimoOkEm: Date.now(), ultimoErro: "" });
        /* editou durante o voo: sujo novo não espera o ciclo de 60 s.
           Modelos aguardando o banco NÃO rearma: ele espera o ciclo
           normal, senão vira loop de empurrão a cada 800 ms. */
        if (pendentes(meta()).filter(k => k !== "modelos-tarefas" ||
            !aguardandoBancoModelos).length) {
          clearTimeout(timer); timer = setTimeout(()=>empurrar(), 800);
        }
      }
    } finally { empurrando = false; }
  }

  window.__synapseSync = function(k){
    if (!CHAVES.includes(k)) return;
    const m = meta();
    const ts = Math.max(Date.now(), ((m[k] && m[k].ts)||0) + 1); /* relógio para trás não regride */
    m[k] = { ts, sujo: true };
    if (!salvarMeta(m)) sujosMemoria.add(k);
    gravarStatus({ pendentes: pendentes(m) });
    clearTimeout(timer); timer = setTimeout(()=>empurrar(), 800);
  };
  const ciclo = () => puxar().then(()=>empurrar());
  ciclo();
  document.addEventListener("visibilitychange", ()=>{
    if (document.hidden) empurrar({ keepalive: true }); else ciclo();
  });
  addEventListener("pagehide", ()=>empurrar({ keepalive: true }));
  addEventListener("online", ciclo);
  setInterval(ciclo, 60000);
})();

/* atualização automática do PWA:
   detecta versão nova, baixa em segundo plano, avisa e recarrega suave.
   Dados locais (localStorage) não são tocados. Se houver folha aberta ou
   texto sendo digitado, espera fechar pra não perder o que ele escreveu. */
/* no APK a atualização é nativa (baixa o conteúdo novo por trás);
   service worker só no navegador/PWA */
if ("serviceWorker" in navigator && !window.SynapseAndroid) {
  let atualizacaoPendente = null, recarregando = false;

  function aplicarAtualizacao(worker) {
    if (!worker || recarregando) return;
    const digitando = folhaAberta ||
      (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName) &&
       document.activeElement.value);
    if (digitando) {
      atualizacaoPendente = worker;
      toast("Atualização disponível.", "Aplica quando você fechar esta tela.");
      return;
    }
    recarregando = true;
    try { sessionStorage.setItem("synapse:atualizou", String(Date.now())); } catch {}
    toast("Atualizando o Synapse…");
    vibrar("medio");
    setTimeout(() => worker.postMessage({ tipo: "SKIP_WAITING" }), 650);
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!recarregando) return;
    recarregando = false;
    location.reload();
  });

  /* folha fechou com atualização esperando: aplica agora */
  const fecharFolhaOriginal = fecharFolha;
  fecharFolha = function (depois) {
    fecharFolhaOriginal(depois);
    if (atualizacaoPendente) {
      const w = atualizacaoPendente; atualizacaoPendente = null;
      setTimeout(() => aplicarAtualizacao(w), 520);
    }
  };

  addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
      const vigiar = worker => {
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          /* "installed" com controlador atual = versão nova pronta (não é 1ª instalação) */
          if (worker.state === "installed" && navigator.serviceWorker.controller)
            aplicarAtualizacao(reg.waiting || worker);
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) aplicarAtualizacao(reg.waiting);
      reg.addEventListener("updatefound", () => vigiar(reg.installing));
      const conferir = () => reg.update().catch(() => {});
      conferir();
      document.addEventListener("visibilitychange", () => { if (!document.hidden) conferir(); });
      addEventListener("online", conferir);
      setInterval(conferir, 30 * 60 * 1000);
    } catch {}
  });
}
