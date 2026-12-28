import { MailIcon, ServerIcon } from 'lucide-react';
import type { ComponentType, SVGProps } from 'react';
import { strings } from '@tilde/shared/strings';
import { GoogleIcon, MicrosoftIcon, ResendIcon } from './BrandIcons';

export interface Service {
  /** The mailbox's transport type. */
  type: string;
  name: string;
  detail: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Not built yet. */
  later?: boolean;
}

export const SERVICES: Service[] = [
  {
    type: 'resend',
    ...strings.services.resend,
    icon: ResendIcon,
  },
  {
    type: 'smtp-imap',
    ...strings.services.smtpImap,
    icon: ServerIcon,
  },
  {
    type: 'microsoft',
    ...strings.services.microsoft,
    icon: MicrosoftIcon,
    later: true,
  },
  {
    type: 'google',
    ...strings.services.google,
    icon: GoogleIcon,
    later: true,
  },
];

export const serviceOf = (type: string) => SERVICES.find((s) => s.type === type);
export const iconOf = (type: string) => serviceOf(type)?.icon ?? MailIcon;
