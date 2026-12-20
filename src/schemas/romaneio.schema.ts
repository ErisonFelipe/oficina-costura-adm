import { z } from 'zod';

// ===== GRADE (linha cor × tamanho) =====
const gradeItemSchema = z.object({
  cor: z.string().min(1, 'Cor é obrigatória').max(50),
  tamanho: z.string().max(20).optional().or(z.literal('')),
  quantidade: z.number().int().min(0, 'Quantidade deve ser positiva'),
});

// ===== COBRANÇA =====
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// Risco (impressão de risco cobrada por metro)
const riscoSchema = z.object({
  cobrar: z.boolean(),
  valorMetro: z.number().min(0, 'Valor do metro deve ser positivo').default(0),
  metros: z.number().min(0, 'Metragem deve ser positiva').default(0),
  valorTotal: z.number().min(0).optional(), // ignorado: recalculado no servidor
});

/**
 * Estrutura salva no JSON `cobranca`:
 * - valorUnitario: valor unitário do corte (por peça)
 * - valorCorte:    total do corte
 * - risco:         { cobrar, valorMetro, metros, valorTotal } (opcional)
 * - valorTotal:    TOTAL GERAL do romaneio (corte + risco)
 *
 * Romaneios antigos não têm `valorCorte` nem `risco`: nesse caso
 * `valorTotal` é o próprio valor do corte, então continua compatível.
 */
const cobrancaSchema = z
  .object({
    valorUnitario: z.number().min(0, 'Valor unitário deve ser positivo'),
    valorCorte: z.number().min(0, 'Valor do corte deve ser positivo').optional(),
    valorTotal: z.number().min(0, 'Valor total deve ser positivo').optional(),
    risco: riscoSchema.optional(),
    observacao: z.string().max(500).optional().or(z.literal('')),
  })
  .refine((c) => c.valorCorte !== undefined || c.valorTotal !== undefined, {
    message: 'Informe o valor do corte',
    path: ['valorCorte'],
  })
  .refine(
    (c) => !c.risco?.cobrar || (c.risco.valorMetro > 0 && c.risco.metros > 0),
    {
      message: 'Informe o valor do metro e a metragem do risco',
      path: ['risco'],
    }
  )
  .transform((c) => {
    // Sem valorCorte (cliente antigo) → o valorTotal enviado é o do corte
    const valorCorte = round2(c.valorCorte ?? c.valorTotal ?? 0);

    const risco = c.risco?.cobrar
      ? {
          cobrar: true,
          valorMetro: round2(c.risco.valorMetro),
          metros: round2(c.risco.metros),
          valorTotal: round2(c.risco.valorMetro * c.risco.metros),
        }
      : { cobrar: false, valorMetro: 0, metros: 0, valorTotal: 0 };

    return {
      valorUnitario: round2(c.valorUnitario),
      valorCorte,
      risco,
      valorTotal: round2(valorCorte + risco.valorTotal),
      observacao: c.observacao,
    };
  });

// ===== STATUS DE PRODUÇÃO / PAGAMENTO =====
export const ROMANEIO_STATUS = ['RECEBIDO', 'EM_CORTE', 'PRONTO', 'ENTREGUE'] as const;
export const PAGAMENTO_STATUS = ['A_RECEBER', 'PARCIAL', 'PAGO'] as const;

const dataISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD');

// ===== CRIAR ROMANEIO =====
export const createRomaneioSchema = z.object({
  cliente: z.string().min(2, 'Cliente é obrigatório').max(150),
  clientId: z.string().cuid().nullable().optional(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD'),
  produto: z.string().min(2, 'Produto é obrigatório').max(150),
  referencia: z.string().max(50).optional().or(z.literal('')),
  tipoTecido: z.string().max(100).optional().or(z.literal('')),
  quantidadeRolos: z.number().int().min(0).optional(),
  quantidadeFolhas: z.number().int().min(0).optional(),
  // Encaixe por folha, ex: "2P, 4M, 5G" (texto livre, padronizado no painel)
  quantidadeEncaixados: z
  .string()
  .max(200, 'Encaixe muito longo')
  .optional()
  .nullable(),
  // Sem transform: num update parcial, "não enviado" (undefined) tem que
  // continuar undefined — senão o encaixe salvo era apagado.
  quantidadePecas: z.number().int().min(1, 'Quantidade de peças é obrigatória'),
  quantidadeVolumes: z.number().int().min(0).optional(),
  cortadorResponsavel: z.string().max(100).optional().or(z.literal('')),
  conferidoPor: z.string().max(100).optional().or(z.literal('')),
  grade: z.array(gradeItemSchema).min(1, 'Adicione pelo menos uma linha na grade'),
  cobranca: cobrancaSchema,
  observacoes: z.string().max(1000).optional().or(z.literal('')),
  // Opcionais na criação; depois mudam pelas rotas /status e /pagamento
  status: z.enum(ROMANEIO_STATUS).optional(),
  vencimento: dataISO.nullable().optional(),
});

// ===== ATUALIZAR ROMANEIO =====
export const updateRomaneioSchema = createRomaneioSchema.partial();

// ===== LISTAR ROMANEIOS (query params) =====
export const listRomaneiosQuerySchema = z.object({
  search: z.string().max(100).optional(),
  cliente: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(ROMANEIO_STATUS).optional(),
  // PENDENTE = A_RECEBER + PARCIAL (tudo que ainda tem saldo)
  pagamento: z.enum([...PAGAMENTO_STATUS, 'PENDENTE']).optional(),
  // Sem z.coerce.boolean(): ele transforma "false" em true
  vencidos: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

// ===== MUDAR STATUS DE PRODUÇÃO =====
export const updateStatusSchema = z.object({
  status: z.enum(ROMANEIO_STATUS),
});

// ===== REGISTRAR PAGAMENTO =====
// valorPago é o TOTAL já pago (não o incremento). quitar=true paga o saldo todo.
export const updatePagamentoSchema = z
  .object({
    valorPago: z.number().min(0, 'Valor pago não pode ser negativo').optional(),
    quitar: z.boolean().optional(),
    pagoEm: dataISO.nullable().optional(),
    vencimento: dataISO.nullable().optional(),
    formaPagamento: z.string().max(50).nullable().optional().or(z.literal('')),
  })
  .refine(
    (p) =>
      p.valorPago !== undefined ||
      p.quitar !== undefined ||
      p.pagoEm !== undefined ||
      p.vencimento !== undefined ||
      p.formaPagamento !== undefined,
    { message: 'Nada para atualizar' }
  );

// ===== TIPOS EXPORTADOS =====
export type CreateRomaneioInput = z.infer<typeof createRomaneioSchema>;
export type UpdateRomaneioInput = z.infer<typeof updateRomaneioSchema>;
export type ListRomaneiosQuery = z.infer<typeof listRomaneiosQuerySchema>;
export type UpdateStatusInput = z.infer<typeof updateStatusSchema>;
export type UpdatePagamentoInput = z.infer<typeof updatePagamentoSchema>;
export type RomaneioStatus = (typeof ROMANEIO_STATUS)[number];
