import { createContext } from 'react';

export interface WishlistState {
  has: (productId: number) => boolean;
  toggle: (productId: number) => Promise<void>;
  count: number;
  ready: boolean; // انحملت قائمة الزبون من السيرفر
}

export const WishlistContext = createContext<WishlistState | null>(null);