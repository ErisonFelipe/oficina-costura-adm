import { prisma } from '../config/database';
import type {
  CreateRomaneioInput,
  UpdateRomaneioInput,
  ListRomaneiosQuery,
  UpdateStatusInput,
  UpdatePagamentoInput,
} from '../schemas/romaneio.schema';

const TZ = 'America/Sao_Paulo';
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Data de hoje (YYYY-MM-DD) no fuso de São Paulo. */
function hojeISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

/** Total geral do romaneio, aceitando o JSON `cobranca` antigo e o novo. */
export function totalCobranca(cobranca: unknown): number {
  const c = (cobranca ?? {}) as Record<string, any>;
  return round2(Number(c.valorTotal) || 0);
}

/** Status do pagamento a partir do quanto já foi pago. */
export function calcPagamentoStatus(valorPago: number, total: number) {
  if (valorPago <= 0) return total <= 0 ? 'PAGO' : 'A_RECEBER';
  return valorPago + 0.005 >= total ? 'PAGO' : 'PARCIAL';
}

export class RomaneioService {
  /**
   * Gera o próximo número sequencial do ano.
   * Formato: YYYY-NNNN (ex: 2026-0001)
   */
  private async generateNumero(): Promise<string> {
    const ano = new Date().getFullYear();
    const prefixo = `${ano}-`;

    // Busca o último romaneio do ano atual
    const ultimo = await prisma.romaneio.findFirst({
      where: {
        numero: { startsWith: prefixo },
      },
      orderBy: { numero: 'desc' },
      select: { numero: true },
    });

    // Extrai o número sequencial
    let proximoSequencial = 1;
    if (ultimo) {
      const partes = ultimo.numero.split('-');
      const ultimoSequencial = parseInt(partes[1], 10);
      if (!isNaN(ultimoSequencial)) {
        proximoSequencial = ultimoSequencial + 1;
      }
    }

    // Formata com 4 dígitos (0001, 0002, ...)
    const sequencialFormatado = String(proximoSequencial).padStart(4, '0');
    return `${prefixo}${sequencialFormatado}`;
  }

  /**
   * Cria um novo romaneio, gerando o número sequencial automaticamente.
   */
  async create(data: CreateRomaneioInput) {
    const numero = await this.generateNumero();

    const romaneio = await prisma.romaneio.create({
      data: {
        numero,
        cliente: data.cliente,
        clientId: data.clientId || null,
        data: data.data,
        produto: data.produto,
        referencia: data.referencia || null,
        tipoTecido: data.tipoTecido || null,
        quantidadeRolos: data.quantidadeRolos ?? null,
        quantidadeFolhas: data.quantidadeFolhas ?? null,
        quantidadeEncaixados: data.quantidadeEncaixados || null,
        quantidadePecas: data.quantidadePecas,
        quantidadeVolumes: data.quantidadeVolumes ?? null,
        cortadorResponsavel: data.cortadorResponsavel || null,
        conferidoPor: data.conferidoPor || null,
        grade: data.grade as any,
        cobranca: data.cobranca as any,
        observacoes: data.observacoes || null,
        status: data.status ?? 'RECEBIDO',
        vencimento: data.vencimento || null,
        pagamentoStatus: calcPagamentoStatus(0, totalCobranca(data.cobranca)),
      },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
      }
    });

    return romaneio;
  }

  /**
   * Lista romaneios com busca, filtros e paginação.
   */
  async findAll(filters: ListRomaneiosQuery) {
    const { search, cliente, page, limit, status, pagamento, vencidos } = filters;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (status) where.status = status;

    if (pagamento === 'PENDENTE') {
      where.pagamentoStatus = { in: ['A_RECEBER', 'PARCIAL'] };
    } else if (pagamento) {
      where.pagamentoStatus = pagamento;
    }

    if (vencidos) {
      where.pagamentoStatus = { in: ['A_RECEBER', 'PARCIAL'] };
      where.vencimento = { lt: hojeISO() }; // YYYY-MM-DD compara como texto
    }

    if (cliente) {
      where.cliente = { contains: cliente, mode: 'insensitive' };
    }

    if (search) {
      where.OR = [
        { numero: { contains: search, mode: 'insensitive' } },
        { cliente: { contains: search, mode: 'insensitive' } },
        { produto: { contains: search, mode: 'insensitive' } },
        { referencia: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [romaneios, total] = await Promise.all([
      prisma.romaneio.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.romaneio.count({ where }),
    ]);

    return {
      data: romaneios,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Busca um romaneio pelo ID.
   */
 async findById(id: string) {
  return prisma.romaneio.findUnique({
    where: { id },
    include: {
      client: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
        },
      },
    },
  });
}

  /**
   * Estatísticas gerais dos romaneios (para dashboard).
   */
  async stats() {
    const inicioAno = new Date(new Date().getFullYear(), 0, 1);
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);

    const [total, doAno, doMes, pecasTotal] = await Promise.all([
      prisma.romaneio.count(),
      prisma.romaneio.count({ where: { createdAt: { gte: inicioAno } } }),
      prisma.romaneio.count({ where: { createdAt: { gte: inicioMes } } }),
      prisma.romaneio.aggregate({
        _sum: { quantidadePecas: true },
      }),
    ]);

    return {
      total,
      doAno,
      doMes,
      pecasTotal: pecasTotal._sum.quantidadePecas ?? 0,
    };
  }


  /**
   * Atualiza um romaneio existente.
   * Nota: o campo `numero` NÃO pode ser alterado (é imutável).
   */
  async update(id: string, data: UpdateRomaneioInput) {
    // Verifica se o romaneio existe
    const existente = await prisma.romaneio.findUnique({ where: { id } });
    if (!existente) {
      throw new Error('Romaneio não encontrado');
    }

    // Monta o objeto de atualização, ignorando campos undefined
    const updateData: any = {};

    if (data.cliente !== undefined) updateData.cliente = data.cliente;
    if (data.data !== undefined) updateData.data = data.data;
    if (data.produto !== undefined) updateData.produto = data.produto;
    if (data.referencia !== undefined) updateData.referencia = data.referencia || null;
    if (data.tipoTecido !== undefined) updateData.tipoTecido = data.tipoTecido || null;
    if (data.quantidadeRolos !== undefined) updateData.quantidadeRolos = data.quantidadeRolos ?? null;
    if (data.quantidadeFolhas !== undefined) updateData.quantidadeFolhas = data.quantidadeFolhas ?? null;
    if (data.quantidadeEncaixados !== undefined) updateData.quantidadeEncaixados = data.quantidadeEncaixados || null;
    if (data.quantidadePecas !== undefined) updateData.quantidadePecas = data.quantidadePecas;
    if (data.quantidadeVolumes !== undefined) updateData.quantidadeVolumes = data.quantidadeVolumes ?? null;
    if (data.cortadorResponsavel !== undefined) updateData.cortadorResponsavel = data.cortadorResponsavel || null;
    if (data.conferidoPor !== undefined) updateData.conferidoPor = data.conferidoPor || null;
    if (data.grade !== undefined) updateData.grade = data.grade as any;
    if (data.cobranca !== undefined) updateData.cobranca = data.cobranca as any;
    if (data.observacoes !== undefined) updateData.observacoes = data.observacoes || null;
    if (data.clientId !== undefined) updateData.clientId = data.clientId || null;
    if (data.vencimento !== undefined) updateData.vencimento = data.vencimento || null;
    if (data.status !== undefined && data.status !== existente.status) {
      updateData.status = data.status;
      updateData.statusEm = new Date();
    }

    // Mudou o valor cobrado: recalcula se continua pago, parcial ou a receber
    if (data.cobranca !== undefined) {
      updateData.pagamentoStatus = calcPagamentoStatus(
        existente.valorPago,
        totalCobranca(data.cobranca)
      );
    }

    return prisma.romaneio.update({
      where: { id },
      data: updateData,
      include: {
        client: {
          select: {id: true, name: true, phone: true, email: true},
        },
      },
    });
  }

  /**
   * Muda só o status de produção (botões rápidos do painel).
   */
  async updateStatus(id: string, data: UpdateStatusInput) {
    const existente = await prisma.romaneio.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!existente) throw new Error('Romaneio não encontrado');
    if (existente.status === data.status) return this.findById(id);

    return prisma.romaneio.update({
      where: { id },
      data: { status: data.status, statusEm: new Date() },
      include: { client: { select: { id: true, name: true, phone: true, email: true } } },
    });
  }

  /**
   * Registra pagamento. `valorPago` é o total já pago (não o incremento);
   * `quitar` paga o saldo todo e usa hoje como data, se nenhuma vier.
   */
  async updatePagamento(id: string, data: UpdatePagamentoInput) {
    const existente = await prisma.romaneio.findUnique({ where: { id } });
    if (!existente) throw new Error('Romaneio não encontrado');

    const total = totalCobranca(existente.cobranca);
    const updateData: any = {};

    let valorPago = existente.valorPago;
    if (data.quitar) valorPago = total;
    else if (data.valorPago !== undefined) valorPago = round2(data.valorPago);

    if (valorPago !== existente.valorPago) {
      updateData.valorPago = valorPago;
      // Data do pagamento: a enviada, ou hoje se aumentou e nenhuma veio
      if (data.pagoEm === undefined && valorPago > existente.valorPago) {
        updateData.pagoEm = hojeISO();
      }
    }
    if (data.pagoEm !== undefined) updateData.pagoEm = data.pagoEm || null;
    if (data.vencimento !== undefined) updateData.vencimento = data.vencimento || null;
    if (data.formaPagamento !== undefined) {
      updateData.formaPagamento = data.formaPagamento?.trim() || null;
    }
    if (valorPago <= 0) updateData.pagoEm = null;

    updateData.pagamentoStatus = calcPagamentoStatus(valorPago, total);

    return prisma.romaneio.update({
      where: { id },
      data: updateData,
      include: { client: { select: { id: true, name: true, phone: true, email: true } } },
    });
  }

  /**
   * Contas a receber: tudo que ainda tem saldo, agrupado por cliente.
   * Agregação em memória (mesmo motivo do dashboard: volume pequeno e
   * JSON `cobranca` com formato antigo e novo).
   */
  async recebiveis() {
    const hoje = hojeISO();
    const pendentes = await prisma.romaneio.findMany({
      where: { pagamentoStatus: { in: ['A_RECEBER', 'PARCIAL'] } },
      orderBy: [{ data: 'asc' }],
      select: {
        id: true,
        numero: true,
        cliente: true,
        clientId: true,
        data: true,
        produto: true,
        quantidadePecas: true,
        cobranca: true,
        valorPago: true,
        vencimento: true,
        pagamentoStatus: true,
        status: true,
        client: { select: { id: true, name: true, phone: true } },
      },
    });

    type Item = (typeof pendentes)[number] & {
      total: number;
      saldo: number;
      vencido: boolean;
      diasAtraso: number;
    };

    const porCliente = new Map<
      string,
      {
        chave: string;
        cliente: string;
        clientId: string | null;
        phone: string | null;
        totalAberto: number;
        totalVencido: number;
        romaneios: Item[];
      }
    >();

    let totalAberto = 0;
    let totalVencido = 0;
    let qtdVencidos = 0;

    for (const r of pendentes) {
      const total = totalCobranca(r.cobranca);
      const saldo = round2(Math.max(total - r.valorPago, 0));
      if (saldo <= 0) continue;

      const vencido = !!r.vencimento && r.vencimento < hoje;
      const diasAtraso = vencido
        ? Math.round(
            (Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${r.vencimento}T00:00:00Z`)) /
              86_400_000
          )
        : 0;

      const chave = r.clientId ?? `nome:${r.cliente.trim().toLowerCase()}`;
      let grupo = porCliente.get(chave);
      if (!grupo) {
        grupo = {
          chave,
          cliente: r.client?.name ?? r.cliente,
          clientId: r.clientId,
          phone: r.client?.phone ?? null,
          totalAberto: 0,
          totalVencido: 0,
          romaneios: [],
        };
        porCliente.set(chave, grupo);
      }

      grupo.romaneios.push({ ...r, total, saldo, vencido, diasAtraso });
      grupo.totalAberto = round2(grupo.totalAberto + saldo);
      totalAberto = round2(totalAberto + saldo);
      if (vencido) {
        grupo.totalVencido = round2(grupo.totalVencido + saldo);
        totalVencido = round2(totalVencido + saldo);
        qtdVencidos++;
      }
    }

    const clientes = [...porCliente.values()]
      .map((g) => ({
        ...g,
        romaneios: g.romaneios.map(({ cobranca: _c, client: _cl, ...resto }) => resto),
      }))
      .sort((a, b) => b.totalVencido - a.totalVencido || b.totalAberto - a.totalAberto);

    return {
      hoje,
      resumo: {
        totalAberto,
        totalVencido,
        romaneiosAbertos: clientes.reduce((n, c) => n + c.romaneios.length, 0),
        romaneiosVencidos: qtdVencidos,
        clientes: clientes.length,
      },
      clientes,
    };
  }

  /**
   * Deleta um romaneio.
   */
  async delete(id: string) {
    const existente = await prisma.romaneio.findUnique({ where: { id } });
    if (!existente) {
      throw new Error('Romaneio não encontrado');
    }
    return prisma.romaneio.delete({ where: { id } });
  }

}

export const romaneioService = new RomaneioService();
