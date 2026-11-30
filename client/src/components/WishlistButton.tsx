import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { useWishlist } from '../wishlist/useWishlist';

export function WishlistButton({ productId, name }: { productId: number; name: string }) {
  const { user } = useAuth();
  const { has, toggle } = useWishlist();

  if (!user) {
    return (
      <Link to="/login" state={{ from: '/wishlist' }} className="heart" aria-label={`Sign in to save ${name}`}>
        <i className="ti ti-heart" aria-hidden="true" />
      </Link>
    );
  }
  if (user.role !== 'customer') return null;

  const wished = has(productId);
  return (
    <button
      type="button"
      className={`heart ${wished ? 'on' : ''}`}
      aria-pressed={wished}
      aria-label={wished ? `Remove ${name} from your wishlist` : `Add ${name} to your wishlist`}
      onClick={() => void toggle(productId)}
    >
      <i className={`ti ${wished ? 'ti-heart-filled' : 'ti-heart'}`} aria-hidden="true" />
    </button>
  );
}