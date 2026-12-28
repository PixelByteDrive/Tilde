import { isAddress } from '@tilde/shared/addresses';
import { cn } from 'cn';
import { XIcon } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { FieldError } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { strings } from '@tilde/shared/strings';
import { add, FIELDS, type RecipientField, type Recipients } from './recipients';

interface Props {
  value: Recipients;
  onChange: (next: Recipients) => void;
  autoFocus?: boolean;
}

/** Who a message goes to: To and Cc, and Bcc once it is asked for or used. */
export function RecipientFields({ value, onChange, autoFocus }: Props) {
  const [bcc, setBcc] = useState(false);
  // Chips come and go without the focus moving, so a screen reader is told.
  const [news, setNews] = useState('');
  const withBcc = bcc || value.bcc.length > 0 || value.typed.bcc !== '';
  return (
    <div className="grid gap-1.5">
      {FIELDS.filter((field) => field !== 'bcc' || withBcc).map((field) => (
        <AddressField
          key={field}
          field={field}
          value={value}
          onChange={onChange}
          onNews={setNews}
          autoFocus={field === 'bcc' ? bcc : field === 'to' && autoFocus}
          onBcc={field === 'cc' && !withBcc ? () => setBcc(true) : undefined}
        />
      ))}
      <span role="status" className="sr-only">
        {news}
      </span>
    </div>
  );
}

interface FieldProps extends Props {
  field: RecipientField;
  onNews: (news: string) => void;
  /** Shows a button that adds the Bcc box. */
  onBcc?: () => void;
}

function AddressField({ field, value, onChange, onNews, onBcc, autoFocus }: FieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // Text is only called wrong once it has been left or entered, not while it is typed.
  const [refused, setRefused] = useState('');
  const typed = value.typed[field];
  const empty = value[field].length === 0;
  const wrong = typed !== '' && typed === refused;

  function commit(text = typed) {
    if (!text.trim()) return;
    const { next, added, rest } = add(value, field, text);
    onChange(next);
    setRefused(rest);
    if (added.length > 0) onNews(strings.recipients.added(added.join(', ')));
  }

  function remove(address: string) {
    onChange({ ...value, [field]: value[field].filter((a) => a !== address) });
    onNews(strings.recipients.removed(address));
    input.current?.focus();
  }

  function type(text: string) {
    // A comma, or a space after a whole address, means the next one is coming.
    if (/[,;]/.test(text) || (/\s$/.test(text) && isAddress(text.trim()))) commit(text);
    else onChange({ ...value, typed: { ...value.typed, [field]: text } });
  }

  function pressed(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      // In a form this would send the message.
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && typed === '' && !empty) {
      event.preventDefault();
      remove(value[field].at(-1)!);
    }
  }

  return (
    <div className="grid gap-1">
      <InputGroup className="h-auto min-h-8 items-start">
        <InputGroupAddon className="h-7.5 w-11 shrink-0 justify-start py-0">
          <label htmlFor={id}>{strings.recipients[field]}</label>
        </InputGroupAddon>
        <div
          className="flex max-h-24 min-w-0 flex-1 cursor-text flex-wrap items-center gap-1 overflow-y-auto py-0.75"
          onClick={(event) => event.target === event.currentTarget && input.current?.focus()}
        >
          {value[field].map((address) => (
            <Badge key={address} variant="secondary" className="h-6 max-w-full gap-0 pr-0">
              <span className="truncate" title={address}>
                {address}
              </span>
              <button
                type="button"
                className="flex h-full w-6 shrink-0 items-center justify-center rounded-full outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={strings.recipients.remove(address, strings.recipients[field])}
                onClick={() => remove(address)}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
          <InputGroupInput
            ref={input}
            id={id}
            // Takes what is left of the line, and a line of its own only once it is typed in.
            className={cn('h-6 basis-0 px-1', typed || empty ? 'min-w-36' : 'min-w-4')}
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={autoFocus}
            placeholder={field === 'to' && empty ? strings.recipients.placeholder : undefined}
            aria-invalid={wrong}
            aria-describedby={wrong ? `${id}-wrong` : undefined}
            value={typed}
            onChange={(event) => type(event.target.value)}
            onKeyDown={pressed}
            onBlur={() => commit()}
          />
        </div>
        {onBcc && (
          <InputGroupAddon align="inline-end" className="h-7.5 py-0">
            <InputGroupButton aria-label={strings.recipients.addBcc} onClick={onBcc}>
              {strings.recipients.bcc}
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      {wrong && (
        <FieldError id={`${id}-wrong`} className="text-xs">
          {strings.recipients.invalid(typed)}
        </FieldError>
      )}
    </div>
  );
}
