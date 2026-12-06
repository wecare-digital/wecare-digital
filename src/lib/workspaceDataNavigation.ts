/** Pagination never changes controlled state until a user activates a valid target. */
export function workspacePagination(currentPage: number, totalPages: number) {
  const pages = Number.isFinite(totalPages) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, Math.trunc(totalPages))) : 1;
  const page = Number.isSafeInteger(currentPage) && currentPage >= 1 && currentPage <= pages ? currentPage : null;
  return {
    pages, page,
    first: page === 1 ? null : 1,
    previous: page !== null && page > 1 ? page - 1 : null,
    next: page !== null && page < pages ? page + 1 : null,
    last: page === pages ? null : pages,
  };
}
