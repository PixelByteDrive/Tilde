import { Alert, AlertDescription } from '@/components/ui/alert';

/** What went wrong, where it went wrong. Nothing when all is well. */
export function Problem({ error }: { error?: Error | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{error.message}</AlertDescription>
    </Alert>
  );
}
