// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRuleDto, PatchRuleDto } from '../categories/categories.controller';
import { StatementTemplateDto } from '../import/dto';

const refused = async (cls: new () => object, body: object) =>
  (await validate(plainToInstance(cls, body))).map((e) => e.property);

describe('integer fields stop where their column or their meaning does', () => {
  it('refuses a rule priority past what the database column holds', async () => {
    const rule = { pattern: 'x', categoryId: 'c', priority: 2 ** 31 };
    expect(await refused(CreateRuleDto, rule)).toEqual(['priority']);
    expect(await refused(PatchRuleDto, { priority: 2 ** 31 })).toEqual(['priority']);
    expect(await refused(CreateRuleDto, { ...rule, priority: 2 ** 31 - 1 })).toEqual([]);
  });

  it('refuses a statement column before the first or past the last a template names', async () => {
    const template = {
      delimiter: ';',
      header: true,
      date: 0,
      label: -1,
      dateOrder: 'dmy',
      decimal: ',',
    };
    expect(await refused(StatementTemplateDto, template)).toEqual(['label']);
    expect(await refused(StatementTemplateDto, { ...template, label: 256 })).toEqual(['label']);
    expect(await refused(StatementTemplateDto, { ...template, label: 255 })).toEqual([]);
  });
});
