import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { UnplugIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from './api';
import { Inbox } from './Inbox';
import { useHash } from './lib/hash';
import { Problem } from './Problem';
import { Settings } from './Settings';

function Login() {
  const queries = useQueryClient();
  const [error, setError] = useState<Error>();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setError(undefined);
    setPending(true);
    try {
      await api('/auth/login', form);
      await queries.resetQueries();
    } catch (cause) {
      setError(cause as Error);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Card className="w-full max-w-sm gap-4 [--card-spacing:1.25rem]">
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-medium">Tilde</CardTitle>
          <CardDescription>Sign in to your support inbox.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit}>
            <FieldGroup className="gap-4">
              <Field className="gap-2">
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  autoFocus
                />
              </Field>
              <Field className="gap-2">
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </Field>
              <Button type="submit" size="sm" disabled={pending}>
                {pending && <Spinner data-icon="inline-start" />}
                Sign in
              </Button>
              <Problem error={error} />
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

export function App() {
  const hash = useHash();
  const me = useQuery({
    queryKey: ['me'],
    // Signed out is data, not an error: a refetch of a failed query drops back to loading,
    // which would unmount the login form and whatever was typed in it.
    queryFn: () =>
      api<{ agent: Agent }>('/me').catch((cause) => {
        if (cause instanceof ApiError && cause.status === 401) return null;
        throw cause;
      }),
    retry: false,
  });
  if (me.data === null) return <Login />;
  if (me.data) {
    const { agent } = me.data;
    const [screen, ...path] = hash.split('/');
    if (screen === 'settings' && agent.role === 'admin') return <Settings me={agent} path={path} />;
    return <Inbox me={agent} />;
  }
  return (
    <main className="grid min-h-dvh place-items-center text-muted-foreground">
      {/* Counted, because each new try starts out with no error. */}
      {me.errorUpdateCount > 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UnplugIcon />
            </EmptyMedia>
            <EmptyTitle>Cannot reach Tilde</EmptyTitle>
            <EmptyDescription>Trying again every few seconds.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Spinner />
      )}
    </main>
  );
}
