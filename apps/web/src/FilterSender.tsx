import { useQuery } from '@tanstack/react-query';
import type { Mailbox } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { useState } from 'react';
import { toast } from 'sonner';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { api } from './api';
import { Ask } from './Ask';

const words = strings.filtering;

export const useMailboxes = () =>
  useQuery({
    queryKey: ['mailboxes'],
    queryFn: () => api<{ items: Mailbox[] }>('/mailboxes'),
  });

/** Adds an address or a domain to one of the two lists. */
export function FilterSender({
  sender = '',
  list: first = 'block',
  onClose,
}: {
  sender?: string;
  list?: Mailbox['filterMode'];
  onClose: () => void;
}) {
  const [value, setValue] = useState(sender);
  const [list, setList] = useState<string>(first);
  const [mailboxId, setMailboxId] = useState('');
  const mailboxes = useMailboxes().data?.items ?? [];
  return (
    <Ask
      title={words.addTitle}
      description={words.addDescription}
      submit={words.add}
      ready={value.trim() !== ''}
      work={async () => {
        await api('/filters', {
          list,
          value,
          mailboxId: mailboxId ? Number(mailboxId) : null,
        });
        toast.success(words.added);
      }}
      onClose={onClose}
    >
      <Field>
        <FieldLabel htmlFor="filter-value">{words.value}</FieldLabel>
        <Input
          id="filter-value"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={words.valuePlaceholder}
          maxLength={320}
          autoComplete="off"
        />
        <FieldDescription>{words.valueHint}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="filter-list">{words.list}</FieldLabel>
        <NativeSelect
          id="filter-list"
          className="w-full"
          value={list}
          onChange={(event) => setList(event.target.value)}
        >
          <NativeSelectOption value="block">{words.modes.block}</NativeSelectOption>
          <NativeSelectOption value="allow">{words.modes.allow}</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor="filter-mailbox">{words.mailbox}</FieldLabel>
        <NativeSelect
          id="filter-mailbox"
          className="w-full"
          value={mailboxId}
          onChange={(event) => setMailboxId(event.target.value)}
        >
          <NativeSelectOption value="">{words.everyMailbox}</NativeSelectOption>
          {mailboxes.map((mailbox) => (
            <NativeSelectOption key={mailbox.id} value={mailbox.id}>
              {mailbox.address}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
    </Ask>
  );
}
