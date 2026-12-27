import { useQuery } from '@tanstack/react-query';
import type { Card, Conversation, Page } from '@tilde/shared';
import type { FormEvent } from 'react';
import { ago, api, useChange } from './api';

/** Reads a small form's fields and empties it. */
function fields(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
  event.currentTarget.reset();
  return values;
}

export function Sidebar({ ticket }: { ticket: Conversation }) {
  const { customer, id } = ticket;
  const history = useQuery({
    queryKey: ['history', customer.id],
    queryFn: () => api<Page<Card>>(`/conversations?customerId=${customer.id}&limit=20`),
  });
  const tag = useChange((action: { type: string; tag: string }) =>
    api(`/conversations/${id}/actions`, { actions: [action] }),
  );
  const field = useChange((customFields: Record<string, string>) =>
    api(`/customers/${customer.id}`, { customFields }, 'PATCH'),
  );
  const others = history.data?.items.filter((card) => card.id !== id) ?? [];

  return (
    <aside className="sidebar">
      <h3>{customer.name ?? 'Customer'}</h3>
      <p className="muted">{customer.primaryEmail}</p>

      <h4>Details</h4>
      <dl>
        {Object.entries(customer.customFields).map(([name, value]) => (
          <div key={name}>
            <dt className="muted">{name}</dt>
            <dd>{String(value)}</dd>
          </div>
        ))}
      </dl>
      <form
        onSubmit={(event) => {
          const { name, value } = fields(event);
          field.mutate({ [name!]: value! });
        }}
      >
        <input name="name" placeholder="Field" aria-label="Field name" required maxLength={50} />
        <input name="value" placeholder="Value" aria-label="Field value" required />
        <button>Save</button>
      </form>

      <h4>Tags</h4>
      {ticket.tags.map((name) => (
        <button
          key={name}
          className="tag"
          aria-label={`Remove tag ${name}`}
          onClick={() => tag.mutate({ type: 'remove_tag', tag: name })}
        >
          {name} ×
        </button>
      ))}
      <form onSubmit={(event) => tag.mutate({ type: 'add_tag', tag: fields(event).tag! })}>
        <input name="tag" placeholder="Add a tag" aria-label="Add a tag" required />
      </form>
      {(tag.error ?? field.error) && <p className="error">{(tag.error ?? field.error)!.message}</p>}

      <h4>Other tickets</h4>
      {others.map((card) => (
        <a key={card.id} className="past" href={`#${card.id}`}>
          <span>{card.subject}</span>
          <span className="muted">
            {card.status} · {ago(card.activity)}
          </span>
        </a>
      ))}
      {history.isSuccess && others.length === 0 && <p className="muted">None.</p>}
    </aside>
  );
}
