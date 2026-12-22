/** Match orders only to a verified, unambiguous phone without guessing country codes. */
export function canonicalOrderPhone(value: unknown): string {
  if (typeof value !== 'string' || !/^\+?[\d ()-]+$/.test(value.trim())) return '';
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : '';
}

export function matchingCustomerOrders<T extends { orderId: string; customerPhone?: string }>(
  phone: string, rows: T[],
): T[] {
  const target = canonicalOrderPhone(phone);
  if (!target) return [];
  return [...new Map(rows.filter(row => !!row.orderId && canonicalOrderPhone(row.customerPhone) === target)
    .map(row => [row.orderId, row])).values()];
}
