import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { SYSTEMS_CACHE_KEY } from '../constants.ts';
import { RedisService } from '../redis/redis.service.js';
import { GbfsService } from './gbfs.service.js';

const DISCOVERY_URL = 'https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_kg/gbfs.json';
const DISCOVERY_CACHE_KEY = `${SYSTEMS_CACHE_KEY}:nextbike_kg:discovery_file`;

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
  const redis = { get: vi.fn(), set: vi.fn() };
  let fetchSpy: MockInstance<typeof fetch>;

  /** Serves the given payloads by URL; any other URL rejects. */
  function mockFetch(responses: Record<string, unknown>) {
    fetchSpy.mockImplementation(async input => {
      const url = String(input);
      if (!(url in responses)) {
        throw new Error(`Unexpected fetch: ${url}`);
      }
      return Response.json(responses[url]);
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
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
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
