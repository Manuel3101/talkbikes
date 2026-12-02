import { Injectable, Logger } from '@nestjs/common';
import type { GbfsSystem } from '@talkbikes/shared';
import { v23 } from 'gbfs-typescript-types';
import {
  BIKE_AVAILABILITY_CACHE_KEY,
  DEFAULT_SYSTEM_ID,
  GBFS_SYSTEMS_CSV_URL,
  STATION_INFORMATION_CACHE_KEY,
  STATION_STATUS_CACHE_KEY,
  SYSTEMS_CACHE_KEY,
  SYSTEMS_LIST_CACHE_KEY,
  SYSTEMS_LIST_TTL_SECONDS,
} from '../constants.ts';
import { RedisService } from '../redis/redis.service.ts';
import { parseSystemsCsv } from '../utils/csv.ts';

/** Known GBFS systems keyed by their `systemId` for direct lookup. */
export type GbfsSystemsById = Record<string, GbfsSystem>;

@Injectable()
export class GbfsService {
  // TODO: add caching of individual endpoints using their ttl values
  private readonly logger = new Logger();

  constructor(private readonly redis: RedisService) {}

  async getBikeAvailability(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.FreeBikeStatus | null> {
    const cacheKey = `${BIKE_AVAILABILITY_CACHE_KEY}:${systemId}`;
    const cached = await this.redis.get<v23.FreeBikeStatus>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl('free_bike_status', systemId);
      const response = await fetch(url);
      const data = (await response.json()) as v23.FreeBikeStatus;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error('Error fetching bike availability:', error);
      return null;
    }
  }

  async getStationInformation(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.StationInformation | null> {
    const cacheKey = `${STATION_INFORMATION_CACHE_KEY}:${systemId}`;
    const cached = await this.redis.get<v23.StationInformation>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl('station_information', systemId);
      const response = await fetch(url);
      const data = (await response.json()) as v23.StationInformation;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error('Error fetching station information:', error);
      return null;
    }
  }

  async getStationStatus(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.StationStatus | null> {
    const cacheKey = `${STATION_STATUS_CACHE_KEY}:${systemId}`;
    const cached = await this.redis.get<v23.StationStatus>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl('station_status', systemId);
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
   * Returns every system from the MobilityData community list, cached for a day.
   * @throws error if the list cannot be fetched or parsed
   */
  async getSystems(): Promise<GbfsSystemsById> {
    const [cached] = (await this.redis.getJson<GbfsSystemsById>(SYSTEMS_LIST_CACHE_KEY, '$')) ?? [];
    return cached ?? this.fetchSystems();
  }

  /**
   * Reads a single system from the cached list via JSONPath, so the rest of the list is never transferred.
   * @throws error if the list cannot be fetched or the system is not part of it
   */
  private async getSystem(systemId: string): Promise<GbfsSystem> {
    // TODO: pick the system based on the user's request (e.g. their location) instead of always using DEFAULT_SYSTEM_ID
    const path = `$[${JSON.stringify(systemId)}]`;
    const matches = await this.redis.getJson<GbfsSystem>(SYSTEMS_LIST_CACHE_KEY, path);
    // null means the list isn't cached yet, [] means the id is unknown
    const system = matches ? matches[0] : (await this.fetchSystems())[systemId];
    if (!system) {
      throw new Error(`Unknown GBFS system ${systemId}`);
    }
    return system;
  }

  /**
   * Downloads and parses the community list and caches it as one RedisJSON document keyed by system id.
   * @throws error if the list cannot be fetched or parsed
   */
  private async fetchSystems(): Promise<GbfsSystemsById> {
    try {
      const response = await fetch(GBFS_SYSTEMS_CSV_URL);
      if (!response.ok) {
        throw new Error(`Unexpected status ${response.status}`);
      }
      const systems = parseSystemsCsv(await response.text());
      const systemsById: GbfsSystemsById = Object.fromEntries(systems.map(system => [system.systemId, system]));

      await this.redis.setJson(SYSTEMS_LIST_CACHE_KEY, systemsById, SYSTEMS_LIST_TTL_SECONDS);
      return systemsById;
    } catch (error: unknown) {
      this.logger.error('Error fetching GBFS systems list:', error);
      throw new Error('Failed fetching GBFS systems list');
    }
  }

  /**
   * @throws error if the system is not found or if the fetch fails
   */
  private async getDiscoveryFile(systemId: string): Promise<v23.Gbfs> {
    const cacheKey = `${SYSTEMS_CACHE_KEY}:${systemId}:discovery_file`;
    const cached = await this.redis.get<v23.Gbfs>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const { autoDiscoveryUrl } = await this.getSystem(systemId);
      const response = await fetch(autoDiscoveryUrl);
      const data = (await response.json()) as v23.Gbfs;

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error(`Error fetching GBFS for system ${systemId}:`, error);
      throw new Error(`Failed fetching GBFS for system ${systemId}`);
    }
  }

  private async getGbfsFileUrl(dataType: string, systemId: string): Promise<string> {
    try {
      const gbfs = await this.getDiscoveryFile(systemId);
      //@ts-expect-error library is badly typed
      const url = gbfs?.data.de.feeds.find(item => item.name === dataType)?.url;
      return url;
    } catch (error: unknown) {
      this.logger.error(`Error fetching GBFS file URL for system ${systemId}:`, error);
      throw error;
    }
  }
}
