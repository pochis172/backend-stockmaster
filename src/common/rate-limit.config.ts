import { ConfigService } from '@nestjs/config';
import type { ThrottlerOptions } from '@nestjs/throttler';

export function parsePositiveInteger(
  value: string | undefined,
  variableName: string,
  defaultValue: number,
): number {
  if (value === undefined) {
    return defaultValue;
  }

  const parsedValue = Number(value);
  if (!Number.isSafeInteger(parsedValue) || parsedValue < 1) {
    throw new Error(`${variableName} debe ser un entero positivo`);
  }

  return parsedValue;
}

export function createRateLimitOptions(
  config: ConfigService,
): ThrottlerOptions[] {
  return [
    {
      name: 'default',
      limit: parsePositiveInteger(
        config.get<string>('RATE_LIMIT_LIMIT'),
        'RATE_LIMIT_LIMIT',
        100,
      ),
      ttl: parsePositiveInteger(
        config.get<string>('RATE_LIMIT_TTL_MS'),
        'RATE_LIMIT_TTL_MS',
        60_000,
      ),
    },
  ];
}
