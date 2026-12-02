import * as v from 'valibot';

export type GbfsSystem = v.InferOutput<typeof GbfsSystemSchema>;
export const GbfsSystemSchema = v.object({
  countryCode: v.string(),
  name: v.string(),
  location: v.string(),
  systemId: v.string(),
  url: v.string(),
  autoDiscoveryUrl: v.string(),
});
