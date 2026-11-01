import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdateProfileDto } from './dto';

const refused = (payload: Record<string, unknown>) =>
  validateSync(plainToInstance(UpdateProfileDto, payload), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).map((e) => e.property);

describe('the avatar is a closed list', () => {
  it('takes an offered icon and accent, and null for the initial', () => {
    expect(refused({ avatarIcon: 'Rocket', avatarColor: 'gold' })).toEqual([]);
    expect(refused({ avatarIcon: 'Cat', avatarColor: 'real-estate' })).toEqual([]);
    expect(refused({ avatarIcon: null, avatarColor: null })).toEqual([]);
  });

  it('refuses anything else', () => {
    expect(refused({ avatarIcon: 'Skull', avatarColor: '#ff0000' })).toEqual([
      'avatarIcon',
      'avatarColor',
    ]);
  });
});
