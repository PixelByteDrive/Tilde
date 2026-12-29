/**
 * What a failed send means. `retry` and `permanent` are only for errors that show the server
 * did not accept the message. Anything else is `unknown`: it may have been delivered.
 */
export function sendOutcome(error: unknown): 'retry' | 'permanent' | 'unknown' {
  const { code, responseCode, message } = (error ?? {}) as {
    code?: string;
    responseCode?: number;
    message?: string;
  };
  if (responseCode && responseCode >= 500) return 'permanent';
  if (responseCode && responseCode >= 400) return 'retry';
  // Failures from before a connection was ready. A later drop or timeout is not in this list,
  // because it can happen after the server has taken the message.
  const notConnected =
    /ECONNREFUSED|ConnectionRefused|Unable to connect|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|Greeting never received|Connection timeout/;
  if (code === 'EDNS' || code === 'ETLS' || notConnected.test(message ?? '')) return 'retry';
  return code === 'EAUTH' ? 'permanent' : 'unknown';
}
