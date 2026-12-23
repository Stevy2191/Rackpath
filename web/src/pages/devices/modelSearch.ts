// Finding a ready-made model by the words people use for it, and grouping
// models by brand. Pure; tested in web/test/modelSearch.test.ts.
import type { TemplateSummary } from '../../types.ts';

type Item = Pick<TemplateSummary, 'name' | 'builtin' | 'manufacturer' | 'model'>;
const YOURS = 'Yours';
const GENERAL = 'General';

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Models with every word of `text` (the start of a word will do), the
 * closest names first. */
export function searchModels<T extends Item>(list: T[], text: string): T[] {
  const wanted = words(text);
  if (!wanted.length) return list;
  const joined = wanted.join('');
  return list
    .map((item) => {
      const own = new Set(words([item.manufacturer, item.name, item.model].filter(Boolean).join(' ')));
      const written = words(item.model ?? item.name).join('');
      const match = wanted.every((w) => [...own].some((o) => o.startsWith(w))) || written.includes(joined);
      // How much of the name wasn't asked for.
      return { item, match, rest: [...own].filter((o) => !wanted.includes(o)).length };
    })
    .filter((x) => x.match)
    .sort((a, b) => a.rest - b.rest)
    .map((x) => x.item);
}

/** The one model with exactly this name or model number. */
export function exactModel<T extends Item>(list: T[], text: string): T | null {
  const key = (s: string | null) => words(s ?? '').join('');
  const wanted = key(text);
  const same = wanted ? list.filter((t) => key(t.model) === wanted || key(t.name) === wanted) : [];
  return same.length === 1 ? same[0] : null;
}

/** Your own first, then brand by brand, then those of no brand. */
export function byBrand<T extends Item>(list: T[]): { brand: string; items: T[] }[] {
  const groups = new Map<string, T[]>([[YOURS, []]]);
  const of = (t: T) => (!t.builtin ? YOURS : t.manufacturer ?? GENERAL);
  for (const brand of [...new Set(list.map(of))].filter((b) => b !== YOURS && b !== GENERAL).sort()) groups.set(brand, []);
  groups.set(GENERAL, []);
  for (const t of list) groups.get(of(t))!.push(t);
  return [...groups].map(([brand, items]) => ({ brand, items })).filter((g) => g.items.length);
}
