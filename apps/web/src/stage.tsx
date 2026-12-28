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
import { strings } from '@tilde/shared/strings';

const LOOKS = {
  new: [strings.stage.new, SparkleIcon, 'info'],
  replied: [strings.stage.replied, ReplyIcon, 'success'],
  waiting: [strings.stage.waiting, MessageCircleMoreIcon, 'warning'],
  closed: [strings.status.closed, CircleCheckIcon, 'success'],
  snoozed: [strings.status.snoozed, AlarmClockIcon, 'muted'],
  spam: [strings.status.spam, BanIcon, 'danger'],
  trash: [strings.status.trash, Trash2Icon, 'muted'],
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
