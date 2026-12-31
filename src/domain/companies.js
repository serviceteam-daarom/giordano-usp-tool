// A competitor is a company. Its products are what we compare.
import * as C from './compare.js';

const key = (s) => s.trim().toLowerCase();

/** One profile per company, by name: { name, products, countries, usps: [{ usp, products }], against }. */
export function companyProfiles(products) {
  const map = new Map();
  for (const p of products) if (!p.own) map.set(key(p.brand), [...(map.get(key(p.brand)) ?? []), p]);
  return [...map.values()]
    .map((list) => {
      const usps = new Map();
      for (const p of list) for (const u of p.usps) usps.set(key(u), { usp: usps.get(key(u))?.usp ?? u, products: [...(usps.get(key(u))?.products ?? []), p] });
      return {
        name: list[0].brand,
        brand: C.brandOf(list[0]),
        products: list,
        countries: C.countries(list).length ? C.countries(list) : [C.brandOf(list[0])?.country].filter(Boolean),
        usps: [...usps.values()].sort((a, b) => b.products.length - a.products.length),
        against: [...new Map(list.flatMap((p) => C.ownFor(p)).map((p) => [p.id, p])).values()],
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
export const companyByName = (products, name) => companyProfiles(products).find((c) => key(c.name) === key(name ?? ''));
