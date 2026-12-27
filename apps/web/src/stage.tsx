import type { Stage, Status } from '@tilde/shared';
import {
  AlarmClockIcon,
  BanIcon,
  CircleCheckIcon,
  MessageCircleMoreIcon,
  ReplyIcon,
  SparkleIcon,
  Trash2Icon,
} from 'lucide-react';

const GREEN = 'text-green-700 dark:text-green-400';

const LOOKS = {
  new: ['New ticket', SparkleIcon, 'text-blue-600 dark:text-blue-400'],
  responded: ['Response', ReplyIcon, GREEN],
  followup: ['Follow up', MessageCircleMoreIcon, 'text-amber-700 dark:text-yellow-400'],
  closed: ['Resolved', CircleCheckIcon, GREEN],
  snoozed: ['Snoozed', AlarmClockIcon, 'text-muted-foreground'],
  spam: ['Spam', BanIcon, 'text-destructive'],
  trash: ['Trash', Trash2Icon, 'text-muted-foreground'],
} as const;

/** How a ticket stands, in words, an icon and a colour. Only an open ticket has a stage. */
export function StageBadge({ status, stage }: { status: Status; stage: Stage }) {
  const [label, Icon, color] = LOOKS[status === 'open' ? stage : status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${color}`}>
      <Icon className="size-3.5" />
      {label}
    </span>
  );
}
