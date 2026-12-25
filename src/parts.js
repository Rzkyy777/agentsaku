/**
 * Sample spare-part compatibility data for Indonesian motorcycle workshops.
 *
 * This is a small hand-curated demo dataset (Honda Beat family, the most
 * common workshop bike in Indonesia), NOT a production parts catalog. It
 * exists to prove the paid-API flow with data a real micro-merchant agent
 * would plausibly buy per lookup instead of maintaining its own database.
 */
const PARTS = [
  {
    code: "23100-K81-N00",
    name: "Piece slider set (Beat K81)",
    fits: ["Beat FI K81 2016-2019", "Beat Street K81", "Scoopy K93 2017-2019"],
    note: "CVT slider; replace as a set of 3, check ramp plate wear.",
  },
  {
    code: "88120-K1A-N00",
    name: "Mirror set (Beat Deluxe)",
    fits: ["Beat Deluxe 2020-2024", "Beat CBS 2020-2024"],
    note: "10mm thread; left and right are not interchangeable.",
  },
  {
    code: "16111-KVB-901",
    name: "Carburetor vacuum diaphragm",
    fits: ["Beat Karbu 2008-2012", "Vario 110 Karbu", "Scoopy Karbu"],
    note: "Torn diaphragm causes bogging at mid throttle.",
  },
  {
    code: "23100-K0J-N00",
    name: "Drive belt (Beat eSP K0J)",
    fits: ["Beat 2020-2024", "Genio 2019-2024", "Scoopy 2021-2024"],
    note: "Inspect every 8,000 km; replace at cracks or width below spec.",
  },
  {
    code: "17210-K81-N00",
    name: "Air filter element",
    fits: ["Beat FI K81 2016-2019", "Beat Street K81"],
    note: "Paper element; do not wash, replace when dark.",
  },
];

export function lookupPart(query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return null;
  return (
    PARTS.find(
      (p) =>
        p.code.toLowerCase() === q ||
        p.name.toLowerCase().includes(q) ||
        p.fits.some((f) => f.toLowerCase().includes(q)),
    ) ?? null
  );
}

export function listParts() {
  return PARTS.map(({ code, name }) => ({ code, name }));
}
