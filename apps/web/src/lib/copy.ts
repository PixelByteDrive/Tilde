import { strings } from '@tilde/shared/strings';
import { toast } from 'sonner';

/** Puts text on the clipboard and says so. `byHand` is what to do instead if it cannot. */
export async function copy(text: string, byHand?: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(strings.copy.copied);
  } catch {
    toast.error(strings.copy.failed, { description: byHand });
  }
}
