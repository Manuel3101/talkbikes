import { GbfsSystem } from '@talkbikes/shared';
import { parse } from 'csv-parse/sync';

export function parseSystemsCsv(csv: string): GbfsSystem[] {
  const rows = parse(csv, {
    from_line: 2,
    skip_empty_lines: true,
    relax_column_count: true,
  }) as string[][];

  return rows
    .filter(cols => cols.length >= 6)
    .map(([countryCode, name, location, systemId, url, autoDiscoveryUrl]) => ({
      countryCode,
      name,
      location,
      systemId,
      url,
      autoDiscoveryUrl,
    }));
}
