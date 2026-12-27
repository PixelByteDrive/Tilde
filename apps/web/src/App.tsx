import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from './api';
import { Inbox } from './Inbox';

function Login() {
  const queries = useQueryClient();
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api('/auth/login', form);
      await queries.resetQueries();
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return (
    <form className="login" onSubmit={submit}>
      <h1>Tilde</h1>
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required autoFocus />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <button className="primary">Sign in</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export function App() {
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ agent: Agent }>('/me'),
    retry: false,
  });
  if (me.error instanceof ApiError && me.error.status === 401) return <Login />;
  if (me.data) return <Inbox me={me.data.agent} />;
  return <p className="empty">{me.error ? 'Cannot reach Tilde.' : 'Loading…'}</p>;
}
