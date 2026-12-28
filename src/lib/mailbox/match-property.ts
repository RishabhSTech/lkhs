import { db } from "@/lib/db";

/**
 * OTA emails reference a listing by its Airbnb/Booking.com/Agoda title, not
 * our internal property ID, so matching is necessarily best-effort. This is
 * deliberately conservative: it only returns a match when one property
 * stands out clearly, otherwise `null` - which routes the caller to the safe
 * log-and-alert fallback instead of guessing which property a booking is for.
 */

const MIN_SCORE = 0.4;
const MIN_MARGIN_OVER_RUNNER_UP = 0.15;

function normalize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

type Candidate = { propertyId: string; propertyName: string; locationArea: string };

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Listings whose OTA title looks nothing like the property's name here, so no
 * amount of fuzzy scoring can connect them. `listing` is what the email's
 * title contains and `property` is what the property's name contains (both
 * lower-case, letters and digits only).
 */
const LISTING_ALIASES = [
  { listing: "sapphire", property: "bluehouse2bhk" }, // "Sapphire 2BHK" is LKS · Blue House 2BHK
  { listing: "gathervilla2bhk", property: "gather3bhk" }, // "LKS · GATHER VILLA 2BHK" is Gather 3 BHK
  { listing: "gathervilla2bhk", property: "thegathervilla" }, // ...since renamed "The Gather Villa | 3BHK"
];

export function resolveListingAlias(hint: string, properties: Candidate[]): Candidate | null {
  const hintKey = squash(hint);
  for (const alias of LISTING_ALIASES) {
    if (!hintKey.includes(alias.listing)) continue;
    const matches = properties.filter((p) => squash(p.propertyName).includes(alias.property));
    if (matches.length === 1) return matches[0];
  }
  return null;
}

/**
 * Words weigh by how few properties use them: "Sapphire" names one home, while
 * "LKS" or "2BHK" appear on many and say little. Without this, a short title
 * like "Sapphire 2BHK" could never cover enough of a long property name, and
 * "LKS · Gather Villa 2BHK" tied with every other 2BHK.
 */
export function rankProperties(hint: string, properties: Candidate[]) {
  const hintTokens = [...new Set(normalize(hint))];
  const docs = properties.map((p) => ({
    ...p,
    nameTokens: new Set(normalize(p.propertyName)),
    allTokens: new Set(normalize(`${p.propertyName} ${p.locationArea}`)),
  }));

  const docFreq = new Map<string, number>();
  for (const d of docs) for (const t of d.allTokens) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
  const n = docs.length;
  const idf = (t: string) => Math.log(1 + n / (docFreq.get(t) ?? 1));
  // A word in the title that no property uses is probably marketing copy
  // ("Elegant", "Retreat"), so it counts against the title only a little.
  const unknownWeight = Math.log(1 + n) / 2;
  const hintWeight = (t: string) => (docFreq.has(t) ? idf(t) : unknownWeight);
  const totalHintWeight = hintTokens.reduce((sum, t) => sum + hintWeight(t), 0);

  return docs
    .map((d) => {
      const scoreAgainst = (tokens: Set<string>) => {
        if (hintTokens.length === 0 || tokens.size === 0) return { covered: 0, hintCovered: 0, shared: 0 };
        const shared = hintTokens.filter((t) => tokens.has(t));
        const sharedWeight = shared.reduce((sum, t) => sum + idf(t), 0);
        const tokenWeight = [...tokens].reduce((sum, t) => sum + idf(t), 0);
        return {
          covered: sharedWeight / tokenWeight,
          hintCovered: totalHintWeight > 0 ? sharedWeight / totalHintWeight : 0,
          shared: shared.length,
        };
      };
      const byName = scoreAgainst(d.nameTokens);
      const byNameAndArea = scoreAgainst(d.allTokens);
      // A short title can still be unmistakable: when most of it is in this
      // property's name and at least two words agree, that counts too.
      const shortTitle = byName.shared >= 2 ? byName.hintCovered * 0.9 : 0;
      return {
        propertyId: d.propertyId,
        propertyName: d.propertyName,
        score: Math.max(byName.covered, byNameAndArea.covered * 0.9, shortTitle),
      };
    })
    .sort((a, b) => b.score - a.score);
}

/** The one property that stands out for this text, or null when none does. */
function confidentMatch(text: string, properties: Candidate[]) {
  const [best, runnerUp] = rankProperties(text, properties);
  if (!best || best.score < MIN_SCORE) return null;
  if (runnerUp && best.score - runnerUp.score < MIN_MARGIN_OVER_RUNNER_UP) return null;
  return best;
}

/**
 * OTA titles read "name · feature · feature". This is just the name (keeping
 * the "LKS" brand prefix if the title starts with it), so that features like
 * "Private Balcony" can't pull a booking towards a home with a private terrace.
 */
export function listingName(title: string) {
  const [first = "", second] = title.split(/[·|]/).map((part) => part.trim()).filter(Boolean);
  return squash(first) === "lks" && second ? `${first} ${second}` : first;
}

/** Whether the text uses a word, other than a size like "2BHK", that only this property uses. */
function namesOnly(text: string, propertyId: string, properties: Candidate[]) {
  return normalize(text).some((word) => {
    if (/^\d/.test(word)) return false;
    const users = properties.filter((p) => normalize(`${p.propertyName} ${p.locationArea}`).includes(word));
    return users.length === 1 && users[0].propertyId === propertyId;
  });
}

/**
 * The whole title first; if that is too close to call, the listing's name on
 * its own, which must then include a word that is this home's alone.
 */
export function pickProperty(hint: string, properties: Candidate[]) {
  const whole = confidentMatch(hint, properties);
  if (whole) return whole;
  const name = listingName(hint);
  const byName = confidentMatch(name, properties);
  return byName && namesOnly(name, byName.propertyId, properties) ? byName : null;
}

export async function matchPropertyByHint(hint: string): Promise<{ propertyId: string; propertyName: string; confidence: number } | null> {
  const trimmed = hint.trim();
  if (!trimmed) return null;

  // Every property, not just ACTIVE ones: a booking email proves the
  // listing is live on that site, even if the home is set to Inactive here
  // (e.g. not on our own website yet) - skipping it lost real bookings.
  const properties = await db.property.findMany({
    select: { id: true, name: true, locationArea: true },
  });
  if (properties.length === 0) return null;

  const candidates = properties.map((p) => ({ propertyId: p.id, propertyName: p.name, locationArea: p.locationArea }));

  const aliased = resolveListingAlias(trimmed, candidates);
  if (aliased) return { propertyId: aliased.propertyId, propertyName: aliased.propertyName, confidence: 1 };

  const best = pickProperty(trimmed, candidates);
  if (!best) return null;

  return { propertyId: best.propertyId, propertyName: best.propertyName, confidence: best.score };
}
