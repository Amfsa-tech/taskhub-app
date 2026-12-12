export function fundingReturnReference(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u0020]/.test(value) ? value : null;
}

/** A deep link is a request to check an owned checkout, never proof of payment. */
export function fundingReferenceFromUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const walletRoute = (url.hostname === 'wallet' && ['', '/'].includes(url.pathname))
      || (!url.hostname && url.pathname === '/wallet');
    return url.protocol === 'taskhubapp:' && walletRoute
      ? fundingReturnReference(url.searchParams.get('paymentReference')) : null;
  } catch { return null; }
}
