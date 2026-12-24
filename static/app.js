const app = document.getElementById("app"), janela = document.getElementById("janela"), aviso = document.getElementById("aviso");
let S = null, aba = "hoje", dia = "hoje", periodo = "semana", modo = "criar", timer;
const convite = new URLSearchParams(location.search).get("convite") || "";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MODELOS = [
  ["Estudar uma língua", "15 minutos", 5, "semana"], ["Tocar um instrumento", "15 minutos", 5, "semana"],
  ["Exercício físico", "30 minutos", 3, "semana"], ["Ler um livro", "10 páginas", 5, "semana"],
  ["Ler a Bíblia", "1 capítulo", 7, "semana"], ["Meditação", "5 minutos", 5, "semana"],
  ["Estudar artigos", "1 artigo", 1, "semana"], ["Organizar as finanças", "Fechar o mês", 1, "mes"]];

function dizer(t) { aviso.textContent = t; clearTimeout(timer); timer = setTimeout(() => aviso.textContent = "", 3500); }
async function api(metodo, rota, corpo) {
  let r;
  try { r = await fetch("/api/" + rota, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo && JSON.stringify(corpo) }); }
  catch { throw new Error("Sem conexão. Confira a internet e tente de novo."); }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const e = new Error(typeof j.detail === "string" ? j.detail : r.status === 422 ? traduzir(j.detail) : "Algo falhou no servidor. Tente de novo em instantes.");
  e.status = r.status; throw e;
}
function traduzir(d) {
  const c = d?.[0]?.loc?.at(-1);
  return { senha: "A senha precisa de pelo menos 8 caracteres.", usuario: "O usuário precisa de 3 a 24 letras ou números, sem espaço nem acento." }[c] || "Confira os campos e tente de novo.";
}
async function carregar() {
  try { S = await api("GET", "estado"); } 
  catch (e) { if (e.status === 401) S = null; else { if (S) return dizer(e.message); app.innerHTML = `<div class="topo"><h1>Tamo Junto</h1><p>${esc(e.message)}</p><br><button class="btn" data-a="recarregar">Tentar de novo</button></div>`; return; } }
  desenhar();
  let viu = true; try { viu = !S || localStorage.getItem(chaveGuia()); } catch {}
  if (!viu && !janela.open) return guia();
  const minha = S?.prendas.find(p => p.pessoa === S.eu.id); let vista = null;
  try { vista = localStorage.getItem("prenda"); } catch {}
  if (minha && vista !== minha.id + minha.texto && !janela.open) mostrarPrenda(minha);
}
const freq = h => h.periodo === "mes" ? (h.vezes === 1 ? "1x por mês" : `${h.vezes}x por mês`) : h.vezes === 7 ? "Todo dia" : h.vezes === 1 ? "1x por semana" : `${h.vezes}x por semana`;
const diasAte = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);

function desenhar() {
  if (!S) return app.innerHTML = telaEntrada();
  app.innerHTML = { hoje: telaHoje, corrida: telaCorrida, turma: telaTurma }[aba]() +
    `<nav aria-label="Principal"><div>${[["hoje", "Hoje"], ["corrida", "Ranking"], ["turma", "Turma"]].map(([k, n]) => `<button data-a="aba" data-v="${k}" ${aba === k ? 'aria-current="page"' : ""}>${n}</button>`).join("")}</div></nav>`;
}
function telaEntrada() {
  const criar = modo === "criar";
  return `<header class="capa"><h1>Tamo Junto</h1><p>Cada um com sua meta, todo mundo junto.</p>
    <div class="pista" aria-hidden="true"><div class="raias">${[[.55, 0, "T"], [1, 1, "M"], [.55, 2, "J"]].map(([p, c, l]) => raia(p, balao(...CORES[c], l))).join("")}<div class="chegada"></div></div></div></header>
  <div class="entrada">${convite ? `<p style="margin-bottom:16px">Você recebeu um convite. ${criar ? "Crie sua conta" : "Entre"} para correr com a turma.</p>` : ""}
  <form data-f="${criar ? "conta" : "entrar"}">
    ${criar ? `<label>Como a turma te chama<input name="nome" maxlength="24" required autocomplete="given-name"></label>` : ""}
    <label>Usuário<input name="usuario" required maxlength="24" autocapitalize="none" autocomplete="username" spellcheck="false">${criar ? "<small>Sem espaço nem acento</small>" : ""}</label>
    <label>Senha<input name="senha" type="password" required ${criar ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}>${criar ? "<small>Pelo menos 8 caracteres</small>" : ""}</label>
    <p class="erro" role="alert"></p><button class="btn">${criar ? "Criar conta" : "Entrar"}</button></form>
  <button class="link" data-a="modo">${criar ? "Já tenho conta" : "Quero criar uma conta"}</button></div>`;
}
function telaHoje() {
  const n = S.habitos.length, feitos = S.habitos.filter(h => h[dia]).length, falta = S.regras.min - n;
  const data = new Date(S[dia] + "T12:00").toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return `<header class="topo"><h1>${dia === "hoje" ? `Bora, ${esc(S.eu.nome)}` : "Esqueceu ontem?"}</h1><p>${data[0].toUpperCase() + data.slice(1)}${n ? `. ${feitos} de ${n} marcados.` : "."}</p></header>
  ${quadros(true)}<div class="sec">${n ? `<div class="escolha" role="group" aria-label="Dia">${["hoje", "ontem"].map(d => `<button data-a="dia" data-v="${d}" aria-pressed="${dia === d}">${d === "hoje" ? "Hoje" : "Ontem"}</button>`).join("")}</div>` : ""}
  ${S.habitos.map(h => { const antes = S[dia] < h.criado, cheio = h.feitos >= h.alvo;
    return `<article class="habito"><button class="marca" data-a="marcar" data-v="${h.id}" aria-pressed="${h[dia]}" aria-label="${esc(h.nome)}" ${antes ? "disabled" : ""}><svg viewBox="0 0 30 24" aria-hidden="true"><path d="M4 13l8 7L26 4"/></svg></button>
    <div><h3>${esc(h.nome)}</h3><p>${h.minimo ? esc(h.minimo) + ", " + freq(h).toLowerCase() : freq(h)}${h.privado ? ". Só você vê o nome" : ""}</p>
    <div class="passos ${cheio ? "cheio" : ""}" role="img" aria-label="${h.feitos} de ${h.alvo} ${h.periodo === "mes" ? "neste mês" : "nesta semana"}">${Array.from({ length: h.alvo }, (_, i) => `<i class="${i < h.feitos ? "on" : ""}"></i>`).join("")}</div></div>
    <button class="mais" data-a="habito" data-v="${h.id}" aria-label="Opções de ${esc(h.nome)}">⋮</button></article>`; }).join("")}
  ${falta > 0 ? `<p class="vazio">${n ? `Falta${falta > 1 ? "m" : ""} ${falta} hábito${falta > 1 ? "s" : ""} para você entrar na corrida.` : `Escolha pelo menos ${S.regras.min} hábitos para entrar na corrida. Comece com metas que caibam numa semana ruim.`}</p>` : "<br>"}
  <button class="btn ${falta > 0 ? "" : "claro"}" data-a="novo">Adicionar hábito</button></div>`;
}
function semTurma() {
  return `<div class="sec"><h2>Entrar com um código</h2><form data-f="turma/entrar"><label>Código do convite<input name="codigo" required maxlength="12" autocapitalize="characters" autocomplete="off" value="${esc(convite)}"></label><p class="erro" role="alert"></p><button class="btn">Entrar na turma</button></form></div>
  <div class="sec"><h2>Criar uma turma</h2><form data-f="turma"><label>Nome da turma<input name="nome" required maxlength="40"></label><p class="erro" role="alert"></p><button class="btn claro">Criar turma</button></form></div>`;
}
function telaCorrida() {
  if (!S.turma) return `<header class="topo"><h1>Ranking</h1><p>A corrida é em turma. Entre em uma ou crie a sua.</p></header>${semTurma()}`;
  const c = foraDoRanking(S[periodo]), falta = diasAte(S.hoje, periodo === "semana" ? S.fim_semana : S.fim_mes);
  const meta = S.regras.meta, bateu = c.media >= meta;
  return `${S.campeoes ? `<p class="campeao">Semana passada: ${esc(S.campeoes.nomes)} no topo, com ${S.campeoes.pct}%</p>` : S.domingo_aberto ? `<p class="campeao">Ainda dá para marcar o domingo. A semana passada fecha hoje às ${S.hora_fecha}h.</p>` : ""}
  <header class="topo"><h1>${esc(S.turma.nome)}</h1><p>${falta === 0 ? "Último dia. A corrida fecha hoje." : falta === 1 ? "Falta 1 dia para fechar." : `Faltam ${falta} dias para fechar.`}</p></header>
  <div style="padding:0 20px"><div class="escolha" role="group" aria-label="Período">${[["semana", "Semana"], ["mes", "Mês"]].map(([k, n]) => `<button data-a="periodo" data-v="${k}" aria-pressed="${periodo === k}">${n}</button>`).join("")}</div></div>
  ${pista(c.linhas)}${quadros()}
  ${c.media === null ? "" : `<div class="media"><h2>${bateu ? "Meta da turma batida!" : `Faltam ${meta - c.media} pontos para a meta da turma`}</h2><div class="barra ${bateu ? "bateu" : ""}" style="--w:${c.media}%;--m:${meta}%"><b></b><i></i></div><p class="suave">A média está em ${c.media}%. A meta é ${meta}%, e todo mundo empurra junto.</p></div>`}
  <div class="sec"><h2>Como conta</h2><p class="suave">Vale quanto você cumpriu da sua própria meta, com teto de 100% em cada hábito. A semana zera toda segunda e o último lugar paga prenda, a não ser que tenha cumprido ${S.livre}% ou mais. ${periodo === "semana" ? "Hábitos mensais entram só na corrida do mês." : "O mês junta os hábitos semanais e mensais."}</p></div>`;
}
const CORES = [["#D23545", "#fff"], ["#F7B733", "#4A1836"], ["#8E3B6F", "#fff"], ["#F48FB1", "#4A1836"], ["#2B8C7E", "#fff"], ["#E8703A", "#4A1836"]];
function balao(cor, tinta, dentro) {
  return `<svg viewBox="0 0 64 98" aria-hidden="true"><path d="M23 74l3 10M41 74l-3 10" stroke="#4A1836" stroke-width="2"/><path d="M4 42L22 76h20L60 42z" fill="${cor}"/><circle cx="32" cy="32" r="31" fill="${cor}"/><ellipse cx="32" cy="32" rx="14" ry="31" fill="#fff" opacity=".2"/><rect x="23" y="83" width="18" height="14" rx="3" fill="#4A1836"/>${dentro === "cadeado" ? `<path transform="translate(22 20)" d="M4 9V7a6 6 0 0112 0v2h2v13H2V9zm3 0h6V7a3 3 0 00-6 0z" fill="#fff"/>` : `<text x="32" y="39" fill="${tinta}">${dentro}</text>`}</svg>`;
}
const raia = (p, desenho, nome = "", eu = false) => `<div class="raia ${eu ? "eu" : ""}"><div class="ceu"><div class="balao" style="--p:${p}">${desenho}</div></div>${nome}</div>`;
function pista(linhas) {
  const ordem = S.gente.map(g => g.id).sort((a, b) => a - b);
  return `<div class="pista" tabindex="0" role="group" aria-label="Ranking"><div class="raias">${linhas.map(l => {
    const preso = deve(l.id), [cor, tinta] = preso || l.pct === null ? ["#80697A", "#fff"] : CORES[ordem.indexOf(l.id) % CORES.length];
    const status = preso ? "prenda" : l.pct !== null ? l.pos + "º lugar" : l.faltam ? `falta${l.faltam > 1 ? "m" : ""} ${l.faltam}` : "sem meta";
    return raia((l.pct || 0) / 100, balao(cor, tinta, preso ? "cadeado" : l.pct ?? "–"), `<div class="nome"><span>${esc(l.nome)}</span><span>${status}</span></div>`, l.id === S.eu.id);
  }).join("")}<div class="chegada" aria-hidden="true"></div></div></div>`;
}
// Quem deve prenda sai das posições e vai para a última raia até a turma confirmar.
const deve = id => S.prendas.some(p => p.pessoa === id);
function foraDoRanking(c) {
  const livres = c.linhas.filter(l => !deve(l.id)).map((l, _, t) => ({ ...l, pos: l.pct === null ? null : 1 + t.filter(o => (o.pct ?? -1) > l.pct).length }));
  return { ...c, linhas: [...livres, ...c.linhas.filter(l => deve(l.id)).map(l => ({ ...l, pos: null }))] };
}
const quadros = soMinha => S.prendas.filter(p => !soMinha || p.pessoa === S.eu.id).map(p => {
  const minha = p.pessoa === S.eu.id;
  return `<section class="prenda"><h2>${minha ? "Você deve" : esc(p.nome) + " deve"} uma prenda</h2><p><strong>${esc(p.texto)}.</strong> ${p.campeoes ? `Venceu a semana: ${esc(p.campeoes)}. ` : ""}${p.oks} de ${p.precisa} ${p.precisa > 1 ? "confirmações" : "confirmação"} para voltar ao ranking.</p>
  ${minha ? `<button class="btn" data-a="verprenda" data-v="${p.id}">Ver minha prenda</button>` : p.confirmei ? `<p>Você já confirmou. Falta o resto da turma.</p>` : `<button class="btn" data-a="cumpriu" data-v="${p.id}">Cumpriu!</button>`}</section>`; }).join("");
function mostrarPrenda(p) {
  try { localStorage.setItem("prenda", p.id + p.texto); } catch {}
  janela.className = "sorteio";
  abrir(`<h2>Sua prenda da semana</h2><p class="grande">${esc(p.texto)}</p><p>${p.campeoes ? `Venceu a semana: ${esc(p.campeoes)}. ` : ""}Mande a prova no grupo. Você continua marcando seus hábitos e volta ao ranking com ${p.precisa} ${p.precisa > 1 ? "confirmações" : "confirmação"} da turma.</p>
  <button class="btn" data-a="avisar" data-v="${p.id}">Avisar no WhatsApp</button>${p.pode_trocar ? `<button class="btn claro" data-a="trocar" data-v="${p.id}">Trocar de prenda (1 por mês)</button>` : ""}${FECHAR}`);
}
function telaTurma() {
  if (!S.turma) return `<header class="topo"><h1>Turma</h1><p>Entre com o código de alguém ou crie a sua e chame o pessoal.</p></header>${semTurma()}${conta()}`;
  const ult = g => { if (!g.ultimo) return "Ainda não marcou nada"; const d = diasAte(g.ultimo, S.hoje); return d <= 0 ? "Marcou hoje" : d === 1 ? "Última marcação ontem" : `Sem marcar há ${d} dias`; };
  return `<header class="topo"><h1>${esc(S.turma.nome)}</h1><p>${S.gente.length === 1 ? "Só você por enquanto. Chame o pessoal." : S.gente.length + " pessoas na corrida."}</p></header>
  <div style="padding:0 20px"><button class="btn" data-a="convidar">Convidar para a turma</button><p class="suave" style="margin-top:12px">Ou passe o código:</p><p class="codigo">${esc(S.turma.codigo)}</p></div>
  <div class="sec"><h2>O que rolou</h2>${S.atividades.map(a => `<div class="linha"><div><strong>${a.meu ? "Você" : esc(a.de)}</strong> marcou ${a.habito ? esc(a.habito) : "um hábito privado"}<p>${a.dia === S.hoje ? "Hoje" : a.dia === S.ontem ? "Ontem" : new Date(a.dia + "T12:00").toLocaleDateString("pt-BR")}</p></div>
    ${a.meu ? (a.forcas ? `<span class="suave" style="flex:none">${a.forcas} ${a.forcas > 1 ? "forças" : "força"}</span>` : "") : `<button class="forca" data-a="forca" data-v="${a.id}" aria-pressed="${a.dei}">Força${a.forcas ? " " + a.forcas : ""}</button>`}</div>`).join("") || `<p class="suave">Quando alguém marcar um hábito, aparece aqui.</p>`}</div>
  <div class="sec"><h2>Metas da turma</h2>${S.gente.map(g => `<div class="linha"><div><strong>${esc(g.nome)}</strong>, ${ult(g).toLowerCase()}<p>${g.habitos.map(h => `${esc(h.nome)} (${freq(h).toLowerCase()})`).join("; ") || "Sem hábitos ainda"}</p></div>${g.id === S.eu.id ? "" : `<button class="forca" data-a="cutucar" data-v="${g.id}">Cutucar</button>`}</div>`).join("")}</div>
  <div class="sec"><h2>Prendas do sorteio</h2><p class="suave">Qualquer pessoa da turma pode mexer na lista.</p>${S.opcoes.map(o => `<div class="linha"><div>${esc(o.texto)}</div><button class="link perigo" data-a="tiraropcao" data-v="${o.id}" aria-label="Tirar ${esc(o.texto)}">Tirar</button></div>`).join("")}
  <form data-f="opcoes" style="margin-top:16px"><label>Nova prenda<input name="texto" required minlength="3" maxlength="80" autocomplete="off"></label><p class="erro" role="alert"></p><button class="btn claro">Adicionar prenda</button></form></div>${conta()}`;
}
const conta = () => `<div class="sec"><h2>Sua conta</h2><p class="suave">Usuário: ${esc(S.eu.usuario)}</p><button class="link" data-a="guia" data-v="0">Como funciona</button><br><button class="link" data-a="sair">Sair da conta</button><br>
  ${S.eu.admin ? `<button class="link" data-a="admin">Trocar a senha de alguém</button><br>` : ""}${S.turma ? `<button class="link" data-a="sairturma">Sair da turma</button><br>` : ""}<button class="link perigo" data-a="apagar">Apagar minha conta</button></div>`;

function abrir(html) { janela.innerHTML = html; if (!janela.open) janela.showModal(); }
const FECHAR = `<button type="button" class="btn claro" data-a="fechar">Voltar</button>`;
function janelaNovo() {
  abrir(`<h2>Novo hábito</h2><div class="modelos">${MODELOS.map((m, i) => `<button type="button" data-a="modelo" data-v="${i}" aria-pressed="false">${m[0]}</button>`).join("")}</div>
  <form data-f="habitos"><label>Nome<input name="nome" required maxlength="40" autocomplete="off"></label>
  <label>O mínimo que já conta<input name="minimo" maxlength="60" autocomplete="off" placeholder="15 minutos"></label>
  <div class="par"><label>Vezes<input name="vezes" type="number" inputmode="numeric" min="1" max="7" value="3" required></label><label>Período<select name="periodo"><option value="semana">por semana</option><option value="mes">por mês</option></select></label></div>
  <p class="dica">Para todo dia, use 7 por semana.</p>
  <label class="check"><input type="checkbox" name="privado"><span>Esconder o nome da turma<br><small>Continua valendo na corrida</small></span></label>
  <p class="erro" role="alert"></p><button class="btn">Adicionar hábito</button>${FECHAR}</form>`);
}
const confirmar = (t, p, a, b) => abrir(`<h2>${t}</h2><p style="margin-bottom:20px">${p}</p><button class="btn" data-a="${a}" style="margin-bottom:10px">${b}</button>${FECHAR}`);
// ---------- Como funciona ----------
const GUIA = [
  ["Escolha seus hábitos", "Pelo menos 3, na frequência que cabe na sua vida.",
    () => `<div class="g-chips">${[["Tocar violão", 1], ["Meditação", 0], ["Ler um livro", 1], ["Exercício físico", 1], ["Estudar uma língua", 0], ["Ler a Bíblia", 0]].map(([n, on]) => `<span class="${on ? "on" : ""}">${n}</span>`).join("")}</div>`],
  ["Marque os hábitos com um toque", "Esqueceu? Dá pra marcar ontem.",
    () => `<div class="g-marca"><div class="escolha"><b>Hoje</b><span>Ontem</span></div><div class="marca" data-on><svg viewBox="0 0 30 24"><path d="M4 13l8 7L26 4"/></svg></div><strong>Tocar violão</strong></div>`],
  ["Crie novas rotinas COM os seus amigos", "Vendo o seu balão subir!",
    () => `<div class="pista"><div class="raias">${[[.45, 2], [.86, 0], [.62, 1]].map(([p, c]) => raia(p, balao(...CORES[c], Math.round(p * 100)))).join("")}<div class="chegada"></div></div></div>`],
  ["Cuidado com a prenda", "O último lugar paga!",
    () => `<div class="g-prenda">${balao("#80697A", "#fff", "cadeado")}<strong>Mandar um áudio cantando no grupo</strong></div>`]];
let passo = 0;
const chaveGuia = () => "guia-" + S.eu.id;
function guia(n = 0) {
  passo = n; try { localStorage.setItem(chaveGuia(), "1"); } catch {}
  const [t, p, arte] = GUIA[n], fim = n === GUIA.length - 1, faltam = S.habitos.length < S.regras.min;
  janela.className = "guia";
  abrir(`<div class="g-topo"><span class="passos" role="img" aria-label="Passo ${n + 1} de ${GUIA.length}">${GUIA.map((_, i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>${fim ? "" : `<button class="link" data-a="fechar">Pular</button>`}</div>
  <div class="g-arte" aria-hidden="true">${arte()}</div><h2 tabindex="-1">${t}</h2><p>${p}</p>
  <div class="g-pe">${n ? `<button class="btn claro" data-a="guia" data-v="${n - 1}">Voltar</button>` : ""}<button class="btn" data-a="${fim ? "fimguia" : "guia"}" data-v="${n + 1}">${fim ? (faltam ? "Escolher meus hábitos" : "Bora!") : "Continuar"}</button></div>`);
  janela.scrollTop = 0; janela.querySelector("h2").focus({ preventScroll: true });
}
let alvoId;
const acoes = {
  recarregar: carregar, modo() { modo = modo === "criar" ? "entrar" : "criar"; desenhar(); },
  aba(v) { aba = v; desenhar(); scrollTo(0, 0); carregar(); }, dia(v) { dia = v; desenhar(); }, periodo(v) { periodo = v; desenhar(); },
  novo: janelaNovo, fechar: () => janela.close(),
  modelo(v, b) { const m = MODELOS[v], f = janela.querySelector("form"); f.nome.value = m[0]; f.minimo.value = m[1]; f.vezes.max = m[3] === "mes" ? 20 : 7; f.vezes.value = m[2]; f.periodo.value = m[3];
    janela.querySelectorAll(".modelos button").forEach(x => x.setAttribute("aria-pressed", x === b)); },
  async marcar(v, b) { b.disabled = true; const h = S.habitos.find(x => x.id == v);
    try { await api(h[dia] ? "DELETE" : "PUT", `habitos/${v}/${S[dia]}`); } catch (e) { dizer(e.message); }
    await carregar(); const n = S?.habitos.find(x => x.id == v); if (n && n.feitos > h.feitos && n.feitos === n.alvo) dizer(`Meta de ${n.nome} cumprida!`);
    app.querySelector(`.marca[data-v="${v}"]`)?.focus({ preventScroll: true }); },
  habito(v) { alvoId = v; const h = S.habitos.find(x => x.id == v); confirmar(`Encerrar “${esc(h.nome)}”?`, h.criado === S.hoje ? "Ele foi criado hoje, então some por completo." : `Ele sai da sua lista, mas continua contando na corrida até o fim ${h.periodo === "mes" ? "do mês" : "da semana"}. Para mudar a meta, encerre e crie de novo.`, "encerrar", "Encerrar hábito"); },
  async encerrar() { await api("DELETE", "habitos/" + alvoId); janela.close(); dizer("Hábito encerrado"); await carregar(); },
  async forca(v) { await api("POST", "forca/" + v); await carregar(); },
  async convidar() { const link = `${location.origin}/?convite=${S.turma.codigo}`, text = `Bora correr comigo na turma ${S.turma.nome}? Cada um escolhe seus hábitos e a gente se cobra.`;
    if (navigator.share) try { await navigator.share({ text, url: link }); return; } catch (e) { if (e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(`${text} ${link}`); dizer("Convite copiado"); } catch { dizer("Não deu para copiar. Passe o código da turma."); } },
  guia(v) { guia(+v || 0); },
  fimguia() { janela.close(); janela.className = ""; aba = "hoje"; desenhar(); scrollTo(0, 0); if (S.habitos.length < S.regras.min) janelaNovo(); },
  verprenda(v) { mostrarPrenda(S.prendas.find(p => p.id == v)); },
  async cumpriu(v) { await api("POST", `prendas/${v}/ok`); dizer("Confirmado"); await carregar(); },
  async trocar(v) { await api("POST", `prendas/${v}/trocar`); await carregar(); const p = S.prendas.find(x => x.id == v); if (p) mostrarPrenda(p); },
  avisar(v) { const p = S.prendas.find(x => x.id == v); window.open("https://wa.me/?text=" + encodeURIComponent(`Minha prenda no Tamo Junto: ${p.texto}. Cumpri! Confirma lá pra eu voltar ao ranking: ${location.origin}`), "_blank", "noopener"); },
  async tiraropcao(v) { await api("DELETE", "opcoes/" + v); await carregar(); },
  cutucar(v) { const g = S.gente.find(x => x.id == v); window.open("https://wa.me/?text=" + encodeURIComponent(`${g.nome}, sumiu por quê? Tamo junto! Marca um hábito hoje: ${location.origin}`), "_blank", "noopener"); },
  async sair() { await api("POST", "sair"); S = null; aba = "hoje"; modo = "entrar"; desenhar(); },
  sairturma: () => confirmar("Sair da turma?", "Seus hábitos continuam com você. Para voltar, use o código da turma.", "sairturma2", "Sair da turma"),
  async sairturma2() { await api("POST", "turma/sair"); janela.close(); await carregar(); },
  apagar: () => abrir(`<h2>Apagar sua conta?</h2><p style="margin-bottom:16px">Seus hábitos e marcações são apagados para sempre.</p><form data-f="conta/apagar"><label>Sua senha<input name="senha" type="password" required autocomplete="current-password"></label><p class="erro" role="alert"></p><button class="btn">Apagar conta</button>${FECHAR}</form>`),
  admin: () => abrir(`<h2>Trocar a senha de alguém</h2><form data-f="admin/senha"><label>Usuário<input name="usuario" required autocapitalize="none" autocomplete="off"></label><label>Senha nova<input name="senha" required minlength="8" autocomplete="off"></label><p class="erro" role="alert"></p><button class="btn">Trocar senha</button>${FECHAR}</form>`),
};
document.addEventListener("click", async ev => {
  if (ev.target === janela) return janela.close();
  const b = ev.target.closest("[data-a]"); if (!b) return;
  try { await acoes[b.dataset.a](b.dataset.v, b); } catch (e) { if (e.status === 401) carregar(); dizer(e.message); }
});
janela.addEventListener("close", () => { if (!janela.open) janela.className = ""; });
document.addEventListener("change", ev => { if (ev.target.name === "periodo") ev.target.form.vezes.max = ev.target.value === "mes" ? 20 : 7; });
document.addEventListener("submit", async ev => {
  ev.preventDefault(); const f = ev.target, rota = f.dataset.f, botao = f.querySelector(".btn"), d = Object.fromEntries(new FormData(f));
  if (rota === "habitos") { d.vezes = +d.vezes; d.privado = f.privado.checked; }
  botao.disabled = true; f.querySelector(".erro").textContent = "";
  try {
    await api("POST", rota, d);
    if (convite && (rota === "conta" || rota === "entrar")) { try { await api("POST", "turma/entrar", { codigo: convite }); } catch (e) { dizer(e.message); } history.replaceState(null, "", "/"); }
    if (janela.open) janela.close();
    if (rota === "conta/apagar") { S = null; modo = "criar"; aba = "hoje"; }
    if (rota.startsWith("turma")) aba = "turma";
    if (rota === "habitos") dizer("Hábito adicionado"); if (rota === "opcoes") dizer("Prenda adicionada"); if (rota === "admin/senha") dizer("Senha trocada");
    await carregar();
  } catch (e) { f.querySelector(".erro").textContent = e.message; botao.disabled = false; }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && S && !janela.open) carregar(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
carregar();
