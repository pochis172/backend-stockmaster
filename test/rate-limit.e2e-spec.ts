import { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { jest } from '@jest/globals';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { createRateLimitOptions } from '../src/common/rate-limit.config';

describe('Rate limiting (e2e, isolated from MySQL)', () => {
  let app: INestApplication;
  const authService = {
    login: jest.fn().mockResolvedValue({ access_token: 'test-token' }),
    register: jest.fn().mockResolvedValue({ id: 1 }),
  };
  const previousEnvironment: Record<string, string | undefined> = {};
  const rateLimitEnvironment = {
    RATE_LIMIT_LIMIT: '100',
    RATE_LIMIT_TTL_MS: '60000',
    LOGIN_RATE_LIMIT: '5',
    LOGIN_RATE_TTL_MS: '2000',
  };

  beforeAll(async () => {
    for (const [name, value] of Object.entries(rateLimitEnvironment)) {
      previousEnvironment[name] = process.env[name];
      process.env[name] = value;
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRootAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: createRateLimitOptions,
        }),
      ],
      controllers: [AppController, AuthController],
      providers: [
        { provide: AppService, useValue: { getHello: () => 'ok' } },
        { provide: AuthService, useValue: authService },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.getHttpAdapter().getInstance().set('trust proxy', true);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    for (const name of Object.keys(rateLimitEnvironment)) {
      const previousValue = previousEnvironment[name];
      if (previousValue === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = previousValue;
      }
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks the sixth login attempt, sends Retry-After, and does not call AuthService', async () => {
    const ip = '198.51.100.10';
    const login = () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ correo: 'user@example.test', password: 'password' });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await login().expect(200);
    }

    const blockedResponse = await login().expect(429);
    expect(blockedResponse.headers['retry-after']).toMatch(/^\d+$/);
    expect(Number(blockedResponse.headers['retry-after'])).toBeGreaterThan(0);
    expect(authService.login).toHaveBeenCalledTimes(5);

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.11')
      .send({ correo: 'user@example.test', password: 'password' })
      .expect(200);
    expect(authService.login).toHaveBeenCalledTimes(6);
  });

  it('applies the general limit per IP and route', async () => {
    const ip = '198.51.100.20';
    const root = () =>
      request(app.getHttpServer()).get('/api').set('X-Forwarded-For', ip);

    for (let attempt = 0; attempt < 100; attempt += 1) {
      await root().expect(200);
    }

    const blockedResponse = await root().expect(429);
    expect(blockedResponse.headers['retry-after']).toMatch(/^\d+$/);

    await request(app.getHttpServer())
      .get('/api')
      .set('X-Forwarded-For', '198.51.100.21')
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .set('X-Forwarded-For', ip)
      .send({
        nombre: 'Test',
        correo: 'test@example.test',
        password: 'password',
      })
      .expect(201);
  });

  it('allows login requests again after the configured window expires', async () => {
    const login = () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '198.51.100.30')
        .send({ correo: 'user@example.test', password: 'password' });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await login().expect(200);
    }
    await login().expect(429);

    await new Promise((resolve) => setTimeout(resolve, 2_100));
    await login().expect(200);
  });
});
