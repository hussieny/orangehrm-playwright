// A UI list search has settled only when the table reflects the filtered API response: no loading spinner, exactly as
// many rendered rows as the response returned, and every rendered row carrying the search term. An empty result
// renders a hidden table body with no rows, so visibility is never the signal, and rows left over from the unfiltered
// list (stale results) never satisfy the check.
export type RenderedSearch = { loading: boolean; rows: string[][] };

export function searchSettled(rendered: RenderedSearch, apiCount: number, term: string): boolean {
  if (rendered.loading || rendered.rows.length !== apiCount) return false;
  return rendered.rows.every(cells => cells.some(c => c.includes(term)));
}
