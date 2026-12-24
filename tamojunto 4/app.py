"""Tamo Junto: hábitos em turma. Servidor (FastAPI) + banco (Postgres no ar, SQLite no computador)."""
import calendar, hashlib, hmac, math, os, secrets, time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import (Boolean, Column, Date, DateTime, ForeignKey, Integer, LargeBinary, MetaData, String,
                        Table, UniqueConstraint, create_engine, delete, event, func, insert, select, update)
from sqlalchemy.exc import IntegrityError

# ---------- Regras do jogo: mexa aqui ----------
MAX_TURMAS = 10      # turmas por pessoa
MIN_HABITOS = 3      # hábitos necessários para entrar na corrida
META_TURMA = 70      # % de média que a turma precisa alcançar
SEMANAS = 4          # duração da temporada
BATIDAS = 3          # semanas com a meta batida para ganhar o prêmio no Modo Tamo Junto
LIVRE = 80           # quem cumpre esta % ou mais nunca paga prenda
FOTO_DIAS = 7        # depois desses dias a foto é apagada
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
    Column("entrou", Date))  # turma_id e entrou são da versão de uma turma só; hoje vale a tabela membros
membros = Table("membros", md, Column("turma_id", Integer, fk("turmas.id"), primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), primary_key=True, index=True), Column("entrou", Date, nullable=False))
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
temporadas = Table("temporadas", md, Column("turma_id", Integer, fk("turmas.id"), primary_key=True),
    Column("inicio", Date, primary_key=True), Column("modo", String(12), nullable=False), Column("premio", String(80), nullable=False, default=""))
donos = Table("donos", md, Column("turma_id", Integer, fk("turmas.id"), primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), nullable=False))
notas = Table("notas", md, Column("turma_id", Integer, fk("turmas.id"), primary_key=True), Column("semana", Date, primary_key=True),
    Column("pessoa_id", Integer, fk("pessoas.id"), primary_key=True), Column("pct", Integer, nullable=False))
perfis = Table("perfis", md, Column("pessoa_id", Integer, fk("pessoas.id"), primary_key=True),
    Column("bio", String(160), nullable=False, default=""), Column("foto", LargeBinary), Column("versao", Integer, nullable=False, default=0))
fotos = Table("fotos", md, Column("feito_id", Integer, fk("feitos.id"), primary_key=True),
    Column("dados", LargeBinary, nullable=False), Column("quando", DateTime(timezone=True), nullable=False, index=True))
md.create_all(engine)

def migrar():
    """Passa quem veio da versão de uma turma só para a tabela membros. Pode rodar de novo sem efeito."""
    with engine.begin() as c:
        for p in c.execute(select(pessoas).where(pessoas.c.turma_id.is_not(None))).all():
            if not c.execute(select(membros).where(membros.c.turma_id == p.turma_id, membros.c.pessoa_id == p.id)).first():
                c.execute(insert(membros).values(turma_id=p.turma_id, pessoa_id=p.id, entrou=p.entrou or datetime.now(FUSO).date()))
            c.execute(update(pessoas).where(pessoas.c.id == p.id).values(turma_id=None))
migrar()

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

def turmas_de(c, pid):
    return c.execute(select(turmas).join(membros, membros.c.turma_id == turmas.c.id).where(membros.c.pessoa_id == pid)
                     .order_by(membros.c.entrou, turmas.c.id)).all()

def membro(turma: int | None = None, p=Depends(eu)):
    """A pessoa dentro da turma pedida em ?turma=. Sem o parâmetro, vale a única turma dela."""
    with engine.connect() as c: ids = [t.id for t in turmas_de(c, p.id)]
    if turma is None and len(ids) == 1: turma = ids[0]
    if not ids: erro("Entre em uma turma primeiro.")
    if turma not in ids: erro("Você não está nessa turma.", 404)
    return SimpleNamespace(id=p.id, nome=p.nome, turma_id=turma)

def gente_de(tid):
    return select(pessoas.c.id, pessoas.c.nome).join(membros, membros.c.pessoa_id == pessoas.c.id).where(membros.c.turma_id == tid).order_by(membros.c.entrou, pessoas.c.id)

def juntos(c, a, b):
    """As duas pessoas têm alguma turma em comum?"""
    m2 = membros.alias()
    return bool(c.execute(select(membros.c.turma_id).join(m2, m2.c.turma_id == membros.c.turma_id)
                          .where(membros.c.pessoa_id == a, m2.c.pessoa_id == b)).first())

class Conta(BaseModel):
    usuario: str = Field(pattern=r"^[A-Za-z0-9_.]{3,24}$")
    senha: str = Field(min_length=8, max_length=100)
    nome: str = Field("", max_length=24)
class Login(BaseModel):
    usuario: str = Field(max_length=24)
    senha: str = Field(max_length=100)
class NovaTurma(BaseModel):
    nome: str = Field(min_length=1, max_length=40)
    modo: str = Field("competicao", pattern="^(competicao|junto)$")
    premio: str = Field("", max_length=80)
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
def pode_mais_uma(c, p):
    if len(turmas_de(c, p.id)) >= MAX_TURMAS: erro(f"O limite é de {MAX_TURMAS} turmas. Saia de uma antes.")

@app.post("/api/turma")
def criar_turma(d: NovaTurma, p=Depends(eu)):
    codigo = "".join(secrets.choice("ABCDEFGHJKMNPQRSTUVWXYZ23456789") for _ in range(8))
    with engine.begin() as c:
        pode_mais_uma(c, p)
        tid = c.execute(insert(turmas).values(nome=d.nome.strip() or "Turma", codigo=codigo).returning(turmas.c.id)).scalar_one()
        c.execute(insert(opcoes), [{"turma_id": tid, "texto": x} for x in PRENDAS])
        c.execute(insert(donos).values(turma_id=tid, pessoa_id=p.id))
        c.execute(insert(temporadas).values(turma_id=tid, inicio=semana_de(hoje())[0], modo=d.modo, premio=d.premio.strip()))
        c.execute(insert(membros).values(turma_id=tid, pessoa_id=p.id, entrou=hoje()))
    return {"ok": True, "turma": tid}

def por_codigo(c, codigo):
    return c.execute(select(turmas).where(turmas.c.codigo == codigo.strip().upper())).first() or erro("Código não encontrado. Confira com quem te convidou.", 404)

@app.get("/api/convite/{codigo}")
def ver_convite(codigo: str, p=Depends(eu)):
    with engine.connect() as c:
        t = por_codigo(c, codigo)
        return {"id": t.id, "nome": t.nome, "dentro": t.id in [x.id for x in turmas_de(c, p.id)]}

@app.post("/api/turma/entrar")
def entrar_turma(d: Convite, p=Depends(eu)):
    with engine.begin() as c:
        t = por_codigo(c, d.codigo)
        if t.id not in [x.id for x in turmas_de(c, p.id)]:
            pode_mais_uma(c, p)
            c.execute(insert(membros).values(turma_id=t.id, pessoa_id=p.id, entrou=hoje()))
    return {"ok": True, "turma": t.id}

@app.post("/api/turma/sair")
def sair_turma(p=Depends(membro)):
    with engine.begin() as c: c.execute(delete(membros).where(membros.c.turma_id == p.turma_id, membros.c.pessoa_id == p.id))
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

FOTO_MAX = 1_500_000
async def corpo_foto(req: Request):
    dados = bytearray()
    async for parte in req.stream():
        dados += parte
        if len(dados) > FOTO_MAX: erro("A foto ficou grande demais. Tente outra.", 413)
    if dados[:3] != b"\xff\xd8\xff": erro("Não consegui ler essa foto. Tente outra.")
    return bytes(dados)

def feito_no_dia(c, hid, dia):
    return c.execute(select(feitos.c.id).where(feitos.c.habito_id == hid, feitos.c.dia == dia)).scalar()

@app.put("/api/habitos/{hid}/{dia}/foto")
def por_foto(hid: int, dia: date, p=Depends(eu), dados: bytes = Depends(corpo_foto)):
    with engine.begin() as c:
        h = meu_habito(c, hid, p); dia_valido(dia, h)
        if h.privado: erro("Hábito privado não tem foto.")
        fid = feito_no_dia(c, hid, dia) or erro("Marque o hábito antes de pôr a foto.")
        c.execute(delete(fotos).where(fotos.c.feito_id == fid))
        c.execute(insert(fotos).values(feito_id=fid, dados=dados, quando=agora()))
    return {"ok": True}

@app.delete("/api/foto/{fid}")
def tirar_foto(fid: int, p=Depends(eu)):
    minhas = select(feitos.c.id).join(habitos).where(habitos.c.pessoa_id == p.id)
    with engine.begin() as c: c.execute(delete(fotos).where(fotos.c.feito_id == fid, fotos.c.feito_id.in_(minhas)))
    return {"ok": True}

def dividem(a, b):
    with engine.connect() as c: return juntos(c, a, b)

@app.get("/api/foto/{fid}")
def ver_foto(fid: int, p=Depends(eu)):
    with engine.connect() as c:
        f = c.execute(select(fotos.c.dados, habitos.c.privado, pessoas.c.id)
            .select_from(fotos.join(feitos).join(habitos).join(pessoas, pessoas.c.id == habitos.c.pessoa_id))
            .where(fotos.c.feito_id == fid, fotos.c.quando > agora() - timedelta(days=FOTO_DIAS))).first()
    if not f or f.privado or (f.id != p.id and not dividem(f.id, p.id)): erro("Essa foto não existe mais.", 404)
    return Response(f.dados, media_type="image/jpeg")

@app.post("/api/forca/{fid}")
def dar_forca(fid: int, p=Depends(eu)):
    with engine.begin() as c:
        dono = c.execute(select(pessoas).select_from(pessoas.join(habitos).join(feitos)).where(feitos.c.id == fid)).first()
        if not dono or not (dono.id == p.id or juntos(c, dono.id, p.id)): erro("Essa atividade não existe mais.", 404)
        if dono.id == p.id: erro("A força é para os outros.")
        cond = (forcas.c.feito_id == fid) & (forcas.c.pessoa_id == p.id)
        if c.execute(select(forcas).where(cond)).first(): c.execute(delete(forcas).where(cond))
        else: c.execute(insert(forcas).values(feito_id=fid, pessoa_id=p.id))
    return {"ok": True}


# ---------- Prendas ----------
class Opcao(BaseModel): texto: str = Field(min_length=3, max_length=80)

@app.post("/api/opcoes")
def nova_opcao(d: Opcao, p=Depends(membro)):
    if len(d.texto.strip()) < 3: erro("Descreva a prenda.")
    with engine.begin() as c:
        if c.execute(select(func.count()).where(opcoes.c.turma_id == p.turma_id)).scalar() >= 40: erro("A lista já tem 40 prendas.")
        c.execute(insert(opcoes).values(turma_id=p.turma_id, texto=d.texto.strip()))
    return {"ok": True}

@app.delete("/api/opcoes/{oid}")
def tirar_opcao(oid: int, p=Depends(membro)):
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
def confirmar(prid: int, p=Depends(membro)):
    with engine.begin() as c:
        x = prenda_aberta(c, prid, p)
        if x.pessoa_id == p.id: erro("Quem confirma é o resto da turma.")
        if not c.execute(select(oks).where(oks.c.prenda_id == prid, oks.c.pessoa_id == p.id)).first():
            c.execute(insert(oks).values(prenda_id=prid, pessoa_id=p.id))
        na_turma = select(func.count()).select_from(membros).where(membros.c.turma_id == p.turma_id, membros.c.pessoa_id != x.pessoa_id)
        n = c.execute(select(func.count()).select_from(oks).where(oks.c.prenda_id == prid)).scalar()
        if n >= precisa(c.execute(na_turma).scalar()):
            c.execute(update(prendas).where(prendas.c.id == prid).values(cumprida=hoje()))
    return {"ok": True}

def ja_trocou(c, pid, tid):
    return bool(c.execute(select(prendas.c.id).where(prendas.c.pessoa_id == pid, prendas.c.turma_id == tid, prendas.c.trocada >= hoje().replace(day=1))).first())

@app.post("/api/prendas/{prid}/trocar")
def trocar(prid: int, p=Depends(membro)):
    with engine.begin() as c:
        x = prenda_aberta(c, prid, p)
        if x.pessoa_id != p.id: erro("Só quem recebeu a prenda pode trocar.", 403)
        if ja_trocou(c, p.id, p.turma_id): erro("Você já trocou de prenda neste mês.")
        if c.execute(select(oks).where(oks.c.prenda_id == prid)).first(): erro("Alguém já confirmou essa prenda. Não dá mais para trocar.")
        outras = [t for t in c.execute(select(opcoes.c.texto).where(opcoes.c.turma_id == p.turma_id)).scalars() if t != x.texto]
        if not outras: erro("Não há outra prenda na lista.")
        c.execute(update(prendas).where(prendas.c.id == prid).values(texto=secrets.choice(outras), trocada=hoje()))
    return {"ok": True}

def fechar_semanas(tid):
    """Fecha cada semana uma única vez: guarda as notas e, no Modo Competição, o campeão e a prenda do último lugar."""
    d = hoje(); si, _ = semana_de(d)
    semanas = [si - timedelta(7 * k) for k in (4, 3, 2, 1)]
    if d == si and hora() < HORA_FECHA: semanas.pop()
    with engine.connect() as c:
        prontas = set(c.execute(select(fechamentos.c.semana).where(fechamentos.c.turma_id == tid, fechamentos.c.semana >= semanas[0])).scalars())
        ts = ler_temporadas(c, tid)
    for ini in semanas:
        if ini in prontas: continue
        try:
            with engine.begin() as c: fechar(c, tid, ini, modo_em(ts, ini), sortear=ini == si - timedelta(7))
        except IntegrityError: pass  # outra pessoa abriu o app no mesmo instante e já fechou

def fechar(c, tid, ini, modo, sortear):
    fim = ini + timedelta(6)
    c.execute(insert(fechamentos).values(turma_id=tid, semana=ini, campeoes="", pct=0))
    gente = c.execute(gente_de(tid).where(membros.c.entrou <= fim)).all()
    if not gente: return
    ids = [g.id for g in gente]; por_pessoa, dias = defaultdict(list), defaultdict(set)
    for h in c.execute(select(habitos).where(habitos.c.pessoa_id.in_(ids))): por_pessoa[h.pessoa_id].append(h)
    for f in c.execute(select(feitos).join(habitos).where(habitos.c.pessoa_id.in_(ids), feitos.c.dia >= ini)): dias[f.habito_id].add(f.dia)
    ns = [l for l in corrida(gente, por_pessoa, dias, ini, fim, False, True)["linhas"] if l["pct"] is not None]
    if ns: c.execute(insert(notas), [{"turma_id": tid, "semana": ini, "pessoa_id": l["id"], "pct": l["pct"]} for l in ns])
    if modo != "competicao": return
    devendo = set(c.execute(select(prendas.c.pessoa_id).where(prendas.c.turma_id == tid, prendas.c.cumprida.is_(None))).scalars())
    livres = [l for l in ns if l["id"] not in devendo]
    topo = max((l["pct"] for l in livres), default=0)
    if topo == 0: return
    campeoes = juntar([l["nome"] for l in livres if l["pct"] == topo])
    c.execute(update(fechamentos).where(fechamentos.c.turma_id == tid, fechamentos.c.semana == ini).values(campeoes=campeoes, pct=topo))
    pior = min(l["pct"] for l in ns)
    lista = c.execute(select(opcoes.c.texto).where(opcoes.c.turma_id == tid)).scalars().all()
    if sortear and pior < min(topo, LIVRE) and lista:
        for l in livres:
            if l["pct"] == pior:
                c.execute(insert(prendas).values(turma_id=tid, pessoa_id=l["id"], semana=ini, texto=secrets.choice(lista), campeoes=campeoes))


# ---------- Modos e temporadas ----------
def juntar(nomes): return nomes[0] if len(nomes) == 1 else ", ".join(nomes[:-1]) + " e " + nomes[-1]
def ler_temporadas(c, tid): return c.execute(select(temporadas).where(temporadas.c.turma_id == tid).order_by(temporadas.c.inicio)).all()
def modo_em(ts, dia): return next((t.modo for t in reversed(ts) if t.inicio <= dia), "competicao")

def ciclos(ts, ate):
    """Cada escolha vale por temporadas de 4 semanas que se repetem até a próxima escolha."""
    saida = []
    for k, t in enumerate(ts):
        ini, prox = t.inicio, ts[k + 1].inicio if k + 1 < len(ts) else None
        while ini <= ate and (prox is None or ini < prox):
            fim = ini + timedelta(7 * SEMANAS - 1)
            if prox: fim = min(fim, prox - timedelta(1))
            saida.append({"numero": len(saida) + 1, "modo": t.modo, "premio": t.premio, "inicio": ini, "fim": fim})
            ini += timedelta(7 * SEMANAS)
    return saida

def resultado(ciclo, por_semana, nomes):
    """Semanas da temporada, com a média da turma, e o placar de cada pessoa."""
    semanas, soma = [], defaultdict(list)
    ini = ciclo["inicio"]
    while ini <= ciclo["fim"]:
        ns = por_semana.get(ini)
        media = round(sum(ns.values()) / len(ns)) if ns else None
        semanas.append({"inicio": ini, "media": media, "batida": media is not None and media >= META_TURMA})
        for pid, pct in (ns or {}).items(): soma[pid].append(pct)
        ini += timedelta(7)
    fechadas = sum(1 for x in semanas if x["media"] is not None)
    placar = [{"nome": nomes[pid], "pct": round(sum(v) / fechadas)} for pid, v in soma.items() if pid in nomes]
    placar.sort(key=lambda l: (-l["pct"], l["nome"].lower()))
    return {**ciclo, "semanas": semanas, "batidas": sum(x["batida"] for x in semanas), "precisa": BATIDAS, "placar": placar}

def dono_de(c, tid):
    """Quem criou a turma. Se saiu, passa para quem está há mais tempo."""
    na_turma = [g.id for g in c.execute(gente_de(tid))]
    d = c.execute(select(donos.c.pessoa_id).where(donos.c.turma_id == tid)).scalar()
    return d if d in na_turma else na_turma[0] if na_turma else None

class Temporada(BaseModel):
    modo: str = Field(pattern="^(competicao|junto)$")
    premio: str = Field("", max_length=80)
    inicio: date

@app.post("/api/temporada")
def nova_temporada(d: Temporada, p=Depends(membro)):
    if d.inicio not in proximas_segundas(): erro("Escolha uma das próximas segundas-feiras.")
    with engine.begin() as c:
        if dono_de(c, p.turma_id) != p.id: erro("Só quem criou a turma escolhe o modo.", 403)
        c.execute(delete(temporadas).where(temporadas.c.turma_id == p.turma_id, temporadas.c.inicio > hoje()))
        c.execute(insert(temporadas).values(turma_id=p.turma_id, inicio=d.inicio, modo=d.modo, premio=d.premio.strip()))
    return {"ok": True}

def proximas_segundas():
    si, _ = semana_de(hoje())
    return [si + timedelta(7 * k) for k in range(1, SEMANAS + 1)]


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

# ---------- Calendário ----------
def meu_historico(c, pid):
    hs = c.execute(select(habitos).where(habitos.c.pessoa_id == pid).order_by(habitos.c.id)).all()
    dias = defaultdict(set)
    for f in c.execute(select(feitos.c.habito_id, feitos.c.dia).join(habitos).where(habitos.c.pessoa_id == pid)): dias[f.habito_id].add(f.dia)
    return hs, dias

def semana_batida(hs, dias, ini):
    pct = pontuar(hs, dias, ini, ini + timedelta(6), False)
    return pct is not None and pct >= META_TURMA

def habito_batido(h, dias, ini, fim, mensal):
    a = alvo(h, ini, fim, mensal)
    return bool(a) and sum(ini <= d <= fim for d in dias[h.id]) >= a

def sequencia(bateu, mensal=False):
    """Períodos seguidos batidos até hoje. O período atual soma se já bateu, mas não quebra a sequência enquanto está aberto."""
    passo = mes_de if mensal else semana_de
    ini, fim = passo(hoje()); n = int(bateu(ini, fim))
    while True:
        ini, fim = passo(ini - timedelta(1))
        if not bateu(ini, fim): return n
        n += 1

@app.get("/api/calendario")
def calendario(mes: date | None = None, p=Depends(eu)):
    m1, m2 = mes_de(mes or hoje())
    ini, fim = semana_de(m1)[0], semana_de(m2)[1]
    with engine.connect() as c: hs, dias = meu_historico(c, p.id)
    semanas = [ini + timedelta(7 * k) for k in range(((fim - ini).days + 1) // 7)]
    por_dia = defaultdict(list)
    for h in hs:
        for d in sorted(dias[h.id]):
            if ini <= d <= fim: por_dia[d.isoformat()].append(h.id)
    visiveis = [h for h in hs if h.criado <= m2 and (not h.encerrado or h.encerrado >= m1)]
    return {"mes": m1, "hoje": hoje(), "primeiro": mes_de(min((h.criado for h in hs), default=hoje()))[0], "meta": META_TURMA,
        "sequencia": sequencia(lambda a, b: semana_batida(hs, dias, a)),
        "semanas": [{"inicio": s, "batida": semana_batida(hs, dias, s)} for s in semanas], "dias": por_dia,
        "habitos": [{"id": h.id, "nome": h.nome, "periodo": h.periodo, "vezes": h.vezes,
            "sequencia": sequencia(lambda a, b, h=h: habito_batido(h, dias, a, b, h.periodo == "mes"), h.periodo == "mes"),
            "semanas": [h.periodo == "semana" and habito_batido(h, dias, s, s + timedelta(6), False) for s in semanas]} for h in visiveis]}


# ---------- Perfil ----------
class Perfil(BaseModel):
    nome: str = Field(min_length=1, max_length=24)
    bio: str = Field("", max_length=160)

def guardar_perfil(c, pid, **campos):
    if c.execute(select(perfis.c.pessoa_id).where(perfis.c.pessoa_id == pid)).first(): c.execute(update(perfis).where(perfis.c.pessoa_id == pid).values(**campos))
    else: c.execute(insert(perfis).values(pessoa_id=pid, **campos))

def ler_perfis(c, ids):
    """Texto e endereço da foto de cada pessoa, sem carregar as imagens."""
    linhas = c.execute(select(perfis.c.pessoa_id, perfis.c.bio, perfis.c.versao, perfis.c.foto.is_not(None).label("tem")).where(perfis.c.pessoa_id.in_(ids))).all()
    achados = {x.pessoa_id: {"bio": x.bio, "foto": f"{x.pessoa_id}?v={x.versao}" if x.tem else None} for x in linhas}
    return {i: achados.get(i, {"bio": "", "foto": None}) for i in ids}

@app.post("/api/perfil")
def salvar_perfil(d: Perfil, p=Depends(eu)):
    if not d.nome.strip(): erro("Escreva como a turma te chama.")
    with engine.begin() as c:
        c.execute(update(pessoas).where(pessoas.c.id == p.id).values(nome=d.nome.strip()))
        guardar_perfil(c, p.id, bio=" ".join(d.bio.split()))
    return {"ok": True}

@app.put("/api/perfil/foto")
def por_avatar(p=Depends(eu), dados: bytes = Depends(corpo_foto)):
    with engine.begin() as c: guardar_perfil(c, p.id, foto=dados, versao=int(time.time()))
    return {"ok": True}

@app.delete("/api/perfil/foto")
def tirar_avatar(p=Depends(eu)):
    with engine.begin() as c: guardar_perfil(c, p.id, foto=None)
    return {"ok": True}

@app.get("/api/avatar/{pid}")
def ver_avatar(pid: int, p=Depends(eu)):
    with engine.connect() as c:
        foto = c.execute(select(perfis.c.foto).where(perfis.c.pessoa_id == pid)).scalar() if pid == p.id or juntos(c, pid, p.id) else None
    if not foto: erro("Essa foto não existe mais.", 404)
    return Response(foto, media_type="image/jpeg")

@app.get("/api/perfil")
def evolucao(p=Depends(eu)):
    """A evolução é só da própria pessoa: a turma não tem acesso a estes números."""
    with engine.connect() as c: hs, dias = meu_historico(c, p.id)
    si, _ = semana_de(hoje())
    primeira = semana_de(min((h.criado for h in hs), default=hoje()))[0]
    todas = [primeira + timedelta(7 * k) for k in range((si - primeira).days // 7 + 1)]
    pcts = {s: pontuar(hs, dias, s, s + timedelta(6), False) for s in todas}
    melhor = atual = 0
    for s in todas:
        atual = atual + 1 if (pcts[s] or 0) >= META_TURMA else 0
        melhor = max(melhor, atual)
    def media(h, ini_, n):
        notas_ = []
        for k in range(n):
            s = ini_ + timedelta(7 * k); a = alvo(h, s, s + timedelta(6), False)
            if a: notas_.append(min(1, sum(s <= d <= s + timedelta(6) for d in dias[h.id]) / a))
        return round(100 * sum(notas_) / len(notas_)) if notas_ else None
    lista = []
    for h in hs:
        if h.encerrado: continue
        mensal = h.periodo == "mes"
        lista.append({"nome": h.nome, "periodo": h.periodo, "vezes": h.vezes, "total": len(dias[h.id]),
            "sequencia": sequencia(lambda a, b, h=h: habito_batido(h, dias, a, b, mensal), mensal),
            "recente": None if mensal else media(h, si - timedelta(28), 4), "antes": None if mensal else media(h, si - timedelta(56), 4)})
    return {"desde": min((h.criado for h in hs), default=None), "total": sum(len(x) for x in dias.values()), "melhor": melhor,
        "sequencia": sequencia(lambda a, b: semana_batida(hs, dias, a)), "batidas": sum((v or 0) >= META_TURMA for v in pcts.values()), "meta": META_TURMA,
        "semanas": [{"inicio": si - timedelta(7 * k), "pct": pcts.get(si - timedelta(7 * k))} for k in range(7, -1, -1)], "habitos": lista}


def resumo_turma(c, t, p):
    """Uma linha da lista de turmas: modo, quantas pessoas e como está a semana."""
    si, sf = semana_de(hoje())
    gente = c.execute(gente_de(t.id)).all(); ids = [g.id for g in gente]
    por_pessoa, dias = defaultdict(list), defaultdict(set)
    for h in c.execute(select(habitos).where(habitos.c.pessoa_id.in_(ids))): por_pessoa[h.pessoa_id].append(h)
    for f in c.execute(select(feitos).join(habitos).where(habitos.c.pessoa_id.in_(ids), feitos.c.dia >= si)): dias[f.habito_id].add(f.dia)
    presos = set(c.execute(select(prendas.c.pessoa_id).where(prendas.c.turma_id == t.id, prendas.c.cumprida.is_(None))).scalars())
    r = corrida(gente, por_pessoa, dias, si, sf, False)
    eu_ = next(l for l in r["linhas"] if l["id"] == p.id)
    pos = None if eu_["pct"] is None or p.id in presos else 1 + sum((l["pct"] or 0) > eu_["pct"] for l in r["linhas"] if l["id"] not in presos)
    return {"id": t.id, "nome": t.nome, "pessoas": len(gente), "modo": modo_em(ler_temporadas(c, t.id), hoje()),
            "media": r["media"], "pct": eu_["pct"], "pos": pos, "prenda": p.id in presos}

@app.get("/api/estado")
def estado(turma: int | None = None, p=Depends(eu)):
    with engine.connect() as c: minhas = turmas_de(c, p.id)
    for t in minhas: fechar_semanas(t.id)
    escolhida = next((t for t in minhas if t.id == turma), minhas[0] if len(minhas) == 1 else None)
    p = SimpleNamespace(id=p.id, nome=p.nome, usuario=p.usuario, turma_id=escolhida.id if escolhida else None)
    with engine.begin() as c: c.execute(delete(fotos).where(fotos.c.quando <= agora() - timedelta(days=FOTO_DIAS)))
    d = hoje()
    si, sf = semana_de(d); mi, mf = mes_de(d); pi, pf = si - timedelta(7), sf - timedelta(7)
    with engine.connect() as c:
        turma = escolhida
        resumos = [resumo_turma(c, t, p) for t in minhas]
        gente = c.execute(gente_de(p.turma_id)).all() if turma else [p]
        ids = [g.id for g in gente]
        hs = c.execute(select(habitos).where(habitos.c.pessoa_id.in_(ids)).order_by(habitos.c.id)).all()
        fs = c.execute(select(feitos).join(habitos).where(habitos.c.pessoa_id.in_(ids), feitos.c.dia >= min(mi, pi))).all()
        ultimos = dict(c.execute(select(habitos.c.pessoa_id, func.max(feitos.c.dia)).join(feitos)
                                 .where(habitos.c.pessoa_id.in_(ids)).group_by(habitos.c.pessoa_id)).all())
        rec = c.execute(select(feitos.c.id, feitos.c.dia, feitos.c.quando, habitos.c.nome, habitos.c.privado, habitos.c.pessoa_id)
                        .join(habitos).where(habitos.c.pessoa_id.in_(ids)).order_by(feitos.c.id.desc()).limit(12)).all()
        minhas_ids = [t.id for t in minhas]
        abertas = c.execute(select(prendas).where(prendas.c.cumprida.is_(None), prendas.c.turma_id.in_(minhas_ids),
            (prendas.c.pessoa_id == p.id) | ((prendas.c.turma_id == p.turma_id) & prendas.c.pessoa_id.in_(ids))).order_by(prendas.c.id)).all() if minhas else []
        votos = c.execute(select(oks).where(oks.c.prenda_id.in_([x.id for x in abertas]))).all() if abertas else []
        fechada = c.execute(select(fechamentos).where(fechamentos.c.turma_id == p.turma_id, fechamentos.c.semana == pi)).first() if turma else None
        lista = c.execute(select(opcoes.c.id, opcoes.c.texto).where(opcoes.c.turma_id == p.turma_id).order_by(opcoes.c.id)).all() if turma else []
        trocou = {t.id: ja_trocou(c, p.id, t.id) for t in minhas}
        ts = ler_temporadas(c, p.turma_id) if turma else []
        dono = dono_de(c, p.turma_id) if turma else None
        cs = ciclos(ts, d)
        por_semana = defaultdict(dict)
        if cs:
            for n in c.execute(select(notas).where(notas.c.turma_id == p.turma_id, notas.c.semana >= cs[-2:][0]["inicio"])): por_semana[n.semana][n.pessoa_id] = n.pct
        pf = ler_perfis(c, set(ids) | {p.id})
        meus_hs, meus_dias = meu_historico(c, p.id)
        com_foto = {f.feito_id: int(f.quando.timestamp()) for f in c.execute(select(fotos.c.feito_id, fotos.c.quando)
                    .join(feitos, feitos.c.id == fotos.c.feito_id).join(habitos).where(habitos.c.pessoa_id.in_(ids)))}
        fz = c.execute(select(forcas).where(forcas.c.feito_id.in_([r.id for r in rec]))).all() if rec else []
    por_pessoa, dias = defaultdict(list), defaultdict(set)
    for h in hs: por_pessoa[h.pessoa_id].append(h)
    for f in fs: dias[f.habito_id].add(f.dia)
    foto_em = {(f.habito_id, f.dia): f"{f.id}?v={com_foto[f.id]}" for f in fs if f.id in com_foto}
    nomes = {g.id: g.nome for g in gente}
    ativos = lambda pid: [h for h in por_pessoa[pid] if not h.encerrado]

    meus = []
    for h in ativos(p.id):
        ini, fim = (mi, mf) if h.periodo == "mes" else (si, sf)
        meus.append({"id": h.id, "nome": h.nome, "minimo": h.minimo, "periodo": h.periodo, "vezes": h.vezes,
            "privado": h.privado, "alvo": alvo(h, ini, fim, h.periodo == "mes"), "criado": h.criado,
            "feitos": sum(ini <= x <= fim for x in dias[h.id]),
            "hoje": d in dias[h.id], "ontem": d - timedelta(1) in dias[h.id],
            "foto": {"hoje": foto_em.get((h.id, d)), "ontem": foto_em.get((h.id, d - timedelta(1)))}})
    tamanho = {t["id"]: t["pessoas"] for t in resumos}; nome_turma = {t.id: t.nome for t in minhas}
    def ver_prenda(x):
        vs = [v.pessoa_id for v in votos if v.prenda_id == x.id]
        return {"id": x.id, "turma": x.turma_id, "turma_nome": nome_turma[x.turma_id], "pessoa": x.pessoa_id,
            "nome": p.nome if x.pessoa_id == p.id else nomes[x.pessoa_id], "texto": x.texto, "campeoes": x.campeoes,
            "oks": len(vs), "precisa": precisa(tamanho[x.turma_id] - 1), "confirmei": p.id in vs,
            "pode_trocar": x.pessoa_id == p.id and not trocou[x.turma_id] and not vs}
    atual = resultado(cs[-1], por_semana, nomes) if cs else None
    if atual: atual["semana"] = (d - atual["inicio"]).days // 7 + 1
    fim = resultado(cs[-2], por_semana, nomes) if len(cs) > 1 and atual["semana"] == 1 else None
    if fim and (fim["semanas"][-1]["media"] is None or len(fim["semanas"]) < SEMANAS): fim = None
    if fim:
        topo = fim["placar"][0]["pct"] if fim["placar"] else 0
        fim["ganhou"] = fim["batidas"] >= BATIDAS if fim["modo"] == "junto" else topo > 0
        fim["campeoes"] = juntar([l["nome"] for l in fim["placar"] if l["pct"] == topo]) if topo else ""
    futura = next((t for t in ts if t.inicio > d), None)
    return {
        "calendario": {"sequencia": sequencia(lambda a, b: semana_batida(meus_hs, meus_dias, a)), "batida": semana_batida(meus_hs, meus_dias, si),
            "dias": [{"dia": si + timedelta(k), "feitos": sum(si + timedelta(k) in x for x in meus_dias.values())} for k in range(7)]},
        "modo": modo_em(ts, d), "temporada": atual, "encerrada": fim, "segundas": proximas_segundas(),
        "proxima": {"modo": futura.modo, "premio": futura.premio, "inicio": futura.inicio} if futura else None,
        "dono": {"id": dono, "nome": nomes[dono]} if dono else None,
        "eu": {**pf[p.id], "id": p.id, "nome": p.nome, "usuario": p.usuario, "admin": bool(ADMIN) and p.usuario == ADMIN},
        "turma": {"id": turma.id, "nome": turma.nome, "codigo": turma.codigo} if turma else None,
        "hoje": d, "ontem": d - timedelta(1), "fim_semana": sf, "fim_mes": mf,
        "regras": {"min": MIN_HABITOS, "meta": META_TURMA}, "habitos": meus,
        "semana": corrida(gente, por_pessoa, dias, si, sf, False), "mes": corrida(gente, por_pessoa, dias, mi, mf, True),
        "campeoes": {"nomes": fechada.campeoes, "pct": fechada.pct} if fechada and fechada.campeoes else None,
        "domingo_aberto": d == si and hora() < HORA_FECHA, "livre": LIVRE, "hora_fecha": HORA_FECHA,
        "opcoes": [{"id": o.id, "texto": o.texto} for o in lista],
        "prendas": [ver_prenda(x) for x in abertas if x.turma_id == p.turma_id],
        "minhas_prendas": [ver_prenda(x) for x in abertas if x.pessoa_id == p.id], "turmas": resumos,
        "gente": [{**pf[g.id], "id": g.id, "nome": g.nome, "ultimo": ultimos.get(g.id),
            "habitos": [{"nome": "Hábito privado" if h.privado and g.id != p.id else h.nome,
                         "periodo": h.periodo, "vezes": h.vezes} for h in ativos(g.id)]} for g in gente],
        "atividades": [{"id": r.id, "dia": r.dia, "de": nomes[r.pessoa_id], "meu": r.pessoa_id == p.id,
            "foto": f"{r.id}?v={com_foto[r.id]}" if r.id in com_foto and not r.privado else None,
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
    r.headers["Cache-Control"] = "private, max-age=600" if req.url.path.startswith(("/api/foto/", "/api/avatar/")) and r.status_code == 200 else "no-store" if req.url.path.startswith("/api") else "no-cache"
    return r

@app.get("/saude")
def saude(): return {"ok": True}
@app.get("/")
def inicio(): return FileResponse(AQUI / "static/index.html")
@app.get("/sw.js")
def sw(): return FileResponse(AQUI / "static/sw.js", media_type="text/javascript")
app.mount("/static", StaticFiles(directory=AQUI / "static"), name="static")
