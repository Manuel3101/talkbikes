import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: RedisClientType;

  constructor() {
    this.client = createClient();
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

  get raw(): RedisClientType {
    return this.client;
  }
}
