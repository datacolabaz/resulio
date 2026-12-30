/** Search, filter and order for the teacher's task and material lists. Everything is already on the client. */
export type ListSort = "newest" | "oldest" | "due" | "title";

export interface ListQuery {
  search: string;
  groupId: string;
  status: string;
  sort: ListSort;
}

export const EMPTY_QUERY: ListQuery = { search: "", groupId: "", status: "", sort: "newest" };

export interface ListFacts {
  /** Everything the search box looks at. */
  text: string;
  title: string;
  groupIds: readonly string[];
  status: string;
  createdAt: Date;
  due?: Date | null;
}

// Content is Azerbaijani whatever the interface language: "İ"/"ı" must fold the Azerbaijani way.
const fold = (s: string) => s.toLocaleLowerCase("az");

export function filterList<T>(rows: readonly T[], query: ListQuery, factsOf: (row: T) => ListFacts): T[] {
  const words = fold(query.search).split(/\s+/).filter(Boolean);
  const kept = rows
    .map((row) => ({ row, f: factsOf(row) }))
    .filter(({ f }) => {
      const text = fold(f.text);
      return words.every((w) => text.includes(w)) && (!query.groupId || f.groupIds.includes(query.groupId)) && (!query.status || f.status === query.status);
    });
  const newest = (a: ListFacts, b: ListFacts) => b.createdAt.getTime() - a.createdAt.getTime();
  const order: Record<ListSort, (a: ListFacts, b: ListFacts) => number> = {
    newest,
    oldest: (a, b) => -newest(a, b),
    // Rows without a due date go last.
    due: (a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) || newest(a, b),
    title: (a, b) => a.title.localeCompare(b.title, "az"),
  };
  return kept.sort((a, b) => order[query.sort](a.f, b.f) || 0).map(({ row }) => row);
}

export const isFiltered = (q: ListQuery) => !!(q.search.trim() || q.groupId || q.status);
