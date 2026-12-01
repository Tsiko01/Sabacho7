export type Granularity = "day" | "week" | "month";

/** Group a zero-filled daily series (YYYY-MM-DD keys, ascending) into days / ISO weeks / months. */
export function bucketize<T extends Record<string, number>>(
  days: string[],
  byDay: Map<string, T>,
  granularity: Granularity,
  empty: T,
) {
  const out: ({ key: string; label: string } & T)[] = [];
  for (const day of days) {
    const d = new Date(`${day}T00:00:00`);
    let key = day;
    let label = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    if (granularity === "week") {
      const monday = new Date(d);
      monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      key = monday.toISOString().slice(0, 10);
      label = `Wk of ${monday.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
    } else if (granularity === "month") {
      key = day.slice(0, 7);
      label = d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    }
    let row = out.at(-1);
    if (!row || row.key !== key) {
      row = { key, label, ...empty };
      out.push(row);
    }
    const v = byDay.get(day);
    if (v)
      for (const k of Object.keys(v) as (keyof T)[])
        (row as T)[k] = ((row as T)[k] + v[k]) as T[keyof T];
  }
  return out;
}
