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
import { Badge } from '@/components/ui/badge';

const LOOKS = {
  new: ['New ticket', SparkleIcon, 'info'],
  replied: ['Response', ReplyIcon, 'success'],
  waiting: ['Follow up', MessageCircleMoreIcon, 'warning'],
  closed: ['Resolved', CircleCheckIcon, 'success'],
  snoozed: ['Snoozed', AlarmClockIcon, 'muted'],
  spam: ['Spam', BanIcon, 'danger'],
  trash: ['Trash', Trash2Icon, 'muted'],
} as const;

/** How a ticket stands, in words, an icon and a colour. Only an open ticket has a stage. */
export function StageBadge({ status, stage }: { status: Status; stage: Stage }) {
  const [label, Icon, variant] = LOOKS[status === 'open' ? stage : status];
  return (
    <Badge variant={variant}>
      <Icon />
      {label}
    </Badge>
  );
}
