import { Injectable, Logger } from '@nestjs/common';
import type { Coordinates } from '@talkbikes/shared';

type NominatimSearchResult = {
  lat: string;
  lon: string;
};

const REQUEST_TIMEOUT_MS = 10_000;

@Injectable()
export class GeocodingService {
  private readonly logger = new Logger(GeocodingService.name);
  async findCoordinates(location: string): Promise<Coordinates | null> {
    if (!location.trim()) {
      return null;
    }

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', location);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': 'Talkbikes/1.0',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        return null;
      }

      const [result] = (await response.json()) as NominatimSearchResult[];
      if (!result) {
        return null;
      }

      const latitude = Number(result.lat);
      const longitude = Number(result.lon);
      if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        return null;
      }

      return { latitude, longitude };
    } catch (error: unknown) {
      this.logger.error(`Failed to geocode location "${location}":`, error);
      return null;
    }
  }
}
