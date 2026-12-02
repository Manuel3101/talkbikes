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

const discoveryFile = {
  data: {
    de: {
      feeds: [
        { name: 'station_status', url: 'https://example.test/station_status' },
        { name: 'station_information', url: 'https://example.test/station_information' },
        { name: 'free_bike_status', url: 'https://example.test/free_bike_status' },
      ],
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

  describe('getStationStatus', () => {
    const cacheKey = 'gbfs:station_status:nextbike_kg';
    const status = { data: { stations: [{ station_id: '1' }] } };

    it('returns the cached station status without fetching', async () => {
      redis.get.mockImplementation(async (key: string) => (key === cacheKey ? status : null));

      await expect(service.getStationStatus()).resolves.toEqual(status);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('fetches and caches the station status on a cache miss', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile, 'https://example.test/station_status': status });

      await expect(service.getStationStatus()).resolves.toEqual(status);
      expect(redis.set).toHaveBeenCalledWith(cacheKey, status, 60);
    });

    it('returns null when fetching the station status fails', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile });

      await expect(service.getStationStatus()).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalledWith(cacheKey, expect.anything(), expect.anything());
    });
  });

  describe('getStationInformation', () => {
    const cacheKey = 'gbfs:station_information:nextbike_kg';
    const information = { data: { stations: [{ station_id: '1', name: 'Main St' }] } };

    it('fetches and caches the station information', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile, 'https://example.test/station_information': information });

      await expect(service.getStationInformation()).resolves.toEqual(information);
      expect(redis.set).toHaveBeenCalledWith(cacheKey, information, 60);
    });

    it('returns null when fetching the station information fails', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile });

      await expect(service.getStationInformation()).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalledWith(cacheKey, expect.anything(), expect.anything());
    });
  });

  describe('getBikeAvailability', () => {
    const cacheKey = 'gbfs:bike_availability:nextbike_kg';
    const bikes = { data: { bikes: [{ bike_id: 'b1' }] } };

    it('fetches and caches the bike availability', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile, 'https://example.test/free_bike_status': bikes });

      await expect(service.getBikeAvailability()).resolves.toEqual(bikes);
      expect(redis.set).toHaveBeenCalledWith(cacheKey, bikes, 60);
    });

    it('returns null when fetching the bike availability fails', async () => {
      mockFetch({ [DISCOVERY_URL]: discoveryFile });

      await expect(service.getBikeAvailability()).resolves.toBeNull();
      expect(redis.set).not.toHaveBeenCalledWith(cacheKey, expect.anything(), expect.anything());
    });
  });
});
