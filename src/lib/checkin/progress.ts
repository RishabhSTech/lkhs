/** How far a booking's check-in has got. Every adult needs an ID on file;
 * children never do. The lead guest (the booking's primary row) types their
 * details; everyone else counts once their ID photo is in. */
export function checkinProgress(
  adults: number,
  guests: { isPrimary: boolean; idNumber: string | null; idDocumentKey?: string | null }[],
) {
  const total = Math.max(1, adults);
  const leadDone = guests.some((g) => g.isPrimary && Boolean(g.idNumber));
  const othersAdded = guests.filter((g) => !g.isPrimary && Boolean(g.idNumber || g.idDocumentKey)).length;
  const othersNeeded = Math.max(0, total - 1);
  const done = Math.min(total, (leadDone ? 1 : 0) + othersAdded);
  return {
    total,
    done,
    leadDone,
    othersAdded,
    othersNeeded,
    othersLeft: Math.max(0, othersNeeded - othersAdded),
    complete: done >= total,
  };
}
