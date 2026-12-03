import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../dist/generated/prisma/client.js';

const sourceUrl = process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL;

if (!sourceUrl) {
  throw new Error('Set DATABASE_URL or SOURCE_DATABASE_URL to the legacy MySQL database');
}

const targetUrl = new URL(process.env.TARGET_DATABASE_URL || sourceUrl);
if (!process.env.TARGET_DATABASE_URL) {
  targetUrl.pathname = '/imperio_do_corte_app';
}

const sourceUrlParts = new URL(sourceUrl);
const sourceDatabase = decodeURIComponent(sourceUrlParts.pathname.slice(1));
const targetDatabase = decodeURIComponent(targetUrl.pathname.slice(1));

if (!targetDatabase || !/^[A-Za-z0-9_]+$/.test(targetDatabase)) {
  throw new Error('The target database name must contain only letters, numbers, and underscores');
}
if (
  sourceUrlParts.hostname !== targetUrl.hostname ||
  sourceUrlParts.port !== targetUrl.port ||
  sourceDatabase === targetDatabase
) {
  throw new Error('The target must be a different database on the same MySQL server');
}

const source = new PrismaClient({
  adapter: new PrismaMariaDb(sourceUrl),
});
let target;

function toInt(value, field) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0 || number > 2_147_483_647) {
    throw new Error(`${field} is outside the supported integer range: ${value}`);
  }
  return number;
}

function toNullableBoolean(value) {
  return value == null ? null : Boolean(value);
}

function mapValue(value, map, field) {
  const mapped = map[value];
  if (!mapped) {
    throw new Error(`Unsupported ${field} value: ${value}`);
  }
  return mapped;
}

async function insertMany(transaction, delegate, data) {
  if (data.length) {
    await transaction[delegate].createMany({ data });
  }
}

async function main() {
  const existingTables = await source.$queryRawUnsafe(
    `SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = '${targetDatabase}'`,
  );
  if (Number(existingTables[0].total) > 0) {
    throw new Error(`Target database ${targetDatabase} already contains tables; refusing to overwrite it`);
  }

  await source.$executeRawUnsafe(
    `CREATE DATABASE IF NOT EXISTS \`${targetDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
  );

  const prismaCli = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
  const push = spawnSync(process.execPath, [prismaCli, 'db', 'push'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: targetUrl.toString() },
    stdio: 'inherit',
  });
  if (push.error) {
    throw push.error;
  }
  if (push.status !== 0) {
    throw new Error(`Could not prepare target database (Prisma exited with ${push.status})`);
  }

  target = new PrismaClient({
    adapter: new PrismaMariaDb(targetUrl.toString()),
  });

  const [
    companies,
    clients,
    professionals,
    services,
    schedules,
    appointments,
    appointmentServices,
    payments,
    notifications,
    users,
    professionalServices,
  ] = await Promise.all([
    source.$queryRawUnsafe(
      'SELECT id, nome, cnpj, telefone, endereco, ativo, criado_em FROM empresas ORDER BY id',
    ),
    source.$queryRawUnsafe(
      'SELECT id, empresa_id, nome, telefone, email, observacoes, criado_em FROM clientes ORDER BY id',
    ),
    source.$queryRawUnsafe(
      'SELECT id, empresa_id, nome, telefone, especialidade, ativo, criado_em FROM profissionais ORDER BY id',
    ),
    source.$queryRawUnsafe(
      'SELECT id, empresa_id, nome, descricao, preco, duracao_minutos, ativo, criado_em FROM servicos ORDER BY id',
    ),
    source.$queryRawUnsafe(
      `SELECT h.id, h.profissional_id, h.dia_semana,
              TIME_FORMAT(h.hora_inicio, '%H:%i') AS inicio,
              TIME_FORMAT(h.hora_fim, '%H:%i') AS fim,
              h.ativo, p.empresa_id
       FROM horarios_profissionais h
       JOIN profissionais p ON p.id = h.profissional_id
       ORDER BY h.id`,
    ),
    source.$queryRawUnsafe(
      `SELECT id, empresa_id, cliente_id, profissional_id, usuario_criador_id,
              data_hora_inicio, data_hora_fim, status, observacoes, criado_em, atualizado_em
       FROM agendamentos ORDER BY id`,
    ),
    source.$queryRawUnsafe(
      'SELECT agendamento_id, servico_id, preco, duracao_minutos FROM agendamento_servicos ORDER BY agendamento_id, servico_id',
    ),
    source.$queryRawUnsafe(
      `SELECT p.id, p.agendamento_id, a.empresa_id, p.valor, p.forma_pagamento,
              p.status, p.data_pagamento, p.criado_em
       FROM pagamentos p
       JOIN agendamentos a ON a.id = p.agendamento_id
       ORDER BY p.id`,
    ),
    source.$queryRawUnsafe(
      'SELECT id, empresa_id, usuario_id, agendamento_id, tipo, mensagem, lida, criado_em FROM notificacoes ORDER BY id',
    ),
    source.$queryRawUnsafe(
      'SELECT id, empresa_id, nome, email, senha, tipo, ativo, criado_em, atualizado_em FROM usuarios ORDER BY id',
    ),
    source.$queryRawUnsafe(
      'SELECT profissional_id, servico_id FROM profissional_servicos ORDER BY profissional_id, servico_id',
    ),
  ]);

  const appointmentStatuses = {
    pendente: 'PENDENTE',
    confirmado: 'AGENDADO',
    em_andamento: 'EM_ANDAMENTO',
    concluido: 'CONCLUIDO',
    cancelado: 'CANCELADO',
    nao_compareceu: 'NAO_COMPARECEU',
  };
  const paymentForms = {
    dinheiro: 'DINHEIRO',
    pix: 'PIX',
    cartao_credito: 'CARTAO_CREDITO',
    cartao_debito: 'CARTAO_DEBITO',
    transferencia: 'TRANSFERENCIA',
    outro: 'OUTRO',
  };
  const paymentStatuses = {
    pendente: 'PENDENTE',
    pago: 'REALIZADO',
    estornado: 'ESTORNADO',
  };

  const companyData = companies.map((row) => ({
    id: toInt(row.id, 'empresa.id'),
    nome: row.nome,
    cnpj: row.cnpj,
    telefone: row.telefone,
    endereco: row.endereco,
    ativa: toNullableBoolean(row.ativo),
    criadoEm: row.criado_em,
  }));
  const clientData = clients.map((row) => ({
    id: toInt(row.id, 'cliente.id'),
    empresaId: toInt(row.empresa_id, 'cliente.empresa_id'),
    nome: row.nome,
    telefone: row.telefone,
    email: row.email,
    observacoes: row.observacoes,
    criadoEm: row.criado_em,
  }));
  const professionalData = professionals.map((row) => ({
    id: toInt(row.id, 'profissional.id'),
    empresaId: toInt(row.empresa_id, 'profissional.empresa_id'),
    nome: row.nome,
    telefone: row.telefone,
    especialidade: row.especialidade,
    ativo: toNullableBoolean(row.ativo),
    criadoEm: row.criado_em,
  }));
  const serviceData = services.map((row) => ({
    id: toInt(row.id, 'servico.id'),
    empresaId: toInt(row.empresa_id, 'servico.empresa_id'),
    nome: row.nome,
    descricao: row.descricao,
    preco: Number(row.preco),
    duracaoMin: toInt(row.duracao_minutos, 'servico.duracao_minutos'),
    ativo: toNullableBoolean(row.ativo),
    criadoEm: row.criado_em,
  }));
  const scheduleData = schedules.map((row) => ({
    id: toInt(row.id, 'horario.id'),
    profissionalId: toInt(row.profissional_id, 'horario.profissional_id'),
    empresaId: toInt(row.empresa_id, 'horario.empresa_id'),
    diaSemana: toInt(row.dia_semana, 'horario.dia_semana'),
    inicio: row.inicio,
    fim: row.fim,
    ativo: toNullableBoolean(row.ativo),
  }));
  const appointmentData = appointments.map((row) => ({
    id: toInt(row.id, 'agendamento.id'),
    empresaId: toInt(row.empresa_id, 'agendamento.empresa_id'),
    clienteId: toInt(row.cliente_id, 'agendamento.cliente_id'),
    profissionalId: toInt(row.profissional_id, 'agendamento.profissional_id'),
    usuarioCriadorId: row.usuario_criador_id == null ? null : BigInt(row.usuario_criador_id),
    inicio: row.data_hora_inicio,
    fim: row.data_hora_fim,
    status: mapValue(row.status, appointmentStatuses, 'agendamento.status'),
    observacoes: row.observacoes,
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
  }));
  const appointmentServiceData = appointmentServices.map((row) => ({
    agendamentoId: toInt(row.agendamento_id, 'agendamento_servico.agendamento_id'),
    servicoId: toInt(row.servico_id, 'agendamento_servico.servico_id'),
    precoCobrado: Number(row.preco),
    duracaoMin: toInt(row.duracao_minutos, 'agendamento_servico.duracao_minutos'),
  }));
  const paymentData = payments.map((row) => ({
    id: toInt(row.id, 'pagamento.id'),
    empresaId: toInt(row.empresa_id, 'pagamento.empresa_id'),
    agendamentoId: toInt(row.agendamento_id, 'pagamento.agendamento_id'),
    valorPago: Number(row.valor),
    forma: mapValue(row.forma_pagamento, paymentForms, 'pagamento.forma_pagamento'),
    status: mapValue(row.status, paymentStatuses, 'pagamento.status'),
    registradoEm: row.data_pagamento,
    criadoEm: row.criado_em,
  }));
  const notificationData = notifications.map((row) => ({
    id: BigInt(row.id),
    empresaId: BigInt(row.empresa_id),
    usuarioId: row.usuario_id == null ? null : BigInt(row.usuario_id),
    agendamentoId: row.agendamento_id == null ? null : BigInt(row.agendamento_id),
    tipo: row.tipo,
    mensagem: row.mensagem,
    lida: toNullableBoolean(row.lida),
    criadoEm: row.criado_em,
  }));
  const userData = users.map((row) => ({
    id: BigInt(row.id),
    empresaId: BigInt(row.empresa_id),
    nome: row.nome,
    email: row.email,
    senha: row.senha,
    tipo: row.tipo,
    ativo: toNullableBoolean(row.ativo),
    criadoEm: row.criado_em,
    atualizadoEm: row.atualizado_em,
  }));
  const professionalServiceData = professionalServices.map((row) => ({
    profissionalId: BigInt(row.profissional_id),
    servicoId: BigInt(row.servico_id),
  }));

  await target.$transaction(async (transaction) => {
    await insertMany(transaction, 'empresa', companyData);
    await insertMany(transaction, 'cliente', clientData);
    await insertMany(transaction, 'profissional', professionalData);
    await insertMany(transaction, 'servico', serviceData);
    await insertMany(transaction, 'horarioProfissional', scheduleData);
    await insertMany(transaction, 'agendamento', appointmentData);
    await insertMany(transaction, 'agendamentoServico', appointmentServiceData);
    await insertMany(transaction, 'pagamento', paymentData);
    await insertMany(transaction, 'notificacaoLegada', notificationData);
    await insertMany(transaction, 'usuarioLegado', userData);
    await insertMany(transaction, 'profissionalServicoLegado', professionalServiceData);
  }, { timeout: 60_000 });

  for (const [label, rows] of Object.entries({
    empresas: companyData,
    clientes: clientData,
    profissionais: professionalData,
    servicos: serviceData,
    horarios: scheduleData,
    agendamentos: appointmentData,
    agendamento_servicos: appointmentServiceData,
    pagamentos: paymentData,
    notificacoes: notificationData,
    usuarios: userData,
    profissional_servicos: professionalServiceData,
  })) {
    console.info(`${label}: ${rows.length} registros copiados.`);
  }
  console.info(`Migração concluída em ${targetDatabase}. O banco de origem não foi alterado.`);
}

main()
  .catch((error) => {
    console.error('Falha ao migrar os dados legados:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await target?.$disconnect();
    await source.$disconnect();
  });
