# Terabits

Plataforma self-service de deploy (estilo Vercel/Render) para PME.

## Stack fixa (nada fora dela sem minha aprovação)
- Frontend: React, TypeScript, Vite, Tailwind CSS
- Backend: Node.js, TypeScript, Express, Prisma, PostgreSQL
- Infra: Docker, Docker Compose, GitHub Actions, GHCR, Linux, SSH/SFTP
- Build dos projetos alvo: Paketo (Cloud Native Buildpacks, CLI pack). Tipos: AUTO (o Paketo detecta a linguagem), NODE, STATIC, JAVA, PYTHON, GO, PHP, RUBY, DOTNET.

## Regras de produto
- O projeto que recebe deploy NÃO tem Dockerfile nem workflow. O Terabits cuida de tudo.
- Nenhum Dockerfile é gerado ou exigido. O build é feito com Paketo.
- O usuário escolhe o tipo do projeto (padrão AUTO). As versões das linguagens são detectadas do próprio projeto (engines, .nvmrc, pom.xml, build.gradle e equivalentes).
- Repositórios públicos e privados, via GitHub App.
- O workflow de build fica em .github/workflows deste próprio repositório.
- Login por email e senha (JWT). A conexão com o GitHub é feita depois, dentro da plataforma.
- Variáveis de ambiente criptografadas com AES-256-GCM antes de gravar no banco.
- Variáveis enviadas ao servidor por SFTP em arquivo .env com chmod 600. Nunca por linha de comando.
- O contêiner roda com PORT e SERVER_PORT iguais à porta interna do projeto.

## Regras de código
- O cliente nunca é fonte de verdade. O servidor decide e recalcula. Nenhum segredo no frontend.
- Toda regra de limite ou unicidade (porta, deploy em andamento, e-mail) é garantida no banco com constraint única, operação atômica ou lock de linha. Nunca em memória nem em cache. Sem Redis.
- Todo valor de entrada que vira parte de comando remoto ou de build é derivado pelo servidor ou validado por regex estrita.
- Código que fala com GitHub, SSH ou Docker fica em módulos próprios (adapters), nunca dentro de controllers nem de services de negócio.
- Backend em camadas: routes, controllers, services, repositories.
- Toda rota valida entrada com um schema Zod (arquivo *.schema.ts do módulo) e usa o tipo inferido dele. Não crie classes DTO.
- Toda resposta é montada por uma função de mapeamento explícita (arquivo *.mapper.ts do módulo), campo a campo. Nunca devolva um objeto do Prisma diretamente. Campos internos (passwordHash, valueEncrypted, iv, authTag) nunca saem da API.
- Não crie pacote de tipos compartilhado entre api e web no MVP.

## Regras de teste
- Teste de integração chama a rota de verdade com banco de teste separado. Mocke apenas o que é externo e remoto (API do GitHub, GHCR). Banco, regras de negócio e a VPS simulada rodam de verdade.
- Proibido apagar, pular ou afrouxar teste para fazê-lo passar. Se um teste parecer errado, pare e me pergunte.
- Todo PR precisa passar no `ci.yml`.

## Documentação
- README.md só no formato padrão: nome e descrição, funcionalidades, como funciona (resumo), stack, pré-requisitos, instalação e execução, variáveis de ambiente (apontando para .env.example), uso básico, testes, estrutura de pastas, link para docs/DOCUMENTACAO.md e autor. Nada de decisões nem detalhes internos no README.
- Todo o resto fica em docs/DOCUMENTACAO.md. Esse arquivo é SOMENTE LOCAL: está no .gitignore e nunca deve ser versionado, commitado nem enviado ao GitHub. Não o remova do .gitignore. Ao concluir cada prompt, atualize só as seções afetadas, de forma curta, e acrescente uma linha no Histórico dos prompts.
- Documente só o que existe no código e foi verificado. Se algo não foi verificado, escreva "não verificado". Bugs encontrados vão na seção Bugs conhecidos, não são corrigidos fora do escopo do prompt.

## Regras de trabalho
- Um branch por prompt. Nada direto na main.
- Crie branches de trabalho a partir de `develop` e abra os PRs dessas branches para `develop`.
- Em cada release, abra um PR de `develop` para `main`.
- Mostre o plano antes de alterar qualquer arquivo e espere meu OK.
- Passos pequenos, um commit por passo.
- Toda migration nova eu reviso antes de rodar.
- Antes de usar qualquer buildpack, builder ou variável BP_*, confirme na documentação oficial atual do Paketo e liste o que foi confirmado e o que foi suposição.
- Não invente: se não conseguir verificar algo, diga "não verificado".
- Ao final, liste como eu verifico que funcionou (comandos e resultado esperado).

## Comandos

Execute a partir da raiz do repositório, com o `.env` configurado conforme o README.

- Instalar: `npm --prefix=apps/api ci` e `npm --prefix=apps/web ci`.
- Subir: `docker compose up -d --wait postgres` e `npm --prefix=apps/api run db:migrate`. Depois, execute `npm --prefix=apps/api run dev` e `npm --prefix=apps/web run dev` em terminais separados. Para subir também a VPS simulada, execute `docker compose up -d`.
- Testar: `npm --prefix=apps/api test`. Para conferir o frontend, abra `http://127.0.0.1:5173/dashboard` sem sessão e teste cadastro, login e logout pela interface. Os testes com a VPS simulada dos prompts 7 e 8 rodam localmente.
- Lint: `npm --prefix=apps/api run lint` e `npm --prefix=apps/web run lint`. O lint da API usa a configuração e as dependências instaladas em `apps/web`.
- Build: `npm --prefix=apps/api run build` e `npm --prefix=apps/web run build`.
