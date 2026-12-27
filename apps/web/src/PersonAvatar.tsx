import { Avatar, AvatarFallback } from '@/components/ui/avatar';

/** The first letters of the first and last words. */
function initials(name: string) {
  const words = name.split(/[\s@._-]+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0]!, words.at(-1)!] : words;
  return picked.map((word) => [...word][0]!.toUpperCase()).join('');
}

/** IMAP and SMTP carry no profile pictures, so this is always initials for now. */
export function PersonAvatar({ name }: { name: string }) {
  return (
    <Avatar aria-hidden="true">
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}
