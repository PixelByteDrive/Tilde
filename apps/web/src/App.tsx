import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { UnplugIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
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
import { strings } from '@tilde/shared/strings';
import { api, ApiError } from './api';
import { Inbox } from './Inbox';
import { useHash } from './lib/hash';
import { Problem } from './Problem';
import { Settings } from './Settings';

/** The card that signing in and choosing a password happen on. */
function Gate({ intro, children }: { intro: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Card className="w-full max-w-sm gap-4 [--card-spacing:1.25rem]">
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-medium">{strings.appName}</CardTitle>
          <CardDescription>{intro}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}

/** A form on the card, with its button, and what went wrong under it. */
function GateForm({
  submit,
  work,
  children,
}: {
  submit: string;
  work: (form: Record<string, FormDataEntryValue>) => Promise<unknown>;
  children: ReactNode;
}) {
  const [error, setError] = useState<Error>();
  const [pending, setPending] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setError(undefined);
    setPending(true);
    try {
      await work(form);
    } catch (cause) {
      setError(cause as Error);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={send}>
      <FieldGroup className="gap-4">
        {children}
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          {submit}
        </Button>
        <Problem error={error} />
      </FieldGroup>
    </form>
  );
}

function EmailField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor="email">{strings.common.email}</FieldLabel>
      <Input
        id="email"
        name="email"
        type="email"
        autoComplete="username"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
        autoFocus
      />
    </Field>
  );
}

function PasswordField({ name, label, isNew }: { name: string; label: string; isNew?: boolean }) {
  return (
    <Field className="gap-2">
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input
        id={name}
        name={name}
        type="password"
        autoComplete={isNew ? 'new-password' : 'current-password'}
        minLength={isNew ? 12 : undefined}
        maxLength={200}
        required
      />
    </Field>
  );
}

function Login() {
  const queries = useQueryClient();
  const [email, setEmail] = useState('');
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);
  const switchTo = (next: boolean) => {
    setForgot(next);
    setSent(false);
  };

  return (
    <Gate intro={forgot ? strings.login.resetIntro : strings.login.intro}>
      <div className="grid gap-3">
        {!forgot && (
          <GateForm
            key="sign-in"
            submit={strings.login.signIn}
            work={async (form) => {
              await api('/auth/login', form);
              await queries.resetQueries();
            }}
          >
            <EmailField value={email} onChange={setEmail} />
            <PasswordField name="password" label={strings.common.password} />
          </GateForm>
        )}
        {forgot && !sent && (
          <GateForm
            key="forgot"
            submit={strings.login.sendLink}
            work={async (form) => {
              await api('/auth/forgot-password', form);
              setSent(true);
            }}
          >
            <EmailField value={email} onChange={setEmail} />
          </GateForm>
        )}
        {sent && (
          <p role="status" className="text-sm">
            {strings.login.linkSent}
          </p>
        )}
        <Button variant="link" size="sm" onClick={() => switchTo(!forgot)}>
          {forgot ? strings.login.backToSignIn : strings.login.reset}
        </Button>
      </div>
    </Gate>
  );
}

/** Where an emailed link leads, signed in or not. */
function ChoosePassword({ token }: { token: string }) {
  const queries = useQueryClient();
  const leave = () => {
    location.hash = '';
  };
  return (
    <Gate intro={strings.login.chooseIntro}>
      <div className="grid gap-3">
        <GateForm
          submit={strings.login.setPassword}
          work={async ({ password, repeat }) => {
            if (password !== repeat) throw new Error(strings.login.mismatch);
            await api('/auth/reset-password', { token, password });
            toast.success(strings.login.passwordSet);
            leave();
            await queries.resetQueries();
          }}
        >
          <PasswordField name="password" label={strings.login.newPassword} isNew />
          <PasswordField name="repeat" label={strings.login.repeatPassword} isNew />
        </GateForm>
        <Button variant="link" size="sm" onClick={leave}>
          {strings.login.backToSignIn}
        </Button>
      </div>
    </Gate>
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
  if (hash.startsWith('reset/')) return <ChoosePassword token={hash.slice(6)} />;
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
            <EmptyTitle>{strings.login.unreachable}</EmptyTitle>
            <EmptyDescription>{strings.login.retrying}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Spinner />
      )}
    </main>
  );
}
