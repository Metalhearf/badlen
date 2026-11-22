// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ApiKeysController } from './api-keys.controller';
import { CreateApiKeyDto } from './dto';

describe('minting an API key', () => {
  const body = { name: 'Notebook', scopes: ['accounts:read'] };

  it('takes the password, so a session alone cannot ask for one', () => {
    const errors = validateSync(plainToInstance(CreateApiKeyDto, body));
    expect(errors.map((e) => e.property)).toEqual(['password']);
  });

  it('mints nothing until the password and second factor are proven', async () => {
    const apiKeys = { create: vi.fn().mockResolvedValue({}) };
    const requireOwner = vi.fn().mockRejectedValue(new UnauthorizedException());
    const controller = new ApiKeysController(apiKeys as never, { requireOwner } as never);
    const dto = { ...body, password: 'stolen?', code: '123456' } as CreateApiKeyDto;
    await expect(controller.create({ id: 'u1' } as never, dto)).rejects.toThrow();
    expect(requireOwner).toHaveBeenCalledWith('u1', 'stolen?', {
      code: '123456',
      recoveryCode: undefined,
    });
    expect(apiKeys.create).not.toHaveBeenCalled();
  });
});
