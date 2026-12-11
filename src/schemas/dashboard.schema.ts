import { z } from 'zod';

// GET /api/admin/dashboard?meses=12
export const dashboardQuerySchema = z.object({
  meses: z.coerce.number().int().min(1).max(24).default(12),
});

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
