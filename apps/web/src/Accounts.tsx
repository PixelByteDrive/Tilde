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
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { PersonAvatar } from './PersonAvatar';
import { Problem } from './Problem';
import { PageTitle } from './Settings';

function RoleOptions() {
  return (
    <>
      <NativeSelectOption value="agent">{strings.roles.agent}</NativeSelectOption>
      <NativeSelectOption value="admin">{strings.roles.admin}</NativeSelectOption>
    </>
  );
}

/** Not hidden, because whoever types it has to pass it on. */
function PasswordField() {
  return (
    <Field>
      <FieldLabel htmlFor="password">{strings.common.password}</FieldLabel>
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
      <FieldDescription>{strings.accounts.passwordHint}</FieldDescription>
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
                {strings.common.cancel}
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
    (error) => toast.error(strings.accounts.roleFailed, { description: error.message }),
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
          {agent.id === me.id && (
            <span className="text-muted-foreground">{strings.accounts.you}</span>
          )}
        </ItemTitle>
        <ItemDescription className="truncate">{agent.email}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {agent.hasAccess ? (
          <>
            <NativeSelect
              size="sm"
              aria-label={strings.accounts.roleOf(agent.name)}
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
                  aria-label={strings.accounts.moreActions(agent.name)}
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => ask({ what: 'password', agent })}>
                    {strings.accounts.setNewPassword}
                  </DropdownMenuItem>
                  {agent.id !== me.id && (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => ask({ what: 'remove', agent })}
                    >
                      {strings.accounts.removeAccess}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <>
            <span className="text-sm text-muted-foreground">{strings.accounts.noAccess}</span>
            <Button
              variant="outline"
              size="sm"
              aria-label={strings.accounts.restoreFor(agent.name)}
              onClick={() => ask({ what: 'password', agent })}
            >
              {strings.accounts.restore}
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
        title={strings.settings.accounts}
        action={
          <Button size="sm" onClick={() => setAsking({ what: 'add' })}>
            <PlusIcon data-icon="inline-start" />
            {strings.accounts.add}
          </Button>
        }
      >
        {strings.accounts.intro}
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
          title={strings.accounts.addTitle}
          description={strings.accounts.addDescription}
          submit={strings.accounts.add}
          work={(form) => api('/agents', form)}
          onClose={close}
        >
          <Field>
            <FieldLabel htmlFor="name">{strings.common.name}</FieldLabel>
            <Input id="name" name="name" maxLength={100} autoComplete="off" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="email">{strings.common.email}</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="off" required />
          </Field>
          <PasswordField />
          <Field>
            <FieldLabel htmlFor="role">{strings.accounts.role}</FieldLabel>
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
              ? strings.accounts.newPasswordFor(asking.agent.name)
              : strings.accounts.restoreFor(asking.agent.name)
          }
          description={
            asking.agent.id === me.id
              ? strings.accounts.signsYouOut
              : asking.agent.hasAccess
                ? strings.accounts.signsThemOut
                : strings.accounts.letsThemIn
          }
          submit={
            asking.agent.hasAccess ? strings.accounts.setPassword : strings.accounts.restoreAccess
          }
          work={({ password }) => api(`/agents/${asking.agent.id}`, { password }, 'PATCH')}
          onClose={close}
        >
          <PasswordField />
        </Ask>
      )}
      {asking?.what === 'remove' && (
        <Ask
          title={strings.accounts.removeTitle(asking.agent.name)}
          description={strings.accounts.removeDescription}
          submit={strings.accounts.removeAccess}
          destructive
          work={() => api(`/agents/${asking.agent.id}`, { password: null }, 'PATCH')}
          onClose={close}
        />
      )}
    </div>
  );
}
