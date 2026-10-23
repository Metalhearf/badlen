import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateAccountDto, PatchAccountDto } from './dto';

// The name and the institution were stored with the spaces around them, and the 80-character
// limit counted those spaces.
describe("An account's name and institution", () => {
  const LONG = 'L'.repeat(76);

  it.each([CreateAccountDto, PatchAccountDto])('reach the service trimmed (%o)', async (Dto) => {
    const dto = plainToInstance(Dto as typeof PatchAccountDto, {
      name: `   ${LONG}   `,
      type: 'savings',
      institution: '  Banque du Toucan  ',
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.name).toBe(LONG);
    expect(dto.institution).toBe('Banque du Toucan');
  });

  it('refuses a name that is only spaces', async () => {
    const errors = await validate(
      plainToInstance(CreateAccountDto, { name: '   ', type: 'savings' }),
    );
    expect(errors.map((e) => e.property)).toEqual(['name']);
  });
});
