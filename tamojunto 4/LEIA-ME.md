# Tamo Junto (TMJ)

Cada um com sua meta, todo mundo junto.

## Colocar no ar (GitHub + Railway)

1. **GitHub:** crie um repositório privado chamado `tamojunto`. Descompacte o zip, abra a pasta e arraste **tudo o que está dentro dela** para "uploading an existing file", inclusive a pasta `static`. Confirme em "Commit changes".
2. **Railway:** crie um projeto novo a partir desse repositório. A primeira publicação falha com "Falta a variável DATABASE_URL". É esperado.
3. **Banco:** no mesmo projeto, adicione um banco PostgreSQL.
4. **Variáveis do app** (no serviço do app, não no do banco):
   - `DATABASE_URL` com o valor `${{Postgres.DATABASE_URL}}`
   - `ADMIN_USER` com o seu nome de usuário no app, para você poder trocar a senha de quem esquecer
5. **Endereço:** nas configurações de rede do app, gere um domínio público.
6. Abra o endereço e **crie logo a sua conta com o mesmo usuário do `ADMIN_USER`**, antes de passar o link para alguém.
7. Crie a turma e toque em "Convidar para a turma".

## Pôr na tela inicial

- **iPhone (Safari):** Compartilhar, depois "Adicionar à Tela de Início"
- **Android (Chrome):** menu de três pontos, depois "Instalar app" ou "Adicionar à tela inicial"

## Mudar as regras

No começo do `app.py` ficam o mínimo de hábitos, a meta da turma, a duração da temporada, os 80% que livram da prenda, a hora em que a semana fecha e a lista inicial de prendas. Salvou no GitHub, o Railway publica de novo.

## Rodar no computador

    pip install -r requirements.txt
    uvicorn app:app --reload

Abra http://localhost:8000. Sem `DATABASE_URL`, os dados ficam no arquivo `tamojunto.db`.
