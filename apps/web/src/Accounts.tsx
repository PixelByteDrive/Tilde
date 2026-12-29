import { useQuery } from '@tanstack/react-query';
import type { Agent } from '@tilde/shared';
import { EllipsisIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldLabel } from '@/components/ui/field';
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
import { strings } from '@tilde/shared/strings';
import { api, useChange } from './api';
import { Ask } from './Ask';
import { copy } from './lib/copy';
import { PersonAvatar } from './PersonAvatar';
import { PersonLink } from './PersonLink';
import { Problem } from './Problem';
import { RightClick } from './RightClick';
import { PageTitle } from './Settings';

function RoleOptions() {
  return (
    <>
      <NativeSelectOption value="agent">{strings.roles.agent}</NativeSelectOption>
      <NativeSelectOption value="admin">{strings.roles.admin}</NativeSelectOption>
    </>
  );
}

type Asking = { what: 'add' } | { what: 'reset' | 'remove'; agent: Agent };

function Account({ agent, me, ask }: { agent: Agent; me: Agent; ask: (asking: Asking) => void }) {
  const setRole = useChange(
    (role: string) => api(`/agents/${agent.id}`, { role }, 'PATCH'),
    (error) => toast.error(strings.accounts.roleFailed, { description: error.message }),
  );
  return (
    <RightClick
      menu={
        <>
          <ContextMenuGroup>
            <ContextMenuItem onSelect={() => ask({ what: 'reset', agent })}>
              {agent.hasAccess ? strings.accounts.sendReset : strings.accounts.restoreAccess}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => void copy(agent.email)}>
              {strings.copy.email}
            </ContextMenuItem>
          </ContextMenuGroup>
          {agent.hasAccess && agent.id !== me.id && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant="destructive"
                onSelect={() => ask({ what: 'remove', agent })}
              >
                {strings.accounts.removeAccess}
              </ContextMenuItem>
            </>
          )}
        </>
      }
    >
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
            <PersonLink kind="agent" id={agent.id}>
              {agent.name}
            </PersonLink>
            {agent.id === me.id && (
              <span className="text-muted-foreground">{strings.accounts.you}</span>
            )}
          </ItemTitle>
          <ItemDescription className="truncate">{agent.email}</ItemDescription>
        </ItemContent>
        <ItemActions>
          {agent.hasAccess ? (
            <>
              {agent.invited && (
                <span className="text-sm text-muted-foreground">{strings.accounts.invited}</span>
              )}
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
                    <DropdownMenuItem onSelect={() => ask({ what: 'reset', agent })}>
                      {strings.accounts.sendReset}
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
                onClick={() => ask({ what: 'reset', agent })}
              >
                {strings.accounts.restore}
              </Button>
            </>
          )}
        </ItemActions>
      </Item>
    </RightClick>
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
          work={async (form) => {
            const added = await api<{ email: string; emailed: boolean }>('/agents', form);
            if (added.emailed) toast.success(strings.accounts.added(added.email));
            else
              toast.error(strings.accounts.addedNoEmail, {
                description: strings.accounts.addedNoEmailHint,
              });
          }}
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
          <Field>
            <FieldLabel htmlFor="role">{strings.accounts.role}</FieldLabel>
            <NativeSelect id="role" name="role">
              <RoleOptions />
            </NativeSelect>
          </Field>
        </Ask>
      )}
      {asking?.what === 'reset' && (
        <Ask
          title={
            asking.agent.hasAccess
              ? strings.accounts.resetTitle(asking.agent.name)
              : strings.accounts.restoreFor(asking.agent.name)
          }
          description={
            asking.agent.hasAccess
              ? strings.accounts.resetDescription
              : strings.accounts.restoreDescription
          }
          submit={
            asking.agent.hasAccess ? strings.accounts.sendLink : strings.accounts.restoreAccess
          }
          work={async () => {
            await api(`/agents/${asking.agent.id}/password-reset`, {});
            toast.success(strings.accounts.linkSent(asking.agent.email));
          }}
          onClose={close}
        />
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
