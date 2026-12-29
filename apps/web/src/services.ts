import { CloudIcon, MailIcon, SendIcon, ServerIcon, StampIcon } from 'lucide-react';
import type { ComponentType, SVGProps } from 'react';
import { strings } from '@tilde/shared/strings';
import { GoogleIcon, MicrosoftIcon, ResendIcon } from './BrandIcons';

export interface Service {
  /** The mailbox's transport type. */
  type: keyof typeof strings.services;
  name: string;
  detail: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const service = (type: Service['type'], icon: Service['icon']) => ({
  type,
  icon,
  ...strings.services[type],
});

export const SERVICES: Service[] = [
  service('resend', ResendIcon),
  service('smtp-imap', ServerIcon),
  service('microsoft', MicrosoftIcon),
  service('gmail', GoogleIcon),
  service('postmark', StampIcon),
  service('mailgun', SendIcon),
  service('ses', CloudIcon),
];

export const serviceOf = (type: string) => SERVICES.find((s) => s.type === type);
export const iconOf = (type: string) => serviceOf(type)?.icon ?? MailIcon;
