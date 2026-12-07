import { useSyncExternalStore } from 'react';

// Tablets and desktops (768px and up) get the side-navigation layout. Phones keep their own screens.
const query = typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)') : null;

export function useWide(): boolean {
    return useSyncExternalStore(
        cb => { query?.addEventListener('change', cb); return () => query?.removeEventListener('change', cb); },
        () => !!query?.matches,
        () => false,
    );
}
