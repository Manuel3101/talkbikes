import { Injectable, Logger } from '@nestjs/common';
import type { GbfsSystem } from '@talkbikes/shared';
import { v23 } from 'gbfs-typescript-types';
import {
  BIKE_AVAILABILITY_CACHE_KEY,
  DEFAULT_SYSTEM_ID,
  GBFS_SYSTEMS_CSV_URL,
  GBFS_VERSIONS_CACHE_KEY,
  GEOFENCING_ZONES_CACHE_KEY,
  STATION_INFORMATION_CACHE_KEY,
  STATION_STATUS_CACHE_KEY,
  SYSTEM_ALERTS_CACHE_KEY,
  SYSTEM_CALENDAR_CACHE_KEY,
  SYSTEM_HOURS_CACHE_KEY,
  SYSTEM_INFORMATION_CACHE_KEY,
  SYSTEM_PRICING_PLANS_CACHE_KEY,
  SYSTEM_REGIONS_CACHE_KEY,
  SYSTEMS_CACHE_KEY,
  SYSTEMS_LIST_CACHE_KEY,
  SYSTEMS_LIST_TTL_SECONDS,
  VEHICLE_TYPES_CACHE_KEY,
} from '../constants.ts';
import { RedisService } from '../redis/redis.service.ts';
import { parseSystemsCsv } from '../utils/csv.ts';

/** Known GBFS systems keyed by their `systemId` for direct lookup. */
export type GbfsSystemsById = Record<string, GbfsSystem>;

/** GBFS v2.3 feeds a system can list in its discovery file, keyed by feed name. */
type GbfsFeeds = {
  gbfs_versions: v23.GbfsVersions;
  system_information: v23.SystemInformation;
  vehicle_types: v23.VehicleTypes;
  station_information: v23.StationInformation;
  station_status: v23.StationStatus;
  free_bike_status: v23.FreeBikeStatus;
  system_hours: v23.SystemHours;
  system_calendar: v23.SystemCalendar;
  system_regions: v23.SystemRegions;
  system_pricing_plans: v23.SystemPricingPlans;
  system_alerts: v23.SystemAlerts;
  geofencing_zones: v23.GeofencingZones;
};
type GbfsFeedName = keyof GbfsFeeds;

@Injectable()
export class GbfsService {
  // TODO: add caching of individual endpoints using their ttl values
  private readonly logger = new Logger();

  constructor(private readonly redis: RedisService) {}

  async getBikeAvailability(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.FreeBikeStatus | null> {
    return this.getFeed('free_bike_status', BIKE_AVAILABILITY_CACHE_KEY, systemId);
  }

  async getStationInformation(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.StationInformation | null> {
    return this.getFeed('station_information', STATION_INFORMATION_CACHE_KEY, systemId);
  }

  async getStationStatus(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.StationStatus | null> {
    return this.getFeed('station_status', STATION_STATUS_CACHE_KEY, systemId);
  }

  async getGbfsVersions(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.GbfsVersions | null> {
    return this.getFeed('gbfs_versions', GBFS_VERSIONS_CACHE_KEY, systemId);
  }

  async getSystemInformation(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.SystemInformation | null> {
    return this.getFeed('system_information', SYSTEM_INFORMATION_CACHE_KEY, systemId);
  }

  async getVehicleTypes(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.VehicleTypes | null> {
    return this.getFeed('vehicle_types', VEHICLE_TYPES_CACHE_KEY, systemId);
  }

  async getSystemHours(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.SystemHours | null> {
    return this.getFeed('system_hours', SYSTEM_HOURS_CACHE_KEY, systemId);
  }

  async getSystemCalendar(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.SystemCalendar | null> {
    return this.getFeed('system_calendar', SYSTEM_CALENDAR_CACHE_KEY, systemId);
  }

  async getSystemRegions(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.SystemRegions | null> {
    return this.getFeed('system_regions', SYSTEM_REGIONS_CACHE_KEY, systemId);
  }

  async getSystemPricingPlans(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.SystemPricingPlans | null> {
    return this.getFeed('system_pricing_plans', SYSTEM_PRICING_PLANS_CACHE_KEY, systemId);
  }

  async getSystemAlerts(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.SystemAlerts | null> {
    return this.getFeed('system_alerts', SYSTEM_ALERTS_CACHE_KEY, systemId);
  }

  async getGeofencingZones(systemId: string = DEFAULT_SYSTEM_ID): Promise<v23.GeofencingZones | null> {
    return this.getFeed('geofencing_zones', GEOFENCING_ZONES_CACHE_KEY, systemId);
  }

  /**
   * Fetches a feed listed in the system's discovery file and caches it per system.
   * @returns the feed, or `null` when the system doesn't publish it or it cannot be fetched
   */
  private async getFeed<Name extends GbfsFeedName>(
    feed: Name,
    cacheKeyPrefix: string,
    systemId: string,
  ): Promise<GbfsFeeds[Name] | null> {
    const cacheKey = `${cacheKeyPrefix}:${systemId}`;
    const cached = await this.redis.get<GbfsFeeds[Name]>(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const url = await this.getGbfsFileUrl(feed, systemId);
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Unexpected status ${response.status}`);
      }
      const data = (await response.json()) as GbfsFeeds[Name];

      await this.redis.set(cacheKey, data, 60);
      return data;
    } catch (error: unknown) {
      this.logger.error(`Error fetching ${feed} for system ${systemId}:`, error);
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

  /**
   * @throws error if the discovery file cannot be fetched or the system doesn't publish the feed
   */
  private async getGbfsFileUrl(dataType: GbfsFeedName, systemId: string): Promise<string> {
    try {
      const gbfs = await this.getDiscoveryFile(systemId);
      //@ts-expect-error library is badly typed
      const url: string | undefined = gbfs?.data.de.feeds.find(item => item.name === dataType)?.url;
      if (!url) {
        throw new Error(`System ${systemId} does not publish the ${dataType} feed`);
      }
      return url;
    } catch (error: unknown) {
      this.logger.error(`Error fetching GBFS file URL for system ${systemId}:`, error);
      throw error;
    }
  }
}
