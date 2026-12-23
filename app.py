"""Tamo Junto: hábitos em turma. Servidor (FastAPI) + banco (Postgres no ar, SQLite no computador)."""
import calendar, hashlib, hmac, math, os, secrets, time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import (Boolean, Column, Date, DateTime, ForeignKey, Integer, MetaData, String,
                        Table, UniqueConstraint, create_engine, delete, event, func, insert, select, update)
from sqlalchemy.exc import IntegrityError

# ---------- Regras do jogo: mexa aqui ----------
MIN_HABITOS = 3      # hábitos necessários para entrar na corrida
META_TURMA = 70      # % de média que a turma precisa alcançar
LIVRE = 80           # quem cumpre esta % ou mais nunca paga prenda
HORA_FECHA = 12      # a semana fecha na segunda, nesta hora (até lá dá para marcar o domingo)
PRENDAS = ["Mandar um áudio cantando no grupo", "Pagar um café para o campeão", "Selfie com um desconhecido (peça licença antes)",
    "Usar por 1 hora a foto de perfil que o campeão escolher", "Gravar um vídeo dançando 15 segundos",
    "Postar um story elogiando o campeão", "Contar um mico que ninguém do grupo sabe",
    "Pix de R$ 5 para o campeão da semana", "Pix de R$ 10 para o campeão da semana"]
FUSO = ZoneInfo("America/Sao_Paulo")
# -----------------------------------------------

AQUI = Path(__file__).parent
ADMIN = os.getenv("ADMIN_USER", "").strip().lower()
url = os.getenv("DATABASE_URL", "")
if not url:
    if os.getenv("RAILWAY_ENVIRONMENT"):
        raise RuntimeError("Falta a variável DATABASE_URL. Ligue o Postgres ao app no Railway.")
    url = f"sqlite:///{AQUI / 'tamojunto.db'}"
url = url.replace("postgres://", "postgresql://", 1).replace("postgresql://", "postgresql+psycopg://", 1)
engine = create_engine(url, pool_pre_ping=True)
if url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _fk(con, _):
        con.execute("PRAGMA foreign_keys=ON")

md = MetaData()
def fk(col, **k): return ForeignKey(col, ondelete="CASCADE", **k)
turmas = Table("turmas", md, Column("id", Integer, primary_key=True), Column("nome", String(40), nullable=False),
    Column("codigo", String(12), unique=True, nullable=False))
pessoas = Table("pessoas", md, Column("id", Integer, primary_key=True),
    Column("usuario", String(24), unique=True, nullable=False), Column("nome", String(24), nullable=False),
    Column("senha", String(200), nullable=False),
    Column("turma_id", Integer, ForeignKey("turmas.id", ondelete="SET NULL"), index=True),
    Column("entrou", Date))
sessoes = Table("sessoes", md, Column("token", String(64), primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), nullable=False), Column("expira", DateTime(timezone=True), nullable=False))
habitos = Table("habitos", md, Column("id", Integer, primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), nullable=False, index=True), Column("nome", String(40), nullable=False),
    Column("minimo", String(60), nullable=False, default=""), Column("periodo", String(6), nullable=False),
    Column("vezes", Integer, nullable=False), Column("privado", Boolean, nullable=False, default=False),
    Column("criado", Date, nullable=False), Column("encerrado", Date))
feitos = Table("feitos", md, Column("id", Integer, primary_key=True),
    Column("habito_id", Integer, fk("habitos.id"), nullable=False), Column("dia", Date, nullable=False, index=True),
    Column("quando", DateTime(timezone=True), nullable=False), UniqueConstraint("habito_id", "dia"))
forcas = Table("forcas", md, Column("feito_id", Integer, fk("feitos.id"), primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), primary_key=True))
opcoes = Table("opcoes", md, Column("id", Integer, primary_key=True),
    Column("turma_id", Integer, fk("turmas.id"), nullable=False, index=True), Column("texto", String(80), nullable=False))
fechamentos = Table("fechamentos", md, Column("turma_id", Integer, fk("turmas.id"), primary_key=True),
    Column("semana", Date, primary_key=True), Column("campeoes", String(400), nullable=False, default=""),
    Column("pct", Integer, nullable=False, default=0))
prendas = Table("prendas", md, Column("id", Integer, primary_key=True),
    Column("turma_id", Integer, fk("turmas.id"), nullable=False), Column("pessoa_id", Integer, fk("pessoas.id"), nullable=False),
    Column("semana", Date, nullable=False), Column("texto", String(80), nullable=False),
    Column("campeoes", String(400), nullable=False), Column("cumprida", Date), Column("trocada", Date))
oks = Table("oks", md, Column("prenda_id", Integer, fk("prendas.id"), primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), primary_key=True))
md.create_all(engine)

app = FastAPI(title="Tamo Junto", docs_url=None, redoc_url=None, openapi_url=None)
def hoje(): return datetime.now(FUSO).date()
def hora(): return datetime.now(FUSO).hour
def agora(): return datetime.now(timezone.utc)
def erro(msg, status=400): raise HTTPException(status, msg)


# ---------- Contas ----------
def cifrar(senha, sal=None):
    sal = sal or secrets.token_hex(16)
    return sal + "$" + hashlib.scrypt(senha.encode(), salt=bytes.fromhex(sal), n=2**14, r=8, p=1).hex()
def confere(senha, guardada): return hmac.compare_digest(cifrar(senha, guardada.split("$")[0]), guardada)
SENHA_FALSA = cifrar(secrets.token_hex(8))
def resumo(token): return hashlib.sha256(token.encode()).hexdigest()

def abrir_sessao(c, pid, req: Request, resp: Response):
    token = secrets.token_urlsafe(32)
    c.execute(delete(sessoes).where(sessoes.c.expira < agora()))
    c.execute(insert(sessoes).values(token=resumo(token), pessoa_id=pid, expira=agora() + timedelta(days=180)))
    https = req.headers.get("x-forwarded-proto", req.url.scheme) == "https"
    resp.set_cookie("tmj", token, max_age=180 * 86400, httponly=True, samesite="lax", secure=https)

def eu(req: Request):
    with engine.connect() as c:
        p = c.execute(select(pessoas).join(sessoes).where(
            sessoes.c.token == resumo(req.cookies.get("tmj", "")), sessoes.c.expira > agora())).first()
    return p or erro("Entre na sua conta para continuar.", 401)

class Conta(BaseModel):
    usuario: str = Field(pattern=r"^[A-Za-z0-9_.]{3,24}$")
    senha: str = Field(min_length=8, max_length=100)
    nome: str = Field("", max_length=24)
class Login(BaseModel):
    usuario: str = Field(max_length=24)
    senha: str = Field(max_length=100)
class NovaTurma(BaseModel): nome: str = Field(min_length=1, max_length=40)
class Convite(BaseModel): codigo: str = Field(max_length=12)
class Habito(BaseModel):
    nome: str = Field(min_length=1, max_length=40)
    minimo: str = Field("", max_length=60)
    periodo: str = Field(pattern="^(semana|mes)$")
    vezes: int = Field(ge=1, le=20)
    privado: bool = False
class SenhaNova(BaseModel):
    usuario: str = Field(max_length=24)
    senha: str = Field(min_length=8, max_length=100)
class Confirmacao(BaseModel): senha: str = Field(max_length=100)

tentativas = defaultdict(list)

@app.post("/api/conta")
def criar_conta(d: Conta, req: Request, resp: Response):
    usuario = d.usuario.lower()
    with engine.begin() as c:
        try:
            pid = c.execute(insert(pessoas).values(usuario=usuario, nome=d.nome.strip() or d.usuario,
                senha=cifrar(d.senha)).returning(pessoas.c.id)).scalar_one()
        except IntegrityError:
            erro("Esse usuário já existe. Escolha outro.", 409)
        abrir_sessao(c, pid, req, resp)
    return {"ok": True}

@app.post("/api/entrar")
def entrar(d: Login, req: Request, resp: Response):
    u = d.usuario.strip().lower()
    if len(tentativas) > 5000: tentativas.clear()
    tentativas[u] = [t for t in tentativas[u] if t > time.time() - 900]
    if len(tentativas[u]) >= 10: erro("Muitas tentativas. Espere 15 minutos e tente de novo.", 429)
    with engine.begin() as c:
        p = c.execute(select(pessoas).where(pessoas.c.usuario == u)).first()
        if not confere(d.senha, p.senha if p else SENHA_FALSA) or not p:
            tentativas[u].append(time.time())
            erro("Usuário ou senha não conferem.", 401)
        tentativas.pop(u, None)
        abrir_sessao(c, p.id, req, resp)
    return {"ok": True}

@app.post("/api/sair")
def sair(req: Request, resp: Response):
    with engine.begin() as c:
        c.execute(delete(sessoes).where(sessoes.c.token == resumo(req.cookies.get("tmj", ""))))
    resp.delete_cookie("tmj")
    return {"ok": True}

@app.post("/api/conta/apagar")
def apagar_conta(d: Confirmacao, resp: Response, p=Depends(eu)):
    if not confere(d.senha, p.senha): erro("A senha não confere. Nada foi apagado.")
    with engine.begin() as c: c.execute(delete(pessoas).where(pessoas.c.id == p.id))
    resp.delete_cookie("tmj")
    return {"ok": True}

@app.post("/api/admin/senha")
def trocar_senha(d: SenhaNova, p=Depends(eu)):
    if not ADMIN or p.usuario != ADMIN: erro("Só quem administra o app pode fazer isso.", 403)
    with engine.begin() as c:
        pid = c.execute(update(pessoas).where(pessoas.c.usuario == d.usuario.strip().lower())
                        .values(senha=cifrar(d.senha)).returning(pessoas.c.id)).scalar()
        if not pid: erro("Não existe ninguém com esse usuário.", 404)
        c.execute(delete(sessoes).where(sessoes.c.pessoa_id == pid))
    return {"ok": True}


# ---------- Turmas ----------
@app.post("/api/turma")
def criar_turma(d: NovaTurma, p=Depends(eu)):
    if p.turma_id: erro("Saia da turma atual antes de criar outra.")
    codigo = "".join(secrets.choice("ABCDEFGHJKMNPQRSTUVWXYZ23456789") for _ in range(8))
    with engine.begin() as c:
        tid = c.execute(insert(turmas).values(nome=d.nome.strip() or "Turma", codigo=codigo).returning(turmas.c.id)).scalar_one()
        c.execute(insert(opcoes), [{"turma_id": tid, "texto": x} for x in PRENDAS])
        c.execute(update(pessoas).where(pessoas.c.id == p.id).values(turma_id=tid, entrou=hoje()))
    return {"ok": True}

@app.post("/api/turma/entrar")
def entrar_turma(d: Convite, p=Depends(eu)):
    if p.turma_id: erro("Saia da turma atual antes de entrar em outra.")
    with engine.begin() as c:
        tid = c.execute(select(turmas.c.id).where(turmas.c.codigo == d.codigo.strip().upper())).scalar()
        if not tid: erro("Código não encontrado. Confira com quem te convidou.", 404)
        c.execute(update(pessoas).where(pessoas.c.id == p.id).values(turma_id=tid, entrou=hoje()))
    return {"ok": True}

@app.post("/api/turma/sair")
def sair_turma(p=Depends(eu)):
    with engine.begin() as c: c.execute(update(pessoas).where(pessoas.c.id == p.id).values(turma_id=None))
    return {"ok": True}


# ---------- Hábitos ----------
def meu_habito(c, hid, p):
    h = c.execute(select(habitos).where(habitos.c.id == hid, habitos.c.pessoa_id == p.id)).first()
    return h or erro("Esse hábito não existe mais.", 404)

@app.post("/api/habitos")
def criar_habito(d: Habito, p=Depends(eu)):
    if d.periodo == "semana" and d.vezes > 7: erro("Uma semana tem no máximo 7 dias.")
    if not d.nome.strip(): erro("Dê um nome ao hábito.")
    with engine.begin() as c:
        n = c.execute(select(func.count()).where(habitos.c.pessoa_id == p.id, habitos.c.encerrado.is_(None))).scalar()
        if n >= 20: erro("O limite é de 20 hábitos. Encerre um antes de criar outro.")
        c.execute(insert(habitos).values(pessoa_id=p.id, nome=d.nome.strip(), minimo=d.minimo.strip(),
            periodo=d.periodo, vezes=d.vezes, privado=d.privado, criado=hoje()))
    return {"ok": True}

@app.delete("/api/habitos/{hid}")
def encerrar(hid: int, p=Depends(eu)):
    with engine.begin() as c:
        h = meu_habito(c, hid, p)
        if h.criado == hoje(): c.execute(delete(habitos).where(habitos.c.id == hid))
        elif not h.encerrado: c.execute(update(habitos).where(habitos.c.id == hid).values(encerrado=hoje()))
    return {"ok": True}

def dia_valido(dia, h):
    if dia not in (hoje(), hoje() - timedelta(days=1)): erro("Só dá para marcar hoje ou ontem.")
    if dia < semana_de(hoje())[0] and hora() >= HORA_FECHA: erro("A semana passada já fechou.")
    if dia < h.criado: erro("Esse hábito ainda não existia nesse dia.")
    if h.encerrado: erro("Esse hábito já foi encerrado.")

@app.put("/api/habitos/{hid}/{dia}")
def marcar(hid: int, dia: date, p=Depends(eu)):
    try:
        with engine.begin() as c:
            dia_valido(dia, meu_habito(c, hid, p))
            c.execute(insert(feitos).values(habito_id=hid, dia=dia, quando=agora()))
    except IntegrityError: pass  # já estava marcado
    return {"ok": True}

@app.delete("/api/habitos/{hid}/{dia}")
def desmarcar(hid: int, dia: date, p=Depends(eu)):
    with engine.begin() as c:
        dia_valido(dia, meu_habito(c, hid, p))
        c.execute(delete(feitos).where(feitos.c.habito_id == hid, feitos.c.dia == dia))
    return {"ok": True}

@app.post("/api/forca/{fid}")
def dar_forca(fid: int, p=Depends(eu)):
    with engine.begin() as c:
        dono = c.execute(select(pessoas).select_from(pessoas.join(habitos).join(feitos)).where(feitos.c.id == fid)).first()
        if not dono or not p.turma_id or dono.turma_id != p.turma_id: erro("Essa atividade não existe mais.", 404)
        if dono.id == p.id: erro("A força é para os outros.")
        cond = (forcas.c.feito_id == fid) & (forcas.c.pessoa_id == p.id)
        if c.execute(select(forcas).where(cond)).first(): c.execute(delete(forcas).where(cond))
        else: c.execute(insert(forcas).values(feito_id=fid, pessoa_id=p.id))
    return {"ok": True}


# ---------- Prendas ----------
class Opcao(BaseModel): texto: str = Field(min_length=3, max_length=80)

@app.post("/api/opcoes")
def nova_opcao(d: Opcao, p=Depends(eu)):
    if not p.turma_id: erro("Entre em uma turma primeiro.")
    if len(d.texto.strip()) < 3: erro("Descreva a prenda.")
    with engine.begin() as c:
        if c.execute(select(func.count()).where(opcoes.c.turma_id == p.turma_id)).scalar() >= 40: erro("A lista já tem 40 prendas.")
        c.execute(insert(opcoes).values(turma_id=p.turma_id, texto=d.texto.strip()))
    return {"ok": True}

@app.delete("/api/opcoes/{oid}")
def tirar_opcao(oid: int, p=Depends(eu)):
    with engine.begin() as c:
        if c.execute(select(func.count()).where(opcoes.c.turma_id == p.turma_id)).scalar() <= 2: erro("Deixe pelo menos 2 prendas na lista.")
        c.execute(delete(opcoes).where(opcoes.c.id == oid, opcoes.c.turma_id == p.turma_id))
    return {"ok": True}

def precisa(outros): return max(1, math.ceil(outros / 2))

def prenda_aberta(c, prid, p):
    x = c.execute(select(prendas).where(prendas.c.id == prid, prendas.c.turma_id == p.turma_id,
                                        prendas.c.cumprida.is_(None)).with_for_update()).first()
    return x or erro("Essa prenda já foi resolvida.", 404)

@app.post("/api/prendas/{prid}/ok")
def confirmar(prid: int, p=Depends(eu)):
    with engine.begin() as c:
        x = prenda_aberta(c, prid, p)
        if x.pessoa_id == p.id: erro("Quem confirma é o resto da turma.")
        if not c.execute(select(oks).where(oks.c.prenda_id == prid, oks.c.pessoa_id == p.id)).first():
            c.execute(insert(oks).values(prenda_id=prid, pessoa_id=p.id))
        na_turma = select(func.count()).select_from(pessoas).where(pessoas.c.turma_id == p.turma_id, pessoas.c.id != x.pessoa_id)
        n = c.execute(select(func.count()).select_from(oks).where(oks.c.prenda_id == prid)).scalar()
        if n >= precisa(c.execute(na_turma).scalar()):
            c.execute(update(prendas).where(prendas.c.id == prid).values(cumprida=hoje()))
    return {"ok": True}

def ja_trocou(c, pid):
    return bool(c.execute(select(prendas.c.id).where(prendas.c.pessoa_id == pid, prendas.c.trocada >= hoje().replace(day=1))).first())

@app.post("/api/prendas/{prid}/trocar")
def trocar(prid: int, p=Depends(eu)):
    with engine.begin() as c:
        x = prenda_aberta(c, prid, p)
        if x.pessoa_id != p.id: erro("Só quem recebeu a prenda pode trocar.", 403)
        if ja_trocou(c, p.id): erro("Você já trocou de prenda neste mês.")
        if c.execute(select(oks).where(oks.c.prenda_id == prid)).first(): erro("Alguém já confirmou essa prenda. Não dá mais para trocar.")
        outras = [t for t in c.execute(select(opcoes.c.texto).where(opcoes.c.turma_id == p.turma_id)).scalars() if t != x.texto]
        if not outras: erro("Não há outra prenda na lista.")
        c.execute(update(prendas).where(prendas.c.id == prid).values(texto=secrets.choice(outras), trocada=hoje()))
    return {"ok": True}

def fechar_semana(tid):
    """Fecha a semana passada uma única vez: guarda o campeão e sorteia a prenda do último lugar."""
    d = hoje(); si, _ = semana_de(d); ini, fim = si - timedelta(7), si - timedelta(1)
    if d == si and hora() < HORA_FECHA: return
    chave = (fechamentos.c.turma_id == tid) & (fechamentos.c.semana == ini)
    with engine.connect() as c:
        if c.execute(select(fechamentos.c.semana).where(chave)).first(): return
    try:
        with engine.begin() as c:
            c.execute(insert(fechamentos).values(turma_id=tid, semana=ini, campeoes="", pct=0))
            gente = c.execute(select(pessoas).where(pessoas.c.turma_id == tid, pessoas.c.entrou <= fim)).all()
            if not gente: return
            ids = [g.id for g in gente]; por_pessoa, dias = defaultdict(list), defaultdict(set)
            for h in c.execute(select(habitos).where(habitos.c.pessoa_id.in_(ids))): por_pessoa[h.pessoa_id].append(h)
            for f in c.execute(select(feitos).join(habitos).where(habitos.c.pessoa_id.in_(ids), feitos.c.dia >= ini)): dias[f.habito_id].add(f.dia)
            notas = [l for l in corrida(gente, por_pessoa, dias, ini, fim, False, True)["linhas"] if l["pct"] is not None]
            devendo = set(c.execute(select(prendas.c.pessoa_id).where(prendas.c.turma_id == tid, prendas.c.cumprida.is_(None))).scalars())
            livres = [l for l in notas if l["id"] not in devendo]
            if not livres: return
            topo = max(l["pct"] for l in livres)
            if topo == 0: return
            nomes = [l["nome"] for l in livres if l["pct"] == topo]
            campeoes = nomes[0] if len(nomes) == 1 else ", ".join(nomes[:-1]) + " e " + nomes[-1]
            c.execute(update(fechamentos).where(chave).values(campeoes=campeoes, pct=topo))
            pior = min(l["pct"] for l in notas)
            lista = c.execute(select(opcoes.c.texto).where(opcoes.c.turma_id == tid)).scalars().all()
            if pior < min(topo, LIVRE) and lista:
                for l in livres:
                    if l["pct"] == pior:
                        c.execute(insert(prendas).values(turma_id=tid, pessoa_id=l["id"], semana=ini, texto=secrets.choice(lista), campeoes=campeoes))
    except IntegrityError: pass  # outra pessoa abriu o app no mesmo instante e já fechou


# ---------- Pontuação ----------
def semana_de(d):
    ini = d - timedelta(days=d.weekday())
    return ini, ini + timedelta(days=6)
def mes_de(d): return d.replace(day=1), d.replace(day=calendar.monthrange(d.year, d.month)[1])

def alvo(h, ini, fim, mensal):
    """Quantas vezes o hábito precisa ser feito no período. None = não conta nele."""
    if h.periodo == "mes" and not mensal: return None
    comeco = max(ini, h.criado)
    # Hábito encerrado continua valendo até o fim daquela semana (ou mês, se for mensal).
    if h.encerrado: fim = min(fim, (mes_de if h.periodo == "mes" else semana_de)(h.encerrado)[1])
    dias = (fim - comeco).days + 1
    if dias <= 0: return None
    if h.periodo == "mes" or not mensal: return min(h.vezes, dias)
    return max(1, min(dias, round(h.vezes * dias / 7)))

def pontuar(hs, dias_feitos, ini, fim, mensal):
    notas = []
    for h in hs:
        a = alvo(h, ini, fim, mensal)
        if a: notas.append(min(1, sum(ini <= d <= fim for d in dias_feitos[h.id]) / a))
    return round(100 * sum(notas) / len(notas)) if notas else None

def corrida(gente, por_pessoa, dias_feitos, ini, fim, mensal, passada=False):
    linhas = []
    for g in gente:
        hs = por_pessoa[g.id]
        validos = [h for h in hs if h.criado <= fim and (not h.encerrado or h.encerrado >= (ini if passada else fim + timedelta(1)))]
        pct = pontuar(hs, dias_feitos, ini, fim, mensal) if len(validos) >= MIN_HABITOS else None
        linhas.append({"id": g.id, "nome": g.nome, "pct": pct, "faltam": max(0, MIN_HABITOS - len(validos))})
    linhas.sort(key=lambda l: (-(l["pct"] if l["pct"] is not None else -1), l["nome"].lower()))
    for l in linhas:
        l["pos"] = None if l["pct"] is None else 1 + sum((o["pct"] or 0) > l["pct"] for o in linhas)
    ns = [l["pct"] for l in linhas if l["pct"] is not None]
    return {"linhas": linhas, "media": round(sum(ns) / len(ns)) if ns else None}

@app.get("/api/estado")
def estado(p=Depends(eu)):
    if p.turma_id: fechar_semana(p.turma_id)
    d = hoje()
    si, sf = semana_de(d); mi, mf = mes_de(d); pi, pf = si - timedelta(7), sf - timedelta(7)
    with engine.connect() as c:
        turma = c.execute(select(turmas).where(turmas.c.id == p.turma_id)).first() if p.turma_id else None
        gente = c.execute(select(pessoas.c.id, pessoas.c.nome).where(pessoas.c.turma_id == p.turma_id)).all() if turma else [p]
        ids = [g.id for g in gente]
        hs = c.execute(select(habitos).where(habitos.c.pessoa_id.in_(ids)).order_by(habitos.c.id)).all()
        fs = c.execute(select(feitos).join(habitos).where(habitos.c.pessoa_id.in_(ids), feitos.c.dia >= min(mi, pi))).all()
        ultimos = dict(c.execute(select(habitos.c.pessoa_id, func.max(feitos.c.dia)).join(feitos)
                                 .where(habitos.c.pessoa_id.in_(ids)).group_by(habitos.c.pessoa_id)).all())
        rec = c.execute(select(feitos.c.id, feitos.c.dia, feitos.c.quando, habitos.c.nome, habitos.c.privado, habitos.c.pessoa_id)
                        .join(habitos).where(habitos.c.pessoa_id.in_(ids)).order_by(feitos.c.id.desc()).limit(8)).all()
        abertas = c.execute(select(prendas).where(prendas.c.turma_id == p.turma_id, prendas.c.pessoa_id.in_(ids),
                                                  prendas.c.cumprida.is_(None)).order_by(prendas.c.id)).all() if turma else []
        votos = c.execute(select(oks).where(oks.c.prenda_id.in_([x.id for x in abertas]))).all() if abertas else []
        fechada = c.execute(select(fechamentos).where(fechamentos.c.turma_id == p.turma_id, fechamentos.c.semana == pi)).first() if turma else None
        lista = c.execute(select(opcoes.c.id, opcoes.c.texto).where(opcoes.c.turma_id == p.turma_id).order_by(opcoes.c.id)).all() if turma else []
        trocou = ja_trocou(c, p.id)
        fz = c.execute(select(forcas).where(forcas.c.feito_id.in_([r.id for r in rec]))).all() if rec else []
    por_pessoa, dias = defaultdict(list), defaultdict(set)
    for h in hs: por_pessoa[h.pessoa_id].append(h)
    for f in fs: dias[f.habito_id].add(f.dia)
    nomes = {g.id: g.nome for g in gente}
    ativos = lambda pid: [h for h in por_pessoa[pid] if not h.encerrado]

    meus = []
    for h in ativos(p.id):
        ini, fim = (mi, mf) if h.periodo == "mes" else (si, sf)
        meus.append({"id": h.id, "nome": h.nome, "minimo": h.minimo, "periodo": h.periodo, "vezes": h.vezes,
            "privado": h.privado, "alvo": alvo(h, ini, fim, h.periodo == "mes"), "criado": h.criado,
            "feitos": sum(ini <= x <= fim for x in dias[h.id]),
            "hoje": d in dias[h.id], "ontem": d - timedelta(1) in dias[h.id]})
    return {
        "eu": {"id": p.id, "nome": p.nome, "usuario": p.usuario, "admin": bool(ADMIN) and p.usuario == ADMIN},
        "turma": {"nome": turma.nome, "codigo": turma.codigo} if turma else None,
        "hoje": d, "ontem": d - timedelta(1), "fim_semana": sf, "fim_mes": mf,
        "regras": {"min": MIN_HABITOS, "meta": META_TURMA}, "habitos": meus,
        "semana": corrida(gente, por_pessoa, dias, si, sf, False), "mes": corrida(gente, por_pessoa, dias, mi, mf, True),
        "campeoes": {"nomes": fechada.campeoes, "pct": fechada.pct} if fechada and fechada.campeoes else None,
        "domingo_aberto": d == si and hora() < HORA_FECHA, "livre": LIVRE, "hora_fecha": HORA_FECHA,
        "opcoes": [{"id": o.id, "texto": o.texto} for o in lista],
        "prendas": [{"id": x.id, "pessoa": x.pessoa_id, "nome": nomes[x.pessoa_id], "texto": x.texto, "campeoes": x.campeoes,
            "oks": sum(v.prenda_id == x.id for v in votos), "precisa": precisa(len(gente) - 1),
            "confirmei": any(v.prenda_id == x.id and v.pessoa_id == p.id for v in votos),
            "pode_trocar": x.pessoa_id == p.id and not trocou and not any(v.prenda_id == x.id for v in votos)} for x in abertas],
        "gente": [{"id": g.id, "nome": g.nome, "ultimo": ultimos.get(g.id),
            "habitos": [{"nome": "Hábito privado" if h.privado and g.id != p.id else h.nome,
                         "periodo": h.periodo, "vezes": h.vezes} for h in ativos(g.id)]} for g in gente],
        "atividades": [{"id": r.id, "dia": r.dia, "de": nomes[r.pessoa_id], "meu": r.pessoa_id == p.id,
            "habito": None if r.privado and r.pessoa_id != p.id else r.nome,
            "forcas": sum(f.feito_id == r.id for f in fz),
            "dei": any(f.feito_id == r.id and f.pessoa_id == p.id for f in fz)} for r in rec],
    }

@app.middleware("http")
async def cabecalhos(req, seguir):
    r = await seguir(req)
    r.headers["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Referrer-Policy"] = "same-origin"
    r.headers["Cache-Control"] = "no-store" if req.url.path.startswith("/api") else "no-cache"
    return r

@app.get("/saude")
def saude(): return {"ok": True}
@app.get("/")
def inicio(): return FileResponse(AQUI / "static/index.html")
@app.get("/sw.js")
def sw(): return FileResponse(AQUI / "static/sw.js", media_type="text/javascript")
app.mount("/static", StaticFiles(directory=AQUI / "static"), name="static")
