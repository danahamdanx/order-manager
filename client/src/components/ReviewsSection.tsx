import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth/useAuth';
import { formatDate } from '../lib/format';
import type { ReviewsPage, ReviewStatus } from '../types';
import { Pagination } from './Pagination';
import { StarInput, Stars } from './Stars';

const PAGE_SIZE = 5;

interface FormProps {
  productId: number;
  initial: { rating: number; comment: string } | null;
  onSaved: () => void;
  onCancel?: () => void;
}

function ReviewForm({ productId, initial, onSaved, onCancel }: FormProps) {
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [comment, setComment] = useState(initial?.comment ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (rating < 1) {
      setError('Choose a rating from 1 to 5 stars.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body = { rating, comment: comment.trim() };
      if (initial) await api.patch(`/products/${productId}/review`, body);
      else await api.post(`/products/${productId}/review`, body);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? [err.message, ...err.details].join(': ') : 'Something went wrong');
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="review-form" noValidate>
      <StarInput value={rating} onChange={setRating} disabled={saving} />
      <div className="field">
        <label htmlFor="review-comment">Your review (optional)</label>
        <textarea id="review-comment" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
        <span className="muted small">{comment.length}/1000</span>
      </div>
      {error && <p className="alert-error" role="alert">{error}</p>}
      <div className="row-gap">
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : initial ? 'Save changes' : 'Post review'}
        </button>
        {onCancel && (
          <button className="btn btn-secondary" type="button" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function ReviewsSection({ productId, onChanged }: { productId: number; onChanged: () => void }) {
  const { user } = useAuth();
  const isCustomer = user?.role === 'customer';
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [reviews, setReviews] = useState<ReviewsPage | null>(null);
  const [status, setStatus] = useState<ReviewStatus | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<ReviewsPage>(`/products/${productId}/reviews?page=${page}&limit=${PAGE_SIZE}`, controller.signal)
      .then(setReviews)
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setError(err.message);
      });
    return () => controller.abort();
  }, [productId, page, version]);

  useEffect(() => {
    if (!isCustomer) return;
    let active = true;
    api
      .get<ReviewStatus>(`/products/${productId}/review-status`)
      .then((result) => {
        if (active) setStatus(result);
      })
      .catch(() => {
        // بنخفي الفورم إذا فشل
      });
    return () => {
      active = false;
    };
  }, [productId, isCustomer, version]);

  function changed() {
    setVersion((v) => v + 1);
    setEditing(false);
    onChanged();
  }

  async function remove() {
    if (!window.confirm('Delete your review?')) return;
    try {
      await api.delete(`/products/${productId}/review`);
      changed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the review');
    }
  }

  const mine = isCustomer ? status : null;
  const summary = reviews?.summary;

  return (
    <section className="reviews card" aria-label="Customer reviews">
      <h2>Customer reviews</h2>
      {error && <p className="alert-error" role="alert">{error}</p>}

      {summary && summary.count > 0 ? (
        <div className="review-summary">
          <div>
            <strong className="avg">{summary.average}</strong>
            <Stars value={summary.average ?? 0} />
            <p className="muted small">{summary.count} {summary.count === 1 ? 'review' : 'reviews'}</p>
          </div>
          <div className="dist">
            {[5, 4, 3, 2, 1].map((n) => (
              <div className="dist-row" key={n}>
                <span>{n} <i className="ti ti-star-filled" aria-hidden="true" /></span>
                <div className="bar-track"><i style={{ width: `${(summary.distribution[String(n)] / summary.count) * 100}%` }} /></div>
                <span className="muted small">{summary.distribution[String(n)]}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        reviews && <p className="muted">No reviews yet.</p>
      )}

      {isCustomer && mine && (
        <div className="my-review">
          {mine.review && !editing ? (
            <>
              <h3>Your review</h3>
              <Stars value={mine.review.rating} />
              {mine.review.comment && <p>{mine.review.comment}</p>}
              <div className="row-gap">
                <button className="link-btn link-brand" onClick={() => setEditing(true)}>Edit</button>
                <button className="link-btn" onClick={remove}>Delete</button>
              </div>
            </>
          ) : mine.review || mine.eligible ? (
            <>
              <h3>{mine.review ? 'Edit your review' : 'Write a review'}</h3>
              <ReviewForm
                productId={productId}
                initial={mine.review}
                onSaved={changed}
                onCancel={mine.review ? () => setEditing(false) : undefined}
              />
            </>
          ) : (
            <p className="muted">You can review this product after it has been delivered to you.</p>
          )}
        </div>
      )}
      {!user && (
        <p className="muted">
          <Link to="/login">Sign in</Link> to review products you have received.
        </p>
      )}

      {reviews && reviews.items.length > 0 && (
        <ul className="review-list">
          {reviews.items.map((r) => (
            <li key={r.id}>
              <div className="review-head">
                <Stars value={r.rating} />
                <strong>{r.author}</strong>
                <span className="muted small">{formatDate(r.createdAt)}</span>
              </div>
              {r.comment && <p>{r.comment}</p>}
            </li>
          ))}
        </ul>
      )}
      {reviews && reviews.pages > 1 && (
        <Pagination page={reviews.page} pages={reviews.pages} total={reviews.total} pageSize={PAGE_SIZE} onChange={setPage} />
      )}
    </section>
  );
}