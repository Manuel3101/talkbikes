import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { getRedisConfig } from '@talkbikes/shared/env';
import { createClient, type RedisClientType, type RedisJSON } from 'redis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: RedisClientType;

  constructor() {
    this.client = createClient({ url: getRedisConfig().REDIS });
    this.client.on('error', (error: unknown) => {
      console.error('Redis error:', error);
    });
  }

  async onModuleInit(): Promise<void> {
    this.client.connect();
  }

  async onModuleDestroy(): Promise<void> {
    this.client.close();
  }

  async set(key: string, value: unknown, ttlSeconds: number) {
    try {
      const result = await this.client.set(key, JSON.stringify(value), {
        expiration: { type: 'EX', value: ttlSeconds },
      });
      if (!result) {
        this.logger.warn(`Couldn't set key "${key}"" with value ${JSON.stringify(value)}`);
        return null;
      }
      this.logger.debug(`Set key "${key}"" with TTL of ${ttlSeconds} seconds`);
      return result;
    } catch (error: unknown) {
      this.logger.error(`Error setting cache key "${key}":`, error);
      return null;
    }
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      const value = await this.client.get(key);
      if (!value) {
        this.logger.log(`Cache miss: Key "${key}" not found`);
        return null;
      }
      this.logger.log(`Cache hit: Key "${key}" found`);
      return JSON.parse(value) as T;
    } catch (error: unknown) {
      this.logger.error(`Error getting cache key ${key}:`, error);
      return null;
    }
  }

  /**
   * Stores `value` as a RedisJSON document and sets its TTL in one transaction,
   * so the key never exists without an expiry.
   */
  async setJson(key: string, value: RedisJSON, ttlSeconds: number): Promise<boolean> {
    try {
      const [result] = await this.client.multi().json.set(key, '$', value).expire(key, ttlSeconds).exec();
      if (result.toString() !== 'OK') {
        this.logger.warn(`Couldn't set JSON key "${key}"`);
        return false;
      }

      this.logger.debug(`Set JSON key "${key}" with TTL of ${ttlSeconds} seconds`);
      return true;
    } catch (error: unknown) {
      this.logger.error(`Error setting JSON cache key "${key}":`, error);
      return false;
    }
  }

  /**
   * Reads only the parts of a RedisJSON document matching a JSONPath (e.g. `$["id"]`).
   * @returns the matches (empty when the path doesn't exist) or `null` when the key is missing or the read fails
   */
  async getJson<T>(key: string, path: string): Promise<T[] | null> {
    try {
      const value = await this.client.json.get(key, { path });
      if (value === null) {
        this.logger.log(`Cache miss: JSON key "${key}" not found`);
        return null;
      }

      this.logger.log(`Cache hit: JSON key "${key}" found`);
      return value as T[];
    } catch (error: unknown) {
      this.logger.error(`Error getting JSON cache key "${key}" at path ${path}:`, error);
      return null;
    }
  }

  get raw(): RedisClientType {
    return this.client;
  }
}
