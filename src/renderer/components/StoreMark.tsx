import { STORE_META, type StoreMeta } from '../../shared/stores';
import type { StoreId } from '../../shared/types';

interface StoreMarkProps {
  store: StoreId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

export function StoreMark({ store, size = 'md', className }: StoreMarkProps) {
  const meta: StoreMeta = STORE_META[store];
  return (
    <span
      className={`store-mark store-mark-${store} store-mark-${size}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      {meta.monogram}
    </span>
  );
}
