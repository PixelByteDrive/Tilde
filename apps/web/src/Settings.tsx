import type { Agent } from '@tilde/shared';
import { ArrowLeftIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { strings } from '@tilde/shared/strings';
import { Accounts } from './Accounts';
import { ConnectMailbox } from './ConnectMailbox';
import { Integrations } from './Integrations';
import { ReceivingSetup } from './ReceivingSetup';

const PAGES = [
  { path: 'integrations', name: strings.settings.integrations },
  { path: 'accounts', name: strings.settings.accounts },
];

/** `path` is what follows `#settings/` in the address. For admins only. */
export function Settings({ me, path }: { me: Agent; path: string[] }) {
  const [page = 'integrations', item] = path;

  let content: ReactNode = <Integrations />;
  if (page === 'accounts') content = <Accounts me={me} />;
  else if (item === 'resend' || item === 'smtp-imap')
    content = <ConnectMailbox key={item} type={item} />;
  else if (Number(item)) content = <ReceivingSetup key={item} mailboxId={Number(item)} />;

  return (
    <>
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b px-4 py-3 sm:min-h-14 sm:px-6">
        <Button variant="ghost" size="sm" quiet asChild>
          <a href="#">
            <ArrowLeftIcon data-icon="inline-start" />
            {strings.settings.inbox}
          </a>
        </Button>
        <h1 className="text-sm font-semibold">{strings.settings.title}</h1>
        <nav aria-label={strings.settings.title} className="flex gap-1">
          {PAGES.map(({ path, name }) => {
            const current = path === (page === 'accounts' ? 'accounts' : 'integrations');
            return (
              <Button
                key={path}
                variant={current ? 'secondary' : 'ghost'}
                size="sm"
                quiet={!current}
                asChild
              >
                <a href={`#settings/${path}`} aria-current={current ? 'page' : undefined}>
                  {name}
                </a>
              </Button>
            );
          })}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-[672px] px-4 py-8">{content}</main>
    </>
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
