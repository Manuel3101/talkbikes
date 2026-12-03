import * as v from 'valibot';
import { validateInput } from '../../validate.ts';

export type RedisConfig = v.InferOutput<typeof redisConfigSchema>;
export const redisConfigSchema = v.object({
  REDIS: v.optional(v.pipe(v.string(), v.nonEmpty())),
});

export function getRedisConfig(): RedisConfig {
  const { success, output, issues } = validateInput(redisConfigSchema, process.env);

  if (!success) {
    console.error('No variables found');
    const messages = issues.map(issue => issue.message).join(', ');
    throw new Error(`Redis config not setup: ${messages}`);
  }

  return output;
}
