import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3334),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().url(),
  ADMIN_URL: z.string().url().default('http://localhost:5174'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa ter pelo menos 32 caracteres'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  COOKIE_SECRET: z.string().min(32, 'COOKIE_SECRET precisa ter pelo menos 32 caracteres'),
  COOKIE_DOMAIN: z.string().default('localhost'),
  COOKIE_SECURE: z.coerce.boolean().default(false),
  ENABLE_SWAGGER: z.coerce.boolean().default(false),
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
