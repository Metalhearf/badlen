import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService, type UserPreferences } from './auth.service';
import { UpdatePreferencesDto } from './dto';

/**
 * Une préférence enregistrée n'en efface aucune autre.
 *
 * Le défaut ne vit pas dans la fusion elle-même, il vit dans ce que la fusion reçoit :
 * `main.ts` installe le `ValidationPipe` avec `transform: true`, donc le corps traverse
 * `plainToInstance`, qui matérialise les champs optionnels absents en propriétés valant
 * `undefined`. Elles sont bien présentes, donc elles participent à l'étalement et
 * écrasent ce qui était stocké. Un test qui appellerait la méthode avec un objet littéral
 * ne verrait rien : c'est le pipe qui fabrique les `undefined`, donc c'est par le pipe
 * qu'on passe, avec ses options réelles et non un équivalent réécrit à la main.
 */
async function throughThePipe(payload: object): Promise<UserPreferences> {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  return (await pipe.transform(payload, {
    type: 'body',
    metatype: UpdatePreferencesDto,
  })) as UserPreferences;
}

/**
 * La colonne est en JSON, et une clé valant `undefined` n'y survit pas : `JSON.stringify`
 * la supprime, donc PostgreSQL rend l'objet sans elle. C'est pourquoi le double fait le
 * même aller-retour plutôt que de garder l'objet en mémoire tel quel : sans ça il
 * montrerait `lang: undefined` là où la vraie base montre `lang` disparue, et le test
 * décrirait un monde qui n'existe pas.
 */
function serviceOver(stored: UserPreferences) {
  let preferences: unknown = stored;
  const prisma = {
    user: {
      findUniqueOrThrow: () => Promise.resolve({ id: 'u-1', preferences }),
      update: ({ data }: { data: { preferences: unknown } }) => {
        preferences = JSON.parse(JSON.stringify(data.preferences));
        return Promise.resolve({
          id: 'u-1',
          email: 'a@example.test',
          username: 'a',
          firstName: null,
          lastName: null,
          role: 'USER',
          isDemo: false,
          preferences,
        });
      },
    },
  } as unknown as PrismaService;
  return new AuthService(prisma, null as never, null as never, null as never);
}

describe('les préférences enregistrées une à la fois', () => {
  it('garde celle du premier enregistrement quand le second en écrit une autre', async () => {
    const auth = serviceOver({});

    await auth.updatePreferences('u-1', await throughThePipe({ lang: 'en' }));
    const after = await auth.updatePreferences('u-1', await throughThePipe({ themeMode: 'dark' }));

    expect(after.preferences).toEqual({ lang: 'en', themeMode: 'dark' });
  });

  it("n'efface pas non plus ce qu'un autre onglet vient d'écrire", async () => {
    // Ce que la fusion existe pour protéger : deux onglets, deux clés différentes, et
    // celui qui écrit en second ne sait rien de ce que le premier a choisi.
    const auth = serviceOver({ skin: 'ardoise', hiddenTiles: ['pnl'], sidebarCollapsed: true });

    const after = await auth.updatePreferences(
      'u-1',
      await throughThePipe({ amountsHidden: true }),
    );

    expect(after.preferences).toEqual({
      skin: 'ardoise',
      hiddenTiles: ['pnl'],
      sidebarCollapsed: true,
      amountsHidden: true,
    });
  });

  it('remplace bien la valeur quand la clé est celle qui change', async () => {
    // L'inverse du défaut : ignorer les clés absentes ne doit pas faire ignorer une clé
    // présente, y compris quand la nouvelle valeur est vide, fausse ou nulle.
    const auth = serviceOver({ skin: 'ardoise', sidebarCollapsed: true, hiddenTiles: ['pnl'] });

    const after = await auth.updatePreferences(
      'u-1',
      await throughThePipe({ sidebarCollapsed: false, hiddenTiles: [] }),
    );

    expect(after.preferences).toEqual({
      skin: 'ardoise',
      sidebarCollapsed: false,
      hiddenTiles: [],
    });
  });
});
