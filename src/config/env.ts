import 'dotenv/config';
import { z } from 'zod';

// z.coerce.boolean() usa Boolean(valor): a string "false" vira TRUE.
// Aqui só "true"/"1"/"yes"/"on" ligam; vazio, "false", "0" etc. desligam.
const envBool = (padrao: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v.trim() === ''
        ? padrao
        : ['true', '1', 'yes', 'on'].includes(v.trim().toLowerCase()),
    );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3334),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().url(),
  ADMIN_URL: z.string().url().default('http://localhost:5174'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa ter pelo menos 32 caracteres'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'), // não usado: ver SESSION_*
  // Sessão do painel: cai após X horas sem uso e, mesmo em uso, após Y dias.
  SESSION_IDLE_HOURS: z.coerce.number().positive().default(24),
  SESSION_MAX_DAYS: z.coerce.number().positive().default(7),
  COOKIE_SECRET: z.string().min(32, 'COOKIE_SECRET precisa ter pelo menos 32 caracteres'),
  COOKIE_DOMAIN: z.string().default('localhost'),
  COOKIE_SECURE: envBool(false),
  // Swagger (/docs) expõe o mapa de todas as rotas. Em produção nunca sobe,
  // nem com ENABLE_SWAGGER=true (ver server.ts).
  ENABLE_SWAGGER: envBool(false),
  // Valor do header X-Origin-Verify que o CloudFront envia para a origem.
  // Com ele, o rate limit usa o IP do visitante em vez do IP da borda.
  CLOUDFRONT_ORIGIN_SECRET: z
    .string()
    .min(32, 'CLOUDFRONT_ORIGIN_SECRET precisa ter pelo menos 32 caracteres')
    .optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Variáveis de ambiente inválidas:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
