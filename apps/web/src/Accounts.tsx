import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { EllipsisIcon, PlusIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/components/ui/item';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api, useChange } from './api';
import { PersonAvatar } from './PersonAvatar';
import { Problem } from './Problem';
import { PageTitle } from './Settings';

function RoleOptions() {
  return (
    <>
      <NativeSelectOption value="agent">Agent</NativeSelectOption>
      <NativeSelectOption value="admin">Admin</NativeSelectOption>
    </>
  );
}

/** Not hidden, because whoever types it has to pass it on. */
function PasswordField() {
  return (
    <Field>
      <FieldLabel htmlFor="password">Password</FieldLabel>
      <Input
        id="password"
        name="password"
        minLength={12}
        maxLength={200}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
      />
      <FieldDescription>
        At least 12 characters. Pass it on yourself: Tilde does not email it.
      </FieldDescription>
    </Field>
  );
}

/** A question with one answer to send. It closes once that worked. */
function Ask({
  title,
  description,
  submit,
  destructive,
  work,
  onClose,
  children,
}: {
  title: string;
  description: string;
  submit: string;
  destructive?: boolean;
  work: (form: Record<string, FormDataEntryValue>) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const change = useChange(async (form: Record<string, FormDataEntryValue>) => {
    await work(form);
    onClose();
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate(Object.fromEntries(new FormData(event.currentTarget)));
          }}
        >
          <FieldGroup className="gap-4">
            {children}
            <Problem error={change.error} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={destructive ? 'destructive' : 'default'}
                disabled={change.isPending}
              >
                {change.isPending && <Spinner data-icon="inline-start" />}
                {submit}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Asking = { what: 'add' } | { what: 'password' | 'remove'; agent: Agent };

function Account({ agent, me, ask }: { agent: Agent; me: Agent; ask: (asking: Asking) => void }) {
  const setRole = useChange(
    (role: string) => api(`/agents/${agent.id}`, { role }, 'PATCH'),
    (error) => toast.error('Could not change the role', { description: error.message }),
  );
  return (
    <Item
      className="rounded-xl px-4 py-3.5"
      role="listitem"
      variant="outline"
      aria-label={agent.name}
    >
      <ItemMedia>
        <PersonAvatar name={agent.name} />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle>
          {agent.name}
          {agent.id === me.id && <span className="text-muted-foreground">(you)</span>}
        </ItemTitle>
        <ItemDescription className="truncate">{agent.email}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {agent.hasAccess ? (
          <>
            <NativeSelect
              size="sm"
              aria-label={`Role of ${agent.name}`}
              value={agent.role}
              disabled={setRole.isPending}
              onChange={(event) => setRole.mutate(event.target.value)}
            >
              <RoleOptions />
            </NativeSelect>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  quiet
                  aria-label={`More actions for ${agent.name}`}
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => ask({ what: 'password', agent })}>
                    Set a new password
                  </DropdownMenuItem>
                  {agent.id !== me.id && (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => ask({ what: 'remove', agent })}
                    >
                      Remove access
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <>
            <span className="text-sm text-muted-foreground">No access</span>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Restore access for ${agent.name}`}
              onClick={() => ask({ what: 'password', agent })}
            >
              Restore
            </Button>
          </>
        )}
      </ItemActions>
    </Item>
  );
}

export function Accounts({ me }: { me: Agent }) {
  const [asking, setAsking] = useState<Asking>();
  const close = () => setAsking(undefined);
  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api<{ items: Agent[] }>('/agents'),
  });

  return (
    <div className="grid gap-7">
      <PageTitle
        title="Accounts"
        action={
          <Button size="sm" onClick={() => setAsking({ what: 'add' })}>
            <PlusIcon data-icon="inline-start" />
            Add account
          </Button>
        }
      >
        Who can sign in. Everyone works tickets, and admins can also change settings.
      </PageTitle>
      {!agents.data && !agents.error && <Skeleton className="h-16" />}
      {!agents.data && <Problem error={agents.error} />}
      <ItemGroup className="gap-2.5">
        {agents.data?.items.map((agent) => (
          <Account key={agent.id} agent={agent} me={me} ask={setAsking} />
        ))}
      </ItemGroup>

      {asking?.what === 'add' && (
        <Ask
          title="Add an account"
          description="They can sign in with this email and password straight away."
          submit="Add account"
          work={(form) => api('/agents', form)}
          onClose={close}
        >
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" maxLength={100} autoComplete="off" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="off" required />
          </Field>
          <PasswordField />
          <Field>
            <FieldLabel htmlFor="role">Role</FieldLabel>
            <NativeSelect id="role" name="role">
              <RoleOptions />
            </NativeSelect>
          </Field>
        </Ask>
      )}
      {asking?.what === 'password' && (
        <Ask
          title={
            asking.agent.hasAccess
              ? `New password for ${asking.agent.name}`
              : `Restore access for ${asking.agent.name}`
          }
          description={
            asking.agent.id === me.id
              ? 'You are signed out everywhere, and sign in again with it.'
              : asking.agent.hasAccess
                ? 'They are signed out everywhere, and sign in again with it.'
                : 'They can sign in again with a new password.'
          }
          submit={asking.agent.hasAccess ? 'Set password' : 'Restore access'}
          work={({ password }) => api(`/agents/${asking.agent.id}`, { password }, 'PATCH')}
          onClose={close}
        >
          <PasswordField />
        </Ask>
      )}
      {asking?.what === 'remove' && (
        <Ask
          title={`Remove access for ${asking.agent.name}?`}
          description="They are signed out and their API keys stop working for good. Their replies and tickets stay, and you can let them back in later."
          submit="Remove access"
          destructive
          work={() => api(`/agents/${asking.agent.id}`, { password: null }, 'PATCH')}
          onClose={close}
        />
      )}
    </div>
  );
}
