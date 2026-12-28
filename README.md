# Terabits

Plataforma self-service de deploy para pequenas e médias empresas, em construção.

## Funcionalidades

- Configuração local do PostgreSQL com volume persistente.
- Configuração de uma VPS simulada com acesso por chave SSH e Docker interno.
- Cadastro, login, logout e acesso a um dashboard autenticado.
- Conexão com o GitHub e deploy automatizado em construção.
- Histórico de versões com origem, duração, etapas e diagnóstico de falhas.
- Rollback de versões que ficaram online, inclusive a atual, sem novo build.
- Logs do contêiner com horário, busca local, rolagem automática e tela cheia.

## Como funciona

A interface web usa a API para criar contas e autenticar usuários. A API guarda os dados no PostgreSQL do Docker Compose. A VPS simulada será usada para executar os contêineres dos projetos.

## Stack

- Frontend: React, TypeScript, Vite, Tailwind CSS e React Router.
- Backend: Node.js, TypeScript, Express, Prisma e PostgreSQL.
- Infraestrutura: Docker, Docker Compose, Linux e OpenSSH. GitHub Actions, GHCR e Paketo estão em construção.

## Pré-requisitos

- Docker Engine com contêineres Linux e Docker Compose. No Windows, use Docker Desktop no modo de contêineres Linux.
- Node.js 22.13 ou superior na linha 22, ou Node.js 24, com npm.
- Cliente OpenSSH com `ssh` e `ssh-keygen` para usar a VPS simulada.

## Instalação e execução

Na raiz do repositório, crie o `.env` se ele ainda não existir e instale as dependências.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm --prefix=apps/api ci
npm --prefix=apps/web ci
```

Preencha `POSTGRES_PASSWORD` e configure `JWT_SECRET` com um valor aleatório de pelo menos 32 bytes. Em seguida, inicie o banco, aplique as migrations e suba a API.

```powershell
docker compose up -d --wait postgres
npm --prefix=apps/api run db:migrate
npm --prefix=apps/api run dev
```

Após atualizar o branch ou mesclar migrations, rode `npm --prefix=apps/api run db:migrate` na raiz para aplicá-las ao banco local de desenvolvimento.

Em outro terminal, execute `npm --prefix=apps/web run dev` e abra [http://127.0.0.1:5173](http://127.0.0.1:5173).

Para usar a VPS simulada, gere o par de chaves abaixo se ele ainda não existir, confirme `VPS_SSH_PUBLIC_KEY_PATH` no `.env` e suba os serviços.

```powershell
New-Item -ItemType Directory -Force .ssh | Out-Null
ssh-keygen -t ed25519 -f .ssh/terabits_vps
docker compose up -d
docker compose ps
```

## Variáveis de ambiente

Use o [`.env.example`](.env.example) como referência para as credenciais locais, as portas e o caminho da chave pública.

## Uso básico

Abra a interface, crie uma conta e entre para acessar o dashboard. Use **Sair** para encerrar a sessão no navegador.

Para publicar um projeto, configure a instalação do GitHub App no repositório do workflow e o acesso à VPS usando o `.env.example`. Use o mesmo `GHCR_NAMESPACE` no servidor e em **Settings → Secrets and variables → Actions → Variables** no GitHub. A credencial do GHCR precisa de acesso de leitura aos pacotes.

Inicie a VPS simulada com `docker compose up -d --build vps-simulada`. Para confirmar o fingerprint da chave de host usado em `SSH_HOST_FINGERPRINT`, execute:

```powershell
docker compose exec -T vps-simulada ssh-keygen -lf /var/lib/terabits/ssh/etc/ssh/ssh_host_ed25519_key.pub
```

No Terabits, conecte o GitHub, cadastre o projeto com a porta interna que o app usa e clique em **Fazer Deploy**. Acompanhe o status na tela do projeto. Quando aparecer **Online**, abra o link `http://localhost:<portaExterna>`. Uma falha mostra o motivo na tela e conserva o link da versão anterior quando houver uma ativa.

Para verificar o Docker da VPS simulada, use a porta de `VPS_SSH_PORT` caso tenha alterado o padrão.

```powershell
$knownHosts = (New-TemporaryFile).FullName
try {
    ssh -4 -o StrictHostKeyChecking=accept-new -o "UserKnownHostsFile=$knownHosts" -i .ssh/terabits_vps -p 2222 deployer@127.0.0.1 "docker ps"
} finally {
    Remove-Item -LiteralPath $knownHosts
}
```

O comando deve terminar com código `0` e listar os contêineres do Docker interno. A lista pode estar vazia.

## Testes

- Em `apps/web`, `node --test test-deployment-card.mjs` verifica a origem e o gatilho exibidos no cartão.
- `npm --prefix=apps/api run test:vps` usa a VPS simulada local e inicia `registry:2` no Docker interno. Configure `TERABITS_TEST_SSH_PORT`, `TERABITS_TEST_SSH_USER`, `TERABITS_TEST_SSH_KEY_PATH` e `TERABITS_TEST_SSH_HOST_FINGERPRINT`. O endereço `TERABITS_TEST_REGISTRY` usa `127.0.0.1:5000` por padrão.

- `npm --prefix=apps/api test` executa a suíte de integração com um PostgreSQL isolado.
- `npm --prefix=apps/web run lint` verifica o código do frontend.
- `npm --prefix=apps/web run build` verifica o TypeScript e gera o frontend em `apps/web/dist`.

## Estrutura de pastas

```text
apps/api/           API e testes de integração
apps/web/           Interface web
infra/vps-simulada/ Imagem e configuração da VPS simulada
infra/builder/      Scripts de build em construção
.github/workflows/  Workflows em construção
```

## Autor

Felipe
