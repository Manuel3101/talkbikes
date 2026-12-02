import { Injectable, Logger } from '@nestjs/common';
import { v23 } from 'gbfs-typescript-types';
import {
  BIKE_AVAILABILITY_CACHE_KEY,
  STATION_INFORMATION_CACHE_KEY,
  STATION_STATUS_CACHE_KEY,
  SYSTEMS_CACHE_KEY,
} from '../constants.ts';
import { RedisService } from '../redis/redis.service.ts';

type Provider = 'nextbike_kg';

@Injectable()
export class GbfsService {
  // TODO: add caching of individual endpoints using their ttl values
  private readonly logger = new Logger();
  private readonly providers: Record<Provider, string> = {
    nextbike_kg: 'https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_kg/gbfs.json',
  };

  constructor(private readonly redis: RedisService) {}

  async getBikeAvailability(provider: Provider = 'nextbike_kg'): Promise<v23.FreeBikeStatus | null> {
    const cacheKey = `${BIKE_AVAILABILITY_CACHE_KEY}:${provider}`;
    const cached = await this.redis.get<v23.FreeBikeStatus>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl('free_bike_status');
      const response = await fetch(url);
      const data = (await response.json()) as v23.FreeBikeStatus;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error('Error fetching bike availability:', error);
      return null;
    }
  }

  async getStationInformation(provider: Provider = 'nextbike_kg'): Promise<v23.StationInformation | null> {
    const cacheKey = `${STATION_INFORMATION_CACHE_KEY}:${provider}`;
    const cached = await this.redis.get<v23.StationInformation>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl('station_information');
      const response = await fetch(url);
      const data = (await response.json()) as v23.StationInformation;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error('Error fetching station information:', error);
      return null;
    }
  }

  async getStationStatus(provider: Provider = 'nextbike_kg'): Promise<v23.StationStatus | null> {
    const cacheKey = `${STATION_STATUS_CACHE_KEY}:${provider}`;
    const cached = await this.redis.get<v23.StationStatus>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl('station_status');
      const response = await fetch(url);
      const data = (await response.json()) as v23.StationStatus;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error('Error fetching station status:', error);
      return null;
    }
  }

  /**
   * @throws error if the provider is not found or if the fetch fails
   */
  private async getDiscoveryFile(provider: Provider = 'nextbike_kg'): Promise<v23.Gbfs> {
    const cacheKey = `${SYSTEMS_CACHE_KEY}:${provider}:discovery_file`;
    const cached = await this.redis.get<v23.Gbfs>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const response = await fetch(this.providers[provider]);
      const data = (await response.json()) as v23.Gbfs;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error(`Error fetching GBFS for provider ${provider}:`, error);
      throw new Error(`Failed fetching GBFS for provider ${provider}`);
    }
  }

  private async getGbfsFileUrl(dataType: string, provider: Provider = 'nextbike_kg'): Promise<string> {
    try {
      const gbfs = await this.getDiscoveryFile(provider);
      //@ts-expect-error library is badly typed
      const url = gbfs?.data.de.feeds.find(item => item.name === dataType)?.url;
      return url;
    } catch (error: unknown) {
      this.logger.error(`Error fetching GBFS file URL for provider ${provider}:`, error);
      throw error;
    }
  }
}
