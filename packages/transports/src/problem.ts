import { strings } from '@tilde/shared/strings';
/** Why a mail server could not be used. The message is safe to show, and says what to check. */
export class ConnectionProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectionProblem';
  }
}

/** Mail libraries report the same trouble in different ways. `server` names it for the reader. */
export function connectionProblem(server: string, error: unknown): ConnectionProblem {
  const {
    code = '',
    message = '',
    authenticationFailed,
  } = (error ?? {}) as { code?: string; message?: string; authenticationFailed?: boolean };
  const seen = `${code} ${message}`;
  if (authenticationFailed || code === 'EAUTH') {
    return new ConnectionProblem(strings.errors.serverAuth(server));
  }
  if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(seen)) {
    return new ConnectionProblem(strings.errors.serverNotFound(server));
  }
  if (/certificate|CERT_|self.signed/i.test(seen)) {
    return new ConnectionProblem(strings.errors.serverCertificate(server));
  }
  // A greeting that never comes is usually one side waiting for TLS and the other not.
  if (/SSL|TLS|greeting/i.test(seen)) {
    return new ConnectionProblem(strings.errors.serverInsecure(server));
  }
  return new ConnectionProblem(strings.errors.serverUnreachable(server));
}
