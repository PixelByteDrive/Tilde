import type { Notification } from '@tilde/shared';
import { strings } from '@tilde/shared/strings';
import { BellOffIcon } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { chime, choose, turnOn, useChoices, useSupport } from './notify';
import { PageTitle } from './Settings';

const words = strings.notifications;
const KINDS: Notification['kind'][] = ['new', 'answer', 'assigned'];

/** Everyone's own, for the browser they are in. What is chosen holds at once. */
export function NotificationsPage() {
  const { on, kinds, sound } = useChoices();
  const support = useSupport();
  const [asking, setAsking] = useState(false);
  /** The browser was asked, and closed without an answer. */
  const [unanswered, setUnanswered] = useState(false);
  const showing = on && support === 'ready';
  const possible = support === 'ready' || support === 'ask';

  async function toggle(next: boolean) {
    setUnanswered(false);
    if (!next) return choose({ on: false });
    setAsking(true);
    const outcome = await turnOn();
    setAsking(false);
    setUnanswered(outcome === 'ask');
  }

  return (
    <div className="grid gap-6">
      <PageTitle title={strings.settings.notifications}>{words.intro}</PageTitle>
      {!possible && (
        <Alert>
          <BellOffIcon />
          <AlertTitle>{words.problems[support].title}</AlertTitle>
          <AlertDescription>{words.problems[support].detail}</AlertDescription>
        </Alert>
      )}
      <FieldGroup>
        <Field orientation="horizontal" data-disabled={!possible}>
          <FieldContent>
            <FieldLabel htmlFor="notify">{words.turnOn}</FieldLabel>
            {support === 'ask' && (
              <FieldDescription id="notify-hint">{words.turnOnHint}</FieldDescription>
            )}
          </FieldContent>
          <Switch
            id="notify"
            checked={showing}
            disabled={!possible || asking}
            aria-describedby={support === 'ask' ? 'notify-hint' : undefined}
            onCheckedChange={(next) => void toggle(next)}
          />
        </Field>
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {asking ? words.asking : unanswered && words.unanswered}
        </p>
        <Separator />
        <FieldSet disabled={!showing}>
          <FieldLegend variant="label">{words.about}</FieldLegend>
          {KINDS.map((kind) => (
            <Field key={kind} orientation="horizontal" data-disabled={!showing}>
              <Checkbox
                id={`notify-${kind}`}
                checked={kinds[kind]}
                disabled={!showing}
                aria-describedby={`notify-${kind}-hint`}
                onCheckedChange={(value) => choose({ kinds: { ...kinds, [kind]: value === true } })}
              />
              <FieldContent>
                <FieldLabel htmlFor={`notify-${kind}`}>{words.kinds[kind].name}</FieldLabel>
                <FieldDescription id={`notify-${kind}-hint`}>
                  {words.kinds[kind].hint}
                </FieldDescription>
              </FieldContent>
            </Field>
          ))}
        </FieldSet>
        <Separator />
        <Field orientation="horizontal" data-disabled={!showing}>
          <FieldContent>
            <FieldLabel htmlFor="notify-sound">{words.sound}</FieldLabel>
            <FieldDescription id="notify-sound-hint">{words.soundHint}</FieldDescription>
          </FieldContent>
          <Switch
            id="notify-sound"
            checked={sound}
            disabled={!showing}
            aria-describedby="notify-sound-hint"
            onCheckedChange={(next) => {
              choose({ sound: next });
              // So that whoever turns it on knows what to listen for.
              if (next) void chime();
            }}
          />
        </Field>
      </FieldGroup>
      <p className="text-sm text-muted-foreground">{words.limits}</p>
    </div>
  );
}
