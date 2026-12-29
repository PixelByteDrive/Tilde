import { useQuery } from '@tanstack/react-query';
import type { RoleDetail } from '@tilde/shared';
import { type Permission, PERMISSIONS } from '@tilde/shared/permissions';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { roleName } from './access';
import { api, useChange } from './api';
import { Ask } from './Ask';
import { Problem } from './Problem';
import { PageTitle } from './Settings';

export const useRoles = (enabled = true) =>
  useQuery({
    queryKey: ['roles'],
    queryFn: () => api<{ items: RoleDetail[] }>('/roles'),
    enabled,
  });

function summary({ builtIn, permissions }: RoleDetail) {
  if (builtIn === 'admin') return strings.rolesPage.everything;
  if (permissions.length === 0) return strings.rolesPage.readOnly;
  return permissions.map((p) => strings.permissions[p].name).join(' · ');
}

export function Roles() {
  const roles = useRoles();
  return (
    <div className="grid gap-7">
      <PageTitle
        title={strings.settings.roles}
        action={
          <Button size="sm" asChild>
            <a href="#settings/roles/new">
              <PlusIcon data-icon="inline-start" />
              {strings.rolesPage.add}
            </a>
          </Button>
        }
      >
        {strings.rolesPage.intro}
      </PageTitle>
      {!roles.data && !roles.error && <Skeleton className="h-16" />}
      {!roles.data && <Problem error={roles.error} />}
      <ItemGroup className="gap-2.5">
        {roles.data?.items.map((role) => (
          <Item
            key={role.id}
            className="rounded-xl px-4 py-3.5"
            role="listitem"
            variant="outline"
            aria-label={roleName(role)}
          >
            <ItemContent className="min-w-0 gap-0">
              <ItemTitle>{roleName(role)}</ItemTitle>
              <ItemDescription>{summary(role)}</ItemDescription>
            </ItemContent>
            <ItemActions>
              <span className="text-sm text-muted-foreground">
                {strings.rolesPage.uses(role.uses)}
              </span>
              {role.builtIn !== 'admin' && (
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`#settings/roles/${role.id}`}
                    aria-label={strings.rolesPage.editRole(roleName(role))}
                  >
                    {strings.rolesPage.edit}
                  </a>
                </Button>
              )}
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </div>
  );
}

const TEAM: Permission[] = ['macros.manage', 'views.share'];
const GROUPS = [
  { title: strings.rolesPage.tickets, permissions: PERMISSIONS.filter((p) => !TEAM.includes(p)) },
  { title: strings.rolesPage.team, permissions: TEAM },
];

/** Without a role, for a new one. */
function RoleForm({ role }: { role?: RoleDetail }) {
  const [deleting, setDeleting] = useState(false);
  const leave = () => {
    location.hash = 'settings/roles';
  };
  const save = useChange(async (form: FormData) => {
    const permissions = form.getAll('permission');
    // A built-in role keeps its name, and a field that is off is not in the form.
    const name = form.get('name') ?? undefined;
    if (role) await api(`/roles/${role.id}`, { name, permissions }, 'PATCH');
    else await api('/roles', { name, permissions });
    toast.success(strings.rolesPage.saved);
    leave();
  });
  return (
    <>
      <form
        className="grid gap-7"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(new FormData(event.currentTarget));
        }}
      >
        <PageTitle title={role ? roleName(role) : strings.rolesPage.add}>
          {strings.rolesPage.formIntro}
        </PageTitle>
        <FieldGroup>
          <Field data-disabled={!!role?.builtIn}>
            <FieldLabel htmlFor="name">{strings.common.name}</FieldLabel>
            <Input
              id="name"
              name="name"
              defaultValue={role && roleName(role)}
              placeholder={strings.rolesPage.namePlaceholder}
              maxLength={50}
              autoComplete="off"
              disabled={!!role?.builtIn}
              required
              autoFocus={!role}
            />
            {role?.builtIn && <FieldDescription>{strings.rolesPage.builtIn}</FieldDescription>}
          </Field>
          {GROUPS.map(({ title, permissions }) => (
            <FieldSet key={title}>
              <FieldLegend variant="label">{title}</FieldLegend>
              <FieldGroup className="gap-3">
                {permissions.map((permission) => (
                  <Field key={permission} orientation="horizontal">
                    <Checkbox
                      id={permission}
                      name="permission"
                      value={permission}
                      defaultChecked={role?.permissions.includes(permission)}
                      aria-describedby={`${permission}-detail`}
                    />
                    <FieldContent>
                      <FieldLabel htmlFor={permission}>
                        {strings.permissions[permission].name}
                      </FieldLabel>
                      <FieldDescription id={`${permission}-detail`}>
                        {strings.permissions[permission].detail}
                      </FieldDescription>
                    </FieldContent>
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
          ))}
          <Problem error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Spinner data-icon="inline-start" />}
              {role ? strings.common.save : strings.rolesPage.add}
            </Button>
            <Button variant="ghost" asChild>
              <a href="#settings/roles">{strings.common.cancel}</a>
            </Button>
            {role && !role.builtIn && (
              <Button
                type="button"
                variant="destructive"
                className="ml-auto"
                onClick={() => setDeleting(true)}
              >
                {strings.rolesPage.delete}
              </Button>
            )}
          </div>
        </FieldGroup>
      </form>
      {deleting && role && (
        <Ask
          title={strings.rolesPage.deleteTitle(role.name)}
          description={strings.rolesPage.deleteDescription}
          submit={strings.rolesPage.delete}
          destructive
          work={async () => {
            await api(`/roles/${role.id}`, undefined, 'DELETE');
            leave();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}

/** One role to edit, or `new`. */
export function EditRole({ id }: { id: string }) {
  const roles = useRoles();
  if (id === 'new') return <RoleForm />;
  if (!roles.data)
    return roles.error ? <Problem error={roles.error} /> : <Skeleton className="h-64" />;
  const role = roles.data.items.find((r) => r.id === Number(id) && r.builtIn !== 'admin');
  if (!role) return <Problem error={new Error(strings.errors.roleNotFound(id))} />;
  return <RoleForm role={role} />;
}
