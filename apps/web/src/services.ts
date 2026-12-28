import { MailIcon, ServerIcon } from 'lucide-react';
import type { ComponentType, SVGProps } from 'react';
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
    name: 'Resend',
    detail: 'An API key and one DNS record',
    icon: ResendIcon,
  },
  {
    type: 'smtp-imap',
    name: 'IMAP and SMTP',
    detail: 'Any mailbox with a password or app password',
    icon: ServerIcon,
  },
  {
    type: 'microsoft',
    name: 'Microsoft 365',
    detail: 'Sign in with Microsoft',
    icon: MicrosoftIcon,
    later: true,
  },
  {
    type: 'google',
    name: 'Google Workspace and Gmail',
    detail: 'Sign in with Google',
    icon: GoogleIcon,
    later: true,
  },
];

export const serviceOf = (type: string) => SERVICES.find((s) => s.type === type);
export const iconOf = (type: string) => serviceOf(type)?.icon ?? MailIcon;
