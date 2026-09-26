import { describe, it, expect } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { SituationDto } from './dto';

const errorsFor = (payload: Record<string, unknown>) =>
  validateSync(plainToInstance(SituationDto, payload), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const champs = (payload: Record<string, unknown>) => errorsFor(payload).map((e) => e.property);

/**
 * The emergency-fund target in months is not a field of this questionnaire.
 *
 * It is the safety cushion's, stated on /objectifs and read back onto GET /profile from
 * that row. Declared here as well, it would not survive: `saveSituation` replaces the
 * stored blob wholesale and the form does not carry the key, so saving a birth date
 * erases the figure and the Synthèse tile falls back to a derived target while the
 * cushion page still shows the reader's own. So the form that cannot state it also cannot
 * contradict it, and `forbidNonWhitelisted` makes a client that sends it anyway fail
 * loudly instead of having it dropped in silence.
 */
describe('SituationDto: the cushion target does not travel through the questionnaire', () => {
  it('accepts the questionnaire without it', () => {
    expect(errorsFor({ pro: 'cdi' })).toHaveLength(0);
  });

  it('refuses it, whatever value is sent', () => {
    for (const v of [6, 1, 24, 0, -1, 'six', null]) {
      expect(champs({ targetMonthsOverride: v })).toEqual(['targetMonthsOverride']);
    }
  });

  it('refuses any other unknown field too', () => {
    // The controller runs with forbidNonWhitelisted, so a typo is an error rather than
    // a silently stored key on the user's JSON column.
    expect(champs({ targetMonths: 6 })).toEqual(['targetMonths']);
  });
});
