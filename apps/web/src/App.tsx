import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { useState, type FormEvent } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from './api';
import { Inbox } from './Inbox';

function Login() {
  const queries = useQueryClient();
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    try {
      await api('/auth/login', form);
      await queries.resetQueries();
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">Tilde</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={submit}>
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                required
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </div>
            <Button type="submit">Sign in</Button>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

export function App() {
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
  if (me.data) return <Inbox me={me.data.agent} />;
  return (
    <p className="grid min-h-dvh place-items-center text-muted-foreground">
      {me.error ? 'Cannot reach Tilde.' : 'Loading…'}
    </p>
  );
}
