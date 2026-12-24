const app = document.getElementById("app"), janela = document.getElementById("janela"), aviso = document.getElementById("aviso");
let S = null, aba = "hoje", dia = "hoje", periodo = "semana", modo = "criar", timer;
let turmaId = null, convite = new URLSearchParams(location.search).get("convite") || "";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MODELOS = [
  ["Exercício físico", "30 minutos", 3, "semana"], ["Tocar um instrumento", "15 minutos", 5, "semana"],
  ["Ler um livro", "10 páginas", 5, "semana"], ["Ler a Bíblia", "1 capítulo", 7, "semana"],
  ["Estudar uma língua", "15 minutos", 5, "semana"], ["Meditação", "5 minutos", 5, "semana"],
  ["Beber água", "2 litros", 7, "semana"], ["Usar menos o celular", "No máximo 3 horas", 7, "semana"],
  ["Ficar sem celular", "1 hora antes de dormir", 5, "semana"], ["Dormir no horário", "Na cama na hora combinada", 5, "semana"],
  ["Caminhar", "20 minutos", 3, "semana"], ["Alongar", "5 minutos", 5, "semana"],
  ["Cozinhar em casa", "1 refeição", 3, "semana"], ["Arrumar a casa", "15 minutos", 3, "semana"],
  ["Estudar artigos", "1 artigo", 1, "semana"], ["Organizar as finanças", "Fechar o mês", 1, "mes"],
  ["Ligar para alguém querido", "10 minutos", 1, "semana"], ["Encontrar os amigos", "Um rolê, qualquer um", 2, "mes"]];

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
// Atualização de fundo não pode apagar o que a pessoa está digitando.
const digitando = () => [...app.querySelectorAll("form input")].some(i => i === document.activeElement || (i.type === "radio" ? i.checked !== i.defaultChecked : i.value !== i.defaultValue));
async function carregar(fundo) {
  try { S = await api("GET", "estado" + (turmaId ? `?turma=${turmaId}` : "")); turmaId = S.turma?.id ?? null; } 
  catch (e) { if (e.status === 401) S = null; else { if (S) return dizer(e.message); app.innerHTML = `<div class="topo"><h1>Tamo Junto</h1><p>${esc(e.message)}</p><br><button class="btn" data-a="recarregar">Tentar de novo</button></div>`; return; } }
  if (fundo === true && digitando()) return;
  desenhar();
  let viu = true; try { viu = !S || localStorage.getItem(chaveGuia()); } catch {}
  if (!viu && !janela.open) return capa();
  if (S && convite && !janela.open) return verConvite();
  const minha = S?.minhas_prendas[0]; let vista = null;
  try { vista = localStorage.getItem("prenda"); } catch {}
  if (minha && vista !== minha.id + minha.texto && !janela.open) mostrarPrenda(minha);
}
// Quem já tem conta e abre um link de convite escolhe se entra na turma.
async function verConvite() {
  const codigo = convite; convite = ""; history.replaceState(null, "", "/");
  try {
    const t = await api("GET", "convite/" + encodeURIComponent(codigo));
    if (t.dentro) { turmaId = t.id; aba = "turma"; return carregar(); }
    confirmar(`Entrar na turma ${esc(t.nome)}?`, "Seus hábitos passam a contar nela também. A turma vê o que você marca, menos os hábitos privados.", "aceitar", "Entrar na turma");
    janela.querySelector(".btn").dataset.v = codigo;
  } catch (e) { dizer(e.message); }
}
const freq = h => h.periodo === "mes" ? (h.vezes === 1 ? "1x por mês" : `${h.vezes}x por mês`) : h.vezes === 7 ? "Todo dia" : h.vezes === 1 ? "1x por semana" : `${h.vezes}x por semana`;
const diasAte = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);

function desenhar() {
  if (!S) return app.innerHTML = telaEntrada();
  app.innerHTML = { hoje: telaHoje, calendario: telaCalendario, perfil: telaPerfil, corrida: telaCorrida, turma: telaTurma }[aba]() +
    `<nav aria-label="Principal"><div>${[["hoje", "Hoje"], ["corrida", S.turma && S.modo === "junto" ? "Balão" : "Ranking"], ["turma", S.turmas.length > 1 ? "Turmas" : "Turma"]].map(([k, n]) => `<button data-a="aba" data-v="${k}" ${aba === k || (["calendario", "perfil"].includes(aba) && k === "hoje") ? 'aria-current="page"' : ""}>${n}</button>`).join("")}</div></nav>`;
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
// ---------- Perfil ----------
let evo = null, evoSemana = 7;
const avatar = p => { const [cor, tinta] = CORES[p.id % CORES.length]; return p.foto ? `<img class="avatar" src="/api/avatar/${p.foto}" alt="">` : `<span class="avatar" style="background:${cor};color:${tinta}" aria-hidden="true">${esc([...p.nome][0].toUpperCase())}</span>`; };
async function abrirEvolucao() { evo = await api("GET", "perfil"); if (aba === "perfil") desenhar(); }
const diaMes = d => `${+d.slice(8)}/${+d.slice(5, 7)}`;
function graficoSemanas() {
  const x = evo.semanas[evoSemana], agora = evoSemana === 7;
  return `<div class="grafico" role="group" aria-label="Quanto da meta você cumpriu em cada semana"><div class="g-area"><i class="g-meta" style="bottom:${evo.meta}%"></i>${evo.semanas.map((w, i) => `<button data-a="evosemana" data-v="${i}" aria-pressed="${i === evoSemana}" aria-label="Semana de ${diaMes(w.inicio)}: ${w.pct === null ? "sem hábitos" : w.pct + "%"}">${w.pct === null ? "" : `<b class="${i === 7 ? "aberta" : ""}" style="height:max(4px,${w.pct}%)"></b>`}</button>`).join("")}</div>
  <div class="g-eixo" aria-hidden="true">${evo.semanas.map((w, i) => `<span>${i === 7 ? "Agora" : diaMes(w.inicio)}</span>`).join("")}</div></div>
  <p><strong>${agora ? "Esta semana" : `Semana de ${diaMes(x.inicio)} a ${diaMes(somaDia(x.inicio, 6))}`}: ${x.pct === null ? "sem hábitos ainda" : x.pct + "%"}</strong>${agora && x.pct !== null ? " até agora" : ""}</p>`;
}
function tendencia(h) {
  if (h.periodo === "mes") return `${h.sequencia} ${h.sequencia === 1 ? "mês seguido" : "meses seguidos"}`;
  if (h.recente === null) return "Primeira semana em andamento";
  const d = h.antes === null ? 0 : h.recente - h.antes;
  return `${h.recente}% nas últimas 4 semanas${h.antes === null ? "" : d > 0 ? `, subiu ${d} ${d === 1 ? "ponto" : "pontos"}` : d < 0 ? `, caiu ${-d} ${d === -1 ? "ponto" : "pontos"}` : ", igual às 4 anteriores"}`;
}
function telaPerfil() {
  const e = S.eu, num = (n, t) => `<div><b>${n}</b><span>${t}</span></div>`;
  return `<button class="link voltar" data-a="aba" data-v="hoje">‹ Hoje</button><header class="p-capa">${avatar(e)}<h1>${esc(e.nome)}</h1>${e.bio ? `<p>${esc(e.bio)}</p>` : ""}<button class="btn claro" data-a="editarperfil">${e.bio || e.foto ? "Editar perfil" : "Pôr foto e descrição"}</button></header>
  ${!evo ? `<p class="carregando" style="padding-top:60px">Carregando…</p>` : !evo.desde ? `<div class="sec"><h2>Sua evolução</h2><p class="suave">Ela aparece aqui quando você adicionar seu primeiro hábito.</p></div>` : `
  <div class="numeros">${num(evo.sequencia, evo.sequencia === 1 ? "semana seguida" : "semanas seguidas")}${num(evo.melhor, "melhor sequência")}${num(evo.total, evo.total === 1 ? "hábito marcado" : "hábitos marcados")}</div>
  <div class="sec"><h2>Suas últimas 8 semanas</h2><p class="suave">Quanto você cumpriu da sua meta. A linha tracejada marca os ${evo.meta}%. Só você vê.</p>${graficoSemanas()}<button class="btn claro" style="margin-top:16px" data-a="calendario">Ver calendário</button></div>
  <div class="sec"><h2>Hábito por hábito</h2>${evo.habitos.map(h => `<div class="linha"><div><strong>${esc(h.nome)}</strong><p>${tendencia(h)}</p></div><span class="p-total">${h.total} ${h.total === 1 ? "vez" : "vezes"}</span></div>`).join("") || `<p class="suave">Você não tem hábitos ativos.</p>`}</div>`}${conta()}`;
}
function janelaPerfil() {
  const e = S.eu;
  abrir(`<h2>Editar perfil</h2><div class="p-foto">${avatar(e)}<div><button class="link" data-a="avatar">${e.foto ? "Trocar foto" : "Pôr foto"}</button>${e.foto ? `<button class="link perigo" data-a="tiraravatar">Tirar foto</button>` : ""}</div></div>
  <form data-f="perfil"><label>Como a turma te chama<input name="nome" required maxlength="24" value="${esc(e.nome)}" autocomplete="off"></label>
  <label>Sobre você<textarea name="bio" maxlength="160" rows="3" placeholder="Violão às terças, café todo dia e uma maratona para terminar">${esc(e.bio)}</textarea><small>Até 160 letras. Sua turma vê a foto e a descrição</small></label>
  <p class="erro" role="alert"></p><button class="btn">Salvar perfil</button>${FECHAR}</form>`);
}
function janelaPessoa(g) {
  abrir(`<div class="p-capa">${avatar(g)}<h2>${esc(g.nome)}</h2>${g.bio ? `<p>${esc(g.bio)}</p>` : ""}</div><h3>Hábitos</h3>${g.habitos.map(h => `<div class="linha"><div>${esc(h.nome)}<p>${freq(h)}</p></div></div>`).join("") || `<p class="suave">Sem hábitos ainda.</p>`}<div style="margin-top:20px">${FECHAR}</div>`);
}

// ---------- Calendário ----------
const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"], CHECK = `<svg viewBox="0 0 30 24" aria-hidden="true"><path d="M5 13l7 6L25 5"/></svg>`;
let cal = null, calHabito = 0, calDia = null;
const porExtenso = d => { const t = new Date(d + "T12:00").toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }); return t[0].toUpperCase() + t.slice(1); };
const somaDia = (d, n) => { const x = new Date(d + "T12:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
function faixaSemana() {
  const c = S.calendario, n = c.sequencia;
  return `<button class="faixa ${c.batida ? "batida" : ""}" data-a="calendario" aria-label="Abrir o calendário. ${n} ${n === 1 ? "semana seguida" : "semanas seguidas"} batendo a meta"><span class="f-topo"><b>${n ? `${n} ${n === 1 ? "semana seguida" : "semanas seguidas"}` : "Sua semana"}</b><span>Ver mês ›</span></span>
  <span class="f-dias">${c.dias.map((d, i) => `<span class="${d.feitos ? "feito" : ""} ${d.dia === S.hoje ? "agora" : ""} ${d.dia > S.hoje ? "futuro" : ""}"><small>${d.dia === S.hoje ? "Hoje" : DIAS[i]}</small><i>${d.feitos ? CHECK : +d.dia.slice(8)}</i></span>`).join("")}</span></button>`;
}
async function abrirMes(mes) { cal = await api("GET", "calendario" + (mes ? `?mes=${mes}` : "")); if (!cal.habitos.some(h => h.id === calHabito)) calHabito = 0; calDia = cal.mes.slice(0, 7) === cal.hoje.slice(0, 7) ? cal.hoje : null; if (aba === "calendario") desenhar(); }
function telaCalendario() {
  const topo = `<button class="link voltar" data-a="aba" data-v="hoje">‹ Hoje</button>`;
  if (!cal) return topo + `<p class="carregando">Carregando…</p>`;
  const h = cal.habitos.find(x => x.id === calHabito), n = h ? h.sequencia : cal.sequencia, mensal = h?.periodo === "mes";
  const unidade = mensal ? (n === 1 ? "mês seguido" : "meses seguidos") : n === 1 ? "semana seguida" : "semanas seguidas";
  const nome = new Date(cal.mes + "T12:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const doDia = d => (cal.dias[d] || []).filter(id => !h || id === h.id), nomes = Object.fromEntries(cal.habitos.map(x => [x.id, x.nome]));
  const total = Object.keys(cal.dias).filter(d => d.slice(0, 7) === cal.mes.slice(0, 7) && doDia(d).length).length;
  return `${topo}<header class="c-capa"><div>${balao("#D23545", "#fff", n)}</div><div><h1>${n ? unidade : "Bora começar"}</h1><p>${h ? (n ? `cumprindo a meta de ${esc(h.nome)}` : `Cumpra a meta de ${esc(h.nome)} para subir o balão`) : n ? `com ${cal.meta}% ou mais da sua meta` : `Cumpra ${cal.meta}% da sua meta na semana para subir o balão`}</p></div></header>
  <div class="c-filtro" role="group" aria-label="Hábito">${[{ id: 0, nome: "Todos" }, ...cal.habitos].map(x => `<button data-a="calhabito" data-v="${x.id}" aria-pressed="${x.id === calHabito}">${esc(x.nome)}</button>`).join("")}</div>
  <div class="c-mes"><button data-a="mes" data-v="-1" aria-label="Mês anterior" ${cal.mes <= cal.primeiro ? "disabled" : ""}>‹</button><h2>${nome[0].toUpperCase() + nome.slice(1)}</h2><button data-a="mes" data-v="1" aria-label="Próximo mês" ${cal.mes.slice(0, 7) >= cal.hoje.slice(0, 7) ? "disabled" : ""}>›</button></div>
  <div class="c-grade"><div class="c-dias" aria-hidden="true">${DIAS.map(d => `<span>${d}</span>`).join("")}</div>${cal.semanas.map((s, i) => `<div class="c-semana ${(h ? h.semanas[i] : s.batida) ? "batida" : ""}">${DIAS.map((_, k) => { const d = somaDia(s.inicio, k), q = doDia(d).length, fora = d.slice(0, 7) !== cal.mes.slice(0, 7);
    return `<button data-a="caldia" data-v="${d}" class="${q ? "feito" : ""} ${fora ? "fora" : ""} ${d === cal.hoje ? "agora" : ""}" aria-pressed="${d === calDia}" aria-label="${porExtenso(d)}, ${q === 1 ? "1 hábito" : q + " hábitos"}" ${d > cal.hoje ? "disabled" : ""}><i>${q ? CHECK : +d.slice(8)}</i></button>`; }).join("")}</div>`).join("")}</div>
  <p class="c-legenda"><span></span>${mensal ? `Meta: ${freq(h).toLowerCase()}` : h ? "Semana com a meta cumprida" : `Semana com ${cal.meta}% ou mais da meta`}</p>
  <div class="sec"><h2>${calDia ? porExtenso(calDia) : `${total} ${total === 1 ? "dia ativo" : "dias ativos"} no mês`}</h2>${calDia ? (doDia(calDia).map(id => `<div class="linha"><div>${esc(nomes[id] || "Hábito encerrado")}</div></div>`).join("") || `<p class="suave">Nada marcado nesse dia.</p>`) + `<p class="suave" style="margin-top:14px">${total} ${total === 1 ? "dia ativo" : "dias ativos"} neste mês.</p>` : `<p class="suave">Toque em um dia para ver o que você marcou.</p>`}</div>`;
}
function telaHoje() {
  const n = S.habitos.length, feitos = S.habitos.filter(h => h[dia]).length, falta = S.regras.min - n;
  const data = new Date(S[dia] + "T12:00").toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return `<header class="topo comavatar"><div><h1>${dia === "hoje" ? `Bora, ${esc(S.eu.nome)}` : "Esqueceu ontem?"}</h1><p>${data[0].toUpperCase() + data.slice(1)}${n ? `. ${feitos} de ${n} marcados.` : "."}</p></div><button data-a="perfil" aria-label="Abrir meu perfil">${avatar(S.eu)}</button></header>
  ${quadros(true)}${n ? faixaSemana() : ""}<div class="sec">${n ? `<div class="escolha" role="group" aria-label="Dia">${["hoje", "ontem"].map(d => `<button data-a="dia" data-v="${d}" aria-pressed="${dia === d}">${d === "hoje" ? "Hoje" : "Ontem"}</button>`).join("")}</div>` : ""}
  ${S.habitos.map(h => { const antes = S[dia] < h.criado, cheio = h.feitos >= h.alvo;
    return `<article class="habito"><button class="marca" data-a="marcar" data-v="${h.id}" aria-pressed="${h[dia]}" aria-label="${esc(h.nome)}" ${antes ? "disabled" : ""}><svg viewBox="0 0 30 24" aria-hidden="true"><path d="M4 13l8 7L26 4"/></svg></button>
    <div><h3>${esc(h.nome)}</h3><p>${h.minimo ? esc(h.minimo) + ", " + freq(h).toLowerCase() : freq(h)}${h.privado ? ". Só você vê o nome" : ""}</p>
    <div class="passos ${cheio ? "cheio" : ""}" role="img" aria-label="${h.feitos} de ${h.alvo} ${h.periodo === "mes" ? "neste mês" : "nesta semana"}">${Array.from({ length: h.alvo }, (_, i) => `<i class="${i < h.feitos ? "on" : ""}"></i>`).join("")}</div>${h[dia] && !h.privado ? `<button class="link foto" data-a="foto" data-v="${h.id}">${h.foto[dia] ? "Trocar foto" : "Pôr foto"}</button>` : ""}</div>
    <button class="mais" data-a="habito" data-v="${h.id}" aria-label="Opções de ${esc(h.nome)}">⋮</button></article>`; }).join("")}
  ${falta > 0 ? `<p class="vazio">${n ? `Falta${falta > 1 ? "m" : ""} ${falta} hábito${falta > 1 ? "s" : ""} para você entrar na corrida.` : `Escolha pelo menos ${S.regras.min} hábitos para entrar na corrida. Comece com metas que caibam numa semana ruim.`}</p>` : "<br>"}
  <button class="btn ${falta > 0 ? "" : "claro"}" data-a="novo">Adicionar hábito</button></div>`;
}
function listaTurmas(titulo, texto) {
  return `<header class="topo"><h1>${titulo}</h1><p>${texto}</p></header><div class="turmas">${S.turmas.map(t => `<button data-a="abrirturma" data-v="${t.id}"><span><b>${esc(t.nome)}</b><small>${MODOS[t.modo][0]}, ${t.pessoas} ${t.pessoas > 1 ? "pessoas" : "pessoa"}</small></span>
    <span class="t-nota ${t.prenda ? "deve" : ""}">${t.prenda ? "Deve prenda" : t.modo === "junto" ? (t.media ?? 0) + "%" : t.pos ? t.pos + "º lugar" : "Sem nota"}</span></button>`).join("")}</div>`;
}
const voltar = () => S.turmas.length > 1 ? `<button class="link voltar" data-a="listar">‹ Todas as turmas</button>` : "";
const outraTurma = () => `<div class="sec"><button class="btn claro" data-a="outraturma">Criar ou entrar em outra turma</button></div>`;
function semTurma() {
  return `<div class="sec"><h2>Entrar com um código</h2><form data-f="turma/entrar"><label>Código do convite<input name="codigo" required maxlength="12" autocapitalize="characters" autocomplete="off" value="${esc(convite)}"></label><p class="erro" role="alert"></p><button class="btn">Entrar na turma</button></form></div>
  <div class="sec"><h2>Criar uma turma</h2><form data-f="turma"><label>Nome da turma<input name="nome" required maxlength="40"></label>${camposModo("competicao")}<p class="erro" role="alert"></p><button class="btn claro">Criar turma</button></form></div>`;
}
const MODOS = { competicao: ["Modo Competição", "Cada um no seu balão. O último lugar da semana paga prenda."], junto: ["Modo Tamo Junto", "Todo mundo no mesmo balão. Ninguém paga prenda, e a turma ganha junto."] };
const dataCurta = d => new Date(d + "T12:00").toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
const PREMIOS = {
  junto: ["Rodízio de pizza", "Cinema todo mundo junto", "Churrasco de comemoração", "Karaokê", "Noite de jogos com petiscos", "Viagem para um lugar top"],
  competicao: ["Jantar pago pela turma", "Escolher o próximo rolê", "Um livro de presente", "Lanche por conta da turma", "Ingresso de cinema"] };
const opcoesPremio = (modo, atual) => [["", "Sem prêmio"], ...PREMIOS[modo].map(p => [p, p]), ["outro", "Outro"]].map(([v, n]) => `<option value="${v}" ${v === atual ? "selected" : ""}>${n}</option>`).join("");
const camposModo = (modo, premio = "") => `<fieldset class="modos"><legend>Como vocês vão jogar</legend>${Object.entries(MODOS).map(([k, [n, t]]) => `<label><input type="radio" name="modo" value="${k}" ${k === modo ? "checked" : ""}><span><b>${n}</b><small>${t}</small></span></label>`).join("")}</fieldset>
  <label>Prêmio da temporada<select name="opcao">${opcoesPremio(modo, premio && !PREMIOS[modo].includes(premio) ? "outro" : premio)}</select><small>A temporada dura 4 semanas</small></label>
  <label class="qual" ${premio && !PREMIOS[modo].includes(premio) ? "" : "hidden"}>Qual prêmio?<input name="premio" maxlength="80" autocomplete="off" value="${PREMIOS[modo].includes(premio) ? "" : esc(premio)}" ${premio && !PREMIOS[modo].includes(premio) ? "required" : ""}></label>`;
function encerrada() {
  const f = S.encerrada; if (!f) return "";
  const premio = f.premio ? ` Prêmio: ${esc(f.premio)}.` : "";
  return `<p class="campeao">Temporada ${f.numero}: ${f.modo === "junto" ? (f.ganhou ? `a turma bateu a meta em ${f.batidas} semanas!${premio}` : `a turma bateu a meta em ${f.batidas} de ${f.precisa} semanas. Agora vai!`) : f.ganhou ? `${esc(f.campeoes)} no topo, com ${f.placar[0].pct}%.${premio}` : "ninguém pontuou."}</p>`;
}
const semanasDaTemporada = t => `<ol class="semanas">${t.semanas.map((x, i) => { const estado = x.media !== null ? (x.batida ? "bateu" : "nao") : i + 1 === t.semana ? "agora" : "";
  return `<li class="${estado}"><b>${x.media !== null ? x.media + "%" : i + 1 === t.semana ? "Agora" : "–"}</b><span>Semana ${i + 1}</span></li>`; }).join("")}</ol>`;
function balaoDaTurma(texto) {
  const gente = S.gente.slice(0, 5), w = Math.max(56, gente.length * 26 + 10);
  return `<svg viewBox="0 0 200 236" aria-hidden="true"><path d="M70 160l10 38M130 160l-10 38" stroke="#4A1836" stroke-width="3"/><clipPath id="pano"><path d="M100 1C150 1 184 38 184 82C184 120 152 138 132 160H68C48 138 16 120 16 82C16 38 50 1 100 1Z"/></clipPath><path d="M100 1C150 1 184 38 184 82C184 120 152 138 132 160H68C48 138 16 120 16 82C16 38 50 1 100 1Z" fill="#D23545"/><g clip-path="url(#pano)"><path d="M100 1C160 30 160 110 124 164H76C40 110 40 30 100 1Z" fill="#F7B733"/><path d="M100 1C124 40 122 110 110 164H90C78 110 76 40 100 1Z" fill="#FFDDE3"/></g><rect x="64" y="156" width="72" height="10" rx="4" fill="#8E3B6F"/><rect x="58" y="66" width="84" height="42" rx="21" fill="#4A1836"/><text x="100" y="96" fill="#fff">${texto || (S.semana.media ?? 0) + "%"}</text>
  ${gente.map((g, i) => { const x = 100 + (i - (gente.length - 1) / 2) * 26, [cor, tinta] = CORES[i % CORES.length]; return `<circle cx="${x}" cy="198" r="12" fill="${cor}" stroke="#fff" stroke-width="2"/><text class="mini" x="${x}" y="203" fill="${tinta}">${esc([...g.nome][0].toUpperCase())}</text>`; }).join("")}
  <rect x="${100 - w / 2}" y="206" width="${w}" height="29" rx="7" fill="#4A1836"/></svg>`;
}
function telaJunto() {
  const c = S.semana, meta = S.regras.meta, m = c.media ?? 0, falta = diasAte(S.hoje, S.fim_semana), t = S.temporada, restam = t.precisa - t.batidas;
  const linhas = [...c.linhas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return `${voltar()}${encerrada() || (S.domingo_aberto ? `<p class="campeao">Ainda dá para marcar o domingo. A semana passada fecha hoje às ${S.hora_fecha}h.</p>` : "")}
  <header class="topo"><h1>${esc(S.turma.nome)}</h1><p>Modo Tamo Junto. ${falta === 0 ? "A semana fecha hoje." : falta === 1 ? "Falta 1 dia para fechar a semana." : `Faltam ${falta} dias para fechar a semana.`}</p></header>
  <div class="pista junto"><div class="raias"><div class="raia"><div class="ceu"><div class="balao" style="--p:${Math.min(1, m / meta)}">${balaoDaTurma()}</div></div></div><div class="chegada" aria-hidden="true"></div></div></div>
  <div class="sec"><h2>${m >= meta ? "Meta da semana batida!" : `Faltam ${meta - m} pontos para a chegada`}</h2><p class="suave">O balão sobe com a média da turma, e a chegada é ${meta}%.</p></div>
  ${quadros()}
  <div class="sec"><h2>Temporada ${t.numero}</h2><p class="suave">${restam > 0 ? `Bater a meta em mais ${restam} ${restam > 1 ? "semanas" : "semana"} garante o prêmio` : "Prêmio garantido"}${t.premio ? `: ${esc(t.premio)}` : ""}.</p>${semanasDaTemporada(t)}</div>
  <div class="sec"><h2>Quem está no balão</h2>${linhas.map(l => `<div class="linha"><div><strong>${esc(l.nome)}</strong><p>${l.pct === null ? (l.faltam ? `Falta${l.faltam > 1 ? "m" : ""} ${l.faltam} hábito${l.faltam > 1 ? "s" : ""} para entrar` : "Sem meta nesta semana") : `${l.pct}% da própria meta`}</p></div>${l.id === S.eu.id ? "" : `<button class="forca" data-a="cutucar" data-v="${l.id}">Cutucar</button>`}</div>`).join("")}</div>`;
}
function secaoTemporada() {
  const t = S.temporada, p = S.proxima, dono = S.dono.id === S.eu.id;
  return `<div class="sec"><h2>${MODOS[S.modo][0]}</h2><p class="suave">${t ? `Temporada ${t.numero}, semana ${t.semana} de ${t.semanas.length}. Vai até ${dataCurta(t.fim)}.${t.premio ? ` Prêmio: ${esc(t.premio)}.` : ""}` : "A primeira temporada ainda não começou."}</p>
  ${p ? `<p style="margin-top:8px">A partir de ${dataCurta(p.inicio)}: <strong>${MODOS[p.modo][0]}</strong>${p.premio ? `, valendo ${esc(p.premio)}` : ""}.</p>` : ""}
  ${dono ? `<button class="btn claro" style="margin-top:14px" data-a="modoturma">${p ? "Mudar a próxima temporada" : "Escolher o modo da próxima temporada"}</button>` : `<p class="suave" style="margin-top:8px">Quem escolhe o modo é ${esc(S.dono.nome)}.</p>`}</div>`;
}
function janelaModo() {
  const p = S.proxima, t = S.temporada, seguinte = t ? new Date(new Date(t.fim + "T12:00").getTime() + 864e5).toISOString().slice(0, 10) : S.segundas[0], padrao = p ? p.inicio : seguinte;
  abrir(`<h2>Próxima temporada</h2><form data-f="temporada">${camposModo(p ? p.modo : S.modo, p ? p.premio : t?.premio)}
  <label>Começa em<select name="inicio">${S.segundas.map(d => `<option value="${d}" ${d === padrao ? "selected" : ""}>segunda, ${dataCurta(d)}</option>`).join("")}</select>${t ? `<small>A temporada atual vai até ${dataCurta(t.fim)}. Começar antes encerra ela mais cedo</small>` : ""}</label>
  <p class="erro" role="alert"></p><button class="btn">Salvar temporada</button>${FECHAR}</form>`);
}
function telaCorrida() {
  if (!S.turma && S.turmas.length) return listaTurmas("Ranking", "Qual turma você quer ver?");
  if (!S.turma) return `<header class="topo"><h1>Ranking</h1><p>A corrida é em turma. Entre em uma ou crie a sua.</p></header>${semTurma()}`;
  if (S.modo === "junto") return telaJunto();
  const c = foraDoRanking(S[periodo]), falta = diasAte(S.hoje, periodo === "semana" ? S.fim_semana : S.fim_mes);
  const meta = S.regras.meta, bateu = c.media >= meta;
  return `${voltar()}${encerrada()}${S.campeoes ? `<p class="campeao">Semana passada: ${esc(S.campeoes.nomes)} no topo, com ${S.campeoes.pct}%</p>` : S.domingo_aberto ? `<p class="campeao">Ainda dá para marcar o domingo. A semana passada fecha hoje às ${S.hora_fecha}h.</p>` : ""}
  <header class="topo"><h1>${esc(S.turma.nome)}</h1><p>${falta === 0 ? "Último dia. A corrida fecha hoje." : falta === 1 ? "Falta 1 dia para fechar." : `Faltam ${falta} dias para fechar.`}</p></header>
  <div style="padding:0 20px"><div class="escolha" role="group" aria-label="Período">${[["semana", "Semana"], ["mes", "Mês"]].map(([k, n]) => `<button data-a="periodo" data-v="${k}" aria-pressed="${periodo === k}">${n}</button>`).join("")}</div></div>
  ${pista(c.linhas)}${quadros()}
  ${c.media === null ? "" : `<div class="media"><h2>${bateu ? "Meta da turma batida!" : `Faltam ${meta - c.media} pontos para a meta da turma`}</h2><div class="barra ${bateu ? "bateu" : ""}" style="--w:${c.media}%;--m:${meta}%"><b></b><i></i></div><p class="suave">A média está em ${c.media}%. A meta é ${meta}%, e todo mundo empurra junto.</p></div>`}
  ${S.temporada ? `<div class="sec"><h2>Temporada ${S.temporada.numero}</h2><p class="suave">Semana ${S.temporada.semana} de ${S.temporada.semanas.length}.${S.temporada.premio ? ` Prêmio: ${esc(S.temporada.premio)}.` : ""} Vence quem tiver a maior média das semanas.</p>${S.temporada.placar.map((l, i, a) => `<div class="linha"><strong>${1 + a.filter(o => o.pct > l.pct).length}º ${esc(l.nome)}</strong><span>${l.pct}%</span></div>`).join("") || `<p class="suave" style="margin-top:8px">O placar aparece quando a primeira semana fechar.</p>`}</div>` : ""}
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
const quadros = soMinha => (soMinha ? S.minhas_prendas : S.prendas).map(p => {
  const minha = p.pessoa === S.eu.id;
  return `<section class="prenda"><h2>${minha ? "Você deve" : esc(p.nome) + " deve"} uma prenda${soMinha && S.turmas.length > 1 ? ` na ${esc(p.turma_nome)}` : ""}</h2><p><strong>${esc(p.texto)}.</strong> ${p.campeoes ? `Venceu a semana: ${esc(p.campeoes)}. ` : ""}${p.oks} de ${p.precisa} ${p.precisa > 1 ? "confirmações" : "confirmação"} para voltar ao ranking.</p>
  ${minha ? `<button class="btn" data-a="verprenda" data-v="${p.id}">Ver minha prenda</button>` : p.confirmei ? `<p>Você já confirmou. Falta o resto da turma.</p>` : `<button class="btn" data-a="cumpriu" data-v="${p.id}">Cumpriu!</button>`}</section>`; }).join("");
function mostrarPrenda(p) {
  try { localStorage.setItem("prenda", p.id + p.texto); } catch {}
  janela.className = "sorteio";
  abrir(`<h2>Sua prenda da semana${S.turmas.length > 1 ? ` na ${esc(p.turma_nome)}` : ""}</h2><p class="grande">${esc(p.texto)}</p><p>${p.campeoes ? `Venceu a semana: ${esc(p.campeoes)}. ` : ""}Mande a prova no grupo. Você continua marcando seus hábitos e volta ao ranking com ${p.precisa} ${p.precisa > 1 ? "confirmações" : "confirmação"} da turma.</p>
  <button class="btn" data-a="avisar" data-v="${p.id}">Avisar no WhatsApp</button>${p.pode_trocar ? `<button class="btn claro" data-a="trocar" data-v="${p.id}">Trocar de prenda (1 por mês)</button>` : ""}${FECHAR}`);
}
function telaTurma() {
  if (!S.turma && S.turmas.length) return listaTurmas("Suas turmas", "Seus hábitos contam em todas elas.") + outraTurma();
  if (!S.turma) return `<header class="topo"><h1>Turma</h1><p>Entre com o código de alguém ou crie a sua e chame o pessoal.</p></header>${semTurma()}`;
  const ult = g => { if (!g.ultimo) return "Ainda não marcou nada"; const d = diasAte(g.ultimo, S.hoje); return d <= 0 ? "Marcou hoje" : d === 1 ? "Última marcação ontem" : `Sem marcar há ${d} dias`; };
  return `${voltar()}<header class="topo"><h1>${esc(S.turma.nome)}</h1><p>${S.gente.length === 1 ? "Só você por enquanto. Chame o pessoal." : S.gente.length + " pessoas na corrida."}</p></header>
  <div style="padding:0 20px"><button class="btn" data-a="convidar">Convidar para a turma</button><p class="suave" style="margin-top:12px">Ou passe o código:</p><p class="codigo">${esc(S.turma.codigo)}</p></div>
  ${secaoTemporada()}
  <div class="sec"><h2>O que rolou</h2>${S.atividades.map(a => `<div class="${a.foto ? "linha comfoto" : "linha"}"><div><strong>${a.meu ? "Você" : esc(a.de)}</strong> marcou ${a.habito ? esc(a.habito) : "um hábito privado"}<p>${a.dia === S.hoje ? "Hoje" : a.dia === S.ontem ? "Ontem" : new Date(a.dia + "T12:00").toLocaleDateString("pt-BR")}</p></div>
    ${a.meu ? (a.forcas ? `<span class="suave" style="flex:none">${a.forcas} ${a.forcas > 1 ? "forças" : "força"}</span>` : "") : `<button class="forca" data-a="forca" data-v="${a.id}" aria-pressed="${a.dei}">Força${a.forcas ? " " + a.forcas : ""}</button>`}${a.foto ? `<figure><img src="/api/foto/${a.foto}" loading="lazy" alt="Foto de ${a.meu ? "você" : esc(a.de)}: ${esc(a.habito)}">${a.meu ? `<button class="link" data-a="tirarfoto" data-v="${parseInt(a.foto)}">Tirar foto do ar</button>` : ""}</figure>` : ""}</div>`).join("") || `<p class="suave">Quando alguém marcar um hábito, aparece aqui.</p>`}</div>
  <div class="sec"><h2>Quem é da turma</h2>${S.gente.map(g => `<div class="linha"><button class="pessoa" data-a="${g.id === S.eu.id ? "perfil" : "pessoa"}" data-v="${g.id}">${avatar(g)}<span><strong>${esc(g.nome)}</strong><small>${ult(g)}</small></span></button><div class="p-metas"><p>${g.habitos.map(h => `${esc(h.nome)} (${freq(h).toLowerCase()})`).join("; ") || "Sem hábitos ainda"}</p></div>${g.id === S.eu.id ? "" : `<button class="forca" data-a="cutucar" data-v="${g.id}">Cutucar</button>`}</div>`).join("")}</div>
  ${S.modo === "junto" && S.proxima?.modo !== "competicao" ? "" : `<div class="sec"><h2>Prendas do sorteio</h2><p class="suave">Qualquer pessoa da turma pode mexer na lista.</p>${S.opcoes.map(o => `<div class="linha"><div>${esc(o.texto)}</div><button class="link perigo" data-a="tiraropcao" data-v="${o.id}" aria-label="Tirar ${esc(o.texto)}">Tirar</button></div>`).join("")}
  <form data-f="opcoes" style="margin-top:16px"><label>Nova prenda<input name="texto" required minlength="3" maxlength="80" autocomplete="off"></label><p class="erro" role="alert"></p><button class="btn claro">Adicionar prenda</button></form></div>`}${outraTurma()}<div class="sec" style="padding-top:8px"><button class="link" data-a="sairturma">Sair da turma</button></div>`;
}
const conta = () => `<div class="sec"><h2>Sua conta</h2><p class="suave">Usuário: ${esc(S.eu.usuario)}</p><button class="link" data-a="guia" data-v="0">Como funciona</button><br><button class="link" data-a="sair">Sair da conta</button><br>
  ${S.eu.admin ? `<button class="link" data-a="admin">Trocar a senha de alguém</button><br>` : ""}<button class="link perigo" data-a="apagar">Apagar minha conta</button></div>`;

function abrir(html) { janela.innerHTML = html; if (!janela.open) janela.showModal(); }
const FECHAR = `<button type="button" class="btn claro" data-a="fechar">Voltar</button>`;
function janelaNovo() {
  abrir(`<h2>Novo hábito</h2><div class="modelos">${MODELOS.map((m, i) => `<button type="button" data-a="modelo" data-v="${i}" aria-pressed="false">${m[0]}</button>`).join("")}<button type="button" data-a="meuhabito">Criar o meu</button></div>
  <form data-f="habitos"><label>Nome<input name="nome" required maxlength="40" autocomplete="off"></label>
  <label>O que já conta como feito<input name="minimo" maxlength="60" autocomplete="off" placeholder="15 minutos"></label>
  <div class="par"><label>Vezes<input name="vezes" type="number" inputmode="numeric" min="1" max="7" value="3" required></label><label>Período<select name="periodo"><option value="semana">por semana</option><option value="mes">por mês</option></select></label></div>
  <p class="dica">Para todo dia, use 7 por semana.</p>
  <label class="check"><input type="checkbox" name="privado"><span>Hábito privado<br><small>A turma não vê qual é, mas ele continua valendo</small></span></label>
  <p class="erro" role="alert"></p><button class="btn">Adicionar hábito</button>${FECHAR}</form>`);
}
const confirmar = (t, p, a, b) => abrir(`<h2>${t}</h2><p style="margin-bottom:20px">${p}</p><button class="btn" data-a="${a}" style="margin-bottom:10px">${b}</button>${FECHAR}`);
// ---------- Como funciona ----------
const PASSOS = [
  ["Escolha seus hábitos", "Pelo menos 3, na frequência que cabe na sua vida.", () => `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="24" fill="#FFDDE3"/><path d="M24 14v20M14 24h20" stroke="#D23545" stroke-width="5" stroke-linecap="round"/></svg>`],
  ["Marque com um toque", "Esqueceu? Dá pra marcar ontem.", () => `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="24" fill="#D23545"/><path d="M14 25l7 7 13-15" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`],
  ["Crie novas rotinas COM os seus amigos", "Vendo o seu balão subir!", () => balao("#F7B733", "#4A1836", "")],
  ["Cuidado com a prenda", "No Modo Competição, o último lugar paga!", () => balao("#80697A", "#fff", "cadeado")]];
const chaveGuia = () => "guia-" + S.eu.id;
function capa() {
  try { localStorage.setItem(chaveGuia(), "1"); } catch {}
  janela.className = "guia boasvindas";
  abrir(`<div class="g-arte" aria-hidden="true"><div class="balao">${balaoDaTurma("TMJ")}</div></div>
  <h2 tabindex="-1">Boas-vindas ao Tamo Junto!</h2><p>Sabe aquele hábito que você vive adiando? Agora a turma vai junto.</p>
  <div class="g-pe"><button class="btn" data-a="guia">Começar</button></div>`);
  janela.querySelector("h2").focus({ preventScroll: true });
}
function guia() {
  const faltam = S.habitos.length < S.regras.min, itens = S.turma && S.modo === "junto" ? PASSOS.slice(0, 3) : PASSOS;
  janela.className = "guia";
  abrir(`<h2 tabindex="-1">Como funciona</h2><ol class="g-lista">${itens.map(([t, p, arte]) => `<li><span class="g-icone" aria-hidden="true">${arte()}</span><div><h3>${t}</h3><p>${p}</p></div></li>`).join("")}</ol>
  <div class="g-pe"><button class="btn" data-a="fimguia">${faltam ? "Escolher meus hábitos" : "Bora!"}</button></div>`);
  janela.scrollTop = 0; janela.querySelector("h2").focus({ preventScroll: true });
}
// ---------- Fotos ----------
const arquivo = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
document.body.append(arquivo);
let fotoDe = null;
// Reduz no próprio celular; redesenhar também tira a localização gravada na foto.
async function reduzir(f, quadrada) {
  const url = await new Promise((ok, no) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = no; l.readAsDataURL(f); });
  const img = new Image(); img.src = url; await img.decode();
  if (quadrada) {
    const l = Math.min(img.naturalWidth, img.naturalHeight), q = document.createElement("canvas"); q.width = q.height = 400;
    q.getContext("2d").drawImage(img, (img.naturalWidth - l) / 2, (img.naturalHeight - l) / 2, l, l, 0, 0, 400, 400);
    return new Promise((ok, no) => q.toBlob(b => b ? ok(b) : no(), "image/jpeg", .85));
  }
  const k = Math.min(1, 1080 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(), "image/jpeg", .78));
}
arquivo.addEventListener("change", async () => {
  const f = arquivo.files[0], alvo = fotoDe; if (!f || !alvo) return;
  dizer("Enviando foto…");
  let menor; try { menor = await reduzir(f, alvo.perfil); } catch { return dizer("Não consegui ler essa foto. Tente outra."); }
  try {
    const r = await fetch(alvo.perfil ? "/api/perfil/foto" : `/api/habitos/${alvo.id}/${alvo.dia}/foto`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: menor });
    if (!r.ok) { const j = await r.json().catch(() => ({})); return dizer(typeof j.detail === "string" ? j.detail : "A foto não foi enviada. Tente de novo."); }
  } catch { return dizer("Sem conexão. A foto não foi enviada."); }
  await carregar(); if (alvo.perfil) { if (janela.querySelector("[data-f=perfil]")) { const n = janela.querySelector("[name=nome]").value, b = janela.querySelector("[name=bio]").value; janelaPerfil(); janela.querySelector("[name=nome]").value = n; janela.querySelector("[name=bio]").value = b; } return dizer("Foto do perfil salva"); }
  dizer(S.turma ? "Foto na turma por 7 dias" : "Foto salva por 7 dias");
});
let alvoId;
const acoes = {
  recarregar: carregar, modo() { modo = modo === "criar" ? "entrar" : "criar"; desenhar(); },
  abrirturma(v) { turmaId = +v; scrollTo(0, 0); return carregar(); },
  listar() { turmaId = null; scrollTo(0, 0); return carregar(); },
  outraturma: () => abrir(semTurma() + `<div class="sec">${FECHAR}</div>`),
  async aceitar(v) { janela.close(); const r = await api("POST", "turma/entrar", { codigo: v }); turmaId = r.turma; aba = "turma"; await carregar(); dizer("Você entrou na turma"); },
  aba(v) { aba = v; if (S.turmas.length > 1) { turmaId = null; S.turma = null; } desenhar(); scrollTo(0, 0); carregar(true); }, dia(v) { dia = v; desenhar(); }, periodo(v) { periodo = v; desenhar(); },
  perfil() { aba = "perfil"; evo = null; evoSemana = 7; desenhar(); scrollTo(0, 0); return abrirEvolucao(); },
  evosemana(v) { evoSemana = +v; desenhar(); app.querySelector(`[data-a=evosemana][data-v="${v}"]`).focus({ preventScroll: true }); },
  editarperfil: janelaPerfil, pessoa: v => janelaPessoa(S.gente.find(g => g.id == v)),
  avatar() { fotoDe = { perfil: true }; arquivo.value = ""; arquivo.click(); },
  async tiraravatar() { await api("DELETE", "perfil/foto"); await carregar(); janelaPerfil(); },
  calendario() { aba = "calendario"; calHabito = 0; cal = null; desenhar(); scrollTo(0, 0); return abrirMes(); },
  mes(v) { const [a, m] = cal.mes.split("-").map(Number); return abrirMes(new Date(Date.UTC(a, m - 1 + +v, 1)).toISOString().slice(0, 10)); },
  calhabito(v) { calHabito = +v; const x = app.querySelector(".c-filtro").scrollLeft; desenhar(); app.querySelector(".c-filtro").scrollLeft = x; },
  caldia(v) { calDia = v === calDia ? null : v; const x = app.querySelector(".c-filtro").scrollLeft; desenhar(); app.querySelector(".c-filtro").scrollLeft = x; },
  novo: janelaNovo, modoturma: janelaModo, fechar: () => janela.close(),
  modelo(v, b) { const m = MODELOS[v], f = janela.querySelector("form"); f.nome.value = m[0]; f.minimo.value = m[1]; f.vezes.max = m[3] === "mes" ? 20 : 7; f.vezes.value = m[2]; f.periodo.value = m[3];
    janela.querySelectorAll(".modelos button").forEach(x => x.setAttribute("aria-pressed", x === b)); f.scrollIntoView({ block: "start" }); },
  meuhabito() { const f = janela.querySelector("form"); f.reset(); janela.querySelectorAll(".modelos button").forEach(x => x.setAttribute("aria-pressed", false)); f.scrollIntoView({ block: "start" }); f.nome.focus({ preventScroll: true }); },
  foto(v) { fotoDe = { id: v, dia: S[dia] }; arquivo.value = ""; arquivo.click(); },
  async tirarfoto(v) { await api("DELETE", "foto/" + v); dizer("Foto apagada"); await carregar(); },
  desmarcar(v) { janela.close(); return acoes.marcar(v, app.querySelector(`.marca[data-v="${v}"]`), true); },
  async marcar(v, b, certeza) { const h = S.habitos.find(x => x.id == v);
    if (h[dia] && h.foto[dia] && certeza !== true) { confirmar(`Desmarcar “${esc(h.nome)}”?`, "A foto desse dia também é apagada.", "desmarcar", "Desmarcar"); janela.querySelector(".btn").dataset.v = v; return; }
    b.disabled = true;
    try { await api(h[dia] ? "DELETE" : "PUT", `habitos/${v}/${S[dia]}`); } catch (e) { dizer(e.message); }
    await carregar(); const n = S?.habitos.find(x => x.id == v); if (n && n.feitos > h.feitos && n.feitos === n.alvo) dizer(`Meta de ${n.nome} cumprida!`);
    app.querySelector(`.marca[data-v="${v}"]`)?.focus({ preventScroll: true }); },
  habito(v) { alvoId = v; const h = S.habitos.find(x => x.id == v); confirmar(`Encerrar “${esc(h.nome)}”?`, h.criado === S.hoje ? "Ele foi criado hoje, então some por completo." : `Ele sai da sua lista, mas continua contando na corrida até o fim ${h.periodo === "mes" ? "do mês" : "da semana"}. Para mudar a meta, encerre e crie de novo.`, "encerrar", "Encerrar hábito"); },
  async encerrar() { await api("DELETE", "habitos/" + alvoId); janela.close(); dizer("Hábito encerrado"); await carregar(); },
  async forca(v) { await api("POST", "forca/" + v); await carregar(); },
  async convidar() { const link = `${location.origin}/?convite=${S.turma.codigo}`, text = `Bora correr comigo na turma ${S.turma.nome}? Cada um escolhe seus hábitos e a gente se cobra.`;
    if (navigator.share) try { await navigator.share({ text, url: link }); return; } catch (e) { if (e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(`${text} ${link}`); dizer("Convite copiado"); } catch { dizer("Não deu para copiar. Passe o código da turma."); } },
  guia: () => guia(),
  fimguia() { janela.close(); janela.className = ""; aba = "hoje"; desenhar(); scrollTo(0, 0); if (S.habitos.length < S.regras.min) janelaNovo(); },
  verprenda(v) { mostrarPrenda(S.minhas_prendas.find(p => p.id == v)); },
  async cumpriu(v) { await api("POST", `prendas/${v}/ok?turma=${turmaId}`); dizer("Confirmado"); await carregar(); },
  async trocar(v) { await api("POST", `prendas/${v}/trocar?turma=${S.minhas_prendas.find(x => x.id == v).turma}`); await carregar(); const p = S.minhas_prendas.find(x => x.id == v); if (p) mostrarPrenda(p); },
  avisar(v) { const p = S.minhas_prendas.find(x => x.id == v); window.open("https://wa.me/?text=" + encodeURIComponent(`Minha prenda no Tamo Junto: ${p.texto}. Cumpri! Confirma lá pra eu voltar ao ranking: ${location.origin}`), "_blank", "noopener"); },
  async tiraropcao(v) { await api("DELETE", `opcoes/${v}?turma=${turmaId}`); await carregar(); },
  cutucar(v) { const g = S.gente.find(x => x.id == v); window.open("https://wa.me/?text=" + encodeURIComponent(`${g.nome}, sumiu por quê? Tamo junto! Marca um hábito hoje: ${location.origin}`), "_blank", "noopener"); },
  async sair() { await api("POST", "sair"); S = null; turmaId = null; aba = "hoje"; modo = "entrar"; desenhar(); },
  sairturma: () => confirmar("Sair da turma?", "Seus hábitos continuam com você. Para voltar, use o código da turma.", "sairturma2", "Sair da turma"),
  async sairturma2() { await api("POST", `turma/sair?turma=${turmaId}`); turmaId = null; janela.close(); await carregar(); },
  apagar: () => abrir(`<h2>Apagar sua conta?</h2><p style="margin-bottom:16px">Seus hábitos e marcações são apagados para sempre.</p><form data-f="conta/apagar"><label>Sua senha<input name="senha" type="password" required autocomplete="current-password"></label><p class="erro" role="alert"></p><button class="btn">Apagar conta</button>${FECHAR}</form>`),
  admin: () => abrir(`<h2>Trocar a senha de alguém</h2><form data-f="admin/senha"><label>Usuário<input name="usuario" required autocapitalize="none" autocomplete="off"></label><label>Senha nova<input name="senha" required minlength="8" autocomplete="off"></label><p class="erro" role="alert"></p><button class="btn">Trocar senha</button>${FECHAR}</form>`),
};
document.addEventListener("click", async ev => {
  if (ev.target === janela) return janela.close();
  const b = ev.target.closest("[data-a]"); if (!b) return;
  try { await acoes[b.dataset.a](b.dataset.v, b); } catch (e) { if (e.status === 401) carregar(); dizer(e.message); }
});
janela.addEventListener("close", () => { if (!janela.open) janela.className = ""; });
document.addEventListener("change", ev => {
  if (ev.target.name === "modo") { const o = ev.target.form.opcao; o.innerHTML = opcoesPremio(ev.target.value, o.value === "outro" ? "outro" : ""); }
  if (ev.target.name === "opcao") { const f = ev.target.form, outro = ev.target.value === "outro"; f.querySelector(".qual").hidden = !outro; f.premio.required = outro; if (outro) f.premio.focus(); } if (ev.target.name === "periodo") ev.target.form.vezes.max = ev.target.value === "mes" ? 20 : 7; });
document.addEventListener("submit", async ev => {
  ev.preventDefault(); const f = ev.target, rota = f.dataset.f, botao = f.querySelector(".btn"), d = Object.fromEntries(new FormData(f));
  if (rota === "habitos") { d.vezes = +d.vezes; d.privado = f.privado.checked; }
  if ("opcao" in d) { if (d.opcao !== "outro") d.premio = d.opcao; delete d.opcao; }
  botao.disabled = true; f.querySelector(".erro").textContent = "";
  try {
    const r = await api("POST", rota + (rota === "temporada" || rota === "opcoes" ? `?turma=${turmaId}` : ""), d);
    if (r.turma) turmaId = r.turma;
    if (convite && (rota === "conta" || rota === "entrar")) { try { turmaId = (await api("POST", "turma/entrar", { codigo: convite })).turma; } catch (e) { dizer(e.message); } history.replaceState(null, "", "/"); convite = ""; }
    if (janela.open) janela.close();
    if (rota === "conta/apagar") { S = null; turmaId = null; modo = "criar"; aba = "hoje"; }
    if (rota.startsWith("turma")) aba = "turma";
    if (rota === "habitos") dizer("Hábito adicionado"); if (rota === "perfil") dizer("Perfil salvo"); if (rota === "temporada") dizer("Temporada salva"); if (rota === "opcoes") dizer("Prenda adicionada"); if (rota === "admin/senha") dizer("Senha trocada");
    await carregar();
  } catch (e) { f.querySelector(".erro").textContent = e.message; botao.disabled = false; }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && S && !janela.open) carregar(true); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
carregar();
