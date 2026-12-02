import { Logger } from '@nestjs/common';
import { RedisService } from './redis.service.js';

const client = vi.hoisted(() => ({
  on: vi.fn(),
  connect: vi.fn(),
  close: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
}));

vi.mock('redis', () => ({ createClient: () => client }));

describe('RedisService', () => {
  let service: RedisService;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

    service = new RedisService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('lifecycle', () => {
    it('registers an error handler on the client', () => {
      expect(client.on).toHaveBeenCalledWith('error', expect.any(Function));
    });

    it('connects on module init', async () => {
      await service.onModuleInit();
      expect(client.connect).toHaveBeenCalledTimes(1);
    });

    it('closes the connection on module destroy', async () => {
      await service.onModuleDestroy();
      expect(client.close).toHaveBeenCalledTimes(1);
    });

    it('exposes the underlying client via raw', () => {
      expect(service.raw).toBe(client);
    });
  });

  describe('set', () => {
    it('stores the value as JSON with the given TTL', async () => {
      client.set.mockResolvedValueOnce('OK');

      await expect(service.set('key', { a: 1 }, 60)).resolves.toBe('OK');
      expect(client.set).toHaveBeenCalledWith('key', '{"a":1}', { expiration: { type: 'EX', value: 60 } });
    });

    it('returns null when the client does not set the key', async () => {
      client.set.mockResolvedValueOnce(null);

      await expect(service.set('key', { a: 1 }, 60)).resolves.toBeNull();
      expect(Logger.prototype.warn).toHaveBeenCalled();
    });

    it('returns null when the client throws', async () => {
      client.set.mockRejectedValueOnce(new Error('connection lost'));

      await expect(service.set('key', { a: 1 }, 60)).resolves.toBeNull();
      expect(Logger.prototype.error).toHaveBeenCalled();
    });
  });

  describe('get', () => {
    it('returns the parsed value on a cache hit', async () => {
      client.get.mockResolvedValueOnce('{"a":1}');

      await expect(service.get('key')).resolves.toEqual({ a: 1 });
      expect(client.get).toHaveBeenCalledWith('key');
    });

    it('returns null on a cache miss', async () => {
      client.get.mockResolvedValueOnce(null);

      await expect(service.get('key')).resolves.toBeNull();
    });

    it('returns null when the client throws', async () => {
      client.get.mockRejectedValueOnce(new Error('connection lost'));

      await expect(service.get('key')).resolves.toBeNull();
      expect(Logger.prototype.error).toHaveBeenCalled();
    });

    it('returns null when the stored value is not valid JSON', async () => {
      client.get.mockResolvedValueOnce('not json');

      await expect(service.get('key')).resolves.toBeNull();
      expect(Logger.prototype.error).toHaveBeenCalled();
    });
  });
});
