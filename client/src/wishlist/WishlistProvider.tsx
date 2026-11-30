import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { useAuth } from '../auth/useAuth';
import { WishlistContext } from './context';
import type { WishlistState } from './context';

const EMPTY = new Set<number>();

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.role === 'customer' ? user.id : null;
  // بنحفظ صاحب القائمة، فإذا تبدّل المستخدم ما بتظهر قائمة الزبون السابق
  const [state, setState] = useState<{ owner: number | null; ids: Set<number> }>({ owner: null, ids: EMPTY });
  const ready = userId !== null && state.owner === userId;
  const ids = ready ? state.ids : EMPTY;

  useEffect(() => {
    if (userId === null) return;
    let active = true;
    api
      .get<{ ids: number[] }>('/wishlist/ids')
      .then((result) => {
        if (active) setState({ owner: userId, ids: new Set(result.ids) });
      })
      .catch(() => {
        // المفضلة اختيارية
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const toggle = useCallback(
    async (productId: number) => {
      if (userId === null) return;
      const wished = ids.has(productId);
      const apply = (on: boolean) =>
        setState((prev) => {
          const next = new Set(prev.owner === userId ? prev.ids : []);
          if (on) next.add(productId);
          else next.delete(productId);
          return { owner: userId, ids: next };
        });

      apply(!wished); // فورًا، وبنرجّع إذا فشل الطلب
      try {
        if (wished) await api.delete(`/wishlist/${productId}`);
        else await api.put(`/wishlist/${productId}`);
      } catch {
        apply(wished);
      }
    },
    [userId, ids],
  );

  const value = useMemo<WishlistState>(
    () => ({ has: (productId) => ids.has(productId), toggle, count: ids.size, ready }),
    [ids, toggle, ready],
  );
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}