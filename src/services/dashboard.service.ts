import { prisma } from '../config/database';
import type { DashboardQuery } from '../schemas/dashboard.schema';

/**
 * Indicadores do Dashboard, calculados a partir dos romaneios.
 *
 * - Agrupa pelo campo `data` (YYYY-MM-DD, data do romaneio), não pelo createdAt.
 * - "Faturamento" = soma de cobranca.valorTotal (corte + risco).
 *   Ainda NÃO existe custo/despesa no banco, então isto não é lucro.
 * - A agregação é feita em memória: para o volume de uma oficina
 *   (centenas/poucos milhares de romaneios por ano) é rápido e evita
 *   SQL cru sobre o JSON `cobranca` (que tem formato antigo e novo).
 */

const TZ = 'America/Sao_Paulo';
const DIAS_CLIENTE_SUMIDO = 45;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo. */
function hojeISO(): string {
  // en-CA formata como YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

/** Soma (ou subtrai) meses de um 'YYYY-MM' e devolve 'YYYY-MM'. */
function addMeses(mes: string, delta: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + delta;
  const ano = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  return `${ano}-${String(mm).padStart(2, '0')}`;
}

function diasEntre(deISO: string, ateISO: string): number {
  const ms = Date.parse(`${ateISO}T00:00:00Z`) - Date.parse(`${deISO}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

function diasNoMes(mes: string): number {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/** Lê os valores do JSON `cobranca`, aceitando romaneios antigos (sem valorCorte/risco). */
function lerCobranca(cobranca: unknown) {
  const c = (cobranca ?? {}) as Record<string, any>;
  const total = Number(c.valorTotal) || 0;
  const risco = c.risco?.cobrar ? Number(c.risco.valorTotal) || 0 : 0;
  const corte = c.valorCorte !== undefined ? Number(c.valorCorte) || 0 : total - risco;
  return { total, corte, risco };
}

interface Totais {
  romaneios: number;
  faturamento: number;
  faturamentoCorte: number;
  faturamentoRisco: number;
  pecas: number;
  clientesAtendidos: number;
  ticketMedio: number;
  valorMedioPeca: number;
}

function vazio(): Totais {
  return {
    romaneios: 0,
    faturamento: 0,
    faturamentoCorte: 0,
    faturamentoRisco: 0,
    pecas: 0,
    clientesAtendidos: 0,
    ticketMedio: 0,
    valorMedioPeca: 0,
  };
}

function fechar(t: Totais, clientes: Set<string>): Totais {
  return {
    ...t,
    faturamento: round2(t.faturamento),
    faturamentoCorte: round2(t.faturamentoCorte),
    faturamentoRisco: round2(t.faturamentoRisco),
    clientesAtendidos: clientes.size,
    ticketMedio: t.romaneios ? round2(t.faturamento / t.romaneios) : 0,
    valorMedioPeca: t.pecas ? round2(t.faturamento / t.pecas) : 0,
  };
}

/** Variação percentual (null quando não há base de comparação). */
function variacao(atual: number, anterior: number): number | null {
  if (!anterior) return null;
  return round2(((atual - anterior) / anterior) * 100);
}

export class DashboardService {
  async resumo({ meses }: DashboardQuery) {
    const hoje = hojeISO();
    const mesAtual = hoje.slice(0, 7);

    // Período atual: últimos N meses, incluindo o mês corrente
    const primeiroMes = addMeses(mesAtual, -(meses - 1));
    const inicio = `${primeiroMes}-01`;
    // Período anterior, de mesmo tamanho, para comparação
    const inicioAnterior = `${addMeses(primeiroMes, -meses)}-01`;

    const [romaneios, ultimosPorCliente, orcamentosPendentes] = await Promise.all([
      prisma.romaneio.findMany({
        where: { data: { gte: inicioAnterior } },
        select: {
          data: true,
          cliente: true,
          clientId: true,
          client: { select: { name: true } },
          produto: true,
          quantidadePecas: true,
          cobranca: true,
        },
      }),
      // Último romaneio de cada cliente (de todos os tempos)
      prisma.romaneio.groupBy({
        by: ['cliente'],
        _max: { data: true },
        _count: { _all: true },
      }),
      prisma.quote.count({ where: { status: 'PENDING' } }),
    ]);

    // ===== Esqueleto mensal (meses sem romaneio aparecem zerados) =====
    const mensal = new Map<
      string,
      { mes: string; romaneios: number; faturamento: number; faturamentoRisco: number; pecas: number }
    >();
    for (let i = 0; i < meses; i++) {
      const mes = addMeses(primeiroMes, i);
      mensal.set(mes, { mes, romaneios: 0, faturamento: 0, faturamentoRisco: 0, pecas: 0 });
    }

    let atual = vazio();
    let anterior = vazio();
    const clientesAtual = new Set<string>();
    const clientesAnterior = new Set<string>();

    const porCliente = new Map<
      string,
      { nome: string; clientId: string | null; romaneios: number; faturamento: number; pecas: number; ultimoRomaneio: string }
    >();
    const porProduto = new Map<string, { produto: string; romaneios: number; pecas: number; faturamento: number }>();

    for (const r of romaneios) {
      const v = lerCobranca(r.cobranca);
      const chaveCliente = r.clientId ?? r.cliente.trim().toLowerCase();
      const noPeriodo = r.data >= inicio;

      const alvo = noPeriodo ? atual : anterior;
      alvo.romaneios += 1;
      alvo.faturamento += v.total;
      alvo.faturamentoCorte += v.corte;
      alvo.faturamentoRisco += v.risco;
      alvo.pecas += r.quantidadePecas;
      (noPeriodo ? clientesAtual : clientesAnterior).add(chaveCliente);

      if (!noPeriodo) continue;

      const m = mensal.get(r.data.slice(0, 7));
      if (m) {
        m.romaneios += 1;
        m.faturamento += v.total;
        m.faturamentoRisco += v.risco;
        m.pecas += r.quantidadePecas;
      }

      const c = porCliente.get(chaveCliente) ?? {
        nome: r.client?.name ?? r.cliente,
        clientId: r.clientId,
        romaneios: 0,
        faturamento: 0,
        pecas: 0,
        ultimoRomaneio: r.data,
      };
      c.romaneios += 1;
      c.faturamento += v.total;
      c.pecas += r.quantidadePecas;
      if (r.data > c.ultimoRomaneio) c.ultimoRomaneio = r.data;
      porCliente.set(chaveCliente, c);

      const chaveProduto = r.produto.trim().toLowerCase();
      const p = porProduto.get(chaveProduto) ?? { produto: r.produto.trim(), romaneios: 0, pecas: 0, faturamento: 0 };
      p.romaneios += 1;
      p.pecas += r.quantidadePecas;
      p.faturamento += v.total;
      porProduto.set(chaveProduto, p);
    }

    atual = fechar(atual, clientesAtual);
    anterior = fechar(anterior, clientesAnterior);

    // ===== Mês corrente + projeção linear até o fim do mês =====
    const mesCorrente = mensal.get(mesAtual)!;
    const diaHoje = Number(hoje.slice(8, 10));
    const totalDias = diasNoMes(mesAtual);
    const mesPassado = mensal.get(addMeses(mesAtual, -1));

    const topClientes = [...porCliente.values()]
      .sort((a, b) => b.faturamento - a.faturamento || b.romaneios - a.romaneios)
      // Lista enxuta, mas longa o bastante para o painel reordenar
      // por frequência (romaneios) sem perder ninguém relevante.
      .slice(0, 50)
      .map((c) => ({
        ...c,
        faturamento: round2(c.faturamento),
        participacao: atual.faturamento ? round2((c.faturamento / atual.faturamento) * 100) : 0,
      }));

    const topProdutos = [...porProduto.values()]
      .sort((a, b) => b.pecas - a.pecas)
      .slice(0, 5)
      .map((p) => ({ ...p, faturamento: round2(p.faturamento) }));

    // Clientes que já mandaram serviço, mas sumiram há mais de N dias
    const clientesSumidos = ultimosPorCliente
      .filter((c) => c._max.data && diasEntre(c._max.data, hoje) > DIAS_CLIENTE_SUMIDO)
      .map((c) => ({
        nome: c.cliente,
        ultimoRomaneio: c._max.data!,
        diasSemPedido: diasEntre(c._max.data!, hoje),
        totalRomaneios: c._count._all,
      }))
      .sort((a, b) => b.totalRomaneios - a.totalRomaneios || a.diasSemPedido - b.diasSemPedido)
      .slice(0, 5);

    return {
      periodo: { meses, inicio, fim: hoje },
      totais: atual,
      periodoAnterior: anterior,
      variacao: {
        romaneios: variacao(atual.romaneios, anterior.romaneios),
        faturamento: variacao(atual.faturamento, anterior.faturamento),
        pecas: variacao(atual.pecas, anterior.pecas),
        ticketMedio: variacao(atual.ticketMedio, anterior.ticketMedio),
      },
      mesAtual: {
        mes: mesAtual,
        romaneios: mesCorrente.romaneios,
        faturamento: round2(mesCorrente.faturamento),
        projecao: round2((mesCorrente.faturamento / diaHoje) * totalDias),
        diaDoMes: diaHoje,
        diasNoMes: totalDias,
        faturamentoMesPassado: round2(mesPassado?.faturamento ?? 0),
      },
      mensal: [...mensal.values()].map((m) => ({
        ...m,
        faturamento: round2(m.faturamento),
        faturamentoRisco: round2(m.faturamentoRisco),
        ticketMedio: m.romaneios ? round2(m.faturamento / m.romaneios) : 0,
      })),
      topClientes,
      topProdutos,
      clientesSumidos,
      orcamentosPendentes,
    };
  }
}

export const dashboardService = new DashboardService();
