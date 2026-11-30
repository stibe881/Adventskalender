// Baut die Widget-Daten aus den Antworten des Servers (gleiche Form wie die Seiten sie melden).
// Wird von der App im Hintergrund benutzt, damit sich das Widget ohne App-Start aktualisiert.

export function nightsFromPlan(plan) {
  if (!plan || !Array.isArray(plan.days)) return null;
  return {
    nights: plan.days
      .filter((d) => d.entry && !d.entry.done)
      .slice(0, 31)
      .map((d) => ({ date: d.date, title: String(d.entry.title || "").slice(0, 60), category: d.entry.category || "", minutes: d.entry.minutes || 0 })),
    tuerTitle: String(plan.title || "").slice(0, 60),
    elf: plan.elf?.name || "",
    planned: plan.stats?.planned || 0,
    open: plan.stats?.open || 0,
    unread: plan.unreadPost || 0,
    christmas: `${plan.year}-12-24`,
  };
}

export function kalenderFromCalendar(cal) {
  if (!cal || !Array.isArray(cal.days)) return null;
  const list = cal.days.filter((d) => d.day <= 24);
  const waiting = list.find((d) => d.unlocked && !d.opened);
  const upcoming = waiting || list.find((d) => !d.opened);
  const fmt = (iso) => (iso ? `${Number(String(iso).slice(8, 10))}.${Number(String(iso).slice(5, 7))}.` : null);
  return {
    name: String(cal.recipientName || "Kalender").slice(0, 30),
    total: list.length,
    opened: list.filter((d) => d.opened).length,
    nextDay: upcoming ? upcoming.day : null,
    nextDate: upcoming && !upcoming.unlocked ? fmt(upcoming.unlockDate) : null,
    ready: Boolean(waiting),
  };
}
