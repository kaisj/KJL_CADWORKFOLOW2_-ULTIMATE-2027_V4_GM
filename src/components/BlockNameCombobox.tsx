import type { BlockOption } from '../utils/blockOptions';
import { blockOptionsToTargetOptions } from '../utils/cadPattern';
import { CadTargetCombobox } from './CadTargetCombobox';

interface BlockNameComboboxProps {
  value: string;
  onChange: (next: string) => void;
  options: BlockOption[];
  isLive: boolean;
  connected: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  allowWildcards?: boolean;
  compact?: boolean;
  onRefreshBlocks?: () => Promise<unknown>;
}

export function BlockNameCombobox({
  value,
  onChange,
  options,
  isLive,
  connected,
  disabled = false,
  placeholder = 'Ex: PT-A1, PT-*, *n*…',
  className = '',
  allowWildcards = true,
  compact = false,
  onRefreshBlocks,
}: BlockNameComboboxProps) {
  return (
    <CadTargetCombobox
      kind="block"
      value={value}
      onChange={onChange}
      options={blockOptionsToTargetOptions(options)}
      isLive={isLive}
      connected={connected}
      disabled={disabled}
      placeholder={placeholder}
      className={className}
      allowWildcards={allowWildcards}
      compact={compact}
      onRefresh={onRefreshBlocks}
    />
  );
}
