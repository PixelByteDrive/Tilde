import { useQuery } from '@tanstack/react-query';
import type { Agent, Mailbox } from '@tilde/shared';
import {
  ArrowLeftIcon,
  BellIcon,
  KeyRoundIcon,
  ListChecksIcon,
  PlugIcon,
  SignatureIcon,
  UsersIcon,
  ZapIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { strings } from '@tilde/shared/strings';
import { Accounts } from './Accounts';
import { roleName, useCan } from './access';
import { api } from './api';
import { ConnectMailbox } from './ConnectMailbox';
import { Integrations } from './Integrations';
import { Macros } from './Macros';
import { NotificationsPage } from './NotificationsPage';
import { PostmarkSetup } from './PostmarkSetup';
import { ReceivingSetup } from './ReceivingSetup';
import { EditRole, Roles, useRoles } from './Roles';
import { Rules } from './Rules';
import { serviceOf } from './services';
import { SignaturePage } from './SignaturePage';

const ADMIN_PAGES = [
  { path: 'integrations', name: strings.settings.integrations, Icon: PlugIcon },
  { path: 'accounts', name: strings.settings.accounts, Icon: UsersIcon },
  { path: 'roles', name: strings.settings.roles, Icon: KeyRoundIcon },
  { path: 'rules', name: strings.settings.rules, Icon: ListChecksIcon },
];
const MACRO_PAGE = { path: 'macros', name: strings.settings.macros, Icon: ZapIcon };
/** What everyone sets for themselves. */
const OWN_PAGES = [
  { path: 'signature', name: strings.settings.signature, Icon: SignatureIcon },
  { path: 'notifications', name: strings.settings.notifications, Icon: BellIcon },
];

/** The groups of pages someone can open. The API refuses the rest too. */
const groupsFor = (admin: boolean, canMacros: boolean) => {
  const team = [...(admin ? ADMIN_PAGES : []), ...(admin || canMacros ? [MACRO_PAGE] : [])];
  return [
    ...(team.length > 0 ? [{ name: strings.settings.team, pages: team }] : []),
    { name: strings.settings.personal, pages: OWN_PAGES },
  ];
};

/** `path` is what follows `#settings/` in the address. */
export function Settings({ me, admin, path }: { me: Agent; admin: boolean; path: string[] }) {
  const [page, item] = path;
  const can = useCan();
  const groups = groupsFor(admin, can('macros.manage'));
  const pages = groups.flatMap((group) => group.pages);
  const mailboxes = useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
  });
  const roles = useRoles(admin);
  const current = pages.find((p) => p.path === page) ?? pages[0]!;

  let content: ReactNode = <Integrations />;
  /** What is open below the current page, if anything. */
  let step: string | undefined;
  if (current.path === 'signature') content = <SignaturePage />;
  else if (current.path === 'notifications') content = <NotificationsPage />;
  else if (current.path === 'accounts') content = <Accounts me={me} />;
  else if (current.path === 'roles') {
    content = item ? <EditRole key={item} id={item} /> : <Roles />;
    const role = roles.data?.items.find((r) => r.id === Number(item));
    if (item) step = role ? roleName(role) : strings.rolesPage.add;
  } else if (current.path === 'rules' || current.path === 'macros') {
    const rules = current.path === 'rules';
    const words = rules ? strings.rules : strings.macros;
    content = rules ? <Rules item={item} /> : <Macros item={item} admin={admin} />;
    if (item) step = item === 'new' ? words.add : words.edit;
  } else if (item && serviceOf(item)) {
    const { type, name } = serviceOf(item)!;
    content = <ConnectMailbox key={type} type={type} />;
    step = strings.connect.title(name);
  } else if (Number(item)) {
    const mailbox = mailboxes.data?.items.find((m) => m.id === Number(item));
    const Setup = mailbox?.transportType === 'postmark' ? PostmarkSetup : ReceivingSetup;
    // Until the mailbox is known, so is which of the two it needs.
    content = mailbox ? <Setup key={item} mailboxId={mailbox.id} /> : <Integrations />;
    step = mailbox?.address;
  } else if (item) {
    content = <Integrations outcome={item} />;
  }

  return (
    <SidebarProvider>
      <SettingsNav groups={groups} current={current.path} />
      <SidebarInset className="min-w-0">
        <header className="flex min-h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger aria-label={strings.sidebar.toggle} />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="#settings">{strings.settings.title}</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                {step ? (
                  <BreadcrumbLink href={`#settings/${current.path}`}>{current.name}</BreadcrumbLink>
                ) : (
                  <BreadcrumbPage>{current.name}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {step && (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage>{step}</BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              )}
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <div className="mx-auto w-full max-w-[672px] px-4 py-8">{content}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** The drawer on the left: the way back to the inbox, and the settings pages. */
function SettingsNav({
  groups,
  current,
}: {
  groups: ReturnType<typeof groupsFor>;
  current: string;
}) {
  const { setOpenMobile } = useSidebar();
  // On a narrow window the drawer covers the page, so choosing something closes it.
  const close = () => setOpenMobile(false);
  return (
    <Sidebar>
      <SidebarHeader>
        <Button variant="ghost" size="sm" quiet className="w-fit" asChild>
          <a href="#">
            <ArrowLeftIcon data-icon="inline-start" />
            {strings.settings.inbox}
          </a>
        </Button>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={strings.settings.title}>
          {groups.map((group) => (
            <SidebarGroup key={group.name}>
              <SidebarGroupLabel>{group.name}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu aria-label={group.name}>
                  {group.pages.map(({ path, name, Icon }) => (
                    <SidebarMenuItem key={path}>
                      <SidebarMenuButton isActive={path === current} asChild>
                        <a
                          href={`#settings/${path}`}
                          aria-current={path === current ? 'page' : undefined}
                          onClick={close}
                        >
                          <Icon />
                          <span>{name}</span>
                        </a>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>
    </Sidebar>
  );
}

export function PageTitle({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
      {action}
    </div>
  );
}
