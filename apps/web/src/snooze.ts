import { strings } from '@tilde/shared/strings';
/** Minutes from now until 9 in the morning, `days` from today. */
function untilMorning(days: number) {
  const then = new Date();
  then.setDate(then.getDate() + days);
  then.setHours(9, 0, 0, 0);
  return Math.ceil((then.getTime() - Date.now()) / 60_000);
}

/** The times offered wherever a ticket can be snoozed. Minutes are worked out when chosen. */
export const SNOOZES = [
  { label: strings.snooze.threeHours, minutes: () => 180 },
  { label: strings.snooze.tomorrow, minutes: () => untilMorning(1) },
  { label: strings.snooze.nextWeek, minutes: () => untilMorning(7) },
];
