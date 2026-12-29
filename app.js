"use strict";
/* SYNAPSE_VERSAO:24 */

/* Synapse — segundo cérebro. Por enquanto: Home e Rotina. Dados locais. */

const $ = (s, el = document) => el.querySelector(s);
const app = $("#app");

/* entrada da Home só na primeira abertura desta carga:
   re-render (sync) e reload (atualização de conteúdo baixada pelo app)
   não repetem a animação — era o glitch de apagar e entrar de novo */
let entradaHomeFeita = document.documentElement.classList.contains("sem-entrada");
let entradaHomeJaTocou = false;

const store = {
  get(k, padrao) {
    try { const v = localStorage.getItem("synapse:" + k); return v ? JSON.parse(v) : padrao; }
    catch { return padrao; }
  },
  set(k, v) { try { localStorage.setItem("synapse:" + k, JSON.stringify(v)); } catch {} if (window.__synapseSync) window.__synapseSync(k); }
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* vibração tátil seletiva: só toque importante (concluir, salvar, menu, erro) */
const PADROES_VIBRACAO = { leve: 8, menu: 10, medio: 16, sucesso: [12, 45, 20], erro: [28, 45, 28] };
function vibrar(tipo = "leve") {
  try {
    if (!("vibrate" in navigator)) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches && tipo === "leve") return;
    navigator.vibrate(PADROES_VIBRACAO[tipo] ?? tipo);
  } catch {}
}

/* notificação Linha: linha branca no topo como barra de tempo, texto discreto embaixo, sem caixa */
function toast(msg, sub = "") {
  if (/^(Informe|Escreva|Selecione|Valor maior|Valor guardado inválido)/.test(msg)) vibrar("erro");
  else if (/(salva|salvo|concluída|criad|adicionado|removid|apagad|atingida)/.test(msg)) vibrar("sucesso");
  const t = $("#toast");
  t.querySelector(".toast-titulo").textContent = msg;
  const elSub = t.querySelector(".toast-sub");
  elSub.textContent = sub; elSub.hidden = !sub;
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
    t._h2 = setTimeout(() => { t.hidden = true; t.classList.remove("rodando"); }, 380);
  }, 2600);
}

/* folha (pop-up) que sobe suave, tela limpa atrás */
const folha = $("#folha"), folhaScrim = $("#folha-scrim"), folhaConteudo = $("#folha-conteudo");
let folhaAberta = false;
function abrirFolha(html, aoMontar) {
  vibrar("leve");
  folhaConteudo.innerHTML = html;
  folha.hidden = false; folhaScrim.hidden = false;
  folha.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => requestAnimationFrame(() => {
    folha.classList.add("on"); folhaScrim.classList.add("on");
  }));
  folhaAberta = true;
  const fechar = folhaConteudo.querySelector("[data-fechar-folha]");
  if (fechar) fechar.addEventListener("click", fecharFolha);
  if (aoMontar) aoMontar();
  const campo = folhaConteudo.querySelector("textarea,input");
  if (campo) setTimeout(() => campo.focus({ preventScroll: true }), 480);
}
function fecharFolha() {
  if (!folhaAberta) return;
  folhaAberta = false;
  folha.classList.remove("on"); folhaScrim.classList.remove("on");
  folha.setAttribute("aria-hidden", "true");
  setTimeout(() => { folha.hidden = true; folhaScrim.hidden = true; folhaConteudo.innerHTML = ""; }, 470);
}
folhaScrim.addEventListener("click", fecharFolha);
addEventListener("keydown", e => { if (e.key !== "Escape") return; if (seletorAbertoId) { fecharSeletor(); return; } fecharFolha(); fecharMenu(); });
let folhaY = null, folhaDy = 0, folhaRaf = 0, folhaUltimoY = 0, folhaUltimoT = 0, folhaVel = 0;
folha.addEventListener("touchstart", e => {
  if (folha.scrollTop > 0) return;
  folhaY = e.touches[0].clientY; folhaDy = 0;
  folhaUltimoY = folhaY; folhaUltimoT = performance.now(); folhaVel = 0;
}, { passive: true });
folha.addEventListener("touchmove", e => {
  if (folhaY === null) return;
  const y = e.touches[0].clientY, agora = performance.now();
  if (agora > folhaUltimoT) folhaVel = (y - folhaUltimoY) / (agora - folhaUltimoT); /* px/ms */
  folhaUltimoY = y; folhaUltimoT = agora;
  folhaDy = Math.max(0, y - folhaY);
  if (!folhaRaf) folhaRaf = requestAnimationFrame(() => {
    folhaRaf = 0;
    folha.classList.add("arrastando");
    folha.style.transform = `translate3d(0,${folhaDy}px,0)`;
  });
}, { passive: true });
folha.addEventListener("touchend", () => {
  cancelAnimationFrame(folhaRaf); folhaRaf = 0;
  folha.classList.remove("arrastando");
  folha.style.transform = "";
  /* fecha por distância ou por impulso rápido pra baixo */
  if (folhaDy > 90 || (folhaDy > 36 && folhaVel > 0.55)) fecharFolha();
  folhaY = null; folhaDy = 0; folhaVel = 0;
}, { passive: true });

/* seletor próprio preto/branco: nada de lista nativa marrom do Android.
   O valor fica num input hidden com o mesmo id, então salvar continua igual. */
const seletores = new Map();
function seletorHTML(id, titulo, opcoes, valor) {
  const ops = opcoes.map(([v, r]) => [String(v), String(r)]);
  seletores.set(id, { titulo, opcoes: ops });
  const atual = ops.find(([v]) => v === String(valor ?? "")) || ops[0] || ["", ""];
  return `<div><label id="${id}-rotulo">${esc(titulo)}</label>` +
    `<button type="button" class="seletor" data-seletor="${id}" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="${id}-rotulo">` +
    `<span class="seletor-texto">${esc(atual[1])}</span><span class="seletor-seta" aria-hidden="true">⌄</span></button>` +
    `<input type="hidden" id="${id}" value="${esc(atual[0])}"></div>`;
}
let seletorAbertoId = null;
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
function fecharSeletor() {
  if (!seletorAbertoId) return;
  seletorAbertoId = null;
  seletorOverlay.classList.remove("on");
  document.querySelectorAll("[data-seletor]").forEach(b => b.setAttribute("aria-expanded", "false"));
  setTimeout(() => { if (!seletorAbertoId) seletorOverlay.hidden = true; }, 340);
}
function abrirSeletor(id) {
  const def = seletores.get(id);
  const campo = document.getElementById(id);
  if (!def || !campo) return;
  vibrar("leve");
  seletorAbertoId = id;
  seletorOverlay.querySelector(".seletor-titulo").textContent = def.titulo;
  seletorOverlay.querySelector(".seletor-painel").setAttribute("aria-label", def.titulo);
  seletorOverlay.querySelector(".seletor-opcoes").innerHTML = def.opcoes.map(([v, r]) => `
    <button type="button" class="seletor-opcao ${v === campo.value ? "on" : ""}" role="option"
      aria-selected="${v === campo.value}" data-seletor-valor="${esc(v)}">
      <span>${esc(r)}</span><span class="seletor-marca" aria-hidden="true"></span>
    </button>`).join("");
  seletorOverlay.hidden = false;
  document.querySelectorAll("[data-seletor]").forEach(b =>
    b.setAttribute("aria-expanded", String(b.dataset.seletor === id)));
  requestAnimationFrame(() => requestAnimationFrame(() => seletorOverlay.classList.add("on")));
  const marcada = seletorOverlay.querySelector(".seletor-opcao.on");
  if (marcada) setTimeout(() => marcada.scrollIntoView({ block: "center" }), 60);
}
seletorOverlay.addEventListener("click", e => {
  if (e.target.closest("[data-seletor-fechar]")) { fecharSeletor(); return; }
  const opcao = e.target.closest("[data-seletor-valor]");
  if (!opcao || !seletorAbertoId) return;
  const id = seletorAbertoId;
  const campo = document.getElementById(id);
  const botao = document.querySelector(`[data-seletor="${id}"]`);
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
document.addEventListener("click", e => {
  const botao = e.target.closest("[data-seletor]");
  if (botao) abrirSeletor(botao.dataset.seletor);
});

/* rodapé: data e hora discretas */
function relogio() {
  const agora = new Date();
  const dias = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  $("#foot-date").textContent = `${dias[agora.getDay()]} · ${agora.getDate()} ${meses[agora.getMonth()]}`;
  $("#foot-time").textContent =
    String(agora.getHours()).padStart(2, "0") + ":" + String(agora.getMinutes()).padStart(2, "0");
}
relogio(); setInterval(relogio, 20000);

/* menu lateral que vai e volta, expandido: Home, Rotina, Finanças */
const drawer = $("#drawer"), scrim = $("#scrim");
function expandirGrupo(nome, abrir) {
  drawer.querySelectorAll(".grupo").forEach(g => {
    const eh = g.dataset.grupo === nome;
    const deveAbrir = eh && abrir;
    g.classList.toggle("aberto", deveAbrir);
    g.querySelector(".grupo-titulo").setAttribute("aria-expanded", String(deveAbrir));
  });
}
function abrirMenu() {
  vibrar("menu");
  drawer.classList.add("on"); drawer.setAttribute("aria-hidden", "false");
  scrim.hidden = false; requestAnimationFrame(() => scrim.classList.add("on"));
  const atual = rotaAtual();
  drawer.querySelectorAll("[data-go]").forEach(b =>
    b.classList.toggle("atual", b.dataset.go === atual));
  /* abre expandida a área onde ele está; na Home, Rotina */
  const area = atual.split("/")[0];
  expandirGrupo(area === "financas" ? "financas" : "rotina", true);
}
function fecharMenu() {
  drawer.classList.remove("on"); drawer.setAttribute("aria-hidden", "true");
  scrim.classList.remove("on"); setTimeout(() => { scrim.hidden = true; }, 300);
}
$("#handle").addEventListener("click", abrirMenu);
$("#drawer-close").addEventListener("click", fecharMenu);
scrim.addEventListener("click", fecharMenu);
drawer.querySelectorAll(".grupo-titulo").forEach(b =>
  b.addEventListener("click", () => {
    vibrar("leve");
    const grupo = b.closest(".grupo");
    expandirGrupo(b.dataset.expande, !grupo.classList.contains("aberto"));
  }));
drawer.querySelectorAll("[data-go]").forEach(b =>
  b.addEventListener("click", () => {
    fecharMenu();
    const destino = "#/" + b.dataset.go;
    if (location.hash === destino) return;
    setTimeout(() => { location.hash = destino; }, 170);
  }));

let toqueX = null;
addEventListener("touchstart", e => { toqueX = e.touches[0].clientX; }, { passive: true });
addEventListener("touchend", e => {
  if (toqueX === null) return;
  const dx = e.changedTouches[0].clientX - toqueX;
  if (toqueX < 28 && dx > 60) abrirMenu();
  if (drawer.classList.contains("on") && dx < -60) fecharMenu();
  toqueX = null;
}, { passive: true });

/* atividade de agora */
function atividadeAgora() {
  const h = new Date().getHours();
  if (h >= 22 || h < 5) return "Preparar<br>para dormir.";
  if (h < 8) return "Acordar.";
  if (h < 12) return "Trabalhar.";
  if (h < 14) return "Pausa.";
  if (h < 18) return "Trabalhar.";
  if (h < 21) return "Encerrar<br>o dia.";
  return "Preparar<br>para dormir.";
}


function telaHome() {
  const semEntrada = entradaHomeFeita || entradaHomeJaTocou;
  app.className = semEntrada ? "home sem-entrada" : "home";
  if (!semEntrada) {
    entradaHomeJaTocou = true;
    setTimeout(() => {
      entradaHomeFeita = true;
      if (app.classList.contains("home")) app.classList.add("sem-entrada");
    }, 1750);
  }
  app.innerHTML = `
    <div class="big atividade">${atividadeAgora()}</div>
    <div class="linha"></div>
    <button class="capturar" id="ir-captura">Capturar</button>
    <div class="capsulas captura-tipos">
      <button data-tipo="pensamento">Pensamento</button>
      <button data-tipo="tarefa">Nova tarefa</button>
    </div>`;
  $("#ir-captura").addEventListener("click", () => abrirCaptura("pensamento"));
  app.querySelectorAll("[data-tipo]").forEach(b =>
    b.addEventListener("click", () => abrirCaptura(b.dataset.tipo)));
}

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
const RECORRENCIAS = { nenhuma: "Não repete", diaria: "Todo dia", "dias-uteis": "Dias úteis", semanal: "Toda semana", mensal: "Todo mês", anual: "Todo ano" };

function listasTarefas() {
  let listas = store.get("listas-tarefas", null);
  if (!Array.isArray(listas) || !listas.length) { listas = [{ id: "entrada", nome: "Entrada" }]; store.set("listas-tarefas", listas); }
  return listas;
}
function salvarListas(l) { store.set("listas-tarefas", l); }
function nomeLista(id) { const l = listasTarefas().find(x => x.id === id); return l ? l.nome : "Entrada"; }

function novaTarefaBase(p = {}) {
  return Object.assign({
    id: uid(), titulo: "", notas: "", lista: "entrada", pai: "",
    data: "", hora: "", fim: "", prioridade: "nenhuma",
    checklist: [], recorrencia: "nenhuma", intervalo: 1,
    lembrete: "", feito: false, feitoEm: "", ordem: Date.now(), lembreteDisparado: ""
  }, p);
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

let tarefaVista = "hoje", tarefaBusca = "", tarefaListaFiltro = "todas", mostrarConcluidas = false;
function tarefaCombinaVista(t) {
  const hoje = diaChave();
  if (tarefaListaFiltro !== "todas" && t.lista !== tarefaListaFiltro) return false;
  if (tarefaBusca) {
    const q = tarefaBusca.toLowerCase();
    const texto = [t.titulo, t.notas, nomeLista(t.lista), ...(t.checklist || []).map(c => c.texto)].join(" ").toLowerCase();
    if (!texto.includes(q)) return false;
  }
  if (tarefaBusca) return true; /* busca atravessa as vistas */
  if (tarefaVista === "concluidas") return t.feito;
  if (t.feito && !mostrarConcluidas) return false;
  if (tarefaVista === "hoje") return t.data === hoje;
  if (tarefaVista === "amanha") return t.data === somarDias(hoje, 1);
  if (tarefaVista === "atrasadas") return t.data && t.data < hoje && !t.feito;
  if (tarefaVista === "sem-data") return !t.data;
  return true;
}
function ordenarTarefas(lista) {
  const peso = { alta: 0, media: 1, baixa: 2, nenhuma: 3 };
  return [...lista].sort((a, b) =>
    (a.feito - b.feito) || (peso[a.prioridade] - peso[b.prioridade]) ||
    String(a.data || "9999").localeCompare(String(b.data || "9999")) ||
    String(a.hora || "99").localeCompare(String(b.hora || "99")) || (a.ordem - b.ordem));
}
function metaTarefa(t, todas) {
  const partes = [nomeLista(t.lista), fmtData(t.data) + (t.hora ? " · " + t.hora + (t.fim ? "–" + t.fim : "") : "")];
  if (t.prioridade === "alta" || t.prioridade === "media") partes.push(PRIORIDADES[t.prioridade]);
  if (t.recorrencia !== "nenhuma") partes.push("↻ " + RECORRENCIAS[t.recorrencia].toLowerCase());
  if (t.lembrete !== "" && t.lembrete !== null && t.lembrete !== undefined)
    partes.push(t.lembrete === "0" || t.lembrete === 0 ? "lembrete na hora" : `lembrete ${t.lembrete} min antes`);
  const cl = t.checklist || [];
  if (cl.length) partes.push(`checklist ${cl.filter(c => c.feito).length}/${cl.length}`);
  const filhas = todas.filter(x => x.pai === t.id);
  if (filhas.length) partes.push(`subtarefas ${filhas.filter(x => x.feito).length}/${filhas.length}`);
  return partes.join(" · ");
}
let ultimoConcluido = "";
function itemTarefaHTML(t, idx, todas) {
  return `
  <div class="item tarefa-item ${t.feito ? "feito" : ""} ${t.pai ? "filha" : ""} ${t.prioridade === "alta" && !t.feito ? "prio-alta-item" : ""}" style="--i:${Math.min(idx, 8)}">
    <button class="marca tarefa-marca ${t.id === ultimoConcluido ? "pop" : ""}" data-marcar="${t.id}" aria-label="${t.feito ? "Desmarcar" : "Concluir"} ${esc(t.titulo)}">${t.feito ? "✓" : ""}</button>
    <button class="tarefa-abrir" data-abrir="${t.id}">
      <span class="nome">${t.prioridade === "alta" ? '<span class="prio-alta" aria-hidden="true">!</span> ' : ""}${esc(t.titulo)}</span>
      <span class="quando">${esc(metaTarefa(t, todas))}</span>
      ${t.notas ? `<span class="tarefa-notas">${esc(t.notas)}</span>` : ""}
    </button>
  </div>`;
}
function ligarItensTarefa(aoMudar) {
  if (ultimoConcluido) setTimeout(() => { ultimoConcluido = ""; }, 600);
  app.querySelectorAll("[data-marcar]").forEach(b => b.addEventListener("click", () => concluirTarefa(b.dataset.marcar, aoMudar)));
  app.querySelectorAll("[data-abrir]").forEach(b => b.addEventListener("click", () => abrirTarefa(b.dataset.abrir, {}, aoMudar)));
}
function proximaDataRecorrente(t) {
  const base = t.data || diaChave();
  const n = Math.max(1, Number(t.intervalo) || 1);
  if (t.recorrencia === "diaria") return somarDias(base, n);
  if (t.recorrencia === "dias-uteis") {
    let d = somarDias(base, 1);
    while ([0, 6].includes(dataDe(d).getDay())) d = somarDias(d, 1);
    return d;
  }
  if (t.recorrencia === "semanal") return somarDias(base, 7 * n);
  const d = dataDe(base);
  const diaOriginal = d.getDate();
  if (t.recorrencia === "mensal") d.setMonth(d.getMonth() + n, 1);
  if (t.recorrencia === "anual") d.setFullYear(d.getFullYear() + n, d.getMonth(), 1);
  const ultimoDia = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(diaOriginal, ultimoDia));
  return diaChave(d);
}
function concluirTarefa(id, aoMudar) {
  const lista = tarefas();
  const t = lista.find(x => x.id === id);
  if (!t) return;
  ultimoConcluido = !t.feito ? id : "";
  if (!t.feito && t.recorrencia !== "nenhuma") {
    t.data = proximaDataRecorrente(t);
    t.checklist = (t.checklist || []).map(c => ({ ...c, feito: false }));
    t.feitoEm = new Date().toISOString();
    t.lembreteDisparado = "";
    salvarTarefas(lista);
    toast("Tarefa concluída.", "Próxima: " + fmtData(t.data) + (t.hora ? " · " + t.hora : ""));
  } else {
    t.feito = !t.feito;
    t.feitoEm = t.feito ? new Date().toISOString() : "";
    salvarTarefas(lista);
    if (t.feito) toast("Tarefa concluída.", t.titulo);
  }
  if (aoMudar) aoMudar();
}

function telaTarefas() {
  app.className = "";
  const todas = tarefas();
  const visiveis = ordenarTarefas(todas.filter(tarefaCombinaVista));
  const hoje = diaChave();
  const atrasadas = todas.filter(t => !t.feito && t.data && t.data < hoje).length;
  const vistas = [["hoje", "Hoje"], ["amanha", "Amanhã"], ["atrasadas", "Atrasadas" + (atrasadas ? ` (${atrasadas})` : "")],
    ["todas", "Todas"], ["sem-data", "Sem data"], ["concluidas", "Concluídas"]];
  const pendentesHoje = todas.filter(t => !t.feito && t.data === hoje).length;
  const feitasHoje = todas.filter(t => t.feito && t.feitoEm && diaChave(new Date(t.feitoEm)) === hoje).length;
  const resumo = [
    pendentesHoje ? `${pendentesHoje} pendente${pendentesHoje > 1 ? "s" : ""} hoje` : "Nada pendente hoje",
    atrasadas ? `${atrasadas} atrasada${atrasadas > 1 ? "s" : ""}` : "",
    feitasHoje ? `${feitasHoje} concluída${feitasHoje > 1 ? "s" : ""} hoje` : ""
  ].filter(Boolean).join(" · ");
  app.innerHTML = `
    <div class="tela-topo">
      <div>
        <div class="kick">Rotina</div>
        <h1 class="big titulo">Tarefas.</h1>
        <p class="tela-resumo">${esc(resumo)}</p>
      </div>
      <div class="tela-contagem" aria-hidden="true"><strong>${pendentesHoje}</strong><span>hoje</span></div>
    </div>
    <div class="busca-caixa">
      <span class="busca-icone" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg></span>
      <input id="t-busca" class="busca" type="search" autocomplete="off" placeholder="Buscar" value="${esc(tarefaBusca)}" aria-label="Buscar tarefa, lista ou nota">
    </div>
    <div class="tabs vistas">${vistas.map(([id, r]) =>
      `<button data-vista="${id}" class="${tarefaVista === id ? "on" : ""}">${r}</button>`).join("")}</div>
    <div class="tabs listas-filtro">
      <button data-lista="todas" class="${tarefaListaFiltro === "todas" ? "on" : ""}">Todas as listas</button>
      ${listasTarefas().map(l => `<button data-lista="${l.id}" class="${tarefaListaFiltro === l.id ? "on" : ""}">${esc(l.nome)}</button>`).join("")}
      <button id="t-listas" class="lista-nova">+ Lista</button>
    </div>
    ${visiveis.length ? `<div class="lista tarefas-lista">${visiveis.map((t, i) => itemTarefaHTML(t, i, todas)).join("")}</div>`
      : `<div class="vazio tarefas-vazio">${tarefaBusca ? "Nenhum resultado." : "Nenhuma tarefa."}</div>`}
    <div class="tarefas-rodape">
      <button class="salvar salvar-compacto" id="t-nova">+&nbsp; Nova tarefa</button>
      <div class="acoes acoes-secundarias">
        <button id="voltar-home">‹&nbsp;&nbsp;Home</button>
        ${tarefaVista !== "concluidas" ? `<button id="t-concluidas">${mostrarConcluidas ? "Ocultar concluídas" : "Mostrar concluídas"}</button>` : ""}
        ${"Notification" in window && Notification.permission === "default" ? `<button id="t-avisos">Ativar lembretes</button>` : ""}
      </div>
    </div>`;
  const busca = $("#t-busca");
  busca.addEventListener("input", () => {
    tarefaBusca = busca.value;
    const pos = busca.selectionStart;
    telaTarefas();
    const nova = $("#t-busca"); nova.focus(); nova.setSelectionRange(pos, pos);
  });
  app.querySelectorAll("[data-vista]").forEach(b => b.addEventListener("click", () => { tarefaVista = b.dataset.vista; telaTarefas(); }));
  app.querySelectorAll("[data-lista]").forEach(b => b.addEventListener("click", () => { tarefaListaFiltro = b.dataset.lista; telaTarefas(); }));
  $("#t-listas").addEventListener("click", abrirListas);
  $("#t-nova").addEventListener("click", () => abrirTarefa("", {
    data: tarefaVista === "amanha" ? somarDias(diaChave(), 1) : tarefaVista === "sem-data" ? "" : diaChave(),
    lista: tarefaListaFiltro !== "todas" ? tarefaListaFiltro : "entrada"
  }, telaTarefas));
  const conc = $("#t-concluidas");
  if (conc) conc.addEventListener("click", () => { mostrarConcluidas = !mostrarConcluidas; telaTarefas(); });
  const avisos = $("#t-avisos");
  if (avisos) avisos.addEventListener("click", () => Notification.requestPermission().then(() => telaTarefas()));
  ligarItensTarefa(telaTarefas);
  $("#voltar-home").addEventListener("click", () => { location.hash = "#/home"; });
}

function abrirListas() {
  const listas = listasTarefas();
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Tarefas</div><div class="folha-titulo">Listas.</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <div class="lista">${listas.map(l => `
      <div class="item"><span class="nome">${esc(l.nome)}</span>
      ${l.id !== "entrada" ? `<button class="mini-apagar" data-apagar-lista="${l.id}" aria-label="Apagar lista ${esc(l.nome)}">✕</button>` : `<span class="quando">padrão</span>`}
      </div>`).join("")}</div>
    <div class="form"><div><label for="l-nome">Nova lista</label>
    <input id="l-nome" autocomplete="off" placeholder="Nome da lista"></div></div>
    <button class="salvar" id="l-criar">Criar lista</button>`, () => {
    $("#l-criar").addEventListener("click", () => {
      const nome = $("#l-nome").value.trim();
      if (!nome) { toast("Informe o nome."); return; }
      const l = listasTarefas(); l.push({ id: uid(), nome }); salvarListas(l);
      fecharFolha(); toast("Lista criada.", nome); setTimeout(telaTarefas, 200);
    });
    folhaConteudo.querySelectorAll("[data-apagar-lista]").forEach(b => b.addEventListener("click", () => {
      const id = b.dataset.apagarLista;
      salvarListas(listasTarefas().filter(l => l.id !== id));
      const ts = tarefas().map(t => t.lista === id ? { ...t, lista: "entrada" } : t);
      salvarTarefas(ts);
      if (tarefaListaFiltro === id) tarefaListaFiltro = "todas";
      fecharFolha(); toast("Lista apagada.", "Tarefas movidas para Entrada."); setTimeout(telaTarefas, 200);
    }));
  });
}

function abrirTarefa(id = "", preset = {}, aoMudar = telaTarefas) {
  const todas = tarefas();
  const existente = id ? todas.find(t => t.id === id) : null;
  const t = existente || novaTarefaBase(preset);
  const maes = todas.filter(x => !x.pai && x.id !== t.id);
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Tarefas</div><div class="folha-titulo">${existente ? "Editar tarefa." : "Nova tarefa."}</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <div class="form">
      <div><label for="tf-titulo">Tarefa</label><input id="tf-titulo" autocomplete="off" placeholder="Título da tarefa" value="${esc(t.titulo)}"></div>
      <div><label for="tf-notas">Notas</label><textarea id="tf-notas" class="mini" placeholder="Notas">${esc(t.notas)}</textarea></div>
      <div class="form-dupla">
        ${seletorHTML("tf-lista", "Lista", listasTarefas().map(l => [l.id, l.nome]), t.lista)}
        ${seletorHTML("tf-prioridade", "Prioridade", Object.entries(PRIORIDADES), t.prioridade)}
      </div>
      ${seletorHTML("tf-pai", "Subtarefa de", [["", "Nenhuma, tarefa principal"], ...maes.map(m => [m.id, m.titulo])], t.pai)}
      <div class="form-tripla">
        <div><label for="tf-data">Data</label><input id="tf-data" type="date" value="${esc(t.data)}"></div>
        <div><label for="tf-hora">Hora</label><input id="tf-hora" type="time" value="${esc(t.hora)}"></div>
        <div><label for="tf-fim">Fim</label><input id="tf-fim" type="time" value="${esc(t.fim)}"></div>
      </div>
      <div class="form-dupla">
        ${seletorHTML("tf-recorrencia", "Repete", Object.entries(RECORRENCIAS), t.recorrencia)}
        <div><label for="tf-intervalo">A cada</label><input id="tf-intervalo" type="number" min="1" max="99" value="${Number(t.intervalo) || 1}"></div>
      </div>
      ${seletorHTML("tf-lembrete", "Lembrete", [["", "Sem lembrete"], ["0", "Na hora"], ["5", "5 min antes"], ["15", "15 min antes"], ["30", "30 min antes"], ["60", "1 hora antes"], ["1440", "1 dia antes"]], String(t.lembrete ?? ""))}
      <div><label for="tf-checklist">Checklist, um item por linha</label>
      <textarea id="tf-checklist" class="mini" placeholder="Item 1&#10;Item 2">${esc((t.checklist || []).map(c => (c.feito ? "✓ " : "") + c.texto).join("\n"))}</textarea></div>
    </div>
    <button class="salvar" id="tf-salvar">Salvar</button>
    ${existente ? `<div class="acoes"><button id="tf-duplicar">Duplicar</button><button id="tf-apagar">Apagar</button></div>` : ""}`, () => {
    $("#tf-salvar").addEventListener("click", () => {
      const titulo = $("#tf-titulo").value.trim();
      if (!titulo) { toast("Informe o título da tarefa."); return; }
      const checklist = $("#tf-checklist").value.split("\n").map(s => s.trim()).filter(Boolean)
        .map(s => s.startsWith("✓ ") ? { texto: s.slice(2), feito: true } : { texto: s, feito: false });
      const dados = {
        titulo, notas: $("#tf-notas").value.trim(), lista: $("#tf-lista").value,
        prioridade: $("#tf-prioridade").value, pai: $("#tf-pai").value,
        data: $("#tf-data").value, hora: $("#tf-hora").value, fim: $("#tf-fim").value,
        recorrencia: $("#tf-recorrencia").value, intervalo: Math.max(1, Number($("#tf-intervalo").value) || 1),
        lembrete: $("#tf-lembrete").value, checklist, lembreteDisparado: ""
      };
      const lista = tarefas();
      if (existente) Object.assign(lista.find(x => x.id === id), dados);
      else lista.push(novaTarefaBase(dados));
      salvarTarefas(lista);
      fecharFolha(); toast("Tarefa salva.", titulo);
      setTimeout(aoMudar, 200);
    });
    if (existente) {
      $("#tf-duplicar").addEventListener("click", () => {
        const lista = tarefas();
        const original = lista.find(x => x.id === id);
        lista.push(novaTarefaBase({ ...original, id: uid(), titulo: original.titulo + " (cópia)", feito: false, feitoEm: "", ordem: Date.now() }));
        salvarTarefas(lista); fecharFolha(); toast("Tarefa duplicada."); setTimeout(aoMudar, 200);
      });
      $("#tf-apagar").addEventListener("click", () => {
        salvarTarefas(tarefas().filter(x => x.id !== id && x.pai !== id));
        fecharFolha(); toast("Tarefa apagada."); setTimeout(aoMudar, 200);
      });
    }
  });
}

/* calendário: agenda, semana e mês */
let calModo = "agenda", calSemanaOffset = 0, calMesOffset = 0, calDiaSelecionado = "", calMesRenderizado = null;
function inicioSemana(chave) {
  const d = dataDe(chave);
  const diff = (d.getDay() + 6) % 7;
  return somarDias(chave, -diff);
}
function telaCalendario() {
  app.className = "";
  const todas = tarefas();
  const hoje = diaChave();
  const hs = habitos().filter(h => !h.arquivado);
  const blocoDia = chave => {
    const doDia = ordenarTarefas(todas.filter(t => t.data === chave && !t.feito));
    const habitosDia = hs.filter(h => habitoAgendado(h, chave));
    return `
    <div class="cal-dia ${chave === hoje ? "hoje" : ""}">
      <div class="cal-dia-topo"><span>${esc(fmtData(chave))}</span>
      <button data-nova-dia="${chave}" aria-label="Nova tarefa em ${esc(fmtData(chave))}">+</button></div>
      ${doDia.length ? doDia.map((t, i) => itemTarefaHTML(t, i, todas)).join("") : `<div class="cal-vazio">—</div>`}
      ${habitosDia.length ? `<div class="cal-habitos">${habitosDia.map(h =>
        `<span class="${habitoFeitoNoDia(h, chave) ? "feito" : ""}">${habitoFeitoNoDia(h, chave) ? "✓ " : "○ "}${esc(h.nome)}</span>`).join("")}</div>` : ""}
    </div>`;
  };
  let corpo = "";
  if (calModo === "agenda") {
    corpo = Array.from({ length: 14 }, (_, i) => blocoDia(somarDias(hoje, i))).join("");
  } else if (calModo === "semana") {
    const inicio = somarDias(inicioSemana(hoje), calSemanaOffset * 7);
    corpo = `
      <div class="acoes cal-nav">
        <button id="cal-antes">‹ Semana</button>
        <button id="cal-hoje">${fmtData(inicio)} – ${fmtData(somarDias(inicio, 6))}</button>
        <button id="cal-depois">Semana ›</button>
      </div>` + Array.from({ length: 7 }, (_, i) => blocoDia(somarDias(inicio, i))).join("");
  } else {
    const agora = new Date();
    const primeiro = new Date(agora.getFullYear(), agora.getMonth() + calMesOffset, 1, 12);
    const ano = primeiro.getFullYear(), mes = primeiro.getMonth();
    const mesesLongos = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
      "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    if (calMesRenderizado !== calMesOffset) {
      calMesRenderizado = calMesOffset;
      calDiaSelecionado = calMesOffset === 0 ? hoje : diaChave(primeiro);
    }
    if (!calDiaSelecionado) calDiaSelecionado = hoje;
    const gradeInicio = inicioSemana(diaChave(primeiro));
    const celulas = Array.from({ length: 42 }, (_, i) => somarDias(gradeInicio, i));
    corpo = `
      <div class="acoes cal-nav">
        <button id="cal-mes-antes" aria-label="Mês anterior">‹ Mês</button>
        <button id="cal-mes-hoje" class="cal-mes-nome">${mesesLongos[mes][0].toUpperCase() + mesesLongos[mes].slice(1)} de ${ano}</button>
        <button id="cal-mes-depois" aria-label="Próximo mês">Mês ›</button>
      </div>
      <div class="cal-mes-semana" aria-hidden="true">
        ${["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map(d => `<span>${d}</span>`).join("")}
      </div>
      <div class="cal-mes-grade">
        ${celulas.map(chave => {
          const d = dataDe(chave);
          const pendentes = todas.filter(t => t.data === chave && !t.feito).length;
          const habito = hs.some(h => habitoFeitoNoDia(h, chave));
          const pontos = Math.min(pendentes, 3);
          return `<button class="cal-mes-dia ${d.getMonth() !== mes ? "fora" : ""} ${chave === hoje ? "hoje" : ""} ${chave === calDiaSelecionado ? "selecionado" : ""}"
            data-dia-mes="${chave}" aria-label="${esc(fmtData(chave))}${pendentes ? `, ${pendentes} tarefa${pendentes > 1 ? "s" : ""}` : ""}">
            <span class="cal-mes-numero">${d.getDate()}</span>
            <span class="cal-mes-pontos" aria-hidden="true">${"<i></i>".repeat(pontos)}${!pontos && habito ? '<i class="habito"></i>' : ""}</span>
          </button>`;
        }).join("")}
      </div>
      <div class="cal-mes-detalhe">${blocoDia(calDiaSelecionado)}</div>`;
  }
  app.innerHTML = `
    <div class="kick">Rotina</div>
    <h1 class="big titulo">Calendário.</h1>
    <div class="tabs vistas">
      <button data-cal="agenda" class="${calModo === "agenda" ? "on" : ""}">Agenda</button>
      <button data-cal="semana" class="${calModo === "semana" ? "on" : ""}">Semana</button>
      <button data-cal="mes" class="${calModo === "mes" ? "on" : ""}">Mês</button>
    </div>
    <div class="cal">${corpo}</div>
    <div class="acoes"><button id="voltar-home">‹&nbsp;&nbsp;Home</button></div>`;
  app.querySelectorAll("[data-cal]").forEach(b => b.addEventListener("click", () => { calModo = b.dataset.cal; telaCalendario(); }));
  app.querySelectorAll("[data-nova-dia]").forEach(b => b.addEventListener("click", () =>
    abrirTarefa("", { data: b.dataset.novaDia }, telaCalendario)));
  app.querySelectorAll("[data-dia-mes]").forEach(b => b.addEventListener("click", () => {
    calDiaSelecionado = b.dataset.diaMes; telaCalendario();
  }));
  const antes = $("#cal-antes"), depois = $("#cal-depois"), calHoje = $("#cal-hoje");
  if (antes) antes.addEventListener("click", () => { calSemanaOffset--; telaCalendario(); });
  if (depois) depois.addEventListener("click", () => { calSemanaOffset++; telaCalendario(); });
  if (calHoje) calHoje.addEventListener("click", () => { calSemanaOffset = 0; telaCalendario(); });
  const mesAntes = $("#cal-mes-antes"), mesDepois = $("#cal-mes-depois"), mesHoje = $("#cal-mes-hoje");
  if (mesAntes) mesAntes.addEventListener("click", () => { calMesOffset--; telaCalendario(); });
  if (mesDepois) mesDepois.addEventListener("click", () => { calMesOffset++; telaCalendario(); });
  if (mesHoje) mesHoje.addEventListener("click", () => { calMesOffset = 0; calDiaSelecionado = diaChave(); telaCalendario(); });
  ligarItensTarefa(telaCalendario);
  $("#voltar-home").addEventListener("click", () => { location.hash = "#/home"; });
}

/* hábitos completos: frequência, meta, sequência honesta, histórico */
function habitos() {
  const lista = store.get("habitos", []);
  return (Array.isArray(lista) ? lista : []).filter(h => h && typeof h === "object").map(h => {
    const registros = (h.registros && typeof h.registros === "object" && !Array.isArray(h.registros)) ? h.registros : {};
    (h.feitos || []).forEach(d => { if (!(d in registros)) registros[d] = 1; });
    return Object.assign({
      id: uid(), nome: "", freqTipo: "diaria", dias: [1, 2, 3, 4, 5, 6, 0],
      vezesSemana: 3, metaQtd: 1, unidade: "", lembrete: "", arquivado: false, criado: diaChave()
    }, h, { registros });
  });
}
function salvarHabitos(l) { store.set("habitos", l.map(({ feitos, ...resto }) => resto)); agendarAlarmesNativos(); }
function habitoAgendado(h, chave) {
  if (h.freqTipo === "diaria") return true;
  if (h.freqTipo === "dias") return (h.dias || []).includes(dataDe(chave).getDay());
  return true; /* vezes por semana: qualquer dia conta */
}
function habitoFeitoNoDia(h, chave) { return (h.registros[chave] || 0) >= Math.max(1, Number(h.metaQtd) || 1); }
function sequencia(h) {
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
  if (habitoAgendado(h, d) && !habitoFeitoNoDia(h, d)) d = somarDias(d, -1);
  for (let i = 0; i < 3650; i++) {
    if (habitoAgendado(h, d)) {
      if (!habitoFeitoNoDia(h, d)) break;
      n++;
    }
    d = somarDias(d, -1);
  }
  return n;
}
function melhorSequencia(h) {
  const dias = Object.keys(h.registros).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && habitoFeitoNoDia(h, d)).sort();
  if (!dias.length) return 0;
  let melhor = 0, atual = 0, d = dias[0];
  const hoje = diaChave();
  for (let i = 0; i < 3650 && d <= hoje; i++) {
    if (habitoAgendado(h, d)) {
      atual = habitoFeitoNoDia(h, d) ? atual + 1 : 0;
      melhor = Math.max(melhor, atual);
    }
    d = somarDias(d, 1);
  }
  return melhor;
}
function rotuloFrequencia(h) {
  if (h.freqTipo === "diaria") return "todo dia";
  if (h.freqTipo === "vezes") return `${h.vezesSemana}x por semana`;
  const nomes = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return (h.dias || []).slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => nomes[d]).join(" · ");
}
function telaHabitos() {
  app.className = "";
  const lista = habitos();
  const ativos = lista.filter(h => !h.arquivado);
  const hoje = diaChave();
  const inicio = inicioSemana(hoje);
  app.innerHTML = `
    <h1 class="big titulo">Hábitos.</h1>
    ${ativos.length ? `<div class="lista">${ativos.map((h, idx) => {
      const feito = habitoFeitoNoDia(h, hoje);
      const qtd = h.registros[hoje] || 0;
      const seq = sequencia(h);
      const naSemana = Array.from({ length: 7 }, (_, i) => somarDias(inicio, i)).filter(d => habitoFeitoNoDia(h, d)).length;
      const detalhe = [
        rotuloFrequencia(h),
        h.metaQtd > 1 || h.unidade ? `hoje ${qtd}/${h.metaQtd}${h.unidade ? " " + h.unidade : ""}` : (feito ? "feito hoje" : "pendente hoje"),
        h.freqTipo === "vezes" ? `semana ${naSemana}/${h.vezesSemana}` : "",
        seq > 1 ? (h.freqTipo === "vezes" ? `${seq} semanas seguidas` : `${seq} dias seguidos`) : "",
        h.lembrete ? "lembrete " + h.lembrete : ""
      ].filter(Boolean).join(" · ");
      return `
      <div class="item habito-item ${feito ? "feito-hoje" : ""}" style="--i:${idx}">
        <button class="marca" data-habito-marcar="${h.id}" aria-label="${feito ? "Desmarcar" : "Marcar"} ${esc(h.nome)} hoje">${feito ? "✓" : ""}</button>
        <button class="tarefa-abrir" data-habito-abrir="${h.id}">
          <span class="nome">${esc(h.nome)}</span>
          <span class="quando">${esc(detalhe)}</span>
        </button>
        ${h.metaQtd > 1 ? `<button class="habito-mais" data-habito-mais="${h.id}" aria-label="Somar um em ${esc(h.nome)}">+</button>` : ""}
      </div>`;
    }).join("")}</div>`
    : `<div class="vazio">Nenhum hábito cadastrado.</div>`}
    <button class="salvar" id="h-adicionar">+&nbsp; Novo hábito</button>
    <div class="acoes"><button id="voltar-home">‹&nbsp;&nbsp;Home</button></div>`;
  const mexer = (id, fn) => {
    const l = habitos(); const h = l.find(x => x.id === id); if (!h) return;
    fn(h); salvarHabitos(l); telaHabitos();
  };
  app.querySelectorAll("[data-habito-marcar]").forEach(b => b.addEventListener("click", () =>
    mexer(b.dataset.habitoMarcar, h => {
      h.registros[hoje] = habitoFeitoNoDia(h, hoje) ? 0 : Math.max(1, Number(h.metaQtd) || 1);
    })));
  app.querySelectorAll("[data-habito-mais]").forEach(b => b.addEventListener("click", () =>
    mexer(b.dataset.habitoMais, h => { h.registros[hoje] = (h.registros[hoje] || 0) + 1; })));
  app.querySelectorAll("[data-habito-abrir]").forEach(b => b.addEventListener("click", () => abrirHabito(b.dataset.habitoAbrir)));
  $("#h-adicionar").addEventListener("click", () => abrirHabito(""));
  $("#voltar-home").addEventListener("click", () => { location.hash = "#/home"; });
}
function abrirHabito(id = "") {
  const existente = id ? habitos().find(h => h.id === id) : null;
  const h = existente || { id: uid(), nome: "", freqTipo: "diaria", dias: [1, 2, 3, 4, 5], vezesSemana: 3, metaQtd: 1, unidade: "", lembrete: "", registros: {}, arquivado: false, criado: diaChave() };
  const nomesDias = [[1, "seg"], [2, "ter"], [3, "qua"], [4, "qui"], [5, "sex"], [6, "sáb"], [0, "dom"]];
  const ultimos28 = Array.from({ length: 28 }, (_, i) => somarDias(diaChave(), i - 27));
  const totalFeitos = Object.keys(h.registros).filter(d => habitoFeitoNoDia(h, d)).length;
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Hábitos</div><div class="folha-titulo">${existente ? esc(h.nome) + "." : "Novo hábito."}</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    ${existente ? `
    <p class="texto">${sequencia(h)} ${h.freqTipo === "vezes" ? "semanas" : "dias"} seguidos · melhor ${melhorSequencia(h)} · ${totalFeitos} dias feitos no total.</p>
    <div class="historico" aria-label="Últimos 28 dias, tocar pra corrigir">
      ${ultimos28.map(d => `<button data-dia="${d}" title="${esc(fmtData(d))}"
        class="${habitoFeitoNoDia(h, d) ? "feito" : ""} ${habitoAgendado(h, d) ? "" : "fora"} ${d === diaChave() ? "hoje" : ""}"
        aria-label="${esc(fmtData(d))}${habitoFeitoNoDia(h, d) ? ", feito" : ""}"></button>`).join("")}
    </div>
    <p class="quando historico-legenda">Últimos 28 dias. Tocar num dia corrige o registro.</p>` : ""}
    <div class="form">
      <div><label for="h-nome">Hábito</label><input id="h-nome" autocomplete="off" placeholder="Nome do hábito" value="${esc(h.nome)}"></div>
      ${seletorHTML("h-freq", "Frequência", [["diaria", "Todo dia"], ["dias", "Dias da semana"], ["vezes", "Vezes por semana"]], h.freqTipo)}
      <div id="h-dias-bloco" ${h.freqTipo === "dias" ? "" : "hidden"}><label>Dias</label>
        <div class="capsulas dias-semana">${nomesDias.map(([d, r]) =>
          `<button type="button" data-dia-semana="${d}" class="${(h.dias || []).includes(d) ? "on" : ""}">${r}</button>`).join("")}</div></div>
      <div class="form-tripla">
        <div id="h-vezes-bloco" ${h.freqTipo === "vezes" ? "" : "hidden"}><label for="h-vezes">Vezes/semana</label>
        <input id="h-vezes" type="number" min="1" max="7" value="${h.vezesSemana}"></div>
        <div><label for="h-meta">Meta por dia</label><input id="h-meta" type="number" min="1" max="999" value="${h.metaQtd}"></div>
        <div><label for="h-unidade">Unidade</label><input id="h-unidade" autocomplete="off" placeholder="Ex.: páginas" value="${esc(h.unidade)}"></div>
      </div>
      <div><label for="h-lembrete">Lembrete</label><input id="h-lembrete" type="time" value="${esc(h.lembrete)}"></div>
    </div>
    <button class="salvar" id="h-salvar">Salvar</button>
    ${existente ? `<div class="acoes"><button id="h-arquivar">${h.arquivado ? "Desarquivar" : "Arquivar"}</button><button id="h-apagar">Apagar</button></div>` : ""}`, () => {
    folhaConteudo.querySelectorAll("[data-dia-semana]").forEach(b => b.addEventListener("click", () => b.classList.toggle("on")));
    $("#h-freq").addEventListener("change", e => {
      $("#h-dias-bloco").hidden = e.target.value !== "dias";
      $("#h-vezes-bloco").hidden = e.target.value !== "vezes";
    });
    folhaConteudo.querySelectorAll("[data-dia]").forEach(b => b.addEventListener("click", () => {
      const l = habitos(); const atual = l.find(x => x.id === id); if (!atual) return;
      const d = b.dataset.dia;
      atual.registros[d] = habitoFeitoNoDia(atual, d) ? 0 : Math.max(1, Number(atual.metaQtd) || 1);
      salvarHabitos(l);
      b.classList.toggle("feito", habitoFeitoNoDia(atual, d));
      toast(habitoFeitoNoDia(atual, d) ? "Registro salvo." : "Registro removido.", fmtData(d));
    }));
    $("#h-salvar").addEventListener("click", () => {
      const nome = $("#h-nome").value.trim();
      if (!nome) { toast("Informe o nome do hábito."); return; }
      const dados = {
        nome, freqTipo: $("#h-freq").value,
        dias: [...folhaConteudo.querySelectorAll("[data-dia-semana].on")].map(b => Number(b.dataset.diaSemana)),
        vezesSemana: Math.min(7, Math.max(1, Number($("#h-vezes").value) || 3)),
        metaQtd: Math.max(1, Number($("#h-meta").value) || 1),
        unidade: $("#h-unidade").value.trim(), lembrete: $("#h-lembrete").value
      };
      if (dados.freqTipo === "dias" && !dados.dias.length) { toast("Selecione pelo menos um dia."); return; }
      const l = habitos();
      if (existente) Object.assign(l.find(x => x.id === id), dados);
      else l.push(Object.assign(h, dados));
      salvarHabitos(l);
      fecharFolha(); toast("Hábito salvo.", nome); setTimeout(telaHabitos, 200);
    });
    if (existente) {
      $("#h-arquivar").addEventListener("click", () => {
        const l = habitos(); const atual = l.find(x => x.id === id);
        atual.arquivado = !atual.arquivado; salvarHabitos(l);
        fecharFolha(); toast(atual.arquivado ? "Hábito arquivado." : "Hábito desarquivado."); setTimeout(telaHabitos, 200);
      });
      $("#h-apagar").addEventListener("click", () => {
        salvarHabitos(habitos().filter(x => x.id !== id));
        fecharFolha(); toast("Hábito apagado."); setTimeout(telaHabitos, 200);
      });
    }
  });
}

/* lembretes: no APK, alarme nativo do Android (toca com app fechado);
   no navegador, notificação do sistema se ele permitir */
function avisar(titulo, sub) {
  toast(titulo, sub);
  /* no APK quem toca é o alarme nativo agendado; notificar aqui duplicaria */
  if (window.SynapseAndroid) return;
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification("Synapse", { body: titulo + (sub ? " · " + sub : "") }); } catch {}
  }
}
function agendarAlarmesNativos() {
  if (!window.SynapseAndroid || !SynapseAndroid.agendar) return;
  const agora = Date.now(), limite = agora + 14 * 24 * 3600000, itens = [];
  tarefas().forEach(t => {
    if (t.feito || !t.data || !t.hora || t.lembrete === "" || t.lembrete === null || t.lembrete === undefined) return;
    const disparar = new Date(`${t.data}T${t.hora}:00`).getTime() - Number(t.lembrete) * 60000;
    if (disparar > agora && disparar < limite)
      itens.push({ quando: disparar, titulo: t.titulo, sub: fmtData(t.data) + " · " + t.hora });
  });
  for (let d = 0; d < 14; d++) {
    const dia = somarDias(diaChave(), d);
    habitos().forEach(h => {
      if (h.arquivado || !h.lembrete || !habitoAgendado(h, dia)) return;
      if (d === 0 && habitoFeitoNoDia(h, dia)) return;
      const disparar = new Date(`${dia}T${h.lembrete}:00`).getTime();
      if (disparar > agora && disparar < limite)
        itens.push({ quando: disparar, titulo: h.nome, sub: "hábito de hoje" });
    });
  }
  try { SynapseAndroid.agendar(JSON.stringify(itens)); } catch {}
}
function conferirLembretes() {
  const agora = new Date();
  const lista = tarefas();
  let mudou = false;
  lista.forEach(t => {
    if (t.feito || !t.data || !t.hora || t.lembrete === "" || t.lembrete === null || t.lembrete === undefined) return;
    const quando = new Date(`${t.data}T${t.hora}:00`);
    const disparar = new Date(quando.getTime() - Number(t.lembrete) * 60000);
    const chave = disparar.toISOString();
    if (agora >= disparar && agora - disparar < 12 * 3600000 && t.lembreteDisparado !== chave) {
      t.lembreteDisparado = chave; mudou = true;
      avisar(t.titulo, fmtData(t.data) + " · " + t.hora);
    }
  });
  if (mudou) salvarTarefas(lista);
  const hoje = diaChave();
  const hs = habitos(); let mudouH = false;
  hs.forEach(h => {
    if (h.arquivado || !h.lembrete || !habitoAgendado(h, hoje) || habitoFeitoNoDia(h, hoje)) return;
    const disparar = new Date(`${hoje}T${h.lembrete}:00`);
    if (agora >= disparar && agora - disparar < 12 * 3600000 && h.lembreteDisparado !== hoje) {
      h.lembreteDisparado = hoje; mudouH = true;
      avisar(h.nome, "hábito de hoje");
    }
  });
  if (mudouH) salvarHabitos(hs);
  agendarAlarmesNativos();
}
setInterval(conferirLembretes, 30000);
setTimeout(conferirLembretes, 2500);

/* journal: escrever o dia, dados locais */
function journal() { const l = store.get("journal", []); return Array.isArray(l) ? l.filter(e => e && typeof e === "object") : []; }
function telaJournal() {
  app.className = "";
  const entradas = journal();
  app.innerHTML = `
    <h1 class="big titulo">Journal.</h1>
    ${entradas.length ? `<div class="lista">${entradas.map((e, idx) => `
      <div class="item journal-item" style="--i:${idx}">
        <div>
          <div class="texto-entrada">${esc(e.texto)}</div>
          <div class="quando">${esc(e.quando)}</div>
        </div>
        <button class="journal-apagar" data-idx="${idx}" aria-label="Apagar entrada">✕</button>
      </div>`).join("")}</div>`
    : `<div class="vazio">Nenhuma entrada.</div>`}
    <button class="salvar" id="j-escrever">Nova entrada</button>
    <div class="acoes"><button id="voltar-home">‹&nbsp;&nbsp;Home</button></div>`;
  app.querySelectorAll(".journal-apagar").forEach(el =>
    el.addEventListener("click", () => {
      const lista = journal();
      lista.splice(Number(el.dataset.idx), 1);
      store.set("journal", lista);
      telaJournal();
    }));
  $("#j-escrever").addEventListener("click", abrirEscreverJournal);
  $("#voltar-home").addEventListener("click", () => { location.hash = "#/home"; });
}
function abrirEscreverJournal() {
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Journal</div><div class="folha-titulo">Nova entrada.</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <textarea id="j-texto" placeholder="Escreva aqui"></textarea>
    <button class="salvar" id="j-salvar">Salvar</button>`, () => {
    $("#j-salvar").addEventListener("click", () => {
      const texto = $("#j-texto").value.trim();
      if (!texto) { toast("Escreva o texto."); return; }
      const agora = new Date();
      const dias = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
      const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
      const quando = `${dias[agora.getDay()]} · ${agora.getDate()} ${meses[agora.getMonth()]} · ` +
        String(agora.getHours()).padStart(2, "0") + ":" + String(agora.getMinutes()).padStart(2, "0");
      const lista = journal();
      lista.unshift({ texto, quando });
      store.set("journal", lista);
      fecharFolha();
      toast("Entrada salva.");
      setTimeout(telaJournal, 200);
    });
  });
}

/* finanças zerada por enquanto: única subárea, Objetivos. Sem saldo, sem transações. */
const brl = v => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parseValor = txt => { const t = String(txt).trim(); return parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); };
function objetivos() {
  const l = store.get("objetivos", []);
  return (Array.isArray(l) ? l : []).filter(o => o && typeof o === "object")
    .map(o => ({ id: o.id || uid(), nome: String(o.nome ?? ""), meta: Number(o.meta) || 0, guardado: Number(o.guardado) || 0 }));
}
function salvarObjetivos(lista) { store.set("objetivos", lista); }

function telaObjetivos() {
  app.className = "";
  const lista = objetivos();
  app.innerHTML = `
    <h1 class="big titulo">Objetivos.</h1>
    ${lista.length ? `<div class="lista">${lista.map((o, idx) => {
      const pct = o.meta > 0 ? Math.min(100, Math.round(o.guardado / o.meta * 100)) : 0;
      const falta = Math.max(0, o.meta - o.guardado);
      return `
      <div class="item objetivo-item" style="--i:${idx}">
        <div class="objetivo-topo">
          <div>
            <div class="nome">${esc(o.nome)}</div>
            <div class="quando">R$ ${brl(o.guardado)} de R$ ${brl(o.meta)}${falta > 0 ? ` · faltam R$ ${brl(falta)}` : " · meta atingida"}</div>
          </div>
          <div class="objetivo-pct">${pct}%</div>
        </div>
        <div class="objetivo-trilho" aria-hidden="true"><div class="objetivo-barra" style="transform:scaleX(${pct / 100})"></div></div>
        <div class="objetivo-acoes">
          <button class="objetivo-adicionar" data-id="${o.id}">+/−&nbsp; Valor</button>
          <button class="objetivo-apagar" data-id="${o.id}" aria-label="Apagar objetivo ${esc(o.nome)}">✕</button>
        </div>
      </div>`;
    }).join("")}</div>`
    : `<div class="vazio">Nenhum objetivo cadastrado.</div>`}
    <button class="salvar" id="o-criar">+&nbsp; Criar objetivo</button>
    <div class="acoes"><button id="voltar-home">‹&nbsp;&nbsp;Home</button></div>`;
  app.querySelectorAll(".objetivo-adicionar").forEach(el =>
    el.addEventListener("click", () => abrirAdicionarValor(el.dataset.id)));
  app.querySelectorAll(".objetivo-apagar").forEach(el =>
    el.addEventListener("click", () => abrirApagarObjetivo(el.dataset.id)));
  $("#o-criar").addEventListener("click", abrirCriarObjetivo);
  $("#voltar-home").addEventListener("click", () => { location.hash = "#/home"; });
}

function abrirCriarObjetivo() {
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Objetivos</div><div class="folha-titulo">Criar objetivo.</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <div class="form">
      <div><label for="o-nome">Nome</label><input id="o-nome" autocomplete="off"></div>
      <div><label for="o-meta">Meta</label><input id="o-meta" inputmode="decimal" autocomplete="off" placeholder="0,00"></div>
      <div><label for="o-guardado">Valor guardado</label><input id="o-guardado" inputmode="decimal" autocomplete="off" placeholder="0,00"></div>
    </div>
    <button class="salvar" id="o-salvar">Salvar</button>`, () => {
    $("#o-salvar").addEventListener("click", () => {
      const nome = $("#o-nome").value.trim();
      const meta = parseValor($("#o-meta").value);
      const guardadoTxt = $("#o-guardado").value.trim();
      const guardado = guardadoTxt ? parseValor(guardadoTxt) : 0;
      if (!nome) { toast("Informe o nome."); return; }
      if (!isFinite(meta) || meta <= 0) { toast("Informe a meta."); return; }
      if (!isFinite(guardado) || guardado < 0) { toast("Valor guardado inválido."); return; }
      const lista = objetivos();
      lista.push({ id: uid(), nome, meta, guardado });
      salvarObjetivos(lista);
      fecharFolha();
      toast("Objetivo criado.", nome + " · R$ " + brl(guardado) + " de R$ " + brl(meta));
      setTimeout(telaObjetivos, 200);
    });
  });
}

function abrirAdicionarValor(id) {
  const o = objetivos().find(x => x.id === id);
  if (!o) return;
  let tipo = "adicionar";
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Objetivos</div><div class="folha-titulo">${esc(o.nome)}.</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <p class="texto">R$ ${brl(o.guardado)} de R$ ${brl(o.meta)}.</p>
    <div class="capsulas" id="o-tipo">
      <button data-tipo-valor="adicionar" class="on">Adicionar</button>
      <button data-tipo-valor="remover">Remover</button>
    </div>
    <div class="form">
      <div><label for="o-valor">Valor</label><input id="o-valor" inputmode="decimal" autocomplete="off" placeholder="0,00"></div>
    </div>
    <button class="salvar" id="o-adicionar-salvar">Salvar</button>`, () => {
    folhaConteudo.querySelectorAll("[data-tipo-valor]").forEach(b =>
      b.addEventListener("click", () => {
        tipo = b.dataset.tipoValor;
        folhaConteudo.querySelectorAll("[data-tipo-valor]").forEach(x =>
          x.classList.toggle("on", x.dataset.tipoValor === tipo));
      }));
    $("#o-adicionar-salvar").addEventListener("click", () => {
      const valor = parseValor($("#o-valor").value);
      if (!isFinite(valor) || valor <= 0) { toast("Informe o valor."); return; }
      const lista = objetivos();
      const atual = lista.find(x => x.id === id);
      if (!atual) return;
      if (tipo === "remover" && valor > atual.guardado) {
        toast("Valor maior que o guardado.", "Guardado: R$ " + brl(atual.guardado));
        return;
      }
      atual.guardado = tipo === "remover"
        ? Math.max(0, atual.guardado - valor)
        : atual.guardado + valor;
      salvarObjetivos(lista);
      fecharFolha();
      toast((tipo === "remover" ? "Valor removido: R$ " : "Valor adicionado: R$ ") + brl(valor),
        atual.nome + " · R$ " + brl(atual.guardado) + " de R$ " + brl(atual.meta));
      setTimeout(telaObjetivos, 200);
    });
  });
}

function abrirApagarObjetivo(id) {
  const o = objetivos().find(x => x.id === id);
  if (!o) return;
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Objetivos</div><div class="folha-titulo">Apagar objetivo.</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <p class="texto">${esc(o.nome)} · R$ ${brl(o.guardado)} de R$ ${brl(o.meta)}. Esta ação não pode ser desfeita.</p>
    <button class="salvar" id="o-apagar-confirmar">Apagar</button>`, () => {
    $("#o-apagar-confirmar").addEventListener("click", () => {
      salvarObjetivos(objetivos().filter(x => x.id !== id));
      fecharFolha();
      toast("Objetivo apagado.");
      setTimeout(telaObjetivos, 200);
    });
  });
}

function abrirCaptura(tipoInicial = "pensamento") {
  let tipo = tipoInicial;
  const rotulos = { pensamento: "Pensamento", tarefa: "Nova tarefa" };
  const placeholders = {
    pensamento: "Escreva o pensamento",
    tarefa: "Título da tarefa"
  };
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Capturar</div><div class="folha-titulo">Capturar.</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <div class="capsulas" id="c-tipos">
      ${Object.entries(rotulos).map(([id, rotulo]) =>
        `<button data-tipo="${id}" class="${id === tipo ? "on" : ""}">${rotulo}</button>`).join("")}
    </div>
    <textarea id="c-texto" placeholder="${placeholders[tipo]}"></textarea>
    <button class="salvar" id="c-salvar">Salvar</button>`, () => {
    const texto = $("#c-texto");
    folhaConteudo.querySelectorAll("#c-tipos button").forEach(b =>
      b.addEventListener("click", () => {
        tipo = b.dataset.tipo;
        folhaConteudo.querySelectorAll("#c-tipos button").forEach(x =>
          x.classList.toggle("on", x.dataset.tipo === tipo));
        texto.placeholder = placeholders[tipo];
      }));
    $("#c-salvar").addEventListener("click", () => {
      const v = texto.value.trim();
      if (!v) { toast("Escreva o texto."); return; }
      if (tipo === "tarefa") {
        const lista = tarefas();
        lista.push(novaTarefaBase({ titulo: v, data: diaChave() }));
        salvarTarefas(lista);
        fecharFolha();
        toast("Tarefa salva.", "Hoje · Entrada");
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
    });
  });
}

/* vibração leve ao trocar vista/aba/dia; concluir e salvar vibram pelo toast */
document.addEventListener("click", e => {
  if (e.target.closest(".tabs button,.cal-mes-dia,.capsulas button,.historico button")) vibrar("leve");
}, { passive: true });

function rotaAtual() {
  const rota = (location.hash.replace("#/", "") || "home").split("?")[0];
  if (rota === "rotina") return "rotina/tarefas";
  if (rota === "financas" || rota.startsWith("financas/")) return "financas/objetivos";
  return rota;
}
let primeiraRender = true, renderToken = 0;
function render() {
  fecharMenu(); fecharFolha();
  const rota = rotaAtual();
  const desenhar = () => {
    if (rota === "captura") { telaHome(); setTimeout(() => abrirCaptura("pensamento"), 60); }
    else ({
      home: telaHome,
      "rotina/tarefas": telaTarefas,
      "rotina/calendario": telaCalendario,
      "rotina/habitos": telaHabitos,
      "rotina/journal": telaJournal,
      "financas/objetivos": telaObjetivos
    }[rota] || telaHome)();
    app.scrollTop = 0;
    app.classList.remove("saindo");
  };
  if (primeiraRender) { primeiraRender = false; desenhar(); return; }
  const token = ++renderToken;
  app.classList.add("saindo");
  setTimeout(() => { if (token === renderToken) desenhar(); }, 150);
}
addEventListener("hashchange", render);
render();


/* ===== sincronização Supabase silenciosa =====
   Sem botão, sem tela de acesso. Pela chave pessoal:
   ela chega uma única vez pelo fragmento do link privado (#chave=...),
   fica guardada só neste aparelho e sai da URL na hora. Fragmento não
   é enviado ao servidor. Depois disso nunca pede nada.
   No banco só existe o HASH da chave (tabela synapse_colecoes, sem
   leitura direta pela chave pública): quem abre o link público sem a
   chave pessoal não lê nem escreve nada de ninguém. A Suky usa a mesma
   chave pessoal, guardada fora do repo, pra ler/alterar as coleções. */
(function(){
  const CFG = window.SYNAPSE_CONFIG || {};
  const URLB = (CFG.supabaseUrl||"").replace(/\/$/,""), ANON = CFG.supabaseAnonKey||"";
  const CHAVES = ["tarefas","listas-tarefas","habitos","journal","objetivos","capturas"];
  let empurrando=false, timer=null, ultimoOk=false;

  /* captura da chave pessoal do link privado, uma vez só */
  (function capturarChave(){
    const m = /[#&]chave=([A-Za-z0-9_-]{32,})/.exec(location.hash||"");
    if(!m) return;
    try{ localStorage.setItem("synapse:chave-pessoal", JSON.stringify(m[1])); }catch{}
    try{ history.replaceState(null,"",location.pathname+location.search+"#/home"); }catch{}
  })();
  const chavePessoal=()=>store.get("chave-pessoal",null);
  const meta=()=>store.get("sync-meta",{});
  function salvarMeta(m){ try{localStorage.setItem("synapse:sync-meta",JSON.stringify(m));}catch{} }
  function cabecalhos(){ return {"apikey":ANON,"Authorization":"Bearer "+ANON,"Content-Type":"application/json"}; }
  async function rpc(nome,corpo){
    const r=await fetch(URLB+"/rest/v1/rpc/"+nome,{method:"POST",headers:cabecalhos(),body:JSON.stringify(corpo)});
    if(!r.ok) throw new Error(nome+" "+r.status);
    const t=await r.text(); return t?JSON.parse(t):null;
  }
  async function puxar(){
    const chave=chavePessoal(); if(!ANON||!chave) return;
    try{
      const linhas=await rpc("synapse_puxar",{p_chave:chave})||[];
      const m=meta(); let mudou=false;
      for(const l of linhas){
        if(!CHAVES.includes(l.colecao)) continue;
        if((l.ts||0)>(m[l.colecao]||0)){
          try{localStorage.setItem("synapse:"+l.colecao,JSON.stringify(l.dados));}catch{}
          m[l.colecao]=l.ts; mudou=true;
        }
      }
      salvarMeta(m); ultimoOk=true;
      /* Home não mostra coleção nenhuma: sync não re-renderiza (sem replay) */
      if(mudou && !folhaAberta && rotaAtual() !== "home") render();
    }catch{ ultimoOk=false; }
  }
  async function empurrar(){
    const chave=chavePessoal();
    if(empurrando||!ANON||!chave) return;
    empurrando=true;
    try{
      const m=meta();
      for(const colecao of CHAVES){
        const valor=store.get(colecao,null); if(valor===null) continue;
        const ts=m[colecao]||Date.now(); m[colecao]=ts;
        await rpc("synapse_empurrar",{p_chave:chave,p_colecao:colecao,p_dados:valor,p_ts:ts});
      }
      salvarMeta(m); ultimoOk=true;
    }catch{ ultimoOk=false; clearTimeout(timer); timer=setTimeout(empurrar,15000); }
    finally{ empurrando=false; }
  }
  window.__synapseSync=function(k){
    if(!CHAVES.includes(k)) return;
    const m=meta(); m[k]=Date.now(); salvarMeta(m);
    clearTimeout(timer); timer=setTimeout(empurrar,800);
  };
  puxar().then(empurrar);
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden) puxar().then(empurrar); });
  addEventListener("online",()=>{ puxar().then(empurrar); });
  setInterval(puxar,60000);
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
  fecharFolha = function () {
    fecharFolhaOriginal();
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
