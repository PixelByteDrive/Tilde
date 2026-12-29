import { useQuery } from '@tanstack/react-query';
import { strings } from '@tilde/shared/strings';
import { useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api } from './api';
import { Ask } from './Ask';

const words = strings.bulk.tagging;

/** Adds a tag to several tickets, or takes one off. */
export function TagMany({
  count,
  work,
  onClose,
}: {
  count: number;
  work: (done: 'tagged' | 'untagged', action: { type: string; tag: string }) => Promise<unknown>;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(true);
  const tags = useQuery({
    queryKey: ['tags'],
    queryFn: () => api<{ items: { id: number; name: string }[] }>('/tags?limit=200'),
  });
  return (
    <Ask
      title={words.title(count)}
      description={words.description}
      submit={adding ? words.add : words.remove}
      ready={count > 0}
      work={({ tag }) =>
        work(adding ? 'tagged' : 'untagged', {
          type: adding ? 'add_tag' : 'remove_tag',
          tag: String(tag),
        })
      }
      onClose={onClose}
    >
      <ToggleGroup
        type="single"
        size="sm"
        value={adding ? 'add' : 'remove'}
        aria-label={words.what}
        onValueChange={(next) => next && setAdding(next === 'add')}
      >
        <ToggleGroupItem value="add">{words.addShort}</ToggleGroupItem>
        <ToggleGroupItem value="remove">{words.removeShort}</ToggleGroupItem>
      </ToggleGroup>
      <Field>
        <FieldLabel htmlFor="tag-many">{words.tag}</FieldLabel>
        <Input
          id="tag-many"
          name="tag"
          list="known-tags"
          maxLength={100}
          pattern=".*\S.*"
          autoComplete="off"
          autoFocus
          required
        />
        {/* What there is already, offered while typing. */}
        <datalist id="known-tags">
          {tags.data?.items.map((tag) => (
            <option key={tag.id} value={tag.name} />
          ))}
        </datalist>
      </Field>
    </Ask>
  );
}
