# Terabits

Plataforma self-service de deploy (estilo Vercel/Render) para PME. MVP simples, em 5 semanas.

## Stack fixa (nada fora dela sem minha aprovação)
- Frontend: React, TypeScript, Vite, Tailwind CSS
- Backend: Node.js, TypeScript, Express, Prisma, PostgreSQL, Zod
- Infra: Docker, Docker Compose, GitHub Actions, GHCR, Linux, SSH/SFTP
- Build dos projetos alvo: Paketo (Cloud Native Buildpacks, CLI pack). Tipos no código: AUTO (o Paketo detecta a linguagem), NODE, STATIC (Vite/React servido por nginx), JAVA (Maven e Gradle), PYTHON, GO, PHP, RUBY e DOTNET. Só NODE, STATIC e JAVA têm teste de deploy real: os demais são EXPERIMENTAIS e devem aparecer assim na interface e na documentação.

## Regras de produto
- O projeto que recebe deploy NÃO tem Dockerfile nem workflow. O Terabits cuida de tudo.
- Repositórios públicos e privados, via GitHub App.
- O workflow de build dos projetos fica em .github/workflows deste próprio repositório.
- Login por email e senha (JWT). A conexão com o GitHub é feita depois, dentro da plataforma.
- Variáveis de ambiente criptografadas com AES-256-GCM antes de gravar no banco.
- Variáveis enviadas ao servidor por SFTP em arquivo .env com chmod 600. Nunca por linha de comando.
- O contêiner roda com PORT e SERVER_PORT iguais à porta interna do projeto.

## Regras de código
- O cliente nunca é fonte de verdade. O servidor decide. Nenhum segredo no frontend.
- Regra de limite ou unicidade (porta, deploy em andamento, e-mail) é garantida no banco: constraint única, operação atômica ou lock de linha. Nunca em memória nem em cache. Sem Redis.
- Todo valor que vira parte de comando remoto ou de build é derivado pelo servidor ou validado por regex estrita.
- Código que fala com GitHub, SSH ou Docker fica em módulos próprios (adapters).
- Arquitetura em camadas por módulo (modules/<nome>/): routes, controller, service, repository, mapper e dto. Controller só trata HTTP. Service não importa Express. Só o repository acessa o Prisma, sempre com select. Sem interfaces para repositories no MVP.
- DTOs: toda rota que recebe dados tem um DTO de entrada (dto/*.dto.ts: schema Zod e tipo inferido, nomeado XxxDto). Toda rota que devolve dados tem um DTO de resposta (nomeado XxxResponseDto), montado por um mapper (*.mapper.ts) campo a campo. Nunca devolva um objeto do Prisma diretamente. Campos internos (passwordHash, valueEncrypted, iv, authTag, installationId) nunca saem da API. Não crie classes DTO com decorators. DTO só existe onde o dado cruza a fronteira da API.
- Erros de domínio (NotFoundError, ConflictError, ForbiddenError e similares) são lançados pelos services e traduzidos para HTTP em um único middleware.
- passwordHash só é lido no login. valueEncrypted, iv e authTag só são lidos no fluxo de deploy.
- Não crie pacote de tipos compartilhado entre api e web no MVP.
- A lista de tipos testados vive em um único lugar do código (constante TIPOS_TESTADOS), usada pela API, pela interface e pelos testes.
- Simplicidade primeiro: sem biblioteca, padrão ou abstração que o MVP não exija.

## Regras de teste
- Teste de integração chama a rota de verdade com banco de teste separado. Mocke só o que é externo e remoto (API do GitHub, GHCR). Banco, regras e a VPS simulada rodam de verdade.
- Teste de resposta compara a lista exata de campos (Object.keys), não só a ausência de campos perigosos.
- Todo PR precisa passar nos checks "Lint e Build" e "Testes da API" do ci.yml. O job "Seguranca" é informativo. Testes que usam a VPS simulada rodam só localmente.
- Proibido apagar, pular ou afrouxar teste para fazê-lo passar. Se um teste parecer errado, pare e me pergunte.

## Documentação
- README.md só no formato padrão: nome e descrição, funcionalidades, como funciona (resumo), stack, pré-requisitos, instalação e execução, variáveis (apontando para .env.example), uso básico, testes, estrutura de pastas e autor. O README não cita nem linka docs/DOCUMENTACAO.md.
- Todo o resto fica em docs/DOCUMENTACAO.md. Esse arquivo é SOMENTE LOCAL: está no .gitignore e nunca deve ser versionado, commitado nem enviado ao GitHub. Não o remova do .gitignore. Ao concluir cada prompt, atualize só as seções afetadas, de forma curta, e acrescente uma linha no Histórico dos prompts.
- Documente só o que existe e foi verificado. O que não foi verificado: escreva "não verificado". Bugs achados fora do escopo vão em Bugs conhecidos, sem corrigir.

## Regras de trabalho
- Gitflow: branches de trabalho nascem de develop, nomeados tipo/descricao (feat, fix, chore, docs, ci, refactor), e voltam por PR para develop. Em release, um PR promove develop para main. Nada direto em main nem em develop.
- Commits só com git add de caminhos exatos. Nunca git add . e nunca inclua .env, chaves ou docs/DOCUMENTACAO.md.
- Mostre o plano (e as frases de teste) de uma vez e espere meu OK. Passos pequenos, um commit por passo.
- Toda migration nova eu reviso antes de rodar.
- Antes de usar buildpack, builder ou variável BP_*, confirme na documentação oficial atual do Paketo e liste o que foi confirmado e o que foi suposição.
- Não invente: se não conseguir verificar, diga "não verificado".
- Ao final, liste como eu verifico (comandos e resultado esperado).

## Comandos
(manter o que já foi preenchido)