import { z } from 'zod';

const dimension = z.number().positive().max(10_000).nullable().optional();
const price = z.number().int().min(0).max(1_000_000_000);
export const priceCatalogItem = z.object({
  name: z.string().trim().min(1).max(120),
  unit: z.enum(['dona', 'metr']).optional(),
  width: dimension,
  length: dimension,
  squareMeterPrice: price,
  meterPrice: price.nullable().optional(),
  promotionSquareMeterPrice: price.nullable().optional(),
});
