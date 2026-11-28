# Documentação do Terabits

## 1. Visão geral e arquitetura

O Terabits é uma plataforma de deploy self-service para pequenas e médias empresas. Nesta etapa, o Compose define dois componentes locais: PostgreSQL para armazenar os dados da plataforma e uma VPS Linux simulada que executa `sshd` e um daemon Docker próprio. A máquina de desenvolvimento acessa a VPS por SSH e os apps pelas portas TCP `4000–4099`, todas publicadas no loopback. A execução da infraestrutura está **não verificada** nesta sessão.

No fluxo em construção, a interface chamará a API, que armazenará o estado no PostgreSQL. A API usará a GitHub App para acessar repositórios e acompanhar builds executados no GitHub Actions deste repositório. O builder usará Paketo e publicará imagens no GHCR. A VPS receberá a configuração por SFTP e executará a imagem com Docker.

## 2. Decisões

| Decisão | Motivo |
| --- | --- |
| Paketo para os builds de apps | Permite detectar a linguagem a partir do código e produzir imagens sem exigir Dockerfile ou workflow no repositório alvo. |
| GitHub App | Permite acesso a repositórios públicos e privados conforme a instalação e as permissões concedidas. |
| Workflow neste repositório | Centraliza a definição do build no Terabits. |
| Polling do GitHub Actions | Permite acompanhar o estado dos builds localmente sem uma URL pública para webhook. |
| VPS simulada com Docker-in-Docker | Exercita o caminho de deploy por SSH com um daemon próprio para os contêineres dos apps. |
| Chaves do servidor em volume em `/var/lib/terabits/ssh` | Preserva a identidade SSH ao recriar a VPS. O volume fica separado de `/etc/ssh`, onde a imagem fornece `sshd_config`. |
| Volumes em `/var/lib/docker` e `/var/lib/containerd` | Preservam os dados do daemon e o armazenamento de imagens do Docker interno. |
| Healthcheck com PID de `sshd` e `docker info` | Detecta indisponibilidade dos processos necessários antes do teste SSH externo. |
| Caminho obrigatório para a chave pública e `create_host_path: false` | O Compose rejeita a variável vazia e um bind mount com caminho inexistente. |

As quatro primeiras decisões se referem a componentes em construção. A VPS simulada está definida no Compose e sua execução está **não verificada** nesta sessão.

## 3. Ambiente e comandos

Consulte o [`.env.example`](../.env.example) para preparar o ambiente.

| Variável | Uso |
| --- | --- |
| `POSTGRES_DB` | Nome do banco criado na inicialização do volume. |
| `POSTGRES_USER` | Usuário inicial do PostgreSQL. |
| `POSTGRES_PASSWORD` | Senha local do usuário inicial. Preenchimento obrigatório. |
| `POSTGRES_PORT` | Porta do PostgreSQL no loopback do host. Padrão `5432`. |
| `VPS_SSH_PORT` | Porta SSH no loopback do host. Padrão `2222`. |
| `VPS_SSH_PUBLIC_KEY_PATH` | Caminho do arquivo `.pub` no host. Exemplo `./.ssh/terabits_vps.pub`. |

| Comando | Resultado esperado |
| --- | --- |
| `docker info` | Exibe informações do cliente e do daemon Docker. |
| `docker compose config --quiet` | Valida a configuração e termina com código `0`. |
| `docker compose up -d` | Inicia PostgreSQL e a VPS simulada após a configuração descrita no README. |
| `docker compose ps` | Exibe os dois serviços e seus estados. |
| `docker compose down` | Encerra os serviços e mantém os volumes nomeados. |

## 4. Banco de dados

O Compose configura PostgreSQL 17 com volume nomeado. Modelos Prisma e migrations estão em construção. As regras previstas de unicidade de e-mail, alocação de portas e deploy em andamento deverão ser garantidas pelo banco com constraints, operações atômicas ou locks de linha.

## 5. API

| Método | Rota | Autenticação | Descrição |
| --- | --- | --- | --- |
| — | — | — | API em construção. |

## 6. Autenticação e GitHub App

O fluxo previsto começa com login por e-mail e senha, com emissão de JWT. A conexão com o GitHub será feita depois, dentro da plataforma. A configuração futura inclui segredo de assinatura do JWT, identificador e chave privada da GitHub App. Os nomes das variáveis e as permissões finais ainda estão em construção.

Para clonar repositórios alvo via HTTPS, está prevista permissão de leitura de `Contents` na instalação correspondente. As permissões de disparo e consulta de workflows serão definidas na implementação da integração com o repositório Terabits. [Permissões de GitHub Apps](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app)

## 7. Segurança

- A VPS está configurada para aceitar somente `deployer` por chave pública. O entrypoint copia a chave pública montada somente para leitura para `authorized_keys`, com permissões `700` no diretório e `600` no arquivo. O daemon Docker interno usa socket Unix e o grupo `docker`.
- O Compose publica Postgres, SSH e portas dos apps em `127.0.0.1`. A configuração privilegiada da VPS simulada é destinada ao ambiente local de desenvolvimento.
- No deploy em construção, as variáveis serão criptografadas com AES-256-GCM antes de gravar no banco. Elas serão enviadas por SFTP em um `.env` com modo `600`. Os valores usados em comandos de build ou comandos remotos deverão ser derivados pelo servidor ou validados com regex estrita.

## 8. Builder

Os tipos previstos são `AUTO` (padrão), `NODE`, `STATIC`, `JAVA`, `PYTHON`, `GO`, `PHP`, `RUBY` e `DOTNET`. Em `AUTO`, o Paketo fará a detecção da linguagem. A versão será detectada a partir dos arquivos do projeto, como `package.json`, `.nvmrc`, `pom.xml` e `build.gradle`, conforme a linguagem.

A documentação oficial do Paketo confirma para Node.js a ordem de precedência `BP_NODE_VERSION`, `package.json` (`engines.node`), `.nvmrc` e `.node-version`. A variável está registrada como referência. A escolha de builder, o suporte efetivo aos tipos no Terabits e a detecção de versões das demais linguagens estão **não verificados**. [Paketo para Node.js](https://paketo.io/docs/buildpacks/language-family-buildpacks/nodejs/)

## 9. Deploy, rollback e logs

- **Deploy em construção.** O fluxo previsto é solicitar o build pelo GitHub Actions, acompanhar seu estado por polling, publicar a imagem no GHCR, enviar o `.env` por SFTP e iniciar o contêiner na VPS com `PORT` e `SERVER_PORT` iguais à porta interna do projeto.
- **Rollback em construção.** A plataforma deverá permitir voltar a uma versão anterior implantada.
- **Logs em construção.** A plataforma deverá disponibilizar logs de build e de execução do contêiner.

## 10. Testes

Comece por `docker info`. Se falhar, encerre a verificação de aceite e registre o erro com o estado **não verificado**. Com o daemon disponível, siga a configuração do README e execute:

```powershell
docker compose config --quiet
docker compose config --services
docker compose up -d
docker compose ps
```

O resultado esperado é `postgres` e `vps-simulada` saudáveis, com todas as publicações em `127.0.0.1`. Use `docker compose port vps-simulada 4000` e `docker compose port vps-simulada 4099` para confirmar os extremos da faixa.

### SSH e acesso ao Docker interno

Use a porta do seu `.env` em `$sshPort`. O primeiro comando SSH deve retornar código `0` e listar os contêineres. No segundo, a primeira linha é o GID do socket e deve aparecer na lista de grupos da segunda linha. No terceiro, o esperado é `Permission denied (publickey)` com código diferente de zero.

```powershell
$sshPort = 2222
$knownHosts = (New-TemporaryFile).FullName
$sshOptions = @('-o', 'StrictHostKeyChecking=accept-new', '-o', "UserKnownHostsFile=$knownHosts", '-p', $sshPort)
try {
    ssh @sshOptions -i .ssh/terabits_vps deployer@localhost 'docker ps'
    ssh @sshOptions -i .ssh/terabits_vps deployer@localhost 'stat -c %g /var/run/docker.sock && id -G'
    ssh @sshOptions -o PubkeyAuthentication=no -o PreferredAuthentications=password -o BatchMode=yes deployer@localhost true
} finally {
    Remove-Item -LiteralPath $knownHosts
}

docker compose exec -T vps-simulada sshd -T |
    Select-String '^(passwordauthentication|permitrootlogin|authenticationmethods|allowusers) '
```

A configuração efetiva deve conter `passwordauthentication no`, `permitrootlogin no`, `authenticationmethods publickey` e `allowusers deployer`.

### Publicação HTTP da VPS

```powershell
docker compose exec -T vps-simulada docker pull busybox:1.37.0
```

Se o pull falhar, registre esse teste como **não verificado**, com o erro observado, e siga para o teste de persistência. Com o pull concluído, execute:

```powershell
docker compose exec -T vps-simulada docker run --pull never -d --name terabits-http-teste -p 4000:4000 busybox:1.37.0 sh -ec 'mkdir -p /www && echo terabits-ok >/www/index.html && exec httpd -f -p 4000 -h /www'
try {
    curl.exe --fail --include --retry 5 --retry-connrefused http://127.0.0.1:4000/
} finally {
    docker compose exec -T vps-simulada docker rm -f terabits-http-teste
}
```

Espere HTTP `200` e o corpo `terabits-ok`.

### Persistência do PostgreSQL

Use em `$db` e `$dbUser` os valores de `POSTGRES_DB` e `POSTGRES_USER` do `.env`.

```powershell
$db = 'terabits'
$dbUser = 'terabits'

'CREATE TABLE terabits_persistencia_teste (id integer PRIMARY KEY); INSERT INTO terabits_persistencia_teste VALUES (1);' |
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $dbUser -d $db

docker compose up -d --force-recreate postgres
docker compose exec -T postgres pg_isready -h 127.0.0.1 -U $dbUser -d $db
```

Se o banco ainda estiver iniciando, repita `pg_isready` até retornar `accepting connections`. Em seguida:

```powershell
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $dbUser -d $db -Atc 'SELECT id FROM terabits_persistencia_teste;'
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $dbUser -d $db -c 'DROP TABLE terabits_persistencia_teste;'
```

A consulta deve retornar `1` após a recriação do contêiner. Ao final, a tabela de teste é removida.

### Arquivos versionados

`git check-ignore .env .ssh/terabits_vps .ssh/terabits_vps.pub` deve listar os três caminhos. Confirme que `.env.example` está versionado e que o README e esta documentação seguem a estrutura do `AGENTS.md`.

## 11. Bugs conhecidos e pendências

- **Verificação bloqueada.** `docker info` falhou na sessão de implementação porque o pipe `//./pipe/docker_engine` não foi encontrado. Os testes de aceite estão **não verificados**.
- API, interface web, banco de dados da aplicação, integração com GitHub, builder, deploy e testes automatizados em construção.

## 12. Histórico dos prompts

| Prompt | Branch | Data | Resultado |
| --- | --- | --- | --- |
| Estrutura base do monorepo, Compose e documentação | `chore/estrutura-base-monorepo` | 2026-11-28 | **Não verificado.** `docker info` retornou código `1` porque o pipe `//./pipe/docker_engine` não foi encontrado. A verificação foi encerrada nesse passo. |
