import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ProductCard } from '../components/ProductCard';
import { useWishlist } from '../wishlist/useWishlist';
import type { Product } from '../types';

export default function WishlistPage() {
  const { has, ready } = useWishlist();
  const [items, setItems] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<Product[]>('/wishlist', controller.signal)
      .then(setItems)
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setError(err.message);
      });
    return () => controller.abort();
  }, []);

  // لما الزبون يشيل منتج بالقلب بيختفي فورًا من الصفحة
  const visible = items === null ? null : ready ? items.filter((p) => has(p.id)) : items;

  return (
    <>
      <h1 className="page-title">Your wishlist</h1>
      {error && <p className="alert-error" role="alert">{error}</p>}
      {visible === null && !error && <p className="muted">Loading…</p>}
      {visible && visible.length === 0 && (
        <div className="card" style={{ textAlign: 'center' }}>
          <p className="muted">Nothing saved yet. Tap the heart on a product to keep it here.</p>
          <Link to="/shop" className="btn btn-primary">Browse the shop</Link>
        </div>
      )}
      {visible && visible.length > 0 && (
        <div className="grid">
          {visible.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </>
  );
}