"use strict";
/* SYNAPSE_VERSAO:92 */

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
/* acesso rápido do Synapse: três pontos verticais, o mesmo em
   Tarefas, Hábitos e Finanças */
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
let folhaAberta = false, folhaAoFechar = null, folhaGeracao = 0, syncRenderPendente = false, folhaAoMaximizar = null;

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

function abrirFolha(html, aoMontar, aoFechar = null, opcoes = null) {
  folhaGeracao++; /* invalida o fechamento anterior ainda em animação */
  folhaAoFechar = aoFechar;
  folhaAoMaximizar = opcoes && opcoes.aoMaximizar ? opcoes.aoMaximizar : null;
  folha.classList.remove("maximizada");
  folha.classList.toggle("tem-maximizar", !!folhaAoMaximizar);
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
  folhaConteudo.querySelectorAll("[data-fechar-folha]").forEach(b =>
    b.addEventListener("click", fecharFolha));
  if (aoMontar) aoMontar();
  /* sem foco automático: teclado só quando ele tocar num campo */
}
function fecharFolha() {
  if (!folhaAberta) return;
  folhaAberta = false;
  folha.classList.remove("maximizada", "tem-maximizar");
  folhaAoMaximizar = null;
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
function maximizarFolha() {
  vibrar("medio");
  if (folhaAoMaximizar) { const fn = folhaAoMaximizar; folhaAoMaximizar = null; folha.classList.remove("tem-maximizar"); fn(); return; }
  folha.classList.add("maximizada");
}
addEventListener("keydown", e => { if (e.key !== "Escape") return; if (seletorAbertoId) { fecharSeletor(); return; } fecharFolha(); fecharMenu(); });
let folhaY = null, folhaDy = 0, folhaRaf = 0, folhaUltimoY = 0, folhaUltimoT = 0, folhaVel = 0;
folha.addEventListener("touchstart", e => {
  const topo = folha.getBoundingClientRect().top;
  if (folha.scrollTop > 0 && e.touches[0].clientY - topo > 110) return;
  folhaY = e.touches[0].clientY; folhaDy = 0;
  folhaUltimoY = folhaY; folhaUltimoT = performance.now(); folhaVel = 0;
}, { passive: true });
folha.addEventListener("touchmove", e => {
  if (folhaY === null) return;
  const y = e.touches[0].clientY, agora = performance.now();
  if (agora > folhaUltimoT) folhaVel = (y - folhaUltimoY) / (agora - folhaUltimoT); /* px/ms */
  folhaUltimoY = y; folhaUltimoT = agora;
  folhaDy = Math.max(-140, y - folhaY);
  if (!folhaRaf) folhaRaf = requestAnimationFrame(() => {
    folhaRaf = 0;
    folha.classList.add("arrastando");
    folha.style.transform = `translate3d(0,${folhaDy}px,0)`;
    folhaScrim.style.opacity = String(folhaDy > 0 ? Math.max(0, 1 - folhaDy / 320) : 1);
  });
}, { passive: true });
folha.addEventListener("touchend", () => {
  cancelAnimationFrame(folhaRaf); folhaRaf = 0;
  folha.classList.remove("arrastando");
  folha.style.transform = "";
  folhaScrim.style.opacity = "";
  /* arrastar pra cima maximiza quando há configuração completa;
     pra baixo fecha, por distância ou impulso */
  if (folhaDy < -70 || (folhaDy < -32 && folhaVel < -0.55)) maximizarFolha();
  else if (folhaDy > 90 || (folhaDy > 36 && folhaVel > 0.55)) fecharFolha();
  folhaY = null; folhaDy = 0; folhaVel = 0;
}, { passive: true });


/* teclado: nenhuma tela abre focando campo — foco só tocando no campo.
   A interface sobe com o teclado (visualViewport) sem cobrir campo nem botão. */
(function adaptarTeclado() {
  const vv = window.visualViewport;
  function ajustar() {
    let kb = vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    if (kb <= 80) kb = 0; /* barra do navegador não é teclado: pop-up fica ancorado embaixo */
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

/* animação da escrita em todo campo de texto do Synapse — 29/12
   O valor entra na hora, sem segurar tecla nenhuma: uma camada leve
   desenha só a letra recém-digitada desvanecendo de baixo pra cima
   (nasce 12px abaixo, sobe clareando e pousa sobre ela mesma) e a
   letra apagada desvanecendo pra cima.
   Otimizada pra digitação rápida (v88): o evento de input não mede
   layout nenhum — só enfileira; a medição acontece uma vez por quadro
   no requestAnimationFrame, com estilo/fundo do campo em cache, um
   único layout do espelho por lote (colar 28 letras = 1 medição, não
   28), nós reaproveitados de uma reserva e duração dinâmica: quanto
   mais rápido digita, mais curta a animação, pra nunca acumular letra
   viva nem atrasar a tecla. Só transform/opacity. */
(function animacaoEscrita() {
  const TIPOS = new Set(["text", "search", "email", "tel", "url", "number", ""]);
  const valido = el =>
    (el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && TIPOS.has(el.type))) &&
    !el.disabled && !el.readOnly;
  const camada = document.createElement("div");
  camada.className = "escrita-camada";
  camada.setAttribute("aria-hidden", "true");
  document.body.appendChild(camada);
  const espelho = document.createElement("div");
  espelho.className = "escrita-espelho";
  espelho.setAttribute("aria-hidden", "true");
  document.body.appendChild(espelho);

  const mqReduzido = matchMedia("(prefers-reduced-motion: reduce)");
  const numero = v => parseFloat(v) || 0;
  const ativas = new Set();
  const reserva = [];
  const fila = [];
  let antes = null;
  let quadroMarcado = false;
  let reposMarcado = false;
  let ultimoInput = 0;
  let cadencia = 140; /* ms entre teclas, média móvel */

  /* estilo e fundo do campo não mudam enquanto digita: lê uma vez por
     campo e guarda; foco novo ou redimensionamento invalida */
  const cacheEstilo = new WeakMap();
  function estiloDe(el) {
    let c = cacheEstilo.get(el);
    if (c) return c;
    const e = getComputedStyle(el);
    let fundo = "transparent";
    for (let no = el; no; no = no.parentElement) {
      const cor = getComputedStyle(no).backgroundColor;
      if (cor && cor !== "transparent" && cor !== "rgba(0, 0, 0, 0)") { fundo = cor; break; }
    }
    c = {
      fonte: `${e.fontStyle} ${e.fontWeight} ${e.fontSize}/${e.lineHeight} ${e.fontFamily}`,
      espacamento: e.letterSpacing,
      cor: e.color === "transparent" ? "#fff" : e.color,
      fundo,
      alturaLinha: numero(e.lineHeight) || numero(e.fontSize) * 1.2,
      padT: numero(e.paddingTop), padB: numero(e.paddingBottom),
      padL: numero(e.paddingLeft), padR: numero(e.paddingRight),
      borL: numero(e.borderLeftWidth), borR: numero(e.borderRightWidth),
      alinhamento: e.textAlign,
      espelhoCss: `padding:${e.paddingTop} ${e.paddingRight} ${e.paddingBottom} ${e.paddingLeft};` +
        `border-width:${e.borderTopWidth} ${e.borderRightWidth} ${e.borderBottomWidth} ${e.borderLeftWidth};` +
        `font:${e.fontStyle} ${e.fontWeight} ${e.fontSize}/${e.lineHeight} ${e.fontFamily};` +
        `letter-spacing:${e.letterSpacing};word-break:${e.wordBreak};overflow-wrap:${e.overflowWrap}`,
      chaveEspelho: ""
    };
    cacheEstilo.set(el, c);
    return c;
  }
  document.addEventListener("focusin", e => {
    if (valido(e.target)) cacheEstilo.delete(e.target);
  }, true);
  addEventListener("resize", () => {
    for (const item of ativas) cacheEstilo.delete(item.el);
  });

  /* posições de todas as letras do lote com UM layout do espelho:
     escreve todos os marcadores, depois lê todos os deslocamentos */
  function posicoes(trabalho, c, r) {
    const { el, valor, indice, caracteres, apagando } = trabalho;
    const area = el instanceof HTMLTextAreaElement;
    const chave = (area ? Math.round(r.width) : 0) + "|" + c.espelhoCss;
    if (c.chaveEspelho !== chave) {
      c.chaveEspelho = chave;
      espelho.style.cssText =
        `width:${area ? r.width + "px" : "max-content"};` +
        `white-space:${area ? "pre-wrap" : "pre"};` + c.espelhoCss;
    }
    const nos = [document.createTextNode(valor.slice(0, indice))];
    const marcadores = [];
    let cursor = indice;
    for (const caractere of caracteres) {
      const m = document.createElement("span");
      m.textContent = caractere;
      marcadores.push(m);
      nos.push(m);
      if (!apagando) {
        cursor += caractere.length;
        nos.push(document.createTextNode(""));
      }
    }
    nos.push(document.createTextNode(
      valor.slice(apagando ? indice : cursor)));
    espelho.replaceChildren(...nos);
    /* única leitura que força layout neste lote */
    const pontos = marcadores.map(m => ({
      x: m.offsetLeft - el.scrollLeft,
      y: m.offsetTop - el.scrollTop
    }));
    if (!area) {
      const conteudo = el.clientHeight - c.padT - c.padB;
      const dy = Math.max(0, (conteudo - c.alturaLinha) / 2);
      let dx = 0;
      if (c.alinhamento === "center" || c.alinhamento === "right" || c.alinhamento === "end") {
        const interno = el.clientWidth - c.padL - c.padR;
        const texto = espelho.getBoundingClientRect().width -
          c.borL - c.borR - c.padL - c.padR;
        const folga = Math.max(0, interno - texto);
        dx = c.alinhamento === "center" ? folga / 2 : folga;
      }
      for (const p of pontos) { p.x += dx; p.y += dy; }
    }
    return pontos;
  }

  function pegarNo() {
    let no = reserva.pop();
    if (!no) {
      const wrap = document.createElement("div");
      const mascara = document.createElement("i");
      mascara.className = "mascara";
      const span = document.createElement("span");
      wrap.append(mascara, span);
      no = { wrap, mascara, span, item: null };
      span.addEventListener("animationend", () => soltar(no));
    }
    return no;
  }
  function soltar(no) {
    if (!no.item) return;
    ativas.delete(no.item);
    no.item = null;
    no.wrap.remove();
    if (reserva.length < 48) reserva.push(no);
  }

  function executar(trabalho) {
    const { el, caracteres, apagando } = trabalho;
    if (!el.isConnected || document.hidden) return;
    const c = estiloDe(el);
    const r = el.getBoundingClientRect();
    const pontos = posicoes(trabalho, c, r);
    /* duração dinâmica: digitação rápida encurta a animação pra letra
       pousar antes da próxima e nunca empilhar camada viva */
    const base = apagando ? 260 : 340;
    const dur = Math.max(apagando ? 140 : 170,
      Math.min(base, Math.round(base * cadencia / 140)));
    const passo = Math.min(14, Math.round(dur / 24));
    caracteres.forEach((caractere, ordem) => {
      if (!caractere.trim()) return;
      while (ativas.size >= 28) soltar(ativas.values().next().value.no);
      const no = pegarNo();
      const atraso = Math.min(ordem * passo, 140);
      /* alterna o nome da animação (entra/entra-b) a cada reuso:
         reinicia sem forçar layout e sem piscar */
      no.alt = !no.alt;
      no.wrap.className = "escrita-letra" + (apagando ? " apagando" : "") +
        (no.alt ? " alt" : "");
      no.wrap.style.cssText =
        `font:${c.fonte};letter-spacing:${c.espacamento};color:${c.cor};` +
        `--escrita-fundo:${c.fundo};--escrita-dur:${dur}ms;` +
        `transform:translate3d(${r.left + pontos[ordem].x}px,${r.top + pontos[ordem].y}px,0)`;
      no.mascara.style.display = apagando ? "none" : "";
      no.mascara.style.animationDelay = atraso + "ms";
      no.span.textContent = caractere;
      no.span.style.animationDelay = atraso + "ms";
      camada.append(no.wrap);
      const item = { el, no, x: pontos[ordem].x, y: pontos[ordem].y };
      no.item = item;
      ativas.add(item);
      /* rede de segurança se animationend não disparar (aba oculta) */
      setTimeout(() => { if (no.item === item) soltar(no); }, dur + atraso + 120);
    });
  }

  function drenar() {
    quadroMarcado = false;
    const trabalhos = fila.splice(0, fila.length);
    for (const t of trabalhos) executar(t);
  }
  function enfileirar(el, inserido, removido, indice) {
    if (mqReduzido.matches || document.hidden || (!inserido && !removido)) return;
    if (el.value.length > 4000) return; /* texto gigante: velocidade manda */
    const agora = performance.now();
    if (ultimoInput) {
      const intervalo = agora - ultimoInput;
      if (intervalo < 600)
        cadencia = cadencia * 0.65 + intervalo * 0.35;
    }
    ultimoInput = agora;
    const apagando = !inserido;
    fila.push({
      el, apagando, indice,
      valor: el.value,
      caracteres: Array.from(apagando ? removido : inserido)
        .slice(0, apagando ? 12 : 28)
    });
    if (!quadroMarcado) {
      quadroMarcado = true;
      requestAnimationFrame(drenar);
    }
  }

  /* rolagem/teclado reposicionam as letras vivas: um rect por campo,
     no máximo uma vez por quadro */
  function reposicionar() {
    if (reposMarcado || !ativas.size) return;
    reposMarcado = true;
    requestAnimationFrame(() => {
      reposMarcado = false;
      const rects = new Map();
      for (const item of [...ativas]) {
        if (!item.el.isConnected) { soltar(item.no); continue; }
        if (!rects.has(item.el)) rects.set(item.el, item.el.getBoundingClientRect());
        const r = rects.get(item.el);
        item.no.wrap.style.transform =
          `translate3d(${r.left + item.x}px,${r.top + item.y}px,0)`;
      }
    });
  }
  document.addEventListener("scroll", reposicionar, true);
  addEventListener("resize", reposicionar);

  const fotografar = el => {
    antes = { el, valor: el.value };
  };
  document.addEventListener("beforeinput", e => {
    if (valido(e.target)) fotografar(e.target);
  }, true);
  document.addEventListener("compositionstart", e => {
    if (valido(e.target)) fotografar(e.target);
  }, true);
  /* apagar nem sempre dispara beforeinput (teclado físico/headless):
     a foto no keydown garante a animação de saída também aí */
  document.addEventListener("keydown", e => {
    if (valido(e.target) &&
        (e.key === "Backspace" || e.key === "Delete" || e.key.length === 1))
      fotografar(e.target);
  }, true);
  document.addEventListener("input", e => {
    const el = e.target;
    if (!valido(el) || e.isComposing) return;
    const foto = antes && antes.el === el ? antes : null;
    antes = null;
    if (!foto) {
      const dados = e.data || "";
      if (dados) enfileirar(el, dados, "",
        Math.max(0, (el.selectionEnd ?? el.value.length) - dados.length));
      return;
    }
    const velho = foto.valor, novo = el.value;
    let prefixo = 0;
    const limite = Math.min(velho.length, novo.length);
    while (prefixo < limite && velho[prefixo] === novo[prefixo]) prefixo++;
    let sufixo = 0;
    while (sufixo < velho.length - prefixo && sufixo < novo.length - prefixo &&
           velho[velho.length - 1 - sufixo] === novo[novo.length - 1 - sufixo]) sufixo++;
    enfileirar(el,
      novo.slice(prefixo, novo.length - sufixo),
      velho.slice(prefixo, velho.length - sufixo),
      prefixo);
  }, true);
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
      : `<div class="tk-vazio"><div class="tk-vazio-circulo">✓</div><p>${tarefaBusca ? "Nenhum resultado." : "Nada por aqui."}</p><span>${tarefaBusca ? "Tente outra busca." : "Toque nos três pontos para criar."}</span></div>`}
    <div class="tk-secundarias">
      <button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button>
      ${tarefaVista !== "concluidas" ? `<button id="t-concluidas">${mostrarConcluidas ? "Ocultar concluídas" : "Concluídas"}</button>` : ""}
      ${"Notification" in window && Notification.permission === "default" ? `<button id="t-avisos">Lembretes</button>` : ""}
    </div>
    <button class="tk-fab acesso-rapido" id="t-nova" aria-label="Nova tarefa">${iconeTresPontos()}</button>`;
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

    folhaAoMaximizar = () => {
      const voltar = () => {
        if (aoMudar) aoMudar();
        if (tarefas().some(x => x.id === id)) abrirDetalheTarefa(id, aoMudar);
      };
      abrirTarefa(id, {}, voltar, voltar);
    };
    folha.classList.add("tem-maximizar");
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
    <button class="tk-fab acesso-rapido" id="h-adicionar" aria-label="Novo hábito">${iconeTresPontos()}</button>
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

/* finanças: módulo completo abaixo; Objetivos na coleção própria. */
const brl = v => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parseValor = txt => { const t = String(txt).trim(); return parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); };
function objetivos() {
  const l = store.get("objetivos", []);
  return (Array.isArray(l) ? l : []).filter(o => o && typeof o === "object")
    .map(o => ({ id: o.id || uid(), nome: String(o.nome ?? ""), meta: Number(o.meta) || 0,
      guardado: Number(o.guardado) || 0,
      dataAlvo: /^\d{4}-\d{2}-\d{2}$/.test(o.dataAlvo || "") ? o.dataAlvo : "" }));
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
            <div class="quando">R$ ${brl(o.guardado)} de R$ ${brl(o.meta)}${falta > 0 ? ` · faltam R$ ${brl(falta)}` : " · meta atingida"}${(() => {
              if (!o.dataAlvo || falta <= 0) return "";
              const meses = Math.max(1, Math.ceil(
                (new Date(o.dataAlvo + "T12:00:00") - new Date()) / (30.44 * 864e5)));
              return " · até " + o.dataAlvo.slice(8, 10) + "/" + o.dataAlvo.slice(5, 7) +
                "/" + o.dataAlvo.slice(0, 4) + " · R$ " + brl(falta / meses) + "/mês";
            })()}</div>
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
    </div>
    <div class="form">
      <div><label for="o-nome">Nome</label><input id="o-nome" autocomplete="off"></div>
      <div><label for="o-meta">Meta</label><input id="o-meta" inputmode="decimal" autocomplete="off" placeholder="0,00"></div>
      <div><label for="o-guardado">Valor guardado</label><input id="o-guardado" inputmode="decimal" autocomplete="off" placeholder="0,00"></div>
      <div><label for="o-data">Data pretendida (opcional)</label><input id="o-data" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa"></div>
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
      lista.push({ id: uid(), nome, meta, guardado,
        dataAlvo: finParseData($("#o-data").value) });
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
let finCatTipo = "despesa"; /* categorias: despesa | receita */
let finBuscaResumo = "";
const FIN_BLOCOS = [
  ["busca", "Busca", true], ["visao", "Visão geral", true],
  ["pendentes", "Pendentes", true], ["contas", "Contas", true],
  ["orcamentos", "Orçamentos", true], ["receitas-despesas", "Receitas e despesas", true],
  ["ultimas-despesas", "Últimas despesas", true], ["indicadores", "Indicadores", true],
  ["cotacoes", "Cotações", true], ["objetivos", "Objetivos", false],
  ["ultimas-transacoes", "Últimas transações", false],
  ["projecao", "Projeção", false], ["detalhamento", "Detalhamento", false]
];
function finBlocosConfig(cfg) {
  const salvos = Array.isArray(cfg.blocos) ? cfg.blocos : [];
  const ordem = [];
  for (const b of salvos) {
    const def = FIN_BLOCOS.find(x => x[0] === b.id);
    if (def && !ordem.some(x => x.id === b.id))
      ordem.push({ id: b.id, ligado: typeof b.ligado === "boolean" ? b.ligado : def[2] });
  }
  for (const [id, , ligado] of FIN_BLOCOS)
    if (!ordem.some(x => x.id === id)) ordem.push({ id, ligado });
  return ordem;
}
const FIN_CORES = ["#ffffff", "#34d399", "#f87171", "#fbbf24", "#60a5fa", "#a78bfa", "#f472b6", "#fb923c"];
const FIN_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function financas() {
  const f = store.get("financas", null);
  const base = { contas: [], transacoes: [], categorias: [], orcamentos: [], investimentos: [],
    planejamento: { receitaMensal: 0, poupancaPct: 0, alertaPct: 80 },
    configResumo: { privadoSegurar: true, privadoAtivo: false,
      mostrarPorcentagem: false, considerarSaldoInicial: true,
      acumularFuturo: true, exibirInicialPrevisto: true,
      orcamentosNoPrevisto: true, deduzOrcamentosMarcados: true,
      mostrarGrafico: true, mostrarEixo: true, periodoGrafico: "dias-mes",
      mostrarVencimento: true, apenasVariaveis: false } };
  if (!f || typeof f !== "object") return base;
  const arr = k => (Array.isArray(f[k]) ? f[k].filter(x => x && typeof x === "object") : []);
  return {
    contas: arr("contas").map(c => ({ id: c.id || uid(), nome: String(c.nome ?? ""),
      tipo: String(c.tipo || "Corrente"), logo: String(c.logo || ""),
      saldoInicial: Number(c.saldoInicial) || 0,
      incluirResumo: c.incluirResumo !== false })),
    investimentos: arr("investimentos").map(i => ({ id: i.id || uid(),
      contaId: String(i.contaId || ""),
      valorAtual: Number(i.valorAtual) || 0 })),
    transacoes: arr("transacoes").map(t => ({ id: t.id || uid(),
      tipo: ["receita", "transferencia"].includes(t.tipo) ? t.tipo : "despesa",
      descricao: String(t.descricao ?? ""), valor: Math.abs(Number(t.valor) || 0),
      data: /^\d{4}-\d{2}-\d{2}$/.test(t.data || "") ? t.data : diaChave(),
      contaId: String(t.contaId || ""), contaDestinoId: String(t.contaDestinoId || ""),
      categoriaId: String(t.categoriaId || ""),
      status: t.status === "pendente" ? "pendente" : "efetivada",
      tags: Array.isArray(t.tags) ? t.tags.map(String).filter(Boolean) : [],
      recorrente: !!t.recorrente,
      cupom: (t.cupom && typeof t.cupom === "object") ? t.cupom : null })),
    categorias: arr("categorias").map(c => ({ id: c.id || uid(), nome: String(c.nome ?? ""),
      tipo: c.tipo === "receita" ? "receita" : "despesa",
      paiId: String(c.paiId || ""), cor: FIN_CORES.includes(c.cor) ? c.cor : "#ffffff",
      arquivada: !!c.arquivada })),
    orcamentos: arr("orcamentos").map(o => ({ id: o.id || uid(),
      categoriaId: String(o.categoriaId || ""), limite: Math.abs(Number(o.limite) || 0),
      deduzirPrevisto: !!o.deduzirPrevisto })),
    planejamento: {
      receitaMensal: Math.abs(Number(f.planejamento?.receitaMensal) || 0),
      poupancaPct: Math.min(100, Math.abs(Number(f.planejamento?.poupancaPct) || 0)),
      alertaPct: Math.min(100, Math.abs(Number(f.planejamento?.alertaPct) || 80)) || 80
    },
    configResumo: (() => {
      const c = (f.configResumo && typeof f.configResumo === "object") ? f.configResumo : {};
      const bool = (k, padrao) => typeof c[k] === "boolean" ? c[k] : padrao;
      return {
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
        blocos: Array.isArray(c.blocos) ? c.blocos : []
      };
    })()
  };
}
function salvarFinancas(f) { store.set("financas", f); }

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
const finTransMes = (f, mes) => f.transacoes.filter(t => t.data.slice(0, 7) === mes);
function finTotais(lista, incluirPendentes = false) {
  let receita = 0, despesa = 0;
  for (const t of lista) {
    if (t.tipo === "transferencia") continue;
    if (!incluirPendentes && t.status === "pendente") continue;
    (t.tipo === "receita" ? receita += t.valor : despesa += t.valor);
  }
  return { receita, despesa, balanco: receita - despesa };
}
const finPendentes = f => f.transacoes.filter(t => t.status === "pendente");
/* previsto no fim do mês em foco: saldo atual + pendentes até lá
   (acumularFuturo desligado: só as pendentes do próprio mês).
   Orçamentos marcados deduzem o restante do teto, se configurado. */
function finSaldoPrevistoMes(f, mes) {
  const cfg = f.configResumo;
  const fimMes = mes + "-31";
  let previsto = finSaldoTotal(f) + finPendentes(f)
    .filter(t => cfg.acumularFuturo ? t.data <= fimMes : t.data.slice(0, 7) === mes)
    .reduce((s, t) => {
      if (t.tipo === "transferencia") return s;
      return s + (t.tipo === "receita" ? t.valor : -t.valor);
    }, 0);
  if (cfg.orcamentosNoPrevisto && cfg.deduzOrcamentosMarcados) {
    previsto -= f.orcamentos.filter(o => o.deduzirPrevisto)
      .reduce((s, o) => s + Math.max(0, o.limite - finGastoCategoria(f, o.categoriaId, mes)), 0);
  }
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
/* Nome que a sugestão preenche ao digitar a conta e termos de busca.
   Ex.: digitar "ita" mostra o ícone com "Banco Itaú" embaixo do campo. */
const FIN_CONTA_SUGESTOES = {
  itau: ["Banco Itaú", "banco itau"],
  ion: ["Íon Itaú", "ion itau investimentos"],
  nubank: ["Nubank", "nubank nu"],
  inter: ["Inter", "banco inter"],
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
  return f.transacoes.reduce((s, t) => {
    if (!incluirPendentes && t.status === "pendente") return s;
    if (t.tipo === "transferencia") {
      if (t.contaId === contaId) return s - t.valor;
      if (t.contaDestinoId === contaId) return s + t.valor;
      return s;
    }
    if (t.contaId !== contaId) return s;
    return s + (t.tipo === "receita" ? t.valor : -t.valor);
  }, 0);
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
function finSaldoTotal(f, incluirPendentes = false) {
  const contas = f.contas.filter(c => c.incluirResumo)
    .reduce((s, c) => s + c.saldoInicial + finMovimentoConta(f, c.id, incluirPendentes), 0);
  const semConta = f.transacoes
    .filter(t => !t.contaId && t.tipo !== "transferencia" &&
      (incluirPendentes || t.status !== "pendente"))
    .reduce((s, t) => s + (t.tipo === "receita" ? t.valor : -t.valor), 0);
  return contas + semConta;
}
const finContaNome = (f, id) => (f.contas.find(c => c.id === id) || {}).nome || "";
/* saldo no início do mês em foco: saldos iniciais + efetivadas anteriores */
function finSaldoInicialMes(f, mes) {
  const contas = f.configResumo.considerarSaldoInicial
    ? f.contas.filter(c => c.incluirResumo).reduce((s, c) => s + c.saldoInicial, 0) : 0;
  const idsResumo = new Set(f.contas.filter(c => c.incluirResumo).map(c => c.id));
  const antes = f.transacoes
    .filter(t => t.data.slice(0, 7) < mes && t.status !== "pendente")
    .reduce((s, t) => {
      if (t.tipo === "transferencia") {
        if (idsResumo.has(t.contaId) && !idsResumo.has(t.contaDestinoId)) return s - t.valor;
        if (idsResumo.has(t.contaDestinoId) && !idsResumo.has(t.contaId)) return s + t.valor;
        return s;
      }
      if (t.contaId && !idsResumo.has(t.contaId)) return s;
      return s + (t.tipo === "receita" ? t.valor : -t.valor);
    }, 0);
  return contas + antes;
}
/* saldo de cada dia do mês: acumulado das efetivadas a partir do inicial */
function finSaldoDiario(f, mes) {
  const [a, m] = mes.split("-").map(Number);
  const diasNoMes = new Date(a, m, 0).getDate();
  const idsResumo = new Set(f.contas.filter(c => c.incluirResumo).map(c => c.id));
  let saldo = finSaldoInicialMes(f, mes);
  return Array.from({ length: diasNoMes }, (_, i) => {
    const dia = mes + "-" + String(i + 1).padStart(2, "0");
    for (const t of f.transacoes.filter(t => t.data === dia &&
        (t.status !== "pendente" || dia > diaChave()) &&
        (!f.configResumo.apenasVariaveis || !t.recorrente))) {
      if (t.tipo === "transferencia") {
        if (idsResumo.has(t.contaId) && !idsResumo.has(t.contaDestinoId)) saldo -= t.valor;
        else if (idsResumo.has(t.contaDestinoId) && !idsResumo.has(t.contaId)) saldo += t.valor;
      } else if (!t.contaId || idsResumo.has(t.contaId)) {
        saldo += t.tipo === "receita" ? t.valor : -t.valor;
      }
    }
    return { dia: i + 1, saldo };
  });
}
function finCategoriaNome(f, id) {
  const c = f.categorias.find(x => x.id === id);
  if (!c) return "";
  const pai = c.paiId ? f.categorias.find(x => x.id === c.paiId) : null;
  return pai ? pai.nome + " › " + c.nome : c.nome;
}
/* gasto do mês numa categoria, somando as subcategorias (Mobills) */
function finGastoCategoria(f, categoriaId, mes) {
  const ids = new Set([categoriaId,
    ...f.categorias.filter(c => c.paiId === categoriaId).map(c => c.id)]);
  return finTransMes(f, mes)
    .filter(t => t.tipo === "despesa" && t.status !== "pendente" && ids.has(t.categoriaId))
    .reduce((s, t) => s + t.valor, 0);
}
const finValorHTML = (v, tipo) =>
  `<span class="fin-valor ${tipo || (v < 0 ? "despesa" : "")}">${v < 0 ? "−" : tipo === "receita" ? "+" : ""}R$ ${brl(Math.abs(v))}</span>`;

function finTopo(titulo, sub = "") {
  return `<div class="kick">Finanças</div>
    <h1 class="big titulo">${titulo}</h1>
    ${sub ? `<p class="fin-sub">${sub}</p>` : ""}`;
}
function finMesNavHTML() {
  const mes = finMesFoco();
  return `<div class="fin-mes-nav">
    <button data-fin-mes="-1" aria-label="Mês anterior">${iconeSeta("esquerda")}</button>
    <span>${finMesNome(mes)}</span>
    <button data-fin-mes="1" aria-label="Próximo mês">${iconeSeta("direita")}</button>
  </div>`;
}
function ligarFinMesNav(aoMudar) {
  app.querySelectorAll("[data-fin-mes]").forEach(b =>
    b.addEventListener("click", () => {
      vibrar("leve");
      finMes = finSomarMes(finMesFoco(), Number(b.dataset.finMes));
      aoMudar();
    }));
}
function finCupomSelosHTML(t){
  if(!t.cupom)return "";
  const selos=[];
  if(t.cupom.cpfNaNota)selos.push('<span class="fin-selo cpf">CPF na nota</span>');
  selos.push(t.cupom.estado==="pendente"
    ? '<span class="fin-selo pendente">Nota pendente</span>'
    : '<span class="fin-selo lida">Nota lida</span>');
  return '<span class="fin-selos">'+selos.join("")+'</span>';
}
function finTransacaoItemHTML(f, t, idx) {
  const contas = t.tipo === "transferencia"
    ? [finContaNome(f, t.contaId), finContaNome(f, t.contaDestinoId)].filter(Boolean).join(" → ")
    : finContaNome(f, t.contaId);
  const detalhe = [finDataBR(t.data),
    t.tipo === "transferencia" ? "Transferência" : finCategoriaNome(f, t.categoriaId),
    contas, t.status === "pendente" ? "pendente" : "",
    t.recorrente ? "recorrente" : "", ...(t.tags || []).map(x => "#" + x)]
    .filter(Boolean).join(" · ");
  const rotulo = t.tipo === "transferencia" ? "Transferência"
    : t.tipo === "receita" ? "Receita" : "Despesa";
  return `<button class="item fin-item" style="--i:${idx}" data-fin-transacao="${t.id}">
    <span class="fin-item-texto"><span class="nome">${esc(t.descricao || rotulo)}</span>
    <span class="quando">${esc(detalhe)}</span>${finCupomSelosHTML(t)}</span>
    ${t.tipo === "transferencia"
      ? `<span class="fin-valor">R$ ${brl(t.valor)}</span>`
      : finValorHTML(t.tipo === "receita" ? t.valor : -t.valor, t.tipo)}
  </button>`;
}
function ligarFinTransacoes(f, aoMudar) {
  app.querySelectorAll("[data-fin-transacao]").forEach(el =>
    el.addEventListener("click", () => abrirFormTransacao(el.dataset.finTransacao, aoMudar)));
}
const finVoltarHome = `<div class="acoes"><button id="voltar-home">${iconeSeta("esquerda")}<span>Home</span></button></div>`;
function ligarVoltarHome() {
  const b = $("#voltar-home");
  if (b) b.addEventListener("click", () => { location.hash = "#/home"; });
}

/* ---------- Resumo ---------- */
async function finAtualizarMercado() {
  const anterior = store.get("mercado", null) || {};
  const dados = { ts: Date.now(), indicadores: { ...(anterior.indicadores || {}) },
    cotacoes: { ...(anterior.cotacoes || {}) } };
  const bcb = async codigo => {
    const r = await fetch("https://api.bcb.gov.br/dados/serie/bcdata.sgs." +
      codigo + "/dados/ultimos/1?formato=json");
    if (!r.ok) throw new Error("bcb " + codigo);
    const j = await r.json();
    return { valor: parseFloat(j[0].valor), data: j[0].data };
  };
  const tarefas = [
    ["indicadores", "selic", () => bcb(432)],
    ["indicadores", "cdi", () => bcb(4389)],
    ["indicadores", "ipca", () => bcb(13522)],
    ["indicadores", "dolar", () => bcb(1)],
    ["indicadores", "salario", () => bcb(1619)],
    ["cotacoes", "moedas", async () => {
      const r = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL,BTC-BRL");
      if (!r.ok) throw new Error("awesome");
      const j = await r.json();
      const item = k => ({ valor: parseFloat(j[k].bid),
        variacao: parseFloat(j[k].pctChange), data: j[k].create_date });
      return { dolar: item("USDBRL"), euro: item("EURBRL"), bitcoin: item("BTCBRL") };
    }],
    ["cotacoes", "ibovespa", async () => {
      const r = await fetch("https://brapi.dev/api/quote/%5EBVSP");
      if (!r.ok) throw new Error("brapi");
      const j = await r.json();
      const q = j.results && j.results[0];
      if (!q) throw new Error("brapi vazio");
      return { valor: q.regularMarketPrice, variacao: q.regularMarketChangePercent,
        data: q.regularMarketTime };
    }]
  ];
  const resultados = await Promise.allSettled(tarefas.map(t => t[2]()));
  let algum = false;
  resultados.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    algum = true;
    const [grupo, chave] = tarefas[i];
    if (chave === "moedas") Object.assign(dados.cotacoes, r.value);
    else dados[grupo][chave] = r.value;
    if (chave === "ibovespa") dados.indicadores.ibovespa = r.value;
  });
  if (algum) store.set("mercado", dados);
  return algum ? dados : anterior;
}
function finMercadoHTML(grupo) {
  const m = store.get("mercado", null);
  const pct = v => v === undefined || v === null || isNaN(v) ? ""
    : ` <span class="${v < 0 ? "despesa" : "receita"}">${v >= 0 ? "+" : ""}${brl(v)}%</span>`;
  const linha = (rotulo, item, formato) => `<div class="item">
    <div><div class="nome">${rotulo}</div>
    <div class="quando">${item && item.data ? esc(String(item.data).slice(0, 16)) : "aguardando atualização"}</div></div>
    <span class="fin-valor">${item ? formato(item.valor) + pct(item.variacao) : "—"}</span></div>`;
  if (grupo === "indicadores") {
    const i = (m && m.indicadores) || {};
    return `<div class="lista">
      ${linha("Selic", i.selic, v => brl(v) + "% a.a.")}
      ${linha("CDI", i.cdi, v => brl(v) + "% a.a.")}
      ${linha("IPCA 12 meses", i.ipca, v => brl(v) + "%")}
      ${linha("Dólar", i.dolar, v => "R$ " + brl(v))}
      ${linha("Ibovespa", i.ibovespa, v => brl(v) + " pts")}
      ${linha("Salário mínimo", i.salario, v => "R$ " + brl(v))}
    </div><p class="fin-sub">Fonte: Banco Central (SGS) e B3 via brapi.</p>`;
  }
  const c = (m && m.cotacoes) || {};
  return `<div class="lista">
    ${linha("Dólar", c.dolar, v => "R$ " + brl(v))}
    ${linha("Euro", c.euro, v => "R$ " + brl(v))}
    ${linha("Bitcoin", c.bitcoin, v => "R$ " + brl(v))}
    ${linha("Ibovespa", c.ibovespa, v => brl(v) + " pts")}
  </div><p class="fin-sub">Fonte: AwesomeAPI e B3 via brapi.</p>`;
}
/* gráfico de linha do saldo: área branca descendo, passado sólido,
   futuro pontilhado até o previsto — fora de card, direto na página */
function finGraficoLinhaHTML(f, mes, grande = false) {
  const cfg = f.configResumo;
  let diario = finSaldoDiario(f, mes);
  const previsto = finSaldoPrevistoMes(f, mes);
  if (mes >= finMesAtual() && diario.length)
    diario[diario.length - 1] = { ...diario[diario.length - 1], saldo: previsto };
  const ehMesAtual = mes === finMesAtual();
  const hojeDia = ehMesAtual ? new Date().getDate() : (mes < finMesAtual() ? diario.length : 0);
  if (!grande) {
    const inicio = Math.max(0, Math.min(hojeDia - 6, diario.length - 9));
    diario = diario.slice(inicio, inicio + 9);
  }
  const valores = diario.map(d => d.saldo).concat([previsto]);
  let min = Math.min(...valores), max = Math.max(...valores);
  const amplitude = max - min;
  const amplitudeMinima = Math.max(1,
    Math.max(Math.abs(min), Math.abs(max)) * 0.08);
  if (amplitude < amplitudeMinima) {
    /* Saldo parado não vira retângulo colado no topo: a linha fica
       na faixa visual do mockup, com a área branca descendo abaixo. */
    const centro = (min + max) / 2;
    min = centro - amplitudeMinima * 0.62;
    max = centro + amplitudeMinima * 0.38;
  } else {
    max += amplitude * 0.32;
    min -= amplitude * 0.08;
  }
  const W = 386, H = grande ? 210 : 132, pad = grande ? 8 : 4;
  const x = i => pad + i * (W - pad * 2) / Math.max(1, diario.length - 1);
  const y = v => 10 + (1 - (v - min) / (max - min)) * (H - 26);
  const ptsBrutos = diario.map((d, i) => [x(i), y(d.saldo)]);
  /* O saldo diário é uma escada (fica parado e pula no lançamento).
     A linha do mockup é uma curva: suaviza os degraus com uma média
     ponderada dos dias vizinhos, mantendo início e previsto exatos. */
  const sigma = grande ? 1.5 : 1.55;
  const idxHoje = Math.max(0, diario.findIndex(d => d.dia === hojeDia));
  const pts = ptsBrutos.map((pt, i) => {
    if (i === 0 || i === ptsBrutos.length - 1) return pt;
    let soma = 0, pesos = 0;
    for (let j = Math.max(0, i - 4); j <= Math.min(ptsBrutos.length - 1, i + 4); j++) {
      const peso = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma));
      soma += ptsBrutos[j][1] * peso;
      pesos += peso;
    }
    let ySuave = soma / pesos;
    /* No Resumo, o futuro é previsão até o fim do mês: desce em curva
       do saldo de hoje ao previsto, sem penhasco no dia do vencimento. */
    if (!grande && i > idxHoje && idxHoje < ptsBrutos.length - 1) {
      const t = (i - idxHoje) / (ptsBrutos.length - 1 - idxHoje);
      const curva = t * t * (3 - 2 * t);
      const yPrevisto = ptsBrutos[idxHoje][1] +
        (ptsBrutos[ptsBrutos.length - 1][1] - ptsBrutos[idxHoje][1]) * curva;
      ySuave = ySuave * 0.3 + yPrevisto * 0.7;
    }
    return [pt[0], ySuave];
  });
  /* Catmull-Rom → Bézier usando os vizinhos reais de cada trecho,
     inclusive na emenda passado/futuro: nada de platô nem quina. */
  const suave = (inicio, fim) => {
    if (fim <= inicio) return `M${pts[inicio][0].toFixed(1)} ${pts[inicio][1].toFixed(1)}`;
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
  };
  const area = suave(0, pts.length - 1) +
    ` L${x(diario.length - 1).toFixed(1)} ${H} L${x(0).toFixed(1)} ${H} Z`;
  const rotulos = grande
    ? diario.filter((d, i) => i === 0 || i === diario.length - 1 ||
        d.dia === hojeDia || d.dia % 7 === 0)
    : [0, 2, 4, 6, diario.length - 1]
        .filter((i, pos, lista) => i >= 0 && i < diario.length && lista.indexOf(i) === pos)
        .map(i => diario[i]);
  return `<svg class="fin-linha-svg" viewBox="0 0 ${W} ${H}" fill="none"
      role="img" aria-label="Gráfico do saldo de ${finMesNome(mes)}">
    <defs><linearGradient id="fin-area-${grande ? "g" : "r"}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".30"/>
      <stop offset=".48" stop-color="#fff" stop-opacity=".10"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient></defs>
    <path class="fin-linha-area" d="${area}" fill="url(#fin-area-${grande ? "g" : "r"})"/>
    ${idxHoje < pts.length - 1 ? `<path class="fin-linha-futuro" d="${suave(idxHoje, pts.length - 1)}"
      stroke="#8a8a8a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1 7"/>` : ""}
    <path class="fin-linha-passado" pathLength="1" d="${suave(0, idxHoje)}" stroke="#fff"
      stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    ${hojeDia ? `<circle class="fin-linha-hoje-anel" cx="${pts[idxHoje][0].toFixed(1)}"
      cy="${pts[idxHoje][1].toFixed(1)}" r="11" stroke="#fff" stroke-opacity=".3"/>
    <circle class="fin-linha-hoje" cx="${pts[idxHoje][0].toFixed(1)}"
      cy="${pts[idxHoje][1].toFixed(1)}" r="5" fill="#fff"/>` : ""}
    <circle cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}"
      r="4" fill="#000" stroke="#aaa" stroke-width="2"/>
  </svg>
  ${(!grande || cfg.mostrarEixo) ? `<div class="fin-linha-datas">${rotulos.map(d =>
    `<span>${String(d.dia).padStart(2, "0")}/${mes.slice(5, 7)}</span>`).join("")}</div>` : ""}`;
}
const finSaldoGrandeHTML = (v, privado) => {
  if (privado) return `<span class="fin-saldo-moeda">R$</span><span class="fin-saldo-inteiro">•••</span>`;
  const txt = brl(Math.abs(v)), [inteiro, centavos] = txt.split(",");
  return `<span class="fin-saldo-moeda">${v < 0 ? "−" : ""}R$</span>` +
    `<span class="fin-saldo-inteiro">${inteiro}</span>` +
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
  app.innerHTML = `
    <div class="fin-resumo-topo">
      <span aria-hidden="true"></span>
      <div class="fin-resumo-mes">
        <button data-fin-mes="-1" aria-label="Mês anterior">‹</button>
        <strong>${nomeMes[0].toUpperCase() + nomeMes.slice(1)}</strong>
        <button data-fin-mes="1" aria-label="Próximo mês">›</button>
      </div>
    </div>
    <h1 class="fin-resumo-titulo">Resumo.</h1>
    <div class="fin-saldo-bloco" id="fin-saldo-bloco"
      ${cfg.privadoSegurar ? `title="Segure para ${cfg.privadoAtivo ? "mostrar" : "ocultar"} o saldo"` : ""}>
      <div class="fin-resumo-rotulo">Saldo agora</div>
      <div class="fin-saldo-grande ${saldo < 0 ? "negativo" : ""}">${finSaldoGrandeHTML(saldo, cfg.privadoAtivo)}</div>
      <div class="fin-previsto-linha">
        <span>Previsto</span>
        <strong class="${previsto < 0 ? "negativo" : ""}">${mascara(previsto)}</strong>
      </div>
    </div>
    <button class="fin-grafico-resumo" id="fin-grafico-resumo"
        aria-label="Abrir página de gráficos">
        ${finGraficoLinhaHTML(f, mes)}
      </button>
    <section class="fin-contas-resumo">
      <h2>Contas</h2>
      ${f.contas.length
        ? f.contas.map((c, i) => `
          <button class="fin-conta-resumo" style="--i:${i}" data-fin-conta-resumo="${c.id}">
            ${finLogoHTML(c)}
            <span class="fin-conta-nome">${esc(c.nome)}</span>
            <strong>${mascara(finSaldoConta(f, c))}</strong>
          </button>`).join("")
        : `<div class="fin-resumo-vazio">Nenhuma conta cadastrada.</div>
           <button class="fin-botao-claro" id="fin-contas-padrao">
             Criar Minha Conta Corrente, Investimentos e Minha Carteira</button>`}
    </section>
    <div class="fin-resumo-rodape">
      <button class="fin-resumo-mais acesso-rapido" id="fin-nova-transacao"
        aria-label="Adicionar receita, despesa ou transferência"
        aria-haspopup="menu" aria-expanded="false">${iconeTresPontos()}</button>
    </div>`;
  ligarFinMesNav(telaFinResumo);
  $("#fin-grafico-resumo").addEventListener("click", () => {
    vibrar("leve");
    location.hash = "#/financas/graficos";
  });
  if (cfg.privadoSegurar) {
    const bloco = $("#fin-saldo-bloco");
    let timer = null;
    const comecar = () => {
      timer = setTimeout(() => {
        const atual = financas();
        atual.configResumo.privadoAtivo = !atual.configResumo.privadoAtivo;
        salvarFinancas(atual);
        vibrar("medio");
        telaFinResumo();
      }, 500);
    };
    const cancelar = () => clearTimeout(timer);
    bloco.addEventListener("pointerdown", comecar);
    bloco.addEventListener("pointerup", cancelar);
    bloco.addEventListener("pointerleave", cancelar);
    bloco.addEventListener("pointercancel", cancelar);
  }
  app.querySelectorAll("[data-fin-conta-resumo]").forEach(b =>
    b.addEventListener("click", () => abrirFormConta(b.dataset.finContaResumo, telaFinResumo)));
  const contasPadrao = $("#fin-contas-padrao");
  if (contasPadrao) contasPadrao.addEventListener("click", () => {
    const atual = financas();
    for (const [nome, tipo] of [["Minha Conta Corrente", "Corrente"],
        ["Investimentos", "Outro"], ["Minha Carteira", "Dinheiro"]]) {
      if (!atual.contas.some(c => c.nome.toLowerCase() === nome.toLowerCase()))
        atual.contas.push({ id: uid(), nome, tipo, saldoInicial: 0, incluirResumo: true });
    }
    salvarFinancas(atual);
    toast("Contas criadas.", "Minha Conta Corrente, Investimentos e Minha Carteira, zeradas.");
    telaFinResumo();
  });
  $("#fin-nova-transacao").addEventListener("click", e =>
    abrirOpcoesNovaTransacao(telaFinResumo, e.currentTarget));
}
/* teclado de valor próprio nos pop-ups de Finanças/Objetivos:
   tocar no campo abre o teclado do Synapse, dígitos viram centavos,
   sem teclado do sistema e sem foco automático */
function ligarTecladoValor() {
  document.addEventListener("click", e => {
    const input = e.target.closest('input[inputmode="decimal"]');
    if (!input || /poupanca|alerta/.test(input.id)) return;
    if (input.dataset.tecladoValor) return;
    input.dataset.tecladoValor = "1";
    input.readOnly = true;
    input.blur();
    let centavos = Math.round((parseValor(input.value) || 0) * 100);
    let comecou = false;
    const painel = document.createElement("div");
    painel.className = "fin-valor-teclado";
    painel.innerHTML = `<div class="fin-valor-display" aria-live="polite"></div>
      <div class="horario-teclado" role="group" aria-label="Teclado de valor">
      ${["1","2","3","4","5","6","7","8","9","00","0","apagar"].map((t, i) =>
        t === "apagar"
          ? `<button type="button" class="horario-tecla apagar" data-valor-tecla="apagar" style="--i:${i}" aria-label="Apagar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/><path d="m12 9.5 5 5M17 9.5l-5 5"/></svg></button>`
          : `<button type="button" class="horario-tecla" data-valor-tecla="${t}" style="--i:${i}">${t}</button>`).join("")}
      </div>
      <button type="button" class="fin-valor-ok" data-valor-tecla="ok">OK</button>`;
    input.closest("div").after(painel);
    const display = painel.querySelector(".fin-valor-display");
    const desenhar = animar => {
      const txt = brl(centavos / 100), [inteiro, cents] = txt.split(",");
      display.innerHTML = `<span class="fin-saldo-moeda">R$</span>` +
        `<span class="fin-valor-inteiro">${inteiro}</span>` +
        `<span class="fin-saldo-centavos">,${cents}</span>`;
      if (animar) {
        display.classList.remove("troca", "sobe", "desce"); void display.offsetWidth;
        display.classList.add("troca", animar === "desce" ? "desce" : "sobe");
      }
      input.value = centavos ? txt : "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    desenhar(false);
    painel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    painel.addEventListener("click", ev => {
      const b = ev.target.closest("[data-valor-tecla]");
      if (!b) return;
      const t = b.dataset.valorTecla;
      vibrar("tecla");
      if (t === "ok") {
        painel.classList.add("saindo");
        setTimeout(() => { painel.remove(); delete input.dataset.tecladoValor; }, 220);
        return;
      }
      if (!comecou) { centavos = 0; comecou = true; }
      if (t === "apagar") centavos = Math.floor(centavos / 10);
      else centavos = Math.min(999999999, centavos * (t === "00" ? 100 : 10) + Number(t));
      desenhar(t === "apagar" ? "desce" : "sobe");
    });
  });
}
ligarTecladoValor();
function abrirProjecaoResumo() {
  const f = financas();
  const mes = finMesFoco();
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Resumo</div>
      <div class="folha-titulo">Projeção.</div></div>
    </div>
    <p class="fin-sub">Saldo previsto no fim de cada mês, com as pendentes
      e os orçamentos marcados.</p>
    <div class="lista">${Array.from({ length: 6 }, (_, i) => finSomarMes(mes, i))
      .map((m, i) => `<div class="item" style="--i:${i}">
        <div><div class="nome">${finMesNome(m)}</div>
        <div class="quando">receitas pendentes R$ ${brl(finTotais(finTransMes(f, m), true).receita - finTotais(finTransMes(f, m)).receita)} ·
          despesas pendentes R$ ${brl(finTotais(finTransMes(f, m), true).despesa - finTotais(finTransMes(f, m)).despesa)}</div></div>
        <span class="fin-valor">R$ ${brl(finSaldoPrevistoMes(f, m))}</span></div>`).join("")}
    </div>`);
}
function abrirDetalhamentoResumo() {
  const f = financas();
  const mes = finMesFoco();
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Resumo</div>
      <div class="folha-titulo">Detalhamento.</div></div>
    </div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Despesas por categoria</span></div>
      ${finBarrasCategoriaHTML(finPorCategoria(f, mes, "despesa"), "despesa")}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Receitas por categoria</span></div>
      ${finBarrasCategoriaHTML(finPorCategoria(f, mes, "receita"), "receita")}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Saldo por conta</span></div>
      <div class="lista">${f.contas.map((c, i) => `
        <div class="item fin-item" style="--i:${i}">${finLogoHTML(c)}<div class="fin-item-texto"><div class="nome">${esc(c.nome)}</div>
        <div class="quando">atual R$ ${brl(finSaldoConta(f, c))}</div></div>
        <span class="fin-valor">previsto R$ ${brl(finSaldoPrevistoConta(f, c))}</span></div>`).join("")}
      </div></div>`);
}
function abrirMercadoFolha(grupo) {
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Resumo</div>
      <div class="folha-titulo">${grupo === "indicadores" ? "Indicadores." : "Cotações."}</div></div>
    </div>
    <div id="fin-mercado-folha">${finMercadoHTML(grupo)}</div>
    <button class="fin-botao-claro" id="fin-mercado-atualizar">Atualizar</button>`, () => {
    const atualizar = () => finAtualizarMercado().then(() => {
      const el = $("#fin-mercado-folha");
      if (el) el.innerHTML = finMercadoHTML(grupo);
    }).catch(() => toast("Sem conexão para atualizar."));
    $("#fin-mercado-atualizar").addEventListener("click", atualizar);
    atualizar();
  });
}
function abrirCalculadora() {
  let expressao = "";
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças</div>
      <div class="folha-titulo">Calculadora.</div></div>
    </div>
    <div class="fin-calc-display" id="fin-calc-display">0</div>
    <div class="fin-calc-teclado">
      ${["C", "(", ")", "%", "7", "8", "9", "/", "4", "5", "6", "*",
         "1", "2", "3", "-", "0", ",", "=", "+"].map((t, i) =>
        `<button data-calc="${t}" style="--i:${i}" class="${t === "=" ? "igual" : ""}">${t === "*" ? "×" : t === "/" ? "÷" : t}</button>`).join("")}
    </div>`, () => {
    const display = $("#fin-calc-display");
    folhaConteudo.querySelectorAll("[data-calc]").forEach(b =>
      b.addEventListener("click", () => {
        const t = b.dataset.calc;
        vibrar("leve");
        if (t === "C") expressao = "";
        else if (t === "=") {
          const limpa = expressao.replace(/,/g, ".").replace(/%/g, "/100");
          if (/^[0-9+\-*/(). ]+$/.test(limpa) && limpa.trim()) {
            try {
              const resultado = Function('"use strict";return(' + limpa + ")")();
              expressao = isFinite(resultado)
                ? String(Math.round(resultado * 100) / 100).replace(".", ",") : "";
            } catch { expressao = ""; }
          }
        } else expressao += t;
        display.textContent = expressao || "0";
      }));
  });
}

/* ---------- Contas ---------- */
function telaFinContas() {
  app.className = "";
  const f = financas();
  app.innerHTML = `
    ${finTopo("Contas.", f.contas.length
      ? "Saldo total R$ " + brl(finSaldoTotal(f)) + "."
      : "")}
    ${f.contas.length ? `<div class="lista">${f.contas.map((c, i) => `
      <button class="item fin-item" style="--i:${i}" data-fin-conta="${c.id}">
        ${finLogoHTML(c)}
        <span class="fin-item-texto"><span class="nome">${esc(c.nome)}</span>
        <span class="fin-conta-tipo">${esc(c.tipo)}${c.incluirResumo ? "" : " · fora do Resumo"}${
          finSaldoPrevistoConta(f, c) !== finSaldoConta(f, c)
            ? " · previsto R$ " + brl(finSaldoPrevistoConta(f, c)) : ""}</span></span>
        <span class="fin-conta-valores">${finValorHTML(finSaldoConta(f, c))}
          <span class="fin-conta-patrimonial">patrimonial R$ ${brl(finPatrimonialConta(f, c))}</span></span>
      </button>`).join("")}</div>`
    : `<div class="vazio">Nenhuma conta cadastrada.</div>
       <button class="fin-botao-claro" id="fin-contas-padrao-contas">
         Criar Minha Conta Corrente, Investimentos e Minha Carteira</button>`}
    <button class="salvar" id="fin-criar-conta">+&nbsp; Criar conta</button>
    ${finVoltarHome}`;
  app.querySelectorAll("[data-fin-conta]").forEach(el =>
    el.addEventListener("click", () => abrirFormConta(el.dataset.finConta, telaFinContas)));
  $("#fin-criar-conta").addEventListener("click", () => abrirFormConta("", telaFinContas));
  const padrao = $("#fin-contas-padrao-contas");
  if (padrao) padrao.addEventListener("click", () => {
    const atual = financas();
    for (const [nome, tipo] of [["Minha Conta Corrente", "Corrente"],
        ["Investimentos", "Outro"], ["Minha Carteira", "Dinheiro"]]) {
      if (!atual.contas.some(c => c.nome.toLowerCase() === nome.toLowerCase()))
        atual.contas.push({ id: uid(), nome, tipo, saldoInicial: 0, incluirResumo: true });
    }
    salvarFinancas(atual);
    toast("Contas criadas.", "Minha Conta Corrente, Investimentos e Minha Carteira, zeradas.");
    telaFinContas();
  });
  ligarVoltarHome();
}
function abrirFormConta(id, aoMudar = telaFinContas) {
  const f = financas();
  const conta = f.contas.find(c => c.id === id) || null;
  let tipo = conta ? conta.tipo : "Corrente";
  let logo = conta ? (finLogoDaConta(conta) || [])[0] || "" : "";
  let incluirResumo = conta ? conta.incluirResumo : true;
  const tipos = ["Corrente", "Poupança", "Investimento", "Dinheiro", "Outro"];
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Contas</div>
      <div class="folha-titulo">${conta ? "Editar conta." : "Criar conta."}</div></div>
    </div>
    <div class="form">
      <div><label for="fc-nome">Nome</label><input id="fc-nome" autocomplete="off"
        aria-autocomplete="list" aria-controls="fc-sugestoes"
        value="${esc(conta ? conta.nome : "")}">
        <div class="fin-conta-sugestoes" id="fc-sugestoes" role="listbox" hidden></div></div>
      <div><label>Tipo</label><div class="capsulas fin-capsulas" id="fc-tipo">
        ${tipos.map(t => `<button data-valor="${t}" class="${t === tipo ? "on" : ""}">${t}</button>`).join("")}
      </div></div>
      <div><label>Incluir no saldo do Resumo</label><div class="capsulas fin-capsulas" id="fc-incluir">
        <button data-valor="sim" class="${incluirResumo ? "on" : ""}">Sim</button>
        <button data-valor="nao" class="${incluirResumo ? "" : "on"}">Não</button>
      </div></div>
      <div><label for="fc-saldo">Saldo inicial</label>
        <input id="fc-saldo" inputmode="decimal" autocomplete="off" placeholder="0,00"
          value="${conta && conta.saldoInicial ? brl(conta.saldoInicial) : ""}"></div>
    </div>
    <button class="salvar" id="fc-salvar">Salvar</button>
    ${conta ? `<button class="fin-apagar" id="fc-apagar">Apagar conta</button>` : ""}`, () => {
    const campoNome = $("#fc-nome");
    const sugestoes = $("#fc-sugestoes");
    const mostrarSugestoes = () => {
      const busca = finNorm(campoNome.value).trim();
      const lista = finSugestoesConta(campoNome.value).filter(s =>
        !(logo === s.id && (busca === finNorm(s.nome) || busca === finNorm(s.preenche))));
      sugestoes.hidden = !lista.length;
      sugestoes.innerHTML = lista.map((s, i) => `
        <button type="button" role="option" data-sugestao="${s.id}" style="--i:${i}"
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
          campoNome.focus();
          campoNome.setSelectionRange(campoNome.value.length, campoNome.value.length);
          vibrar("leve");
        }));
    };
    campoNome.addEventListener("input", mostrarSugestoes);
    campoNome.addEventListener("focus", mostrarSugestoes);
    folhaConteudo.querySelectorAll("#fc-tipo button").forEach(b =>
      b.addEventListener("click", () => {
        tipo = b.dataset.valor;
        folhaConteudo.querySelectorAll("#fc-tipo button").forEach(x =>
          x.classList.toggle("on", x.dataset.valor === tipo));
      }));
    folhaConteudo.querySelectorAll("#fc-incluir button").forEach(b =>
      b.addEventListener("click", () => {
        incluirResumo = b.dataset.valor === "sim";
        folhaConteudo.querySelectorAll("#fc-incluir button").forEach(x =>
          x.classList.toggle("on", (x.dataset.valor === "sim") === incluirResumo));
      }));
    $("#fc-salvar").addEventListener("click", () => {
      const nome = $("#fc-nome").value.trim();
      const saldoTxt = $("#fc-saldo").value.trim();
      const saldoInicial = saldoTxt ? parseValor(saldoTxt) : 0;
      if (!nome) { toast("Informe o nome."); return; }
      if (!isFinite(saldoInicial)) { toast("Informe o saldo inicial."); return; }
      const atual = financas();
      if (conta) {
        const c = atual.contas.find(x => x.id === id);
        if (c) Object.assign(c, { nome, tipo, logo, saldoInicial, incluirResumo }); delete c.valorPatrimonial;
      } else atual.contas.push({ id: uid(), nome, tipo, logo, saldoInicial, incluirResumo });
      salvarFinancas(atual);
      fecharFolha();
      toast(conta ? "Conta salva." : "Conta criada.", nome);
      setTimeout(aoMudar, 200);
    });
    const apagar = $("#fc-apagar");
    if (apagar) apagar.addEventListener("click", () => abrirConfirmarApagarFin(
      "Apagar conta.", conta.nome + " sai da lista. As transações dela ficam sem conta.",
      () => {
        const atual = financas();
        atual.contas = atual.contas.filter(c => c.id !== id);
        atual.transacoes.forEach(t => { if (t.contaId === id) t.contaId = ""; });
        salvarFinancas(atual);
        toast("Conta apagada.");
        setTimeout(aoMudar, 200);
      }));
  });
}

/* ---------- Transações ---------- */
function telaFinTransacoes() {
  app.className = "";
  const f = financas();
  const mes = finMesFoco();
  const termo = finBusca.trim().toLowerCase();
  const lista = finTransMes(f, mes)
    .filter(t => finFiltro === "todas" ? true
      : finFiltro === "pendentes" ? t.status === "pendente" : t.tipo === finFiltro)
    .filter(t => !termo || (t.descricao + " " + finCategoriaNome(f, t.categoriaId) +
      " " + (t.tags || []).join(" ")).toLowerCase().includes(termo))
    .sort((a, b) => b.data.localeCompare(a.data));
  const tot = finTotais(finTransMes(f, mes));
  app.innerHTML = `
    ${finTopo("Transações.")}
    ${finMesNavHTML()}
    <div class="capsulas fin-capsulas" id="fin-filtro">
      ${[["todas", "Todas"], ["receita", "Receitas"], ["despesa", "Despesas"],
         ["transferencia", "Transferências"], ["pendentes", "Pendentes"]]
        .map(([v, r]) => `<button data-valor="${v}" class="${v === finFiltro ? "on" : ""}">${r}</button>`).join("")}
    </div>
    <div class="form fin-busca-form"><div>
      <label for="fin-busca">Buscar</label>
      <input id="fin-busca" autocomplete="off" value="${esc(finBusca)}">
    </div></div>
    <p class="fin-sub">Receitas R$ ${brl(tot.receita)} · Despesas R$ ${brl(tot.despesa)} ·
      Balanço R$ ${brl(tot.balanco)} (efetivadas)</p>
    ${lista.length ? `<div class="lista">${lista.map((t, i) => finTransacaoItemHTML(f, t, i)).join("")}</div>`
      : `<div class="vazio">Nenhuma transação em ${finMesNome(mes)}.</div>`}
    <button class="salvar acesso-rapido-texto" id="fin-criar-transacao" aria-haspopup="menu" aria-expanded="false">${iconeTresPontos()}<span>Nova transação</span></button>
    ${finVoltarHome}`;
  ligarFinMesNav(telaFinTransacoes);
  ligarFinTransacoes(f, telaFinTransacoes);
  app.querySelectorAll("#fin-filtro button").forEach(b =>
    b.addEventListener("click", () => { finFiltro = b.dataset.valor; telaFinTransacoes(); }));
  $("#fin-criar-transacao").addEventListener("click", e =>
    abrirOpcoesNovaTransacao(telaFinTransacoes, e.currentTarget));
  let buscaTimer = null;
  $("#fin-busca").addEventListener("input", e => {
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(() => {
      finBusca = e.target.value;
      const pos = e.target.selectionStart;
      telaFinTransacoes();
      const campo = $("#fin-busca");
      campo.focus(); campo.setSelectionRange(pos, pos);
    }, 350);
  });
  ligarVoltarHome();
}
/* Acesso rápido de Finanças: três pontos; as opções nascem do botão,
   subindo em cascata acima dele, sem folha nem pop-up solto. Receita
   branca com +, despesa preta com traço branco e transferência preta com
   setas e borda amarelas. */
function abrirOpcoesNovaTransacao(aoMudar = telaFinTransacoes, origem = null) {
  document.querySelector(".fin-rapido")?.remove();
  const opcoes = [
    ["transferencia", "Transferência", 2,
      `<svg viewBox="0 0 30 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h20M18 2l5 5-5 5"/><path d="M27 17H7M12 12l-5 5 5 5"/></svg>`],
    ["despesa", "Despesa", 1,
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>`],
    ["receita", "Receita", 0,
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`]
  ];
  const camada = document.createElement("div");
  camada.className = "fin-rapido";
  camada.innerHTML = `
    <button class="fin-rapido-veu" aria-label="Fechar opções"></button>
    <div class="fin-rapido-opcoes" role="menu" aria-label="Tipo de lançamento">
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
    setTimeout(() => { camada.remove(); depois?.(); }, 340);
  };
  camada.querySelector(".fin-rapido-veu").addEventListener("click", () => fechar());
  fecharBotao.addEventListener("click", () => fechar());
  camada.addEventListener("keydown", e => { if (e.key === "Escape") fechar(); });
  camada.querySelectorAll("[data-fin-nova-tipo]").forEach(botao =>
    botao.addEventListener("click", () => {
      if (escolhendo || fechando) return;
      escolhendo = true;
      botao.classList.add("escolhida");
      camada.querySelectorAll("[data-fin-nova-tipo]").forEach(outro =>
        outro.classList.toggle("apagada", outro !== botao));
      vibrar("leve");
      const tipo = botao.dataset.finNovaTipo;
      setTimeout(() => fechar(() => abrirFormTransacao("", aoMudar, { tipo })), 170);
    }));
  setTimeout(() => camada.querySelector('[data-fin-nova-tipo="receita"]')?.focus({ preventScroll: true }), 360);
}
/* Cupom NFC-e: QR -> SEFAZ -> itens, mecânico no aparelho, sem token. */
function cupomNumero(txt){const m=String(txt||"").replace(/\./g,"").replace(",",".").match(/-?\d+(?:\.\d+)?/);return m?Number(m[0]):NaN}
function cupomDadosQR(texto){
  const bruto=String(texto||"").trim();let chave=(bruto.match(/\b\d{44}\b/)||[])[0]||"";
  let total=NaN,data="";
  try{const u=new URL(bruto);const par=(u.searchParams.get("p")||"").split("|");
    if(/^\d{44}$/.test(par[0]||""))chave=par[0];
    if(par[3]&&/^\d{1,2}$/.test(par[3])){const d=new Date();data=diaChave(new Date(d.getFullYear(),d.getMonth(),Number(par[3])))}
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
  doc.querySelectorAll("table tr,.item,li").forEach(linha=>{
    const t=limpo(linha.textContent);if(!/R\$\s*[\d.]+,\d{2}/.test(t))return;
    const nome=limpo(linha.querySelector(".txtTit,.descricao,.nome")?.textContent)||limpo(t.split(/Qtde|Qtd|UN:|Vl\.|R\$/i)[0]);
    const valores=[...t.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map(m=>cupomNumero(m[1]));
    const qtdM=t.match(/(?:Qtde|Qtd)[:\s]*([\d.,]+)/i);
    if(nome&&nome.length>2&&valores.length&&!/total|subtotal|troco|pagamento/i.test(nome))
      itens.push({nome,quantidade:qtdM?cupomNumero(qtdM[1]):1,valor:valores[valores.length-1]});
  });
  const unicos=[],vistos=new Set();
  itens.forEach(i=>{const k=i.nome+"|"+i.valor;if(!vistos.has(k)){vistos.add(k);unicos.push(i)}});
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
  const url=/^https?:\/\//i.test(qr.bruto)?qr.bruto:"https://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p="+encodeURIComponent(qr.chave+"|2|1");
  const r=await fetch(url,{credentials:"omit"});
  if(!r.ok)throw new Error("SEFAZ respondeu "+r.status+".");
  const dados=cupomParseHTML(await r.text(),qr);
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
    if(!c||c.estado!=="pendente"||!c.link||(c.proximaTentativa||0)>agora)continue;
    try{const dados=await cupomConsultar(c.link);
      t.cupom={...c,...dados,estado:"lida",tentativas:(c.tentativas||0)+1};
      if(!t.descricao&&dados.emitente)t.descricao=dados.emitente;
      mudou=true;toast("Nota fiscal lida.",dados.emitente||"Itens guardados na despesa.");
    }catch(e){
      t.cupom={...c,tentativas:(c.tentativas||0)+1,proximaTentativa:agora+10*60*1000};
      mudou=true;
    }
  }
  if(mudou)salvarFinancas(f);
}
setTimeout(cupomRetentarPendentes,4000);
setInterval(cupomRetentarPendentes,60*1000);
function abrirFormTransacao(id, aoMudar = telaFinTransacoes, rascunho = null) {
  const f = financas();
  const trans = f.transacoes.find(t => t.id === id) || null;
  let tipo = rascunho?.tipo || (trans ? trans.tipo : "despesa");
  let status = rascunho?.status || (trans ? trans.status : "efetivada");
  let recorrencia = "nao"; let cupom = rascunho?.cupom || (trans ? trans.cupom : null);
  const opcoesCategoria = () => [["", "Sem categoria"],
    ...f.categorias.filter(c => c.tipo === tipo && !c.arquivada)
      .sort((a, b) => (a.paiId ? 1 : 0) - (b.paiId ? 1 : 0) || a.nome.localeCompare(b.nome))
      .map(c => [c.id, finCategoriaNome(f, c.id)])];
  const opcoesConta = [["", "Sem conta"], ...f.contas.map(c => [c.id, c.nome])];
  const rotuloStatus = () => tipo === "receita"
    ? [["efetivada", "Recebido"], ["pendente", "A receber"]]
    : tipo === "despesa" ? [["efetivada", "Pago"], ["pendente", "A pagar"]]
    : [["efetivada", "Efetivada"], ["pendente", "Pendente"]];
  const tituloTipo = () => tipo === "receita" ? "Nova receita."
    : tipo === "despesa" ? "Nova despesa." : "Nova transferência.";
  abrirFolha(`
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
        <input id="ft-cupom-link" autocomplete="off" placeholder="Link do QR ou chave de 44 dígitos">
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
      <div><label for="ft-descricao">Descrição</label>
        <input id="ft-descricao" autocomplete="off"
          value="${esc(rascunho?.descricao ?? (trans ? trans.descricao : ""))}"></div>
      <div><label for="ft-valor">Valor</label>
        <input id="ft-valor" inputmode="decimal" autocomplete="off" placeholder="0,00"
          value="${esc(rascunho?.valor ?? (trans ? brl(trans.valor) : ""))}"></div>
      <div><label for="ft-data">Data</label>
        <input id="ft-data" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa"
          value="${esc(rascunho?.data ?? finDataBR(trans ? trans.data : diaChave()))}">
        <div class="capsulas fin-capsulas fin-data-rapida">
          <button data-data-rapida="0">Hoje</button><button data-data-rapida="-1">Ontem</button>
        </div></div>
      <div><label>Status</label><div class="capsulas fin-capsulas" id="ft-status">
        ${rotuloStatus().map(([v, r]) =>
          `<button data-valor="${v}" class="${v === status ? "on" : ""}">${r}</button>`).join("")}
      </div></div>
      <div id="ft-conta-bloco">${seletorHTML("ft-conta",
        tipo === "transferencia" ? "Conta de origem" : "Conta", opcoesConta,
        rascunho?.contaId ?? (trans ? trans.contaId : (f.contas[0] ? f.contas[0].id : "")))}</div>
      <div id="ft-destino-bloco" ${tipo === "transferencia" ? "" : "hidden"}>
        ${seletorHTML("ft-destino", "Conta de destino", opcoesConta,
          rascunho?.contaDestinoId ?? (trans ? trans.contaDestinoId : ""))}</div>
      <div id="ft-categoria-bloco" ${tipo === "transferencia" ? "hidden" : ""}>
        ${seletorHTML("ft-categoria", "Categoria", opcoesCategoria(),
          rascunho?.categoriaId ?? (trans ? trans.categoriaId : ""))}</div>
      <div><label for="ft-tags">Tags (separadas por vírgula)</label>
        <input id="ft-tags" autocomplete="off"
          value="${esc(rascunho?.tags ?? (trans ? (trans.tags || []).join(", ") : ""))}"></div>
      ${trans ? "" : `<div><label>Recorrência</label>
        <div class="capsulas fin-capsulas" id="ft-recorrencia">
          <button data-valor="nao" class="on">Não repete</button>
          <button data-valor="fixa">Fixa mensal</button>
          <button data-valor="repetida">Repetida</button>
        </div>
        <div id="ft-repetida-bloco" hidden>
          <div class="form-dupla" style="margin-top:18px">
            <div><label for="ft-vezes">Vezes</label>
              <input id="ft-vezes" inputmode="numeric" autocomplete="off" value="12"></div>
            ${seletorHTML("ft-periodo", "Período",
              [["meses", "Meses"], ["semanas", "Semanas"], ["dias", "Dias"], ["anos", "Anos"]],
              "meses")}
          </div>
        </div></div>`}
    </div>
    <button class="fin-botao-claro" id="ft-nova-categoria" ${tipo === "transferencia" ? "hidden" : ""}>+ Nova categoria</button>
    <button class="salvar" id="ft-salvar">Salvar</button>
    ${trans ? `<button class="fin-apagar" id="ft-apagar">Apagar transação</button>` : ""}`, () => {
    const ligarCapsulas = (seletor, aoEscolher) => {
      folhaConteudo.querySelectorAll(seletor + " button").forEach(b =>
        b.addEventListener("click", () => {
          folhaConteudo.querySelectorAll(seletor + " button").forEach(x =>
            x.classList.toggle("on", x === b));
          aoEscolher(b.dataset.valor);
        }));
    };
    ligarCapsulas("#ft-tipo", v => {
      tipo = v;
      if (!trans) $("#ft-titulo").textContent = tituloTipo();
      /* categorias de receita e despesa são separadas (Mobills);
         transferência não tem categoria, tem origem e destino */
      $("#ft-categoria-bloco").hidden = tipo === "transferencia";
      $("#ft-destino-bloco").hidden = tipo !== "transferencia";
      $("#ft-nova-categoria").hidden = tipo === "transferencia"; $("#ft-cupom-bloco").hidden = tipo !== "despesa";
      if (tipo !== "transferencia")
        $("#ft-categoria-bloco").innerHTML =
          seletorHTML("ft-categoria", "Categoria", opcoesCategoria(), "");
      $("#ft-conta-bloco").innerHTML = seletorHTML("ft-conta",
        tipo === "transferencia" ? "Conta de origem" : "Conta", opcoesConta,
        $("#ft-conta") ? $("#ft-conta").value : "");
      $("#ft-status").innerHTML = rotuloStatus().map(([valor, rotulo]) =>
        `<button data-valor="${valor}" class="${valor === status ? "on" : ""}">${rotulo}</button>`).join("");
      ligarCapsulas("#ft-status", s => { status = s; });
    });
    ligarCapsulas("#ft-status", s => { status = s; });
    if (!trans) ligarCapsulas("#ft-recorrencia", v => {
      recorrencia = v;
      $("#ft-repetida-bloco").hidden = v !== "repetida";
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
      cupomParar();cupomStatus("Consultando a SEFAZ…");
      try{cupom=await cupomConsultar(texto);
        if(cupom.emitente)$("#ft-descricao").value=cupom.emitente;
        else if(cupom.itens[0])$("#ft-descricao").value=cupom.itens[0].nome;
        if(isFinite(cupom.total))$("#ft-valor").value=brl(cupom.total);
        if(cupom.data)$("#ft-data").value=finDataBR(cupom.data);
        status="efetivada";
        folhaConteudo.querySelectorAll("#ft-status button").forEach(b=>b.classList.toggle("on",b.dataset.valor===status));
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
          if(isFinite(qr.total))$("#ft-valor").value=brl(qr.total);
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
    $("#ft-nova-categoria").addEventListener("click", () => {
      const rasc = { tipo, status, descricao: $("#ft-descricao").value,
        valor: $("#ft-valor").value, data: $("#ft-data").value,
        contaId: $("#ft-conta").value, contaDestinoId: $("#ft-destino").value,
        categoriaId: $("#ft-categoria") ? $("#ft-categoria").value : "",
        tags: $("#ft-tags").value, cupom };
      abrirFormCategoria("", tipo, "", () => abrirFormTransacao(id, aoMudar, rasc));
    });
    $("#ft-salvar").addEventListener("click", () => {
      const descricao = $("#ft-descricao").value.trim();
      const valor = parseValor($("#ft-valor").value);
      const data = finParseData($("#ft-data").value);
      if (!isFinite(valor) || valor <= 0) { toast("Informe o valor."); return; }
      if (!data) { toast("Informe a data.", "Use dd/mm/aaaa."); return; }
      const contaId = $("#ft-conta").value;
      const contaDestinoId = tipo === "transferencia" ? $("#ft-destino").value : "";
      if (tipo === "transferencia" && (!contaId || !contaDestinoId || contaId === contaDestinoId)) {
        toast("Selecione origem e destino diferentes."); return;
      }
      const atual = financas();
      const dados = { tipo, descricao, valor, data, status, contaId, contaDestinoId,
        categoriaId: tipo === "transferencia" ? "" : $("#ft-categoria").value,
        tags: $("#ft-tags").value.split(",").map(x => x.trim()).filter(Boolean),
        recorrente: trans ? trans.recorrente : recorrencia !== "nao", cupom: tipo === "despesa" ? cupom : null };
      if (trans) {
        const t = atual.transacoes.find(x => x.id === id);
        if (t) Object.assign(t, dados);
      } else if (recorrencia === "nao") {
        atual.transacoes.push({ id: uid(), ...dados });
      } else {
        /* fixa: janela de 12 meses; repetida: N vezes no período.
           Ocorrências futuras nascem pendentes. */
        const vezes = recorrencia === "fixa" ? 12
          : Math.max(1, Math.min(120, parseInt($("#ft-vezes").value, 10) || 1));
        const periodo = recorrencia === "fixa" ? "meses" : $("#ft-periodo").value;
        const [a, m, d] = data.split("-").map(Number);
        for (let i = 0; i < vezes; i++) {
          const dt = new Date(a, m - 1, d);
          if (periodo === "meses") dt.setMonth(dt.getMonth() + i);
          else if (periodo === "anos") dt.setFullYear(dt.getFullYear() + i);
          else if (periodo === "semanas") dt.setDate(dt.getDate() + i * 7);
          else dt.setDate(dt.getDate() + i);
          atual.transacoes.push({ id: uid(), ...dados, data: diaChave(dt),
            status: i === 0 ? status : "pendente",
            descricao: recorrencia === "repetida" && descricao
              ? descricao + " " + (i + 1) + "/" + vezes : descricao });
        }
      }
      salvarFinancas(atual);
      fecharFolha();
      toast(trans ? "Transação salva." : "Transação criada.",
        (tipo === "receita" ? "+" : tipo === "despesa" ? "−" : "") + "R$ " + brl(valor) +
        (descricao ? " · " + descricao : ""));
      setTimeout(aoMudar, 200);
    });
    const apagar = $("#ft-apagar");
    if (apagar) apagar.addEventListener("click", () => abrirConfirmarApagarFin(
      "Apagar transação.", (trans.descricao || "Transação") + " · R$ " + brl(trans.valor) + ".",
      () => {
        const atual = financas();
        atual.transacoes = atual.transacoes.filter(t => t.id !== id);
        salvarFinancas(atual);
        toast("Transação apagada.");
        setTimeout(aoMudar, 200);
      }));
  });
}

/* ---------- Orçamentos (Planejar) ---------- */
function finOrcamentoHTML(f, o, mes, idx, mostrarPorcentagem = true) {
  const gasto = finGastoCategoria(f, o.categoriaId, mes);
  const pct = o.limite > 0 ? Math.min(100, Math.round(gasto / o.limite * 100)) : 0;
  const restante = o.limite - gasto;
  const estourou = restante < 0;
  const alerta = !estourou && pct >= (f.planejamento.alertaPct || 80);
  return `<button class="fin-orcamento" style="--i:${idx}" data-fin-orcamento="${o.id}">
    <span class="fin-orcamento-topo">
      <span class="nome">${esc(finCategoriaNome(f, o.categoriaId) || "Categoria")}</span>
      ${mostrarPorcentagem ? `<span class="fin-orcamento-pct ${estourou ? "despesa" : alerta ? "alerta" : ""}">${pct}%</span>` : ""}
    </span>
    <span class="quando">R$ ${brl(gasto)} de R$ ${brl(o.limite)} ·
      ${estourou ? "passou R$ " + brl(-restante) : "restam R$ " + brl(restante)}${(() => {
        const ids = new Set([o.categoriaId,
          ...f.categorias.filter(c => c.paiId === o.categoriaId).map(c => c.id)]);
        const pend = finTransMes(f, mes).filter(t => t.tipo === "despesa" &&
          t.status === "pendente" && ids.has(t.categoriaId))
          .reduce((s, t) => s + t.valor, 0);
        return pend ? " · +R$ " + brl(pend) + " pendente" : "";
      })()}</span>
    <span class="fin-trilho"><span class="fin-barra ${estourou ? "estourou" : alerta ? "alerta" : ""}"
      style="--p:${pct / 100}"></span></span>
  </button>`;
}
function telaFinOrcamentos() {
  app.className = "";
  const f = financas();
  const mes = finMesFoco();
  app.innerHTML = `
    ${finTopo("Orçamentos.", "Teto mensal por categoria de despesa.")}
    ${finMesNavHTML()}
    ${(() => {
      const pl = f.planejamento;
      if (!pl.receitaMensal) return `<div class="fin-planejamento">
        <p class="fin-sub">Defina a receita do mês e quanto quer poupar:
        o teto total de gastos sai daí.</p>
        <button class="fin-botao-claro" id="fin-definir-planejamento">Definir planejamento</button>
      </div>`;
      const teto = pl.receitaMensal * (1 - pl.poupancaPct / 100);
      const alocado = f.orcamentos.reduce((s, o) => s + o.limite, 0);
      const restantes = teto - alocado;
      const idsPlano = new Set(f.orcamentos.flatMap(o => [o.categoriaId,
        ...f.categorias.filter(c => c.paiId === o.categoriaId).map(c => c.id)]));
      const gastoFora = finTransMes(f, mes)
        .filter(t => t.tipo === "despesa" && t.status !== "pendente" && !idsPlano.has(t.categoriaId))
        .reduce((s, t) => s + t.valor, 0);
      return `<div class="fin-planejamento">
        <div class="fin-grade">
          <div class="fin-cartao" style="--i:0"><div class="fin-rotulo">Teto do mês</div>
            <div class="fin-numero">R$ ${brl(teto)}</div></div>
          <div class="fin-cartao" style="--i:1"><div class="fin-rotulo">Poupança ${pl.poupancaPct}%</div>
            <div class="fin-numero receita">R$ ${brl(pl.receitaMensal * pl.poupancaPct / 100)}</div></div>
        </div>
        <p class="fin-sub">Receita R$ ${brl(pl.receitaMensal)} · alocado nas categorias
          R$ ${brl(alocado)} · categorias restantes R$ ${brl(restantes)}
          (gasto fora do plano R$ ${brl(gastoFora)}) · alerta em ${pl.alertaPct}%.</p>
        <button class="fin-botao-claro" id="fin-definir-planejamento">Editar planejamento</button>
      </div>`;
    })()}
    ${f.orcamentos.length
      ? `<div class="fin-lista-blocos">${f.orcamentos.map((o, i) => finOrcamentoHTML(f, o, mes, i)).join("")}</div>`
      : `<div class="vazio">Nenhum orçamento cadastrado.</div>`}
    <button class="salvar" id="fin-criar-orcamento">+&nbsp; Criar orçamento</button>
    ${finVoltarHome}`;
  ligarFinMesNav(telaFinOrcamentos);
  app.querySelectorAll("[data-fin-orcamento]").forEach(el =>
    el.addEventListener("click", () => abrirFormOrcamento(el.dataset.finOrcamento)));
  $("#fin-criar-orcamento").addEventListener("click", () => abrirFormOrcamento(""));
  $("#fin-definir-planejamento").addEventListener("click", abrirFormPlanejamento);
  ligarVoltarHome();
}
function abrirFormPlanejamento() {
  const pl = financas().planejamento;
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Orçamentos</div>
      <div class="folha-titulo">Planejamento do mês.</div></div>
    </div>
    <div class="form">
      <div><label for="fpl-receita">Receita mensal</label>
        <input id="fpl-receita" inputmode="decimal" autocomplete="off" placeholder="0,00"
          value="${pl.receitaMensal ? brl(pl.receitaMensal) : ""}"></div>
      <div><label for="fpl-poupanca">Poupar (%)</label>
        <input id="fpl-poupanca" inputmode="decimal" autocomplete="off" placeholder="0"
          value="${pl.poupancaPct || ""}"></div>
      <div><label for="fpl-alerta">Alertar ao atingir (%)</label>
        <input id="fpl-alerta" inputmode="decimal" autocomplete="off" placeholder="80"
          value="${pl.alertaPct || 80}"></div>
    </div>
    <button class="salvar" id="fpl-salvar">Salvar</button>`, () => {
    $("#fpl-salvar").addEventListener("click", () => {
      const receitaMensal = parseValor($("#fpl-receita").value);
      const poupancaPct = parseValor($("#fpl-poupanca").value || "0");
      const alertaPct = parseValor($("#fpl-alerta").value || "80");
      if (!isFinite(receitaMensal) || receitaMensal <= 0) { toast("Informe a receita mensal."); return; }
      if (!isFinite(poupancaPct) || poupancaPct < 0 || poupancaPct > 100) { toast("Informe a poupança em %."); return; }
      const atual = financas();
      atual.planejamento = { receitaMensal, poupancaPct,
        alertaPct: isFinite(alertaPct) && alertaPct > 0 ? Math.min(100, alertaPct) : 80 };
      salvarFinancas(atual);
      fecharFolha();
      toast("Planejamento salvo.",
        "Teto R$ " + brl(receitaMensal * (1 - poupancaPct / 100)) + " no mês.");
      setTimeout(telaFinOrcamentos, 200);
    });
  });
}
function abrirFormOrcamento(id) {
  const f = financas();
  const orc = f.orcamentos.find(o => o.id === id) || null;
  const categorias = f.categorias.filter(c => c.tipo === "despesa" && !c.arquivada);
  if (!categorias.length) {
    abrirFolha(`
      <div class="folha-topo">
        <div><div class="kick">Finanças · Orçamentos</div>
        <div class="folha-titulo">Criar orçamento.</div></div>
      </div>
      <p class="texto">Orçamento é por categoria de despesa. Crie uma categoria primeiro.</p>
      <button class="salvar" id="fo-criar-categoria">+&nbsp; Criar categoria</button>`, () => {
      $("#fo-criar-categoria").addEventListener("click", () =>
        abrirFormCategoria("", "despesa", "", () => abrirFormOrcamento("")));
    });
    return;
  }
  let deduzirPrevisto = orc ? orc.deduzirPrevisto : false;
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Orçamentos</div>
      <div class="folha-titulo">${orc ? "Editar orçamento." : "Criar orçamento."}</div></div>
    </div>
    <div class="form">
      ${seletorHTML("fo-categoria", "Categoria",
        categorias.map(c => [c.id, finCategoriaNome(f, c.id)]),
        orc ? orc.categoriaId : categorias[0].id)}
      <div><label>Deduzir do saldo previsto</label>
        <div class="capsulas fin-capsulas" id="fo-deduzir">
          <button data-valor="sim" class="${deduzirPrevisto ? "on" : ""}">Sim</button>
          <button data-valor="nao" class="${deduzirPrevisto ? "" : "on"}">Não</button>
        </div></div>
      <div><label for="fo-limite">Limite mensal</label>
        <input id="fo-limite" inputmode="decimal" autocomplete="off" placeholder="0,00"
          value="${orc ? brl(orc.limite) : ""}"></div>
    </div>
    <button class="salvar" id="fo-salvar">Salvar</button>
    ${orc ? `<button class="fin-apagar" id="fo-apagar">Apagar orçamento</button>` : ""}`, () => {
    folhaConteudo.querySelectorAll("#fo-deduzir button").forEach(b =>
      b.addEventListener("click", () => {
        deduzirPrevisto = b.dataset.valor === "sim";
        folhaConteudo.querySelectorAll("#fo-deduzir button").forEach(x =>
          x.classList.toggle("on", (x.dataset.valor === "sim") === deduzirPrevisto));
      }));
    $("#fo-salvar").addEventListener("click", () => {
      const limite = parseValor($("#fo-limite").value);
      if (!isFinite(limite) || limite <= 0) { toast("Informe o limite."); return; }
      const atual = financas();
      const categoriaId = $("#fo-categoria").value;
      if (orc) {
        const o = atual.orcamentos.find(x => x.id === id);
        if (o) Object.assign(o, { categoriaId, limite, deduzirPrevisto });
      } else atual.orcamentos.push({ id: uid(), categoriaId, limite, deduzirPrevisto });
      salvarFinancas(atual);
      fecharFolha();
      toast(orc ? "Orçamento salvo." : "Orçamento criado.",
        finCategoriaNome(atual, categoriaId) + " · R$ " + brl(limite) + "/mês");
      setTimeout(telaFinOrcamentos, 200);
    });
    const apagar = $("#fo-apagar");
    if (apagar) apagar.addEventListener("click", () => abrirConfirmarApagarFin(
      "Apagar orçamento.", finCategoriaNome(f, orc.categoriaId) + " · R$ " + brl(orc.limite) + "/mês.",
      () => {
        const atual = financas();
        atual.orcamentos = atual.orcamentos.filter(o => o.id !== id);
        salvarFinancas(atual);
        toast("Orçamento apagado.");
        setTimeout(telaFinOrcamentos, 200);
      }));
  });
}

/* ---------- Categorias (Planejar) — modelo Mobills ---------- */
function telaFinCategorias() {
  app.className = "";
  const f = financas();
  const doTipo = f.categorias.filter(c => c.tipo === finCatTipo);
  const pais = doTipo.filter(c => !c.paiId);
  const mes = finMesAtual();
  const totalCategoria = c => finTransMes(f, mes)
    .filter(t => t.tipo === finCatTipo && t.status !== "pendente" &&
      (t.categoriaId === c.id || f.categorias.some(s => s.paiId === c.id && s.id === t.categoriaId)))
    .reduce((s, t) => s + t.valor, 0);
  const itemHTML = (c, idx, sub) => {
    const qtd = f.transacoes.filter(t => t.categoriaId === c.id).length;
    return `<div class="fin-categoria ${sub ? "sub" : ""} ${c.arquivada ? "arquivada" : ""}" style="--i:${idx}">
      <button class="fin-categoria-main" data-fin-categoria="${c.id}">
        <span class="fin-cor" style="background:${c.cor}"></span>
        <span class="fin-item-texto"><span class="nome">${esc(c.nome)}${c.arquivada ? " · arquivada" : ""}</span>
        <span class="quando">${qtd} transaç${qtd === 1 ? "ão" : "ões"} · este mês R$ ${brl(totalCategoria(c))}</span></span>
      </button>
      ${sub ? "" : `<button class="fin-categoria-add" data-fin-subcategoria="${c.id}"
        aria-label="Nova subcategoria de ${esc(c.nome)}">+</button>`}
    </div>`;
  };
  let idx = 0;
  const listaHTML = pais.map(p =>
    itemHTML(p, idx++, false) +
    doTipo.filter(c => c.paiId === p.id).map(s => itemHTML(s, idx++, true)).join("")
  ).join("");
  app.innerHTML = `
    ${finTopo("Categorias.", "Receita e despesa separadas, com subcategorias.")}
    <div class="capsulas fin-capsulas" id="fin-cat-tipo">
      <button data-valor="despesa" class="${finCatTipo === "despesa" ? "on" : ""}">Despesas</button>
      <button data-valor="receita" class="${finCatTipo === "receita" ? "on" : ""}">Receitas</button>
    </div>
    ${pais.length ? `<div class="lista fin-categorias-lista">${listaHTML}</div>`
      : `<div class="vazio">Nenhuma categoria de ${finCatTipo} cadastrada.</div>
         <button class="fin-botao-claro" id="fin-categorias-sugeridas">Criar categorias sugeridas</button>`}
    <button class="salvar" id="fin-criar-categoria">+&nbsp; Criar categoria</button>
    ${finVoltarHome}`;
  app.querySelectorAll("#fin-cat-tipo button").forEach(b =>
    b.addEventListener("click", () => { finCatTipo = b.dataset.valor; telaFinCategorias(); }));
  app.querySelectorAll("[data-fin-categoria]").forEach(el =>
    el.addEventListener("click", () =>
      abrirFormCategoria(el.dataset.finCategoria, finCatTipo, "", telaFinCategorias)));
  app.querySelectorAll("[data-fin-subcategoria]").forEach(el =>
    el.addEventListener("click", () =>
      abrirFormCategoria("", finCatTipo, el.dataset.finSubcategoria, telaFinCategorias)));
  $("#fin-criar-categoria").addEventListener("click", () =>
    abrirFormCategoria("", finCatTipo, "", telaFinCategorias));
  const sug = $("#fin-categorias-sugeridas");
  if (sug) sug.addEventListener("click", criarCategoriasSugeridas);
  ligarVoltarHome();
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
      pai = { id: uid(), nome, tipo, paiId: "", cor, arquivada: false };
      f.categorias.push(pai);
    }
    for (const sub of subs) {
      if (!f.categorias.some(c => c.paiId === pai.id &&
          c.nome.toLowerCase() === sub.toLowerCase()))
        f.categorias.push({ id: uid(), nome: sub, tipo, paiId: pai.id, cor, arquivada: false });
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
  let cor = cat ? cat.cor : FIN_CORES[1];
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças · Categorias de ${tipo}</div>
      <div class="folha-titulo">${cat ? "Editar categoria." : pai ? "Nova subcategoria." : "Criar categoria."}</div></div>
    </div>
    ${pai ? `<p class="fin-sub">Dentro de ${esc(pai.nome)}.</p>` : ""}
    <div class="form">
      <div><label for="fcat-nome">Nome</label>
        <input id="fcat-nome" autocomplete="off" value="${esc(cat ? cat.nome : "")}"></div>
      <div><label>Cor</label><div class="fin-cores" id="fcat-cor">
        ${FIN_CORES.map(c => `<button data-valor="${c}" class="${c === cor ? "on" : ""}"
          style="background:${c}" aria-label="Cor ${c}"></button>`).join("")}
      </div></div>
    </div>
    <button class="salvar" id="fcat-salvar">Salvar</button>
    ${cat ? `<button class="fin-botao-claro" id="fcat-arquivar">${cat.arquivada ? "Restaurar categoria" : "Arquivar categoria"}</button>
             <button class="fin-apagar" id="fcat-apagar">Apagar categoria</button>` : ""}`, () => {
    folhaConteudo.querySelectorAll("#fcat-cor button").forEach(b =>
      b.addEventListener("click", () => {
        cor = b.dataset.valor;
        folhaConteudo.querySelectorAll("#fcat-cor button").forEach(x =>
          x.classList.toggle("on", x.dataset.valor === cor));
      }));
    $("#fcat-salvar").addEventListener("click", () => {
      const nome = $("#fcat-nome").value.trim();
      if (!nome) { toast("Informe o nome."); return; }
      const atual = financas();
      if (cat) {
        const c = atual.categorias.find(x => x.id === id);
        if (c) Object.assign(c, { nome, cor });
      } else atual.categorias.push({ id: uid(), nome, tipo,
        paiId: pai ? pai.id : "", cor, arquivada: false });
      salvarFinancas(atual);
      fecharFolha();
      toast(cat ? "Categoria salva." : "Categoria criada.", nome);
      setTimeout(aoMudar, 200);
    });
    const arquivar = $("#fcat-arquivar");
    if (arquivar) arquivar.addEventListener("click", () => {
      const atual = financas();
      const c = atual.categorias.find(x => x.id === id);
      if (c) c.arquivada = !c.arquivada;
      salvarFinancas(atual);
      fecharFolha();
      toast(c && c.arquivada ? "Categoria arquivada." : "Categoria restaurada.",
        "As transações dela continuam como estão.");
      setTimeout(aoMudar, 200);
    });
    const apagar = $("#fcat-apagar");
    if (apagar) apagar.addEventListener("click", () => abrirConfirmarApagarFin(
      "Apagar categoria.",
      cat.nome + " sai da lista" + (cat.paiId ? "" : ", com as subcategorias dela") +
      ". As transações ficam sem categoria.",
      () => {
        const atual = financas();
        const removidas = new Set([id,
          ...atual.categorias.filter(c => c.paiId === id).map(c => c.id)]);
        atual.categorias = atual.categorias.filter(c => !removidas.has(c.id));
        atual.transacoes.forEach(t => { if (removidas.has(t.categoriaId)) t.categoriaId = ""; });
        atual.orcamentos = atual.orcamentos.filter(o => !removidas.has(o.categoriaId));
        salvarFinancas(atual);
        toast("Categoria apagada.");
        setTimeout(aoMudar, 200);
      }));
  });
}

/* ---------- Relatórios e Gráficos (Analisar) ---------- */
function finPorCategoria(f, mes, tipo) {
  const mapa = new Map();
  for (const t of finTransMes(f, mes).filter(t => t.tipo === tipo && t.status !== "pendente")) {
    const cat = f.categorias.find(c => c.id === t.categoriaId);
    const raiz = cat && cat.paiId ? f.categorias.find(c => c.id === cat.paiId) : cat;
    const chave = raiz ? raiz.id : "";
    const atual = mapa.get(chave) || { nome: raiz ? raiz.nome : "Sem categoria",
      cor: raiz ? raiz.cor : "#666666", total: 0 };
    atual.total += t.valor;
    mapa.set(chave, atual);
  }
  return [...mapa.values()].sort((a, b) => b.total - a.total);
}
function finBarrasCategoriaHTML(itens, tipo) {
  if (!itens.length) return `<div class="vazio">Nada neste mês.</div>`;
  const maior = Math.max(...itens.map(i => i.total), 1);
  const soma = itens.reduce((s, i) => s + i.total, 0);
  return `<div class="fin-lista-blocos">${itens.map((i, idx) => `
    <div class="fin-barra-item" style="--i:${idx}">
      <div class="fin-orcamento-topo">
        <span class="nome"><span class="fin-cor" style="background:${i.cor}"></span>${esc(i.nome)}</span>
        <span class="fin-valor ${tipo}">${soma ? Math.round(i.total / soma * 100) : 0}% · R$ ${brl(i.total)}</span>
      </div>
      <div class="fin-trilho"><div class="fin-barra" style="--p:${i.total / maior};background:${i.cor}"></div></div>
    </div>`).join("")}</div>`;
}
function telaFinRelatorios() {
  app.className = "";
  const f = financas();
  const mes = finMesFoco();
  const tot = finTotais(finTransMes(f, mes));
  const anterior = finTotais(finTransMes(f, finSomarMes(mes, -1)));
  const maiorDespesa = finTransMes(f, mes).filter(t => t.tipo === "despesa")
    .sort((a, b) => b.valor - a.valor)[0];
  const variacao = anterior.despesa > 0
    ? Math.round((tot.despesa - anterior.despesa) / anterior.despesa * 100) : null;
  app.innerHTML = `
    ${finTopo("Relatórios.")}
    ${finMesNavHTML()}
    <div class="fin-grade">
      <div class="fin-cartao" style="--i:0"><div class="fin-rotulo">Receitas</div>
        <div class="fin-numero receita">R$ ${brl(tot.receita)}</div></div>
      <div class="fin-cartao" style="--i:1"><div class="fin-rotulo">Despesas</div>
        <div class="fin-numero despesa">R$ ${brl(tot.despesa)}</div></div>
      <div class="fin-cartao" style="--i:2"><div class="fin-rotulo">Balanço</div>
        <div class="fin-numero ${tot.balanco < 0 ? "despesa" : "receita"}">R$ ${brl(tot.balanco)}</div></div>
    </div>
    ${variacao !== null ? `<p class="fin-sub">Despesas ${variacao >= 0 ? "subiram" : "caíram"}
      ${Math.abs(variacao)}% em relação a ${finMesNome(finSomarMes(mes, -1))}.</p>` : ""}
    ${maiorDespesa ? `<p class="fin-sub">Maior despesa: ${esc(maiorDespesa.descricao || "Despesa")} ·
      R$ ${brl(maiorDespesa.valor)} em ${finDataBR(maiorDespesa.data)}.</p>` : ""}
    <div class="fin-secao"><div class="fin-secao-topo"><span>Despesas por categoria</span></div>
      ${finBarrasCategoriaHTML(finPorCategoria(f, mes, "despesa"), "despesa")}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Receitas por categoria</span></div>
      ${finBarrasCategoriaHTML(finPorCategoria(f, mes, "receita"), "receita")}</div>
    ${f.contas.length ? `<div class="fin-secao"><div class="fin-secao-topo"><span>Saldo por conta</span></div>
      <div class="lista">${f.contas.map((c, i) => `
        <div class="item" style="--i:${i}"><div><div class="nome">${esc(c.nome)}</div>
        <div class="quando">${esc(c.tipo)}</div></div>${finValorHTML(finSaldoConta(f, c))}</div>`).join("")}
      </div></div>` : ""}
    ${finVoltarHome}`;
  ligarFinMesNav(telaFinRelatorios);
  ligarVoltarHome();
}
function telaFinGraficos() {
  app.className = "";
  const f = financas();
  const meses = Array.from({ length: 6 }, (_, i) => finSomarMes(finMesAtual(), i - 5));
  const dados = meses.map(mes => ({ mes, ...finTotais(finTransMes(f, mes)) }));
  const maior = Math.max(...dados.flatMap(d => [d.receita, d.despesa]), 1);
  const mes = finMesFoco();
  app.innerHTML = `
    ${finTopo("Gráficos.", "Saldo do mês inteiro, dia a dia.")}
    ${finMesNavHTML()}
    <div class="fin-grafico-mes">
      <div class="fin-previsto-linha fin-grafico-mes-topo">
        <span>Saldo agora</span><strong>R$ ${brl(finSaldoTotal(f))}</strong>
      </div>
      <div class="fin-previsto-linha">
        <span>Previsto no fim de ${finMesNome(mes)}</span>
        <strong>R$ ${brl(finSaldoPrevistoMes(f, mes))}</strong>
      </div>
      ${finGraficoLinhaHTML(f, mes, true)}
    </div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Receitas e despesas · 6 meses</span></div>
    <div class="fin-grafico" role="img"
      aria-label="Receitas e despesas dos últimos 6 meses">
      ${dados.map((d, i) => `
      <div class="fin-coluna" style="--i:${i}">
        <div class="fin-colunas">
          <div class="fin-coluna-barra receita" style="--h:${Math.max(2, d.receita / maior * 100)}%"></div>
          <div class="fin-coluna-barra despesa" style="--h:${Math.max(2, d.despesa / maior * 100)}%"></div>
        </div>
        <div class="fin-coluna-rotulo">${FIN_MESES[Number(d.mes.slice(5, 7)) - 1].slice(0, 3)}</div>
      </div>`).join("")}
    </div>
    <div class="fin-legenda">
      <span><span class="fin-cor" style="background:#34d399"></span>Receitas</span>
      <span><span class="fin-cor" style="background:#f87171"></span>Despesas</span>
    </div>
    </div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Despesas por dia da semana</span></div>
      ${(() => {
        const dias = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
        const soma = dias.map((_, d) => finTransMes(f, mes)
          .filter(t => t.tipo === "despesa" && t.status !== "pendente" &&
            new Date(t.data + "T12:00:00").getDay() === d)
          .reduce((s, t) => s + t.valor, 0));
        const maiorDia = Math.max(...soma, 1);
        return `<div class="fin-grafico fin-grafico-semana">${soma.map((v, d) => `
          <div class="fin-coluna" style="--i:${d}">
            <div class="fin-colunas"><div class="fin-coluna-barra despesa"
              style="--h:${Math.max(2, v / maiorDia * 100)}%"></div></div>
            <div class="fin-coluna-rotulo">${dias[d]}</div>
          </div>`).join("")}</div>`;
      })()}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Despesas por categoria</span></div>
      ${finBarrasCategoriaHTML(finPorCategoria(f, mes, "despesa"), "despesa")}</div>
    <div class="fin-secao"><div class="fin-secao-topo"><span>Receitas por categoria</span></div>
      ${finBarrasCategoriaHTML(finPorCategoria(f, mes, "receita"), "receita")}</div>
    ${finVoltarHome}`;
  ligarFinMesNav(telaFinGraficos);
  ligarVoltarHome();
}
function abrirConfirmarApagarFin(titulo, texto, aoConfirmar) {
  abrirFolha(`
    <div class="folha-topo">
      <div><div class="kick">Finanças</div><div class="folha-titulo">${titulo}</div></div>
    </div>
    <p class="texto">${esc(texto)} Esta ação não pode ser desfeita.</p>
    <button class="salvar" id="fin-apagar-confirmar">Apagar</button>`, () => {
    $("#fin-apagar-confirmar").addEventListener("click", () => {
      fecharFolha();
      aoConfirmar();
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

/* vibração tátil em todo toque acionável do aplicativo: botões,
   opções, itens, interruptores e foto do cupom. O limitador em
   vibrar() impede vibração dobrada quando o handler também vibra. */
document.addEventListener("pointerdown", e => {
  if (e.target.closest("button,[role=button],.fin-cupom-foto,.seletor,.item,.cal-mes-dia,input[type=checkbox],input[type=radio]"))
    vibrar(e.target.closest("[data-valor-tecla],[data-horario-tecla]") ? "tecla" : "leve");
}, { passive: true });

function rotaAtual() {
  const rota = (location.hash.replace("#/", "") || "home").split("?")[0];
  if (rota === "rotina") return "rotina/tarefas";
  if (rota === "financas") return "financas/resumo";
  if (rota.startsWith("financas/") &&
      !["resumo","contas","transacoes","orcamentos","objetivos","relatorios","graficos","categorias"]
        .includes(rota.slice(9))) return "financas/resumo";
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
    "financas/resumo": telaFinResumo,
    "financas/contas": telaFinContas,
    "financas/transacoes": telaFinTransacoes,
    "financas/orcamentos": telaFinOrcamentos,
    "financas/objetivos": telaObjetivos,
    "financas/relatorios": telaFinRelatorios,
    "financas/graficos": telaFinGraficos,
    "financas/categorias": telaFinCategorias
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
      "financas/resumo": telaFinResumo,
      "financas/contas": telaFinContas,
      "financas/transacoes": telaFinTransacoes,
      "financas/orcamentos": telaFinOrcamentos,
      "financas/objetivos": telaObjetivos,
      "financas/relatorios": telaFinRelatorios,
      "financas/graficos": telaFinGraficos,
      "financas/categorias": telaFinCategorias
    }[rota] || telaHome)();
    app.scrollTop = 0;
    app.classList.remove("saindo");
  };
  /* troca de tela com motion suave sem pisca: o container desliza e
     clareia de 25% (nunca apaga pra preto) uma vez só. Redesenho da
     mesma tela (sync, marcar, expandir) não passa por aqui. */
  const trocou = !primeiraRender && rota !== rotaAnterior;
  /* direção do deslize: avançar entra da direita, voltar da esquerda */
  const ORDEM = ["home", "rotina/tarefas", "rotina/calendario", "rotina/habitos", "rotina/journal",
    "financas/resumo", "financas/contas", "financas/transacoes", "financas/orcamentos",
    "financas/objetivos", "financas/relatorios", "financas/graficos", "financas/categorias"];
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
  const CHAVES = ["tarefas","listas-tarefas","habitos","journal","objetivos","capturas","home-blocos","financas"];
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
      const m=meta(); let falhou=false;
      for(const colecao of CHAVES){
        const valor=store.get(colecao,null); if(valor===null) continue;
        const ts=m[colecao]||Date.now(); m[colecao]=ts;
        /* falha numa coleção (ex.: "financas" antes do SQL liberar)
           não trava as outras: tenta de novo depois, dado local intacto */
        try{ await rpc("synapse_empurrar",{p_chave:chave,p_colecao:colecao,p_dados:valor,p_ts:ts}); }
        catch{ falhou=true; }
      }
      salvarMeta(m); ultimoOk=!falhou;
      if(falhou){ clearTimeout(timer); timer=setTimeout(empurrar,15000); }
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
