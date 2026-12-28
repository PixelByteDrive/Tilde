import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { strings } from '@tilde/shared/strings';

/** One of a list. Until something is chosen the form cannot be sent, unless `optional`. */
export function Pick({
  label,
  value,
  onChange,
  options,
  empty = strings.automation.choose,
  optional,
  className = 'w-full sm:w-56',
}: {
  /** Read out by screen readers. */
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  options: [value: string | number, name: string][];
  empty?: string;
  optional?: boolean;
  className?: string;
}) {
  return (
    <NativeSelect
      className={className}
      aria-label={label}
      value={value}
      required={!optional}
      onChange={(event) => onChange(event.target.value)}
    >
      <NativeSelectOption value="">{empty}</NativeSelectOption>
      {options.map(([id, name]) => (
        <NativeSelectOption key={id} value={id}>
          {name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
