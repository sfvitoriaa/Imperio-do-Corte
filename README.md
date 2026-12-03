# Imperio do Corte

Sistema web para apoiar a operação da barbearia Imperio do Corte: cadastro de empresas,
clientes, profissionais e serviços, organização de horários e agendamentos,
registro de pagamentos e consulta de indicadores.

## Objetivo

Centralizar a rotina de atendimento da barbearia em uma interface para o
atendente, com os dados separados por empresa e persistidos no banco de dados.

## Tecnologias

- **Back-end:** Node.js, TypeScript e NestJS.
- **Persistência:** Prisma ORM 7 e MySQL, usando o adaptador
  `@prisma/adapter-mariadb`.
- **Front-end:** HTML, CSS e JavaScript; os arquivos estáticos são servidos pelo
  próprio NestJS.
- **Validação:** `class-validator`, `class-transformer` e `ValidationPipe` do
  NestJS.
- **Testes:** Vitest.
- **Gerenciador de pacotes:** pnpm (o projeto contém `pnpm-lock.yaml`).

## Funcionalidades

- Dashboard com indicadores calculados a partir dos dados da empresa.
- Seleção da empresa de trabalho e manutenção de clientes, profissionais e
  serviços no painel. A API também oferece operações de criação e atualização
  de empresas.
- Agendamentos com consulta de disponibilidade, edição, cancelamento e consulta
  de situação e histórico.
- Configuração da jornada semanal, intervalos, folgas e indisponibilidades dos
  profissionais.
- Registro e consulta de pagamentos relacionados a agendamentos.
- Central de notificações sobre próximos agendamentos, cancelamentos,
  alterações de jornada e atendimentos pendentes de finalização.
- Relatórios por período, incluindo atendimentos, serviços e profissionais com
  mais atendimentos, pagamentos registrados e cancelamentos.
- Interface com tema escuro e detalhes dourados.

## Estrutura do projeto

```text
.
├── public/                 # Interface estática: HTML, CSS e JavaScript
├── prisma/
│   ├── migrations/          # Migrações do banco
│   ├── schema.prisma        # Modelos e relacionamentos
│   └── seed.mjs             # Dados de demonstração idempotentes
├── src/
│   ├── agendamentos/        # Agenda, disponibilidade e histórico
│   ├── clientes/
│   ├── common/              # Escopo da empresa e regras compartilhadas
│   ├── empresas/
│   ├── pagamentos/
│   ├── profissionais/      # Equipe, jornada e indisponibilidades
│   ├── prisma/              # Configuração do Prisma Client
│   ├── relatorios/          # Relatórios e notificações
│   ├── servicos/
│   ├── app.module.ts
│   └── main.ts
└── test/                    # Testes end-to-end
```

Testes unitários ficam junto aos módulos, em arquivos `*.spec.ts`.

## Instalação e transferência do banco

Pré-requisitos: Node.js, pnpm e MySQL instalado nos computadores de origem e
destino. Para levar o banco existente com sua estrutura e seus dados, exporte-o
no computador de origem:

```bash
mysqldump -u root -p --single-transaction --routines --triggers --events --databases imperio_do_corte --result-file=imperio_do_corte.sql
```

Copie `imperio_do_corte.sql` para o computador de destino e importe-o com o
MySQL iniciado. No Prompt de Comando do Windows, execute na pasta do arquivo:

```cmd
mysql -u root -p < imperio_do_corte.sql
```

O dump contém a criação do banco, as tabelas e os registros; não é necessário
montar o banco ou cadastrar os dados novamente. Configure a conexão na raiz do
projeto, em `.env`:

```dotenv
DATABASE_URL="mysql://USUARIO:SENHA@localhost:3306/imperio_do_corte"
PORT=3000
```

Use o usuário, a senha e o host do MySQL do computador de destino. Se a senha
contiver caracteres especiais, codifique-os para uso em uma URL. Não compartilhe
nem versione o arquivo `.env`.

Depois, na pasta do projeto, instale as dependências:

```bash
pnpm install
pnpm exec prisma generate
```

Não execute `prisma db push` nem `prisma migrate deploy` sobre o banco
restaurado: o dump já contém a estrutura e os dados que devem ser preservados.
`prisma generate` cria o Prisma Client necessário para executar a aplicação.

Se o dump for do schema antigo do sistema, mantenha `DATABASE_URL` apontando
para o banco restaurado e migre os registros para uma cópia no schema atual:

```bash
pnpm run build
pnpm run db:migrate-legacy
```

O comando cria o banco `imperio_do_corte_app` no mesmo servidor MySQL, copia os
registros compatíveis e mantém o banco de origem intacto. Depois, altere
`DATABASE_URL` no `.env` para apontar a `imperio_do_corte_app` antes de iniciar
a aplicação. O banco antigo continua disponível como cópia de segurança.

## Executar o sistema

O front-end não tem servidor separado: o NestJS serve `public/index.html`,
`public/app.js` e `public/styles.css`. Inicie o back-end em modo de
desenvolvimento:

```bash
pnpm run start:dev
```

Abra `http://localhost:3000` (ou a porta configurada em `PORT`). Para compilar e executar a versão de produção, use:

```bash
pnpm run build
pnpm run start:prod
```

## Testes

```bash
pnpm run test
pnpm run test:e2e
pnpm run test:cov
```

## Dados de demonstração

Depois de configurar o banco, aplicar as migrações e gerar o Prisma Client:

```bash
pnpm run db:seed
```

O seed cria ou atualiza duas empresas de demonstração, seus clientes,
profissionais, serviços, jornadas, agendamentos e pagamentos. Ele pode ser
executado novamente sem acrescentar cópias dos mesmos exemplos. Os agendamentos
de demonstração usam dias recentes e futuros no fuso de São Paulo.

## Rotas principais da API

Os recursos abaixo são servidos na raiz, por exemplo, `/clientes` e
`/agendamentos`; **não** existe um prefixo global `/api`. `GET /api` é uma rota
simples do controller principal.

As rotas de negócio que operam sobre uma empresa exigem o cabeçalho
`x-empresa-id`. As rotas de empresas (`/empresas`) são usadas para consultar e
manter empresas e não usam esse cabeçalho.

| Recurso | Rotas |
| --- | --- |
| Empresas | `GET, POST /empresas`; `GET, PATCH /empresas/:id` |
| Clientes | `GET, POST /clientes`; `GET, PATCH, DELETE /clientes/:id` |
| Profissionais | `GET, POST /profissionais`; `GET, PATCH, DELETE /profissionais/:id`; `GET /profissionais/:id/jornada`; `PUT /profissionais/:id/horarios`; `POST /profissionais/:id/horarios/:horarioId/intervalos`; `POST /profissionais/:id/folgas`; `POST /profissionais/:id/indisponibilidades` |
| Serviços | `GET, POST /servicos`; `GET, PATCH, DELETE /servicos/:id` |
| Agendamentos | `GET, POST /agendamentos`; `GET /agendamentos/:id`; `PATCH /agendamentos/:id`; `PATCH /agendamentos/:id/editar`; `POST /agendamentos/:id/cancelar`; `DELETE /agendamentos/:id` |
| Consultas de agenda | `GET /agendamentos/pendentes`; `GET /agendamentos/concluidos`; `GET /agendamentos/cancelamentos`; `GET /agendamentos/disponibilidade`; `GET /agendamentos/historico/cliente/:id`; `GET /agendamentos/historico/profissional/:id` |
| Pagamentos | `GET /pagamentos`; `GET /pagamentos/pendentes`; `GET /pagamentos/realizados`; `GET /pagamentos/periodo`; `GET /pagamentos/:id`; `POST /pagamentos/agendamento/:agendamentoId` |
| Notificações | `GET /notificacoes` |
| Relatórios | `GET /relatorios` |

Parâmetros de consulta usados pelas telas:

- `GET /clientes`: `nome` e/ou `telefone`.
- `GET /profissionais` e `GET /servicos`: `ativos`.
- `GET /agendamentos`: `data`, `clienteId` e/ou `profissionalId`.
- `GET /agendamentos/disponibilidade`: `profissionalId`, `data` e `servicoId`
  ou `servicoIds`.
- `GET /pagamentos/periodo`: `inicio` e `fim` como instantes ISO 8601. A
  interface envia limites do dia no fuso de São Paulo.
- `GET /relatorios`: `inicio` e `fim` no formato `AAAA-MM-DD`.

## Regras de negócio

- As consultas e operações da empresa selecionada são escopadas por
  `x-empresa-id`; clientes, profissionais e serviços usados em um agendamento
  devem pertencer à mesma empresa.
- A disponibilidade considera jornada, intervalos, indisponibilidades,
  duração dos serviços e agendamentos existentes. A criação e a edição também
  verificam conflitos para impedir sobreposição de horários.
- Datas de agenda, jornada e relatórios são interpretadas no fuso
  `America/Sao_Paulo`. Os filtros de data representam dias do calendário nesse
  fuso.
- Agendamentos têm situações como `PENDENTE`, `AGENDADO`, `CONCLUIDO`,
  `CANCELADO` e `FALTOU`. A rota `PATCH /agendamentos/:id` atualiza situação;
  o cancelamento também tem rota própria. `DELETE /agendamentos/:id` encaminha
  para o fluxo de cancelamento.
- Cada agendamento tem no máximo um pagamento associado. O sistema registra
  valor, forma e situação (`PENDENTE` ou `REALIZADO`); as formas são dinheiro,
  Pix, débito e crédito.
- Dashboard, relatórios e notificações usam dados da API. Períodos sem
  registros não devem ser preenchidos com valores inventados. Dados de
  demonstração são inseridos somente quando o seed é executado explicitamente.
- A API não oferece controle de leitura de notificações: o estado de leitura da
  interface fica salvo no navegador.

## Segurança e limitações de acesso

O cabeçalho `x-empresa-id` aplica o escopo dos dados, mas não autentica nem
autoriza o usuário. A implementação atual não possui login ou controle de
permissões; não exponha a API publicamente antes de implementar autenticação e
autorização por empresa.

## Decisões de produto

- O sistema deve agilizar o atendimento feito pelo atendente, com consulta da
  disponibilidade antes da confirmação do horário.
- O fuso de negócio adotado para todas as empresas é `America/Sao_Paulo`.
- O tema visual é escuro, com detalhes dourados.
- Indicadores e notificações devem representar registros reais; não se criam
  avisos artificiais para preencher telas.

## Funcionalidades descartadas e justificativas

- **Transações bancárias:** não há cobrança, transferência, autorização de
  cartão nem integração com bancos. O sistema somente registra pagamentos
  associados a agendamentos.

