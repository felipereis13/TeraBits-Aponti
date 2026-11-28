# Terabits

Plataforma self-service de deploy para pequenas e médias empresas, em construção.

## Funcionalidades

- Configuração local do PostgreSQL com volume persistente.
- Configuração de uma VPS simulada com acesso por chave SSH e Docker interno.
- Interface web, API, conexão com o GitHub e deploy automatizado em construção.

## Como funciona

O Docker Compose define o PostgreSQL e a VPS simulada. O PostgreSQL será usado pela API, e a VPS receberá os contêineres dos projetos. A execução dos dois serviços nesta etapa está **não verificada**.

## Stack

- Infraestrutura desta etapa: Docker, Docker Compose, Linux, PostgreSQL e OpenSSH.
- Em construção: React, TypeScript, Vite, Tailwind CSS, Node.js, Express, Prisma, GitHub Actions, GHCR e Paketo.

## Pré-requisitos

- Docker Engine com contêineres Linux e Docker Compose. No Windows, use Docker Desktop no modo de contêineres Linux.
- Cliente OpenSSH com `ssh` e `ssh-keygen`.
- Portas locais `5432`, `2222` e `4000–4099` disponíveis. As duas primeiras podem ser alteradas no `.env`.

## Instalação e execução

Na raiz do repositório, execute no PowerShell:

```powershell
Copy-Item .env.example .env
New-Item -ItemType Directory -Force .ssh | Out-Null
ssh-keygen -t ed25519 -f .ssh/terabits_vps
```

Defina uma senha local em `POSTGRES_PASSWORD` no `.env`. Em seguida, execute:

```powershell
docker info
docker compose up -d
docker compose ps
```

Com o daemon disponível, o resultado esperado é `postgres` e `vps-simulada` com estado `healthy`. Aguarde alguns segundos se o estado inicial for `starting`.

## Variáveis de ambiente

Use o [`.env.example`](.env.example) como referência para as credenciais locais, as portas e o caminho da chave pública.

## Uso básico

Confirme que `deployer` consegue acessar o Docker da VPS simulada. Use o valor de `VPS_SSH_PORT` se tiver alterado a porta padrão.

```powershell
$knownHosts = (New-TemporaryFile).FullName
try {
    ssh -o StrictHostKeyChecking=accept-new -o "UserKnownHostsFile=$knownHosts" -i .ssh/terabits_vps -p 2222 deployer@localhost "docker ps"
} finally {
    Remove-Item -LiteralPath $knownHosts
}
```

O comando deve terminar com código `0` e listar os contêineres do Docker interno. A lista pode estar vazia.

## Testes

Os testes automatizados estão em construção. Os [testes de aceite da infraestrutura](docs/DOCUMENTACAO.md#10-testes) cobrem inicialização, SSH, acesso ao Docker interno, publicação HTTP e persistência do banco. Nesta etapa, a execução ficou **não verificada** após falha em `docker info`.

## Estrutura de pastas

```text
apps/api/           API em construção
apps/web/           Interface web em construção
infra/vps-simulada/ Imagem e configuração da VPS simulada
infra/builder/      Scripts de build em construção
.github/workflows/  Workflows em construção
docs/               Documentação técnica
```

## Documentação

[Documentação técnica](docs/DOCUMENTACAO.md)

## Autor

Felipe
