import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldGroup } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { strings } from '@tilde/shared/strings';
import { useChange } from './api';
import { Problem } from './Problem';

/** A question with one answer to send. It closes once that worked. */
export function Ask({
  title,
  description,
  submit,
  destructive,
  ready = true,
  className,
  work,
  onClose,
  children,
}: {
  title: string;
  description: string;
  submit: string;
  destructive?: boolean;
  /** Whether there is an answer to send yet. */
  ready?: boolean;
  className?: string;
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
      <DialogContent className={className}>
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
                disabled={!ready || change.isPending}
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
