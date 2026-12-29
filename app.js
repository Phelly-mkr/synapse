"use strict";
/* SYNAPSE_VERSAO:62 */

/* Synapse — segundo cérebro. Por enquanto: Home e Rotina. Dados locais. */

const $ = (s, el = document) => el.querySelector(s);
const app = $("#app");

/* entrada da Home só na primeira abertura desta carga:
   re-render (sync) e reload (atualização de conteúdo baixada pelo app)
   não repetem a animação — era o glitch de apagar e entrar de novo */
let entradaHomeFeita = document.documentElement.classList.contains("sem-entrada");
let entradaHomeJaTocou = false;

const _storeCache = new Map();
const store = {
  get(k, padrao) {
    try {
      const v = localStorage.getItem("synapse:" + k);
      if (!v) return padrao;
      const c = _storeCache.get(k);
      if (c && c.raw === v) return c.valor;
      const valor = JSON.parse(v);
      _storeCache.set(k, { raw: v, valor });
      return valor;
    } catch { return padrao; }
  },
  set(k, v) { try { localStorage.setItem("synapse:" + k, JSON.stringify(v)); } catch {} if (window.__synapseSync) window.__synapseSync(k); }
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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
let folhaAberta = false, folhaAoFechar = null, folhaGeracao = 0, syncRenderPendente = false;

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
  const cursorX = [4, 48, 108, 152]; /* centro de cada dígito, px */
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
      if (animar.includes(i)) {
        spans[i].classList.remove("troca");
        void spans[i].offsetWidth;
        spans[i].classList.add("troca");
      }
    });
    el.dataset.pos = String(pos);
    el.style.setProperty("--cursor-x", cursorX[Math.min(pos, 3)] + "px");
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
    desenhar();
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
      el.classList.remove("confirmado");
      void el.offsetWidth;
      el.classList.add("confirmado");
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

function abrirFolha(html, aoMontar, aoFechar = null) {
  folhaGeracao++; /* invalida o fechamento anterior ainda em animação */
  folhaAoFechar = aoFechar;
  vibrar("leve");
  folhaConteudo.innerHTML = html;
  folha.scrollTop = 0;
  folha.hidden = false; folhaScrim.hidden = false;
  /* conteúdo novo entra deslizando de baixo, sem apagar a folha */
  folhaConteudo.classList.remove("conteudo-entra");
  void folhaConteudo.offsetWidth;
  folhaConteudo.classList.add("conteudo-entra");
  folha.setAttribute("aria-hidden", "false");
  requestAnimationFrame(() => requestAnimationFrame(() => {
    folha.classList.add("on"); folhaScrim.classList.add("on");
  }));
  folhaAberta = true;
  const fechar = folhaConteudo.querySelector("[data-fechar-folha]");
  if (fechar) fechar.addEventListener("click", fecharFolha);
  if (aoMontar) aoMontar();
  /* sem foco automático: teclado só quando ele tocar num campo */
}
function fecharFolha() {
  if (!folhaAberta) return;
  folhaAberta = false;
  const geracao = folhaGeracao;
  const aoFechar = folhaAoFechar; folhaAoFechar = null;
  /* teclado fecha suave junto com a folha, sem corte */
  const ativo = document.activeElement;
  if (ativo && folha.contains(ativo) && ativo.blur) ativo.blur();
  folha.classList.remove("on"); folhaScrim.classList.remove("on");
  folha.setAttribute("aria-hidden", "true");
  setTimeout(() => {
    /* se outra folha abriu nesse meio-tempo (ex.: detalhe ao salvar),
       este fechamento velho não pode apagar o conteúdo novo */
    if (geracao !== folhaGeracao || folhaAberta) return;
    folha.hidden = true; folhaScrim.hidden = true; folhaConteudo.innerHTML = "";
    if (aoFechar) aoFechar();
    if (syncRenderPendente && !folhaAberta) { syncRenderPendente = false; redesenharRota(); }
  }, 400);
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
    folhaScrim.style.opacity = String(Math.max(0, 1 - folhaDy / 320));
  });
}, { passive: true });
folha.addEventListener("touchend", () => {
  cancelAnimationFrame(folhaRaf); folhaRaf = 0;
  folha.classList.remove("arrastando");
  folha.style.transform = "";
  folhaScrim.style.opacity = "";
  /* fecha por distância ou por impulso rápido pra baixo */
  if (folhaDy > 90 || (folhaDy > 36 && folhaVel > 0.55)) fecharFolha();
  folhaY = null; folhaDy = 0; folhaVel = 0;
}, { passive: true });


/* teclado: nenhuma tela abre focando campo — foco só tocando no campo.
   A interface sobe com o teclado (visualViewport) sem cobrir campo nem botão. */
(function adaptarTeclado() {
  const vv = window.visualViewport;
  function ajustar() {
    const kb = vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    document.documentElement.style.setProperty("--kb", kb + "px");
    document.body.classList.toggle("teclado-aberto", kb > 80);
  }
  if (vv) { vv.addEventListener("resize", ajustar); vv.addEventListener("scroll", ajustar); }
  addEventListener("resize", ajustar);
  ajustar();
  document.addEventListener("focusin", e => {
    if (!e.target.matches("input,textarea")) return;
    setTimeout(() => e.target.scrollIntoView({ block: "center", behavior: "smooth" }), 320);
  });
})();

/* seletor próprio preto/branco: nada de lista nativa marrom do Android.
   O valor fica num input hidden com o mesmo id, então salvar continua igual. */
const seletores = new Map();
function seletorHTML(id, titulo, opcoes, valor) {
  const ops = opcoes.map(([v, r]) => [String(v), String(r)]);
  seletores.set(id, { titulo, opcoes: ops });
  const atual = ops.find(([v]) => v === String(valor ?? "")) || ops[0] || ["", ""];
  return `<div><label id="${id}-rotulo">${esc(titulo)}</label>` +
    `<button type="button" class="seletor" data-seletor="${id}" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="${id}-rotulo">` +
    `<span class="seletor-texto">${esc(atual[1])}</span><span class="seletor-seta" aria-hidden="true">${iconeSeta("baixo")}</span></button>` +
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
  setTimeout(() => { if (!seletorAbertoId) seletorOverlay.hidden = true; }, 400);
}
function abrirSeletor(id) {
  const def = seletores.get(id);
  const campo = document.getElementById(id);
  if (!def || !campo) return;
  vibrar("leve");
  seletorAbertoId = id;
  seletorOverlay.querySelector(".seletor-titulo").textContent = def.titulo;
  seletorOverlay.querySelector(".seletor-painel").setAttribute("aria-label", def.titulo);
  seletorOverlay.querySelector(".seletor-opcoes").innerHTML = def.opcoes.map(([v, r], i) => `
    <button type="button" class="seletor-opcao ${v === campo.value ? "on" : ""}" role="option"
      aria-selected="${v === campo.value}" data-seletor-valor="${esc(v)}" style="--i:${i}">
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
let seletorY = null, seletorDy = 0, seletorRaf = 0;
const seletorPainel = seletorOverlay.querySelector(".seletor-painel");
const seletorVeu = seletorOverlay.querySelector(".seletor-scrim");
seletorPainel.addEventListener("touchstart", e => {
  if (seletorOverlay.querySelector(".seletor-opcoes").scrollTop > 0) return;
  seletorY = e.touches[0].clientY; seletorDy = 0;
}, { passive: true });
seletorPainel.addEventListener("touchmove", e => {
  if (seletorY === null) return;
  seletorDy = Math.max(0, e.touches[0].clientY - seletorY);
  if (!seletorRaf) seletorRaf = requestAnimationFrame(() => {
    seletorRaf = 0;
    seletorPainel.classList.add("arrastando");
    seletorPainel.style.transform = `translate3d(0,${seletorDy}px,0)`;
    seletorVeu.style.opacity = String(Math.max(0, 1 - seletorDy / 320));
  });
}, { passive: true });
seletorPainel.addEventListener("touchend", () => {
  cancelAnimationFrame(seletorRaf); seletorRaf = 0;
  seletorPainel.classList.remove("arrastando");
  seletorPainel.style.transform = "";
  seletorVeu.style.opacity = "";
  if (seletorDy > 90) fecharSeletor();
  seletorY = null; seletorDy = 0;
}, { passive: true });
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
let menuAquecimento = 0; /* geração: abrir o menu cancela o aquecimento */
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
  menuAquecimento++;
  drawer.classList.remove("aquecendo", "aquecendo-fim");
  scrim.classList.remove("aquecendo", "aquecendo-fim");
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
  scrim.classList.remove("on"); setTimeout(() => { scrim.hidden = true; }, 340);
}
$("#handle").addEventListener("click", abrirMenu);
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
  expandirGrupo("rotina", true);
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
/* toque na alça também promove a camada antes do clique fechar */
$("#handle").addEventListener("pointerdown", () => {
  drawer.style.willChange = "transform";
}, { passive: true });

let toqueX = null;
addEventListener("touchstart", e => { toqueX = e.touches[0].clientX; }, { passive: true });
addEventListener("touchend", e => {
  if (toqueX === null) return;
  const dx = e.changedTouches[0].clientX - toqueX;
  if (toqueX < 28 && dx > 60) abrirMenu();
  if (drawer.classList.contains("on") && dx < -60) fecharMenu();
  toqueX = null;
}, { passive: true });

/* ===== Home personalizável — 29/12 =====
   Sem texto genérico: cada bloco agrega dados reais da área dele.
   Ele escolhe quais blocos aparecem e a ordem. Padrão: só Captura. */
const BLOCOS_HOME = {
  tarefa:   { nome: "Tarefa",   desc: "Próxima tarefa com horário" },
  objetivo: { nome: "Objetivo", desc: "Guardado, meta e porcentagem" },
  habito:   { nome: "Hábito",   desc: "Hábitos de hoje" },
  journal:  { nome: "Journal",  desc: "Última entrada" },
  captura:  { nome: "Captura",  desc: "Pensamento e nova tarefa" }
};
function blocosHome() {
  const salvo = store.get("home-blocos", null);
  if (!Array.isArray(salvo)) return ["captura"];
  return [...new Set(salvo.filter(b => BLOCOS_HOME[b]))];
}
function salvarBlocosHome(lista) {
  store.set("home-blocos", [...new Set(lista.filter(b => BLOCOS_HOME[b]))]);
}

/* próxima tarefa real com horário: pendente, data e hora válidas.
   Atrasada continua aparecendo até concluir; sem horário não entra. */
function instanteTarefa(data, hora) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data || "") || !/^\d{2}:\d{2}$/.test(hora || "")) return null;
  const [a, m, d] = data.split("-").map(Number);
  const [hh, mm] = hora.split(":").map(Number);
  if (hh > 23 || mm > 59) return null;
  const dt = new Date(a, m - 1, d, hh, mm);
  if (dt.getFullYear() !== a || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}
function proximaTarefaHome() {
  const agora = new Date();
  const candidatas = tarefas()
    .filter(t => !t.feito && String(t.titulo || "").trim())
    .map(t => ({ t, inicio: instanteTarefa(t.data, t.hora) }))
    .filter(x => x.inicio)
    .sort((a, b) => a.inicio - b.inicio || (a.t.ordem - b.t.ordem));
  if (!candidatas.length) return null;
  const { t, inicio } = candidatas[0];
  let fim = instanteTarefa(t.data, t.fim);
  if (fim && fim <= inicio) fim = new Date(fim.getTime() + 86400000);
  const estado = agora < inicio ? "Próxima tarefa"
    : (fim && agora < fim) || agora - inicio < 60000 ? "Agora" : "Atrasada";
  const quando = fmtData(t.data) + " · " + t.hora + (t.fim ? "–" + t.fim : "") +
    (t.recorrencia !== "nenhuma" ? " · ↻ " + RECORRENCIAS[t.recorrencia].toLowerCase() : "");
  return { t, inicio, estado, quando };
}
function cabecalhoBloco(tipo, resumo, rota) {
  return `<div class="bloco-topo">
    <span class="kick">${BLOCOS_HOME[tipo].nome}</span>
    <span class="bloco-resumo">${esc(resumo || "")}</span>
    ${rota ? `<button class="bloco-abrir" data-home-rota="${rota}" aria-label="Abrir ${BLOCOS_HOME[tipo].nome}">${iconeSeta("direita")}</button>` : ""}
  </div>`;
}
function blocoTarefaHTML() {
  const hoje = diaChave();
  const todas = tarefas().filter(t => !t.feito);
  const pendentesHoje = todas.filter(t => !t.feito && ocorreEm(t, hoje)).length;
  const atrasadas = todas.filter(t => t.data && t.data < hoje).length;
  const resumo = [
    pendentesHoje ? `${pendentesHoje} pendente${pendentesHoje > 1 ? "s" : ""} hoje` : "",
    atrasadas ? `${atrasadas} atrasada${atrasadas > 1 ? "s" : ""}` : ""
  ].filter(Boolean).join(" · ");
  const prox = proximaTarefaHome();
  if (!prox) return cabecalhoBloco("tarefa", resumo, "rotina/tarefas") + `
    <div class="bloco-vazio">Nenhuma tarefa com horário.</div>
    <button class="bloco-acao" data-home-nova-tarefa>Nova tarefa</button>`;
  const prio = ["alta", "media", "baixa"].includes(prox.t.prioridade)
    ? `<span class="home-prio pri-${prox.t.prioridade}" aria-hidden="true"></span>` : "";
  return cabecalhoBloco("tarefa", resumo, "rotina/tarefas") + `
    <button class="home-proxima" data-home-tarefa="${prox.t.id}">
      <span class="home-estado ${prox.estado === "Atrasada" ? "atrasada" : ""}">${prio}${prox.estado}</span>
      <span class="big home-tarefa-titulo">${esc(prox.t.titulo)}</span>
      <span class="home-quando">${esc(prox.quando)}</span>
    </button>`;
}
function blocoObjetivoHTML() {
  const lista = objetivos();
  if (!lista.length) return cabecalhoBloco("objetivo", "", "financas/objetivos") + `
    <div class="bloco-vazio">Nenhum objetivo cadastrado.</div>
    <button class="bloco-acao" data-home-criar-objetivo>Criar objetivo</button>`;
  const totalGuardado = lista.reduce((soma, o) => soma + o.guardado, 0);
  const totalMeta = lista.reduce((soma, o) => soma + o.meta, 0);
  const visiveis = lista.slice(0, 3);
  return cabecalhoBloco("objetivo", `R$ ${brl(totalGuardado)} de R$ ${brl(totalMeta)}`, "financas/objetivos") +
    visiveis.map(o => {
      const pct = o.meta > 0 ? Math.min(100, Math.round(o.guardado / o.meta * 100)) : 0;
      const falta = Math.max(0, o.meta - o.guardado);
      return `<div class="home-objetivo">
        <div class="objetivo-topo">
          <div><div class="nome">${esc(o.nome)}</div>
          <div class="quando">R$ ${brl(o.guardado)} de R$ ${brl(o.meta)}${falta > 0 ? ` · faltam R$ ${brl(falta)}` : " · meta atingida"}</div></div>
          <div class="objetivo-pct">${pct}%</div>
        </div>
        <div class="objetivo-trilho" aria-hidden="true"><div class="objetivo-barra" style="transform:scaleX(${pct / 100})"></div></div>
        <button class="objetivo-adicionar" data-home-objetivo-valor="${o.id}">+/−&nbsp; Valor</button>
      </div>`;
    }).join("") +
    (lista.length > visiveis.length ? `<div class="bloco-mais">+ ${lista.length - visiveis.length} objetivo${lista.length - visiveis.length > 1 ? "s" : ""}</div>` : "");
}
function blocoHabitoHTML() {
  const hoje = diaChave();
  const ativos = habitos().filter(h => !h.arquivado && String(h.nome || "").trim());
  if (!ativos.length) return cabecalhoBloco("habito", "", "rotina/habitos") + `
    <div class="bloco-vazio">Nenhum hábito cadastrado.</div>
    <button class="bloco-acao" data-home-novo-habito>Novo hábito</button>`;
  const deHoje = ativos.filter(h => habitoAgendado(h, hoje))
    .sort((a, b) => habitoFeitoNoDia(a, hoje) - habitoFeitoNoDia(b, hoje));
  if (!deHoje.length) return cabecalhoBloco("habito", "", "rotina/habitos") + `
    <div class="bloco-vazio">Nenhum hábito hoje.</div>`;
  const feitos = deHoje.filter(h => habitoFeitoNoDia(h, hoje)).length;
  return cabecalhoBloco("habito", `${feitos}/${deHoje.length} hoje`, "rotina/habitos") +
    deHoje.slice(0, 5).map(h => {
      const feito = habitoFeitoNoDia(h, hoje);
      const qtd = h.registros[hoje] || 0;
      const seq = sequencia(h);
      const detalhe = [
        h.metaQtd > 1 || h.unidade ? `hoje ${qtd}/${h.metaQtd}${h.unidade ? " " + h.unidade : ""}` : (feito ? "feito hoje" : "pendente hoje"),
        seq > 1 ? `${seq} ${h.freqTipo === "vezes" ? "semanas" : "dias"} seguidos` : ""
      ].filter(Boolean).join(" · ");
      return `<div class="item habito-item home-habito ${feito ? "feito-hoje" : ""}">
        <button class="marca" data-home-habito-marcar="${h.id}" aria-label="${feito ? "Desmarcar" : "Marcar"} ${esc(h.nome)} hoje">${feito ? "✓" : ""}</button>
        <button class="tarefa-abrir" data-home-habito-abrir="${h.id}">
          <span class="nome">${esc(h.nome)}</span><span class="quando">${esc(detalhe)}</span>
        </button>
      </div>`;
    }).join("") +
    (deHoje.length > 5 ? `<div class="bloco-mais">+ ${deHoje.length - 5} hábitos hoje</div>` : "");
}
function blocoJournalHTML() {
  const entradas = journal();
  const ultima = entradas[0];
  return cabecalhoBloco("journal", entradas.length ? `${entradas.length} entrada${entradas.length > 1 ? "s" : ""}` : "", "rotina/journal") +
    (ultima ? `<div class="home-journal-texto">${esc(ultima.texto)}</div>
      <div class="home-quando">${esc(ultima.quando || "")}</div>`
      : `<div class="bloco-vazio">Nenhuma entrada.</div>`) +
    `<button class="bloco-acao" data-home-nova-entrada>Nova entrada</button>`;
}
function blocoCapturaHTML() {
  const salvas = store.get("capturas", []);
  const lista = Array.isArray(salvas) ? salvas.filter(c => c && typeof c === "object") : [];
  const ultima = lista[0];
  return cabecalhoBloco("captura", lista.length ? `${lista.length} captura${lista.length > 1 ? "s" : ""}` : "", "") + `
    <div class="capsulas captura-tipos home-captura-tipos">
      <button data-tipo="pensamento">Pensamento</button>
      <button data-tipo="tarefa">Nova tarefa</button>
    </div>
    ${ultima ? `<div class="home-captura-ultima">
      <span>${esc(ultima.texto || "")}</span>
      <span class="home-quando">${esc(ultima.quando || "")}</span>
    </div>` : ""}`;
}
const BLOCO_HTML = {
  tarefa: blocoTarefaHTML, objetivo: blocoObjetivoHTML, habito: blocoHabitoHTML,
  journal: blocoJournalHTML, captura: blocoCapturaHTML
};
let assinaturaHomeAtual = "";
function assinaturaHome() {
  const prox = proximaTarefaHome();
  const cru = k => { try { return localStorage.getItem("synapse:" + k) || ""; } catch { return ""; } };
  return [blocosHome().join(","), prox ? prox.t.id + prox.estado + prox.quando : "",
    cru("tarefas"), cru("objetivos"), cru("habitos"), cru("journal"), cru("capturas")].join("|");
}
function telaHome() {
  const semEntrada = entradaHomeFeita || entradaHomeJaTocou;
  const blocos = blocosHome();
  app.className = "home" + (semEntrada ? " sem-entrada" : "") +
    (blocos.length <= 1 ? " home-centro" : "");
  if (!semEntrada) {
    entradaHomeJaTocou = true;
    setTimeout(() => {
      entradaHomeFeita = true;
      if (app.classList.contains("home")) app.classList.add("sem-entrada");
    }, 1750);
  }
  assinaturaHomeAtual = assinaturaHome();
  app.innerHTML = `
    <button class="home-personalizar" id="home-personalizar">Personalizar</button>
    <div class="home-blocos">
      ${blocos.map((tipo, i) => `<section class="home-bloco bloco-${tipo}" style="--i:${i}">${BLOCO_HTML[tipo]()}</section>`).join("")}
    </div>`;
  $("#home-personalizar").addEventListener("click", abrirPersonalizarHome);
  app.querySelectorAll("[data-home-rota]").forEach(b =>
    b.addEventListener("click", () => { location.hash = "#/" + b.dataset.homeRota; }));
  app.querySelectorAll("[data-tipo]").forEach(b =>
    b.addEventListener("click", () => abrirCaptura(b.dataset.tipo)));
  const proxEl = app.querySelector("[data-home-tarefa]");
  if (proxEl) proxEl.addEventListener("click", () => abrirDetalheTarefa(proxEl.dataset.homeTarefa, telaHome));
  const novaTarefa = app.querySelector("[data-home-nova-tarefa]");
  if (novaTarefa) novaTarefa.addEventListener("click", () => abrirTarefa("", { data: diaChave() }, telaHome));
  const criarObjetivo = app.querySelector("[data-home-criar-objetivo]");
  if (criarObjetivo) criarObjetivo.addEventListener("click", () => abrirCriarObjetivo(telaHome));
  app.querySelectorAll("[data-home-objetivo-valor]").forEach(b =>
    b.addEventListener("click", () => abrirAdicionarValor(b.dataset.homeObjetivoValor, telaHome)));
  const novoHabito = app.querySelector("[data-home-novo-habito]");
  if (novoHabito) novoHabito.addEventListener("click", () => abrirHabito("", telaHome));
  app.querySelectorAll("[data-home-habito-abrir]").forEach(b =>
    b.addEventListener("click", () => abrirHabito(b.dataset.homeHabitoAbrir, telaHome)));
  app.querySelectorAll("[data-home-habito-marcar]").forEach(b =>
    b.addEventListener("click", () => {
      const hoje = diaChave();
      const lista = habitos(); const h = lista.find(x => x.id === b.dataset.homeHabitoMarcar);
      if (!h) return;
      h.registros[hoje] = habitoFeitoNoDia(h, hoje) ? 0 : Math.max(1, Number(h.metaQtd) || 1);
      salvarHabitos(lista); vibrar("sucesso"); telaHome();
    }));
  const novaEntrada = app.querySelector("[data-home-nova-entrada]");
  if (novaEntrada) novaEntrada.addEventListener("click", () => abrirEscreverJournal(telaHome));
}
/* o relógio muda o estado da próxima tarefa; dado novo também.
   Redesenha direto, sem replay da animação de entrada. */
setInterval(() => {
  if (folhaAberta || drawer.classList.contains("on")) return;
  if (typeof rotaAtual !== "function" || rotaAtual() !== "home") return;
  if (assinaturaHome() !== assinaturaHomeAtual) telaHome();
}, 30000);
function abrirPersonalizarHome() {
  abrirFolha(`<div id="personalizar-home"></div>`, () => {
    const raiz = $("#personalizar-home");
    function desenhar() {
      const ativos = blocosHome();
      const inativos = Object.keys(BLOCOS_HOME).filter(b => !ativos.includes(b));
      const linha = (tipo, ativo, idx) => `
        <div class="personalizar-item ${ativo ? "on" : ""}">
          <div class="personalizar-texto">
            <span class="nome">${BLOCOS_HOME[tipo].nome}</span>
            <span class="quando">${BLOCOS_HOME[tipo].desc}</span>
          </div>
          ${ativo ? `
          <div class="personalizar-ordem">
            <button data-mover="${tipo}|-1" ${idx === 0 ? "disabled" : ""} aria-label="Subir ${BLOCOS_HOME[tipo].nome}">${iconeSeta("cima")}</button>
            <button data-mover="${tipo}|1" ${idx === ativos.length - 1 ? "disabled" : ""} aria-label="Descer ${BLOCOS_HOME[tipo].nome}">${iconeSeta("baixo")}</button>
          </div>
          <button class="personalizar-alternar remover" data-alternar="${tipo}">Remover</button>`
          : `<button class="personalizar-alternar" data-alternar="${tipo}">Adicionar</button>`}
        </div>`;
      raiz.innerHTML = `
        <div class="folha-topo">
          <div><div class="kick">Home</div><div class="folha-titulo">Personalizar.</div></div>
          <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
        </div>
        <div class="personalizar-lista">
          ${ativos.map((tipo, i) => linha(tipo, true, i)).join("")}
          ${inativos.map(tipo => linha(tipo, false, -1)).join("")}
        </div>
        <button class="salvar" data-fechar-folha>Pronto</button>`;
      raiz.querySelectorAll("[data-fechar-folha]").forEach(b => b.addEventListener("click", fecharFolha));
      raiz.querySelectorAll("[data-alternar]").forEach(b =>
        b.addEventListener("click", () => {
          const tipo = b.dataset.alternar;
          const atual = blocosHome();
          salvarBlocosHome(atual.includes(tipo) ? atual.filter(x => x !== tipo) : [...atual, tipo]);
          vibrar("leve"); desenhar(); telaHome();
        }));
      raiz.querySelectorAll("[data-mover]").forEach(b =>
        b.addEventListener("click", () => {
          const [tipo, passoTxt] = b.dataset.mover.split("|");
          const atual = blocosHome();
          const i = atual.indexOf(tipo), j = i + Number(passoTxt);
          if (i < 0 || j < 0 || j >= atual.length) return;
          [atual[i], atual[j]] = [atual[j], atual[i]];
          salvarBlocosHome(atual);
          vibrar("leve"); desenhar(); telaHome();
        }));
    }
    desenhar();
  });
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


function listasTarefas() {
  let listas = store.get("listas-tarefas", null);
  if (!Array.isArray(listas) || !listas.length) { listas = [{ id: "entrada", nome: "Entrada" }]; store.set("listas-tarefas", listas); }
  return listas;
}
function salvarListas(l) { store.set("listas-tarefas", l); }
function nomeLista(id) { const l = listasTarefas().find(x => x.id === id); return l ? l.nome : "Entrada"; }

function novaTarefaBase(p = {}) {
  const base = Object.assign({
    id: uid(), titulo: "", notas: "", lista: "entrada", pai: "",
    data: "", hora: "", fim: "", prioridade: "nenhuma",
    checklist: [], recorrencia: "nenhuma", intervalo: 1,
    lembrete: "", lembretes: [], persistente: false, feito: false, feitoEm: "", ordem: Date.now(), lembreteDisparado: "", lembretesDisparados: []
  }, p);
  base.persistente = !!base.persistente;
  base.lembretes = lembretesTarefa(base);
  base.lembrete = base.lembretes.length ? String(base.lembretes[0]) : "";
  if (!Array.isArray(base.lembretesDisparados)) base.lembretesDisparados = base.lembreteDisparado ? [base.lembreteDisparado] : [];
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
/* expandir/recolher subtarefa com altura suave: o ramo fica no DOM
   dentro de .sub-arvore e só a altura anima — o resto da tela não
   redesenha com animação, então não pisca */
let subAnimacao = null;
function animarSubArvore(container, id, abrindo) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const w = container.querySelector(`[data-sub-arvore="${String(id).replace(/"/g, "")}"]`);
    if (w) w.classList.toggle("fechada", !abrindo);
    setTimeout(() => { if (subAnimacao && subAnimacao.id === id) subAnimacao = null; }, 460);
  }));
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
  const incluidas = new Set();
  for (const t of combinam) {
    incluidas.add(t.id);
    ancestraisDe(todas, t).forEach(a => incluidas.add(a.id));
    if (!tarefaBusca) descendentesDe(todas, t.id).forEach(d => {
      if (tarefaVista !== "concluidas" || d.feito) incluidas.add(d.id);
    });
  }
  const recolhidas = tarefasRecolhidas();
  let idx = 0;
  function ramo(t, nivel) {
    const filhas = filhasDe(todas, t.id).filter(f => incluidas.has(f.id));
    let html = itemTarefaHTML(t, idx++, todas, nivel, { arvore: true, temFilhas: filhas.length > 0, recolhida: recolhidas.has(t.id) });
    const animando = subAnimacao && subAnimacao.id === t.id;
    if (filhas.length && (!recolhidas.has(t.id) || animando)) {
      const fechada = animando && subAnimacao.abrindo ? " fechada" : "";
      html += `<div class="sub-arvore${animando ? " animando" : ""}${fechada}" data-sub-arvore="${t.id}"><div class="sub-arvore-inner">` +
        filhas.map(f => ramo(f, nivel + 1)).join("") + `</div></div>`;
    }
    return html;
  }
  const raizes = ordenarTarefas(todas.filter(t => incluidas.has(t.id) && (!t.pai || !incluidas.has(t.pai) || !mapa.has(t.pai))));
  return { html: raizes.map(t => ramo(t, 0)).join(""), total: incluidas.size };
}

/* recorrente ocorre nos dias seguintes mesmo antes de concluir a de hoje:
   rotina diária de hoje também aparece amanhã (vista Amanhã e calendário) */
function ocorreEm(t, chave) {
  if (!t.data || !chave || chave < t.data) return t.data === chave;
  if (!t.recorrencia || t.recorrencia === "nenhuma") return t.data === chave;
  const n = Math.max(1, Number(t.intervalo) || 1);
  const diff = Math.round((dataDe(chave) - dataDe(t.data)) / 86400000);
  if (t.recorrencia === "diaria") return diff % n === 0;
  if (t.recorrencia === "dias-uteis") return ![0, 6].includes(dataDe(chave).getDay());
  if (t.recorrencia === "semanal") return diff % (7 * n) === 0;
  const a = dataDe(t.data), b = dataDe(chave);
  const ultimo = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  if (b.getDate() !== Math.min(a.getDate(), ultimo)) return false;
  if (t.recorrencia === "mensal") return ((b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth()) % n === 0;
  if (t.recorrencia === "anual") return b.getMonth() === a.getMonth() && (b.getFullYear() - a.getFullYear()) % n === 0;
  return t.data === chave;
}
let tarefaVista = "hoje", tarefaBusca = "", tarefaListaFiltro = "todas", mostrarConcluidas = false, animarListaTarefas = false;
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
  if (tarefaVista === "hoje") return ocorreEm(t, hoje);
  if (tarefaVista === "amanha") return ocorreEm(t, somarDias(hoje, 1));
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
/* meta do card: só o essencial — hora e ícones pequenos.
   Lista, "hoje", prioridade e recorrência por extenso poluem o
   card; no detalhe isso vai pros balõezinhos embaixo. */
const ICONES_META = {
  repete: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  sub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  checklist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  sino: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>'
};
function metaTarefaHTML(t, todas) {
  const partes = [];
  const hoje = diaChave();
  if (t.data && t.data !== hoje) partes.push(`<span class="meta-item${!t.feito && t.data < hoje ? " meta-atrasada" : ""}">${esc(fmtData(t.data))}</span>`);
  if (t.hora) partes.push(`<span class="meta-item meta-hora">${esc(t.hora + (t.fim ? "–" + t.fim : ""))}</span>`);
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
let ultimoConcluido = "";
function itemTarefaHTML(t, idx, todas, nivel = 0, opcoes = {}) {
  return `
  <div class="item tarefa-item pri-${t.prioridade} ${t.feito ? "feito" : ""} ${nivel ? "filha" : ""} ${t.prioridade === "alta" && !t.feito ? "prio-alta-item" : ""}" style="--i:${Math.min(idx, 8)};--nivel:${Math.min(nivel, 5)}">
    <button class="marca tarefa-marca ${t.id === ultimoConcluido ? "pop" : ""}" data-marcar="${t.id}" aria-label="${t.feito ? "Desmarcar" : "Concluir"} ${esc(t.titulo)}">${t.feito ? "✓" : ""}</button>
    <button class="tarefa-abrir" data-abrir="${t.id}">
      <span class="nome"><span class="nome-texto">${esc(t.titulo)}</span></span>
      ${metaTarefaHTML(t, todas)}
    </button>
    ${opcoes.arvore && opcoes.temFilhas ? `
    <span class="tarefa-acoes-arvore">
      <button class="tarefa-recolher ${opcoes.recolhida ? "recolhida" : ""}" data-recolher="${t.id}" aria-expanded="${!opcoes.recolhida}" aria-label="${opcoes.recolhida ? "Expandir" : "Recolher"} subtarefas de ${esc(t.titulo)}">${iconeSeta("baixo")}</button>
    </span>` : ""}
  </div>`;
}
let _aoMudarTarefas = null, _delegacaoTarefas = false;
function ligarItensTarefa(aoMudar) {
  _aoMudarTarefas = aoMudar;
  if (ultimoConcluido) setTimeout(() => { ultimoConcluido = ""; }, 600);
  if (_delegacaoTarefas) return;
  _delegacaoTarefas = true;
  app.addEventListener("click", e => {
    const marcar = e.target.closest("[data-marcar]");
    if (marcar) { concluirTarefa(marcar.dataset.marcar, _aoMudarTarefas, marcar); return; }
    const recolher = e.target.closest("[data-recolher]");
    if (recolher) {
      vibrar("leve");
      const id = recolher.dataset.recolher;
      const abrindo = tarefasRecolhidas().has(id);
      subAnimacao = { id, abrindo };
      alternarRecolhida(id);
      if (_aoMudarTarefas) _aoMudarTarefas();
      animarSubArvore(app, id, abrindo);
      return;
    }
    const abrir = e.target.closest("[data-abrir]");
    if (abrir) abrirDetalheTarefa(abrir.dataset.abrir, _aoMudarTarefas);
  });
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
const CHECK_SVG = '<svg class="marca-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.6 6.4 12 13 4.2"/></svg>';
function concluirTarefa(id, aoMudar, el = null, depois = null) {
  const atual = tarefas().find(x => x.id === id);
  if (!atual) return;
  const aplicar = () => {
    const lista = tarefas();
    const t = lista.find(x => x.id === id);
    if (!t) return;
    ultimoConcluido = !t.feito ? id : "";
    if (!t.feito && t.recorrencia !== "nenhuma") {
      t.data = proximaDataRecorrente(t);
      while (t.data <= diaChave()) t.data = proximaDataRecorrente(t);
      t.checklist = (t.checklist || []).map(c => ({ ...c, feito: false }));
      descendentesDe(lista, t.id).forEach(d => { d.feito = false; d.feitoEm = ""; d.data = t.data;
        d.checklist = (d.checklist || []).map(c => ({ ...c, feito: false })); });
      t.feitoEm = new Date().toISOString();
      t.lembreteDisparado = ""; t.lembretesDisparados = [];
      salvarTarefas(lista);
      toast("Tarefa concluída.", "Próxima: " + fmtData(t.data) + (t.hora ? " · " + t.hora : ""));
    } else {
      t.feito = !t.feito;
      t.feitoEm = t.feito ? new Date().toISOString() : "";
      salvarTarefas(lista);
      if (t.feito) toast("Tarefa concluída.", t.titulo);
    }
    if (aoMudar) aoMudar();
    if (depois) depois();
  };
  const semMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (atual.feito || semMotion || !el) { aplicar(); return; }
  const item = el.closest ? el.closest(".tarefa-item,.det-sub") : null;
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
    setTimeout(aplicar, 480);
    return;
  }
  if (marca.dataset.concluindo) return;
  marca.dataset.concluindo = "1";
  marca.innerHTML = CHECK_SVG;
  marca.classList.add("concluindo");
  if (item) item.classList.add("concluindo");
  const saiDaVista = item && !item.classList.contains("det-sub") && !item.classList.contains("filha") &&
    (!item.closest(".tk-lista") ||
      (!mostrarConcluidas && ["hoje", "amanha", "atrasadas", "sem-data"].includes(tarefaVista)));
  setTimeout(() => {
    if (!saiDaVista || !item.isConnected) { aplicar(); return; }
    const arvore = item.nextElementSibling && item.nextElementSibling.classList.contains("sub-arvore")
      ? item.nextElementSibling : null;
    const nos = [item, arvore].filter(Boolean);
    nos.forEach(n => { n.style.height = n.offsetHeight + "px"; n.classList.add("saindo"); });
    requestAnimationFrame(() => requestAnimationFrame(() =>
      nos.forEach(n => n.classList.add("saiu"))));
    setTimeout(aplicar, 420);
  }, 480);
}

function telaTarefas() {
  const scrollAntes = app.scrollTop;
  app.className = "";
  const todas = tarefas();
  const arvore = arvoreTarefasHTML(todas);
  const hoje = diaChave();
  const atrasadas = todas.filter(t => !t.feito && t.data && t.data < hoje).length;
  const vistas = [["hoje", "Hoje"], ["amanha", "Amanhã"], ["atrasadas", "Atrasadas" + (atrasadas ? ` (${atrasadas})` : "")],
    ["todas", "Todas"], ["sem-data", "Sem data"], ["concluidas", "Concluídas"]];
  const pendentesHoje = todas.filter(t => !t.feito && ocorreEm(t, hoje)).length;
  app.innerHTML = `
    <div class="tk-topo">
      <h1 class="tk-titulo">Tarefas</h1>
      ${pendentesHoje ? `<span class="tk-contagem">${pendentesHoje} hoje</span>` : ""}
    </div>
    <div class="busca-caixa tk-busca">
      <span class="busca-icone" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg></span>
      <input id="t-busca" class="busca" type="search" autocomplete="off" placeholder="Buscar" value="${esc(tarefaBusca)}" aria-label="Buscar tarefa, lista ou nota">
    </div>
    <div class="tabs vistas tk-vistas">${vistas.map(([id, r]) =>
      `<button data-vista="${id}" class="${tarefaVista === id ? "on" : ""}">${r}</button>`).join("")}</div>
    <div class="tabs listas-filtro tk-listas">
      <button data-lista="todas" class="${tarefaListaFiltro === "todas" ? "on" : ""}">Todas</button>
      ${listasTarefas().map(l => `<button data-lista="${l.id}" class="${tarefaListaFiltro === l.id ? "on" : ""}">${esc(l.nome)}</button>`).join("")}
      <button id="t-listas" class="lista-nova">+ Lista</button>
    </div>
    ${arvore.total ? `<div class="lista tarefas-lista tk-lista${animarListaTarefas ? " lista-entra" : ""}">${arvore.html}</div>`
      : `<div class="tk-vazio"><div class="tk-vazio-circulo">✓</div><p>${tarefaBusca ? "Nenhum resultado." : "Nada por aqui."}</p><span>${tarefaBusca ? "Tente outra busca." : "Toque em + para criar."}</span></div>`}
    <div class="tk-secundarias">
      <button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button>
      ${tarefaVista !== "concluidas" ? `<button id="t-concluidas">${mostrarConcluidas ? "Ocultar concluídas" : "Concluídas"}</button>` : ""}
      ${"Notification" in window && Notification.permission === "default" ? `<button id="t-avisos">Lembretes</button>` : ""}
    </div>
    <button class="tk-fab" id="t-nova" aria-label="Nova tarefa">+</button>`;
  const busca = $("#t-busca");
  let buscaTimer = 0;
  busca.addEventListener("input", () => {
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => {
      if (busca.value === tarefaBusca) return;
      tarefaBusca = busca.value;
      const pos = busca.selectionStart;
      telaTarefas();
      const nova = $("#t-busca"); nova.focus(); nova.setSelectionRange(pos, pos);
    }, 110);
  });
  animarListaTarefas = false;
  app.querySelectorAll("[data-vista]").forEach(b => b.addEventListener("click", () => { tarefaVista = b.dataset.vista; animarListaTarefas = true; telaTarefas(); }));
  app.querySelectorAll("[data-lista]").forEach(b => b.addEventListener("click", () => { tarefaListaFiltro = b.dataset.lista; animarListaTarefas = true; telaTarefas(); }));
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
  app.scrollTop = scrollAntes;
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

function abrirTarefa(id = "", preset = {}, aoMudar = telaTarefas, aoFechar = null) {
  const todas = tarefas();
  const existente = id ? todas.find(t => t.id === id) : null;
  const t = existente || novaTarefaBase(preset);
  const proibidas = new Set([t.id, ...descendentesDe(todas, t.id).map(d => d.id)]);
  const maes = ordenarTarefas(todas.filter(x => !proibidas.has(x.id)));
  const rotuloPai = m => "— ".repeat(Math.min(ancestraisDe(todas, m).length, 4)) + m.titulo;
  const estado = {
    data: t.data || "", hora: t.hora || "", fim: t.fim || "",
    recorrencia: t.recorrencia || "nenhuma", intervalo: Math.max(1, Number(t.intervalo) || 1),
    lembretes: lembretesTarefa(t), persistente: !!t.persistente, prioridade: t.prioridade || "nenhuma",
    lista: t.lista || "entrada", pai: t.pai || "",
    checklist: (t.checklist || []).map(c => ({ texto: c.texto || "", feito: !!c.feito })),
    novasSubtarefas: []
  };
  const subtarefasExistentes = existente ? filhasDe(todas, t.id) : [];
  let painelAberto = "";
  let mesVisivel = (estado.data || diaChave()).slice(0, 7);
  const LEMBRETES = [0, 5, 15, 30, 60, 120, 1440, 2880, 10080];
  let lembreteCustom = { qtd: 10, unidade: "min" };
  const rotulo = (ops, v) => (ops.find(([x]) => x === v) || ["", ""])[1];
  const capital = s => s ? s[0].toUpperCase() + s.slice(1) : s;

  abrirFolha(`
    <div class="tf">
    <div class="folha-topo">
      <div><div class="kick">Tarefas</div><div class="folha-titulo">${existente ? "Editar tarefa." : "Nova tarefa."}</div></div>
      <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
    </div>
    <input id="tf-titulo" class="tf-titulo" autocomplete="off" placeholder="Nome da tarefa" value="${esc(t.titulo)}">
    <textarea id="tf-notas" class="tf-notas" rows="1" placeholder="Notas">${esc(t.notas)}</textarea>
    <div class="tf-chips" id="tf-chips"></div>
    <div class="tf-painel" id="tf-painel" hidden></div>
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
    <button class="salvar tf-salvar" id="tf-salvar">Salvar</button>
    ${existente ? `<div class="acoes"><button id="tf-duplicar">Duplicar</button><button id="tf-apagar">Apagar</button></div>` : ""}
    </div>`, () => {
    const chipsEl = $("#tf-chips"), painelEl = $("#tf-painel");

    function chipsHTML() {
      const defs = [
        ["data", "Data", estado.data ? capital(fmtData(estado.data)) : "Sem data"],
        ["hora", "Hora", estado.hora || "Sem hora"],
        ["fim", "Fim", estado.fim || "—"],
        ["recorrencia", "Repete", estado.recorrencia === "nenhuma" ? "Não repete"
          : RECORRENCIAS[estado.recorrencia] + (estado.intervalo > 1 ? " · a cada " + estado.intervalo : "")],
        ["lembrete", "Lembretes", (!estado.lembretes.length ? "Sem lembrete"
          : estado.lembretes.length <= 2 ? estado.lembretes.map(rotuloLembreteMin).join(" · ")
          : estado.lembretes.length + " lembretes") + (estado.persistente && estado.lembretes.length ? " · persistente" : "")],
        ["prioridade", "Prioridade", PRIORIDADES[estado.prioridade]],
        ["lista", "Lista", nomeLista(estado.lista)],
        ["pai", "Subtarefa de", estado.pai ? (todas.find(m => m.id === estado.pai) || {}).titulo || "Principal" : "Principal"]
      ];
      return defs.map(([chave, nome, valor]) => `
        <button type="button" class="tf-chip ${painelAberto === chave ? "on" : ""} ${chave === "prioridade" ? "pri-" + estado.prioridade : ""}" data-painel="${chave}" aria-expanded="${painelAberto === chave}">
          <span class="tf-chip-nome">${nome}</span><span class="tf-chip-valor">${esc(valor)}</span>
        </button>`).join("");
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
      return `
        <div class="tf-opcoes">
          <button type="button" class="tf-opcao ${!estado.data ? "on" : ""}" data-dia="">Sem data</button>
          <button type="button" class="tf-opcao ${estado.data === hoje ? "on" : ""}" data-dia="${hoje}">Hoje</button>
          <button type="button" class="tf-opcao ${estado.data === somarDias(hoje, 1) ? "on" : ""}" data-dia="${somarDias(hoje, 1)}">Amanhã</button>
        </div>
        <div class="tf-mes-topo">
          <button type="button" data-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
          <span>${meses[mes - 1]} ${ano}</span>
          <button type="button" data-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
        </div>
        <div class="tf-semana"><span>seg</span><span>ter</span><span>qua</span><span>qui</span><span>sex</span><span>sáb</span><span>dom</span></div>
        <div class="tf-mes">${dias}</div>`;
    }
    function horaHTML(campo) {
      return horarioHTML(estado[campo], "Sem " + (campo === "hora" ? "hora" : "fim"), campo);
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
        </div>`);
      if (painelAberto === "lembrete") return `
        ${estado.lembretes.length ? `<div class="lemb-ativos">${estado.lembretes.map(m =>
          `<button type="button" class="lemb-ativo" data-lembrete-remover="${m}">${rotuloLembreteMin(m)}<span aria-hidden="true">✕</span></button>`).join("")}</div>` : ""}
        <div class="tf-opcoes">${LEMBRETES.map(m =>
          `<button type="button" class="tf-opcao ${estado.lembretes.includes(m) ? "on" : ""}" data-lembrete-toggle="${m}">${rotuloLembreteMin(m)}</button>`).join("")}</div>
        <div class="lemb-custom lemb-tipo">
          <span>Notificação</span>
          <div class="tf-opcoes">
            <button type="button" class="tf-opcao ${!estado.persistente ? "on" : ""}" data-notif-tipo="normal">Normal</button>
            <button type="button" class="tf-opcao ${estado.persistente ? "on" : ""}" data-notif-tipo="persistente">Persistente</button>
          </div>
          <p class="lemb-tipo-nota">${estado.persistente
            ? "Pop-up na tela e som tocando até concluir ou adiar."
            : "Só a notificação, sem pop-up e sem som insistente."}</p>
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
      if (painelAberto === "lista") return opcoesHTML("lista", listasTarefas().map(l => [l.id, l.nome]));
      if (painelAberto === "pai") return opcoesHTML("pai", [["", "Nenhuma, tarefa principal"], ...maes.map(m => [m.id, rotuloPai(m)])]);
      return "";
    }
    function desenhar() {
      chipsEl.innerHTML = chipsHTML();
      if (!painelAberto) { painelEl.hidden = true; painelEl.innerHTML = ""; return; }
      painelEl.hidden = false;
      painelEl.innerHTML = `<div class="tf-painel-inner">${painelHTML()}</div>`;
      if (painelAberto === "hora" || painelAberto === "fim") {
        const campo = painelAberto;
        ligarHorario(painelEl,
          novo => { estado[campo] = novo; chipsEl.innerHTML = chipsHTML(); },
          () => { const inner = painelEl.querySelector(".tf-painel-inner");
                  if (inner) inner.classList.add("saindo");
                  setTimeout(() => { if (painelAberto === campo) { painelAberto = ""; desenhar(); } }, 190); },
          () => { estado[campo] = ""; chipsEl.innerHTML = chipsHTML(); });
        /* teclado inteiro à vista sem ele precisar rolar a folha */
        requestAnimationFrame(() => painelEl.scrollIntoView({
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "start" }));
      }
    }
    function desenharChecklist(focarUltimo = false) {
      const feitos = estado.checklist.filter(c => c.feito).length;
      $("#tf-check-conta").textContent = estado.checklist.length ? feitos + " de " + estado.checklist.length : "";
      $("#tf-check-itens").innerHTML = estado.checklist.map((c, i) => `
        <div class="tf-item ${c.feito ? "feito" : ""}">
          <button type="button" class="tf-item-marca" data-check-marca="${i}" aria-label="Marcar item">${c.feito ? "✓" : ""}</button>
          <input data-check-texto="${i}" autocomplete="off" placeholder="Item" value="${esc(c.texto)}">
          <button type="button" class="tf-item-apagar" data-check-apagar="${i}" aria-label="Apagar item">✕</button>
        </div>`).join("");
      if (focarUltimo) {
        const campos = folhaConteudo.querySelectorAll("[data-check-texto]");
        const ultimo = campos[campos.length - 1];
        if (ultimo) ultimo.focus({ preventScroll: true });
      }
    }
    function desenharSubtarefas(focarUltima = false) {
      const total = subtarefasExistentes.length + estado.novasSubtarefas.length;
      $("#tf-sub-conta").textContent = total ? String(total) : "";
      $("#tf-sub-existentes").innerHTML = subtarefasExistentes.map(sub => `
        <div class="tf-item tf-sub-existente ${sub.feito ? "feito" : ""}">
          <span class="tf-item-marca" aria-hidden="true">${sub.feito ? "✓" : ""}</span>
          <span class="tf-sub-titulo">${esc(sub.titulo)}</span>
        </div>`).join("");
      $("#tf-sub-novas").innerHTML = estado.novasSubtarefas.map((titulo, i) => `
        <div class="tf-item tf-sub-nova">
          <span class="tf-item-marca" aria-hidden="true"></span>
          <input data-sub-texto="${i}" autocomplete="off" placeholder="Nome da subtarefa" aria-label="Nome da subtarefa" value="${esc(titulo)}">
          <button type="button" class="tf-item-apagar" data-sub-apagar="${i}" aria-label="Apagar subtarefa">✕</button>
        </div>`).join("");
      if (focarUltima) {
        const campos = folhaConteudo.querySelectorAll("[data-sub-texto]");
        const ultimo = campos[campos.length - 1];
        if (ultimo) ultimo.focus({ preventScroll: true });
      }
    }
    desenhar(); desenharChecklist(); desenharSubtarefas();

    folhaConteudo.addEventListener("click", e => {
      const chip = e.target.closest("[data-painel]");
      if (chip) {
        vibrar("leve");
        painelAberto = painelAberto === chip.dataset.painel ? "" : chip.dataset.painel;
        desenhar();
        return;
      }
      const dia = e.target.closest("[data-dia]");
      if (dia) { estado.data = dia.dataset.dia; if (estado.data) mesVisivel = estado.data.slice(0, 7); vibrar("leve"); desenhar(); return; }
      const mes = e.target.closest("[data-mes]");
      if (mes) {
        const [a, m] = mesVisivel.split("-").map(Number);
        const d = new Date(a, m - 1 + Number(mes.dataset.mes), 1, 12);
        mesVisivel = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
        vibrar("leve"); desenhar(); return;
      }
      const limpar = e.target.closest("[data-hora-limpar]");
      if (limpar) { estado[limpar.dataset.horaLimpar] = ""; vibrar("leve"); desenhar(); return; }
      const intervalo = e.target.closest("[data-intervalo]");
      if (intervalo) {
        estado.intervalo = Math.min(99, Math.max(1, estado.intervalo + Number(intervalo.dataset.intervalo)));
        vibrar("leve"); desenhar(); return;
      }
      const notifTipo = e.target.closest("[data-notif-tipo]");
      if (notifTipo) { estado.persistente = notifTipo.dataset.notifTipo === "persistente"; vibrar("leve"); desenhar(); return; }
      const lembRemover = e.target.closest("[data-lembrete-remover]");
      if (lembRemover) { estado.lembretes = estado.lembretes.filter(m => m !== Number(lembRemover.dataset.lembreteRemover)); vibrar("leve"); desenhar(); return; }
      const lembToggle = e.target.closest("[data-lembrete-toggle]");
      if (lembToggle) {
        const m = Number(lembToggle.dataset.lembreteToggle);
        estado.lembretes = estado.lembretes.includes(m) ? estado.lembretes.filter(x => x !== m) : [...estado.lembretes, m].sort((a, b) => a - b);
        vibrar("leve"); desenhar(); return;
      }
      const lembQtd = e.target.closest("[data-lembrete-qtd]");
      if (lembQtd) { lembreteCustom.qtd = Math.min(999, Math.max(1, lembreteCustom.qtd + Number(lembQtd.dataset.lembreteQtd))); vibrar("leve"); desenhar(); return; }
      const lembUnidade = e.target.closest("[data-lembrete-unidade]");
      if (lembUnidade) { lembreteCustom.unidade = lembUnidade.dataset.lembreteUnidade; vibrar("leve"); desenhar(); return; }
      if (e.target.closest("[data-lembrete-adicionar]")) {
        const mult = { min: 1, hora: 60, dia: 1440 }[lembreteCustom.unidade];
        const m = lembreteCustom.qtd * mult;
        if (!estado.lembretes.includes(m)) estado.lembretes = [...estado.lembretes, m].sort((a, b) => a - b);
        vibrar("leve"); desenhar(); return;
      }
      const opcao = e.target.closest("[data-campo]");
      if (opcao) { estado[opcao.dataset.campo] = opcao.dataset.valor; vibrar("leve"); desenhar(); return; }
      const marca = e.target.closest("[data-check-marca]");
      if (marca) {
        const item = estado.checklist[Number(marca.dataset.checkMarca)];
        item.feito = !item.feito; vibrar("leve"); desenharChecklist(); return;
      }
      const apagarItem = e.target.closest("[data-check-apagar]");
      if (apagarItem) {
        estado.checklist.splice(Number(apagarItem.dataset.checkApagar), 1);
        vibrar("leve"); desenharChecklist(); return;
      }
      const apagarSub = e.target.closest("[data-sub-apagar]");
      if (apagarSub) {
        estado.novasSubtarefas.splice(Number(apagarSub.dataset.subApagar), 1);
        vibrar("leve"); desenharSubtarefas(); return;
      }
    });
    folhaConteudo.addEventListener("input", e => {
      const campo = e.target.closest("[data-check-texto]");
      if (campo) estado.checklist[Number(campo.dataset.checkTexto)].texto = campo.value;
      const campoSub = e.target.closest("[data-sub-texto]");
      if (campoSub) estado.novasSubtarefas[Number(campoSub.dataset.subTexto)] = campoSub.value;
    });
    folhaConteudo.addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      if (e.target.closest("[data-check-texto]")) {
        e.preventDefault();
        estado.checklist.push({ texto: "", feito: false });
        desenharChecklist(true);
      } else if (e.target.closest("[data-sub-texto]")) {
        e.preventDefault();
        estado.novasSubtarefas.push("");
        desenharSubtarefas(true);
      }
    });
    $("#tf-add-item").addEventListener("click", () => {
      estado.checklist.push({ texto: "", feito: false });
      vibrar("leve"); desenharChecklist(true);
    });
    $("#tf-add-sub").addEventListener("click", () => {
      estado.novasSubtarefas.push("");
      vibrar("leve"); desenharSubtarefas(true);
    });

    $("#tf-salvar").addEventListener("click", () => {
      const titulo = $("#tf-titulo").value.trim();
      if (!titulo) { toast("Informe o nome da tarefa."); return; }
      const dados = {
        titulo, notas: $("#tf-notas").value.trim(),
        lista: estado.lista, prioridade: estado.prioridade, pai: estado.pai,
        data: estado.data, hora: estado.hora, fim: estado.fim,
        recorrencia: estado.recorrencia, intervalo: estado.intervalo,
        lembretes: estado.lembretes, persistente: estado.persistente, lembrete: estado.lembretes.length ? String(estado.lembretes[0]) : "", lembretesDisparados: [],
        checklist: estado.checklist.map(c => ({ texto: c.texto.trim(), feito: c.feito })).filter(c => c.texto),
        lembreteDisparado: ""
      };
      const lista = tarefas();
      if (dados.pai && (dados.pai === id || descendentesDe(lista, id).some(d => d.id === dados.pai))) dados.pai = "";
      let paiId = id;
      if (existente) Object.assign(lista.find(x => x.id === id), dados);
      else { const nova = novaTarefaBase(dados); paiId = nova.id; lista.push(nova); }
      estado.novasSubtarefas.map(x => x.trim()).filter(Boolean).forEach((tituloSub, i) => {
        lista.push(novaTarefaBase({ titulo: tituloSub, pai: paiId, lista: dados.lista, data: dados.data, ordem: Date.now() + i }));
      });
      salvarTarefas(lista);
      const ativo = document.activeElement;
      if (ativo && ativo.blur) ativo.blur(); /* teclado desce suave */
      toast("Tarefa salva.", titulo);
      /* vindo do detalhe: volta pro detalhe na mesma folha, sem fechar
         e reabrir (era o bug: fechamento velho apagava e caía na Home) */
      if (aoFechar) aoMudar();
      else { folhaAoFechar = null; fecharFolha(); aoMudar(); }
    });
    if (existente) {
      $("#tf-duplicar").addEventListener("click", () => {
        const lista = tarefas();
        const original = lista.find(x => x.id === id);
        const mapaIds = new Map();
        const copiar = (orig, paiNovo) => {
          const novoId = uid(); mapaIds.set(orig.id, novoId);
          lista.push(novaTarefaBase({ ...orig, id: novoId, pai: paiNovo,
            titulo: orig.id === id ? orig.titulo + " (cópia)" : orig.titulo,
            feito: false, feitoEm: "", ordem: Date.now() + mapaIds.size,
            checklist: (orig.checklist || []).map(c => ({ ...c, feito: false })) }));
          filhasDe(tarefas(), orig.id).forEach(f => copiar(f, novoId));
        };
        copiar(original, original.pai || "");
        salvarTarefas(lista); toast("Tarefa duplicada.");
        if (aoFechar) aoMudar();
        else { folhaAoFechar = null; fecharFolha(); aoMudar(); }
      });
      $("#tf-apagar").addEventListener("click", () => {
        const apagarIds = new Set([id, ...descendentesDe(tarefas(), id).map(d => d.id)]);
        salvarTarefas(tarefas().filter(x => !apagarIds.has(x.id)));
        toast("Tarefa apagada.");
        /* apagada não tem detalhe pra voltar: fecha e atualiza atrás */
        folhaAoFechar = null; fecharFolha(); if (aoMudar) aoMudar();
      });
    }
  }, aoFechar);
}



/* ===== detalhe da tarefa: subtarefas marcáveis, editar separado =====
   Tocar numa tarefa abre o detalhe (não o formulário). É visualizar
   e fazer: título, checklist e subtarefas primeiro; os balõezinhos
   (lista/horário/recorrência/lembrete) ficam embaixo, discretos,
   antes de concluir. Configuração fica no botão Editar, separado:
   detalhe é só visualizar e fazer — sem nova subtarefa aqui.
   Adicionar subtarefa e checklist é só no modo editar. */
function abrirDetalheTarefa(id, aoMudar = telaTarefas) {
  function desenhar() {
    const scrollAntes = folha.scrollTop;
    const todas = tarefas();
    const t = todas.find(x => x.id === id);
    if (!t) { fecharFolha(); if (aoMudar) aoMudar(); return; }
    const caminho = ancestraisDe(todas, t);
    const prog = progressoSubtarefas(todas, t);
    const pct = prog.total ? Math.round(prog.feitas / prog.total * 100) : 0;
    const recolhidas = tarefasRecolhidas();
    const chips = [{ texto: nomeLista(t.lista) },
      { texto: fmtData(t.data) + (t.hora ? " · " + t.hora + (t.fim ? "–" + t.fim : "") : "") }];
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
      <div class="det-sub ${sub.feito ? "feito" : ""}" style="--nivel:${Math.min(nivel, 5)}">
        <button class="marca det-sub-marca" data-det-marcar="${sub.id}" aria-label="${sub.feito ? "Desmarcar" : "Concluir"} ${esc(sub.titulo)}">${sub.feito ? "✓" : ""}</button>
        <button class="det-sub-abrir" data-det-abrir="${sub.id}">
          <span class="nome"><span class="nome-texto">${esc(sub.titulo)}</span></span>
          ${metaTarefaHTML(sub, todas)}
        </button>
        ${filhas.length ? `<button class="tarefa-recolher ${recolhidas.has(sub.id) ? "recolhida" : ""}" data-det-recolher="${sub.id}" aria-expanded="${!recolhidas.has(sub.id)}" aria-label="${recolhidas.has(sub.id) ? "Expandir" : "Recolher"} subtarefas de ${esc(sub.titulo)}">${iconeSeta("baixo")}</button>` : `<span class="tarefa-recolher-vazio"></span>`}
      </div>`;
      const animando = subAnimacao && subAnimacao.id === sub.id;
      if (filhas.length && (!recolhidas.has(sub.id) || animando)) {
        const fechada = animando && subAnimacao.abrindo ? " fechada" : "";
        html += `<div class="sub-arvore${animando ? " animando" : ""}${fechada}" data-sub-arvore="${sub.id}"><div class="sub-arvore-inner">` +
          filhas.map(f => ramo(f, nivel + 1)).join("") + `</div></div>`;
      }
      return html;
    }
    const filhas = filhasDe(todas, t.id);

    folhaConteudo.innerHTML = `
    <div class="det">
      <div class="folha-topo">
        <div><div class="kick">${caminho.length ? esc(caminho.map(a => a.titulo).join(" · ")) : "Tarefas"}</div>
        <div class="folha-titulo det-titulo ${t.feito ? "feito" : ""}">${esc(t.titulo)}</div></div>
        <span class="det-topo-acoes">
          <button class="det-editar" id="det-editar">Editar</button>
          <button class="folha-fechar" data-fechar-folha aria-label="Fechar">✕</button>
        </span>
      </div>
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
      <div class="det-subs">
        <div class="tf-check-topo"><span>Subtarefas</span><span>${prog.total ? prog.feitas + " de " + prog.total : ""}</span></div>
        ${prog.total ? `<div class="sub-progresso det-progresso"><span style="transform:scaleX(${pct / 100})"></span></div>` : ""}
        ${filhas.length ? filhas.map(f => ramo(f, 0)).join("") : `<div class="det-sem-sub">Nenhuma subtarefa.</div>`}
      </div>
      <div class="det-chips">${chips.map(c => `<span class="det-chip ${c.classe || ""}">${c.icone || ""}<span>${esc(c.texto)}</span></span>`).join("")}</div>
      <button class="salvar tf-salvar" id="det-concluir">${t.feito ? "Reabrir tarefa" : "Concluir tarefa"}</button>
    </div>`;

    folhaConteudo.querySelector("[data-fechar-folha]").addEventListener("click", fecharFolha);
    $("#det-editar").addEventListener("click", () => {
      const voltar = () => {
        if (aoMudar) aoMudar();
        if (tarefas().some(x => x.id === id)) abrirDetalheTarefa(id, aoMudar);
      };
      abrirTarefa(id, {}, voltar, voltar);
    });
    folha.scrollTop = scrollAntes;
    $("#det-concluir").addEventListener("click", ev => concluirTarefa(id, null, ev.currentTarget, () => { desenhar(); if (aoMudar) aoMudar(); }));
    folhaConteudo.querySelectorAll("[data-det-marcar]").forEach(b => b.addEventListener("click", () => {
      concluirTarefa(b.dataset.detMarcar, null, b, () => { desenhar(); if (aoMudar) aoMudar(); });
    }));
    folhaConteudo.querySelectorAll("[data-det-abrir]").forEach(b => b.addEventListener("click", () =>
      abrirDetalheTarefa(b.dataset.detAbrir, aoMudar)));
    folhaConteudo.querySelectorAll("[data-det-recolher]").forEach(b => b.addEventListener("click", () => {
      vibrar("leve");
      const id = b.dataset.detRecolher;
      const abrindo = tarefasRecolhidas().has(id);
      subAnimacao = { id, abrindo };
      alternarRecolhida(id); desenhar();
      animarSubArvore(folhaConteudo, id, abrindo);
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
        salvarTarefas(l2); desenhar(); if (aoMudar) aoMudar();
      };
      const linha = b.closest(".tf-item");
      if (item.feito || !linha || b.dataset.concluindo ||
          matchMedia("(prefers-reduced-motion: reduce)").matches) { aplicarCheck(); return; }
      b.dataset.concluindo = "1";
      b.innerHTML = CHECK_SVG;
      b.classList.add("concluindo");
      linha.classList.add("concluindo");
      setTimeout(aplicarCheck, 460);
    }));
  }
  abrirFolha("", desenhar);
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
    const doDia = ordenarTarefas(todas.filter(t => ocorreEm(t, chave) && !t.feito));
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
        <button id="cal-antes">${iconeSeta("esquerda")}<span>Semana</span></button>
        <button id="cal-hoje">${fmtData(inicio)} – ${fmtData(somarDias(inicio, 6))}</button>
        <button id="cal-depois"><span>Semana</span>${iconeSeta("direita")}</button>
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
          const pendentes = todas.filter(t => ocorreEm(t, chave) && !t.feito).length;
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
    <div class="acoes"><button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button></div>`;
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
    const norm = Object.assign({
      id: uid(), nome: "", freqTipo: "diaria", dias: [1, 2, 3, 4, 5, 6, 0],
      vezesSemana: 3, metaQtd: 1, unidade: "", lembrete: "", lembretes: [], arquivado: false, criado: diaChave()
    }, h, { registros });
    norm.lembretes = lembretesHabito(norm);
    norm.lembrete = norm.lembretes[0] || "";
    if (!Array.isArray(norm.lembretesDisparados)) norm.lembretesDisparados = [];
    return norm;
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
        lembretesHabito(h).length ? "lembrete " + lembretesHabito(h).join(", ") : ""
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
    <div class="acoes"><button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button></div>`;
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
function abrirHabito(id = "", aoMudar = telaHabitos) {
  const existente = id ? habitos().find(h => h.id === id) : null;
  const h = existente || { id: uid(), nome: "", freqTipo: "diaria", dias: [1, 2, 3, 4, 5], vezesSemana: 3, metaQtd: 1, unidade: "", lembrete: "", registros: {}, arquivado: false, criado: diaChave() };
  const nomesDias = [[1, "seg"], [2, "ter"], [3, "qua"], [4, "qui"], [5, "sex"], [6, "sáb"], [0, "dom"]];
  let lembretesH = lembretesHabito(h);
  let horaNova = "08:00";
  let vezesH = Math.min(7, Math.max(1, Number(h.vezesSemana) || 3));
  let metaH = Math.max(1, Number(h.metaQtd) || 1);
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
      <div id="h-vezes-bloco" ${h.freqTipo === "vezes" ? "" : "hidden"}><label>Vezes por semana</label>
        <div class="tf-intervalo"><button type="button" data-h-step="vezes|-1" aria-label="Diminuir">−</button>
        <strong id="h-vezes-valor">${vezesH}</strong>
        <button type="button" data-h-step="vezes|1" aria-label="Aumentar">+</button></div></div>
      <div><label>Meta por dia</label>
        <div class="tf-intervalo"><button type="button" data-h-step="meta|-1" aria-label="Diminuir">−</button>
        <strong id="h-meta-valor">${metaH}</strong>
        <button type="button" data-h-step="meta|1" aria-label="Aumentar">+</button></div></div>
      <div><label for="h-unidade">Unidade</label><input id="h-unidade" autocomplete="off" placeholder="Ex.: páginas" value="${esc(h.unidade)}"></div>
      <div><label>Lembretes</label>
        <div id="h-lembretes"></div>
        <div id="h-horario">${horarioHTML(horaNova)}</div>
        <button type="button" class="tf-add-item lemb-adicionar" id="h-lembrete-add">+&nbsp; Adicionar lembrete</button>
      </div>
    </div>
    <button class="salvar" id="h-salvar">Salvar</button>
    ${existente ? `<div class="acoes"><button id="h-arquivar">${h.arquivado ? "Desarquivar" : "Arquivar"}</button><button id="h-apagar">Apagar</button></div>` : ""}`, () => {
    folhaConteudo.querySelectorAll("[data-dia-semana]").forEach(b => b.addEventListener("click", () => b.classList.toggle("on")));
    const desenharLembretesH = () => {
      $("#h-lembretes").innerHTML = lembretesH.length
        ? `<div class="lemb-ativos">${lembretesH.map(x =>
            `<button type="button" class="lemb-ativo" data-h-lembrete-remover="${x}">${x}<span aria-hidden="true">✕</span></button>`).join("")}</div>`
        : `<p class="quando">Sem lembrete.</p>`;
    };
    desenharLembretesH();
    ligarHorario($("#h-horario"), novo => { horaNova = novo; },
      novo => { horaNova = novo;
                if (!lembretesH.includes(horaNova)) lembretesH = [...lembretesH, horaNova].sort();
                desenharLembretesH(); });
    folhaConteudo.addEventListener("click", e => {
      const step = e.target.closest("[data-h-step]");
      if (step) {
        const [qual, delta] = step.dataset.hStep.split("|");
        if (qual === "vezes") { vezesH = Math.min(7, Math.max(1, vezesH + Number(delta))); $("#h-vezes-valor").textContent = vezesH; }
        else { metaH = Math.min(999, Math.max(1, metaH + Number(delta))); $("#h-meta-valor").textContent = metaH; }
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
        vezesSemana: vezesH, metaQtd: metaH,
        unidade: $("#h-unidade").value.trim(),
        lembretes: lembretesH, lembrete: lembretesH[0] || "", lembretesDisparados: []
      };
      if (dados.freqTipo === "dias" && !dados.dias.length) { toast("Selecione pelo menos um dia."); return; }
      const l = habitos();
      if (existente) Object.assign(l.find(x => x.id === id), dados);
      else l.push(Object.assign(h, dados));
      salvarHabitos(l);
      fecharFolha(); toast("Hábito salvo.", nome); setTimeout(aoMudar, 200);
    });
    if (existente) {
      $("#h-arquivar").addEventListener("click", () => {
        const l = habitos(); const atual = l.find(x => x.id === id);
        atual.arquivado = !atual.arquivado; salvarHabitos(l);
        fecharFolha(); toast(atual.arquivado ? "Hábito arquivado." : "Hábito desarquivado."); setTimeout(aoMudar, 200);
      });
      $("#h-apagar").addEventListener("click", () => {
        salvarHabitos(habitos().filter(x => x.id !== id));
        fecharFolha(); toast("Hábito apagado."); setTimeout(aoMudar, 200);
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
    if (t.feito || !t.data || !t.hora) return;
    lembretesTarefa(t).forEach(m => {
      const disparar = new Date(`${t.data}T${t.hora}:00`).getTime() - m * 60000;
      if (disparar > agora && disparar < limite)
        itens.push({ quando: disparar, titulo: t.titulo, sub: fmtData(t.data) + " · " + t.hora, tipo: "tarefa", itemId: t.id, persistente: !!t.persistente });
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
          itens.push({ quando: disparar, titulo: h.nome, sub: "hábito de hoje", tipo: "habito", itemId: h.id, persistente: false });
      });
    });
  }
  try { SynapseAndroid.agendar(JSON.stringify(itens)); } catch {}
}
function conferirLembretes() {
  const agora = new Date();
  const lista = tarefas();
  let mudou = false;
  lista.forEach(t => {
    if (t.feito || !t.data || !t.hora) return;
    if (!Array.isArray(t.lembretesDisparados)) t.lembretesDisparados = t.lembreteDisparado ? [t.lembreteDisparado] : [];
    const quando = new Date(`${t.data}T${t.hora}:00`);
    lembretesTarefa(t).forEach(m => {
      const disparar = new Date(quando.getTime() - m * 60000);
      const chave = disparar.toISOString();
      if (agora >= disparar && agora - disparar < 12 * 3600000 && !t.lembretesDisparados.includes(chave)) {
        t.lembretesDisparados.push(chave); t.lembreteDisparado = chave; mudou = true;
        avisar(t.titulo, fmtData(t.data) + " · " + t.hora);
      }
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
        avisar(h.nome, "hábito de hoje");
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
  if (tipo === "habito") {
    const lista = habitos();
    const h = lista.find(x => x.id === id);
    if (!h || habitoFeitoNoDia(h, diaChave())) return;
    h.registros[diaChave()] = Math.max(1, Number(h.metaQtd) || 1);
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
    <div class="acoes"><button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button></div>`;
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
function abrirEscreverJournal(aoMudar = telaJournal) {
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
      setTimeout(aoMudar, 200);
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
    <div class="acoes"><button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button></div>`;
  app.querySelectorAll(".objetivo-adicionar").forEach(el =>
    el.addEventListener("click", () => abrirAdicionarValor(el.dataset.id)));
  app.querySelectorAll(".objetivo-apagar").forEach(el =>
    el.addEventListener("click", () => abrirApagarObjetivo(el.dataset.id)));
  $("#o-criar").addEventListener("click", abrirCriarObjetivo);
  $("#voltar-home").addEventListener("click", () => { location.hash = "#/home"; });
}

function abrirCriarObjetivo(aoMudar = telaObjetivos) {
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
      setTimeout(aoMudar, 200);
    });
  });
}

function abrirAdicionarValor(id, aoMudar = telaObjetivos) {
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
      setTimeout(aoMudar, 200);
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
        if (rotaAtual() === "home") setTimeout(telaHome, 200);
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
      if (rotaAtual() === "home") setTimeout(telaHome, 200);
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
/* redesenha a tela atual direto, sem fade e sem fechar folha:
   usado quando o sync traz dado novo */
function redesenharRota() {
  const rota = rotaAtual();
  ({
    home: telaHome,
    "rotina/tarefas": telaTarefas,
    "rotina/calendario": telaCalendario,
    "rotina/habitos": telaHabitos,
    "rotina/journal": telaJournal,
    "financas/objetivos": telaObjetivos
  }[rota] || telaHome)();
}
let primeiraRender = true, renderToken = 0, rotaAnterior = "";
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
  /* troca de tela com motion suave sem pisca: o container desliza e
     clareia de 25% (nunca apaga pra preto) uma vez só. Redesenho da
     mesma tela (sync, marcar, expandir) não passa por aqui. */
  const trocou = !primeiraRender && rota !== rotaAnterior;
  /* direção do deslize: avançar entra da direita, voltar da esquerda */
  const ORDEM = ["home", "rotina/tarefas", "rotina/calendario", "rotina/habitos", "rotina/journal", "financas/objetivos"];
  const dir = ORDEM.indexOf(rota) >= ORDEM.indexOf(rotaAnterior) ? "fwd" : "back";
  primeiraRender = false;
  rotaAnterior = rota;
  desenhar();
  if (trocou) {
    app.dataset.dir = dir;
    app.classList.remove("tela-entra");
    void app.offsetWidth;
    app.classList.add("tela-entra");
    setTimeout(() => app.classList.remove("tela-entra"), 900);
  }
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
  const CHAVES = ["tarefas","listas-tarefas","habitos","journal","objetivos","capturas","home-blocos"];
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
      /* Home agrega as coleções: redesenha direto, sem replay da entrada.
         Se a animação de abertura ainda toca, espera ela terminar. */
      if(mudou){
        /* folha aberta ou fechando: não apaga o contexto dele.
           O dado já está salvo; redesenha quando a folha fechar. */
        if(folhaAberta || !folha.hidden){ syncRenderPendente = true; }
        else if(rotaAtual() === "home"){
          const espera = entradaHomeFeita ? 0 : 1800;
          setTimeout(()=>{ if(!folhaAberta && folha.hidden && rotaAtual() === "home") telaHome(); }, espera);
        } else redesenharRota();
      }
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
