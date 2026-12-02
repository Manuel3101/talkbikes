import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import {
  GBFS_SYSTEMS_CSV_URL,
  SYSTEMS_CACHE_KEY,
  SYSTEMS_LIST_CACHE_KEY,
  SYSTEMS_LIST_TTL_SECONDS,
} from '../constants.ts';
import { RedisService } from '../redis/redis.service.js';
import { GbfsService } from './gbfs.service.js';

const DISCOVERY_URL = 'https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_kg/gbfs.json';
const DISCOVERY_CACHE_KEY = `${SYSTEMS_CACHE_KEY}:nextbike_kg:discovery_file`;

const systemsCsv = [
  'Country Code,Name,Location,System ID,URL,Auto-Discovery URL',
  `DE,KVB Rad Germany,"Köln, DE",nextbike_kg,https://www.kvb-rad.de/de/koeln/,${DISCOVERY_URL}`,
  'AE,Careem BIKE,"Dubai, AE",careem_bike,https://www.careem.com/en-ae/careem-bike/,https://dubai.publicbikesystem.net/ube/gbfs/v1/',
].join('\n');

const nextbikeKg = {
  countryCode: 'DE',
  name: 'KVB Rad Germany',
  location: 'Köln, DE',
  systemId: 'nextbike_kg',
  url: 'https://www.kvb-rad.de/de/koeln/',
  autoDiscoveryUrl: DISCOVERY_URL,
};

/**
 * Discovery file listing every v2.3 feed. Each feed also carries the service method that reads it
 * and its cache key prefix; the service only looks at `name` and `url`.
 */
const discoveryFile = {
  data: {
    de: {
      feeds: (
        [
          { name: 'gbfs_versions', method: 'getGbfsVersions', cacheKey: 'gbfs:gbfs_versions' },
          { name: 'system_information', method: 'getSystemInformation', cacheKey: 'gbfs:system_information' },
          { name: 'vehicle_types', method: 'getVehicleTypes', cacheKey: 'gbfs:vehicle_types' },
          { name: 'station_information', method: 'getStationInformation', cacheKey: 'gbfs:station_information' },
          { name: 'station_status', method: 'getStationStatus', cacheKey: 'gbfs:station_status' },
          { name: 'free_bike_status', method: 'getBikeAvailability', cacheKey: 'gbfs:bike_availability' },
          { name: 'system_hours', method: 'getSystemHours', cacheKey: 'gbfs:system_hours' },
          { name: 'system_calendar', method: 'getSystemCalendar', cacheKey: 'gbfs:system_calendar' },
          { name: 'system_regions', method: 'getSystemRegions', cacheKey: 'gbfs:system_regions' },
          { name: 'system_pricing_plans', method: 'getSystemPricingPlans', cacheKey: 'gbfs:system_pricing_plans' },
          { name: 'system_alerts', method: 'getSystemAlerts', cacheKey: 'gbfs:system_alerts' },
          { name: 'geofencing_zones', method: 'getGeofencingZones', cacheKey: 'gbfs:geofencing_zones' },
        ] as const
      ).map(feed => ({ ...feed, url: `https://example.test/${feed.name}` })),
    },
  },
};

describe('GbfsService', () => {
  let service: GbfsService;
  const redis = { get: vi.fn(), set: vi.fn(), getJson: vi.fn(), setJson: vi.fn() };
  let fetchSpy: MockInstance<typeof fetch>;

  /** Serves the given payloads by URL (plus the systems CSV); any other URL rejects. */
  function mockFetch(responses: Record<string, unknown>) {
    fetchSpy.mockImplementation(async input => {
      const url = String(input);
      if (url === GBFS_SYSTEMS_CSV_URL && !(url in responses)) {
        return new Response(systemsCsv);
      }
      if (!(url in responses)) {
        throw new Error(`Unexpected fetch: ${url}`);
      }
      const payload = responses[url];
      return typeof payload === 'string' ? new Response(payload) : Response.json(payload);
    });
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

    const module: TestingModule = await Test.createTestingModule({
      providers: [GbfsService, { provide: RedisService, useValue: redis }],
    }).compile();

    service = module.get<GbfsService>(GbfsService);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    redis.get.mockResolvedValue(null);
    redis.getJson.mockResolvedValue(null);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getSystems', () => {
    it('fetches, parses and caches the systems list keyed by system id', async () => {
      mockFetch({});

      const systems = await service.getSystems();

      expect(fetchSpy).toHaveBeenCalledWith(GBFS_SYSTEMS_CSV_URL);
      expect(systems.nextbike_kg).toEqual(nextbikeKg);
      expect(Object.keys(systems)).toEqual(['nextbike_kg', 'careem_bike']);
      expect(redis.setJson).toHaveBeenCalledWith(SYSTEMS_LIST_CACHE_KEY, systems, SYSTEMS_LIST_TTL_SECONDS);
    });

    it('uses the cached systems list without fetching it', async () => {
      const cached = { nextbike_kg: nextbikeKg };
      redis.getJson.mockResolvedValue([cached]);

      await expect(service.getSystems()).resolves.toEqual(cached);
      expect(redis.getJson).toHaveBeenCalledWith(SYSTEMS_LIST_CACHE_KEY, '$');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('reads only the requested system from the cached list', async () => {
      redis.getJson.mockResolvedValue([nextbikeKg]);
      mockFetch({ [DISCOVERY_URL]: discoveryFile, 'https://example.test/station_status': { data: { stations: [] } } });

      await service.getStationStatus();

      expect(redis.getJson).toHaveBeenCalledWith(SYSTEMS_LIST_CACHE_KEY, '$["nextbike_kg"]');
      expect(fetchSpy).not.toHaveBeenCalledWith(GBFS_SYSTEMS_CSV_URL);
      expect(redis.setJson).not.toHaveBeenCalled();
    });

    it('does not refetch the list for a system id missing from the cached list', async () => {
      redis.getJson.mockResolvedValue([]);

      await expect(service.getStationStatus('does_not_exist')).resolves.toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('throws when the systems list cannot be fetched', async () => {
      fetchSpy.mockResolvedValue(new Response('nope', { status: 500 }));

      await expect(service.getSystems()).rejects.toThrow('Failed fetching GBFS systems list');
      expect(redis.setJson).not.toHaveBeenCalled();
    });

    it('resolves the discovery file through the systems list', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile, 'https://example.test/station_status': { data: { stations: [] } } });

      await service.getStationStatus();

      expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
        GBFS_SYSTEMS_CSV_URL,
        DISCOVERY_URL,
        'https://example.test/station_status',
      ]);
    });

    it('returns null for a system that is not in the freshly fetched list', async () => {
      mockFetch({});

      await expect(service.getStationStatus('does_not_exist')).resolves.toBeNull();
    });
  });

  describe('discovery file', () => {
    it('uses the cached discovery file without fetching it', async () => {
      redis.get.mockImplementation(async (key: string) => (key === DISCOVERY_CACHE_KEY ? discoveryFile : null));
      mockFetch({ 'https://example.test/station_status': { data: { stations: [] } } });

      await service.getStationStatus();

      expect(redis.get).toHaveBeenCalledWith(DISCOVERY_CACHE_KEY);
      expect(fetchSpy).not.toHaveBeenCalledWith(DISCOVERY_URL);
      expect(redis.set).not.toHaveBeenCalledWith(DISCOVERY_CACHE_KEY, expect.anything(), expect.anything());
    });

    it('fetches and caches the discovery file on a cache miss', async () => {
      mockFetch({
        [DISCOVERY_URL]: discoveryFile,
        'https://example.test/station_status': { data: { stations: [] } },
      });

      await service.getStationStatus();

      expect(fetchSpy).toHaveBeenCalledWith(DISCOVERY_URL);
      expect(redis.set).toHaveBeenCalledWith(DISCOVERY_CACHE_KEY, discoveryFile, 60);
    });

    it('returns null from the feed method when fetching the discovery file fails', async () => {
      fetchSpy.mockRejectedValue(new Error('network down'));

      await expect(service.getStationStatus()).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalled();
    });
  });

  describe.each(discoveryFile.data.de.feeds)('$method', ({ name, method, cacheKey: cacheKeyPrefix, url }) => {
    const cacheKey = `${cacheKeyPrefix}:nextbike_kg`;
    const payload = { last_updated: 1, ttl: 60, version: '2.3', data: { name } };

    it(`returns the cached ${name} without fetching`, async () => {
      redis.get.mockImplementation(async (key: string) => (key === cacheKey ? payload : null));

      await expect(service[method]()).resolves.toEqual(payload);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
    });

    it(`fetches and caches the ${name} feed on a cache miss`, async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile, [url]: payload });

      await expect(service[method]()).resolves.toEqual(payload);
      expect(fetchSpy).toHaveBeenCalledWith(url);
      expect(redis.set).toHaveBeenCalledWith(cacheKey, payload, 60);
    });

    it(`returns null when fetching the ${name} feed fails`, async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile });

      await expect(service[method]()).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalledWith(cacheKey, expect.anything(), expect.anything());
    });
  });

  describe('optional feeds', () => {
    it('returns null without fetching when the system does not publish the feed', async () => {
      const withoutAlerts = {
        data: { de: { feeds: discoveryFile.data.de.feeds.filter(({ name }) => name !== 'system_alerts') } },
      };
      mockFetch({ [DISCOVERY_URL]: withoutAlerts });

      await expect(service.getSystemAlerts()).resolves.toBeNull();
      expect(fetchSpy.mock.calls.map(([url]) => String(url))).not.toContain('https://example.test/system_alerts');
    });

    it('does not cache an error response', async () => {
      fetchSpy.mockImplementation(async input =>
        String(input) === DISCOVERY_URL ? Response.json(discoveryFile) : new Response('{}', { status: 503 }),
      );
      redis.getJson.mockResolvedValue([nextbikeKg]);

      await expect(service.getSystemInformation()).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalledWith(
        'gbfs:system_information:nextbike_kg',
        expect.anything(),
        expect.anything(),
      );
    });
  });
});
