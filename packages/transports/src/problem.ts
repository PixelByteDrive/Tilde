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
    return new ConnectionProblem(`The ${server} server refused the username or password.`);
  }
  if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(seen)) {
    return new ConnectionProblem(`Cannot find the ${server} server. Check its name.`);
  }
  if (/certificate|CERT_|self.signed/i.test(seen)) {
    return new ConnectionProblem(`The ${server} server's certificate is not valid for its name.`);
  }
  // A greeting that never comes is usually one side waiting for TLS and the other not.
  if (/SSL|TLS|greeting/i.test(seen)) {
    return new ConnectionProblem(
      `Cannot make a secure connection to the ${server} server. Check its port and security.`,
    );
  }
  return new ConnectionProblem(`Cannot reach the ${server} server. Check its name and port.`);
}
