import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../src/app';
import { pool } from '../../src/db';
import { auth, login, payOrder } from '../helpers';

let admin: string;
const uid = () => randomBytes(3).toString('hex');

beforeAll(async () => {
  admin = await login('admin@example.com', 'Admin123!');
});

afterAll(async () => {
  await pool.end();
});

const register = async (label: string) => {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: `Rev ${label}`, email: `rev-${label}-${uid()}@test.com`, password: 'password123' });
  return { token: res.body.token as string, email: res.body.user.email as string, id: res.body.user.id as number };
};

const product = async (name: string) =>
  (await request(app).post('/api/products').set(auth(admin)).send({ name: `${name} ${uid()}`, category: 'Engagement', price: 10, stock: 100 })).body
    .id as number;

const placeOrder = async (token: string, productId: number) =>
  (await request(app).post('/api/orders').set(auth(token)).send({ address: 'Nablus, Rafidia St', items: [{ productId, quantity: 1 }] })).body.id as number;
const setStatus = (orderId: number, status: string) =>
  request(app).patch(`/api/orders/${orderId}/status`).set(auth(admin)).send({ status });

// الطلب لازم يوصل للزبون عشان يقدر يقيّم
async function deliver(token: string, productId: number) {
  const orderId = await placeOrder(token, productId);
  await payOrder(token, orderId);
  expect((await setStatus(orderId, 'delivered')).status).toBe(200);
}

const status = async (token: string, productId: number) =>
  (await request(app).get(`/api/products/${productId}/review-status`).set(auth(token))).body as {
    eligible: boolean;
    review: { rating: number; comment: string } | null;
  };
const review = (token: string, productId: number, body: object) =>
  request(app).post(`/api/products/${productId}/review`).set(auth(token)).send(body);

describe('who can review', () => {
  it('only lets customers review after the product was delivered', async () => {
    const productId = await product('Eligibility');
    const me = await register('eligible');
    expect((await status(me.token, productId)).eligible).toBe(false);
    expect((await review(me.token, productId, { rating: 5 })).status).toBe(403);

    // طلب غير مدفوع، ثم مدفوع، ثم قيد التجهيز: لسا مش مستلم
    const orderId = await placeOrder(me.token, productId);
    expect((await review(me.token, productId, { rating: 5 })).status).toBe(403);
    await payOrder(me.token, orderId);
    await setStatus(orderId, 'processing');
    expect((await status(me.token, productId)).eligible).toBe(false);

    await setStatus(orderId, 'delivered');
    expect((await status(me.token, productId)).eligible).toBe(true);
    expect((await review(me.token, productId, { rating: 5 })).status).toBe(201);
  });

  it('does not count cancelled orders or other customers\' deliveries', async () => {
    const productId = await product('Cancelled');
    const buyer = await register('buyer');
    const outsider = await register('outsider');
    await deliver(buyer.token, productId);

    expect((await status(outsider.token, productId)).eligible).toBe(false);
    expect((await review(outsider.token, productId, { rating: 1 })).status).toBe(403);

    const canceller = await register('canceller');
    const orderId = await placeOrder(canceller.token, productId);
    await request(app).post(`/api/orders/${orderId}/cancel`).set(auth(canceller.token));
    expect((await review(canceller.token, productId, { rating: 1 })).status).toBe(403);
  });

  it('rejects guests, staff and missing products', async () => {
    const productId = await product('Roles');
    expect((await request(app).post(`/api/products/${productId}/review`).send({ rating: 5 })).status).toBe(401);
    expect((await review(admin, productId, { rating: 5 })).status).toBe(403);
    const me = await register('missing');
    expect((await review(me.token, 99999999, { rating: 5 })).status).toBe(404);
  });
});

describe('one review per customer and product', () => {
  it('creates once, then refuses a second review', async () => {
    const productId = await product('Once');
    const me = await register('once');
    await deliver(me.token, productId);

    const first = await review(me.token, productId, { rating: 4, comment: 'Solid keyboard' });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ rating: 4, comment: 'Solid keyboard' });

    expect((await review(me.token, productId, { rating: 5 })).status).toBe(409);
    const count = await pool.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM reviews WHERE user_id = $1 AND product_id = $2', [me.id, productId]);
    expect(count.rows[0].c).toBe(1);
    expect((await status(me.token, productId)).review).toMatchObject({ rating: 4 });
  });

  it('never stores two reviews under concurrent requests', async () => {
    const productId = await product('Race');
    const me = await register('race');
    await deliver(me.token, productId);

    const results = await Promise.all(Array.from({ length: 5 }, () => review(me.token, productId, { rating: 5 })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it('allows editing and deleting your own review, then reviewing again', async () => {
    const productId = await product('Edit');
    const me = await register('edit');
    await deliver(me.token, productId);
    await review(me.token, productId, { rating: 2, comment: 'meh' });

    const edited = await request(app).patch(`/api/products/${productId}/review`).set(auth(me.token)).send({ rating: 5, comment: 'grew on me' });
    expect(edited.body).toMatchObject({ rating: 5, comment: 'grew on me' });

    expect((await request(app).delete(`/api/products/${productId}/review`).set(auth(me.token))).status).toBe(204);
    expect((await request(app).delete(`/api/products/${productId}/review`).set(auth(me.token))).status).toBe(404);
    expect((await request(app).patch(`/api/products/${productId}/review`).set(auth(me.token)).send({ rating: 3 })).status).toBe(404);
    expect((await review(me.token, productId, { rating: 3 })).status).toBe(201);
  });

  it('validates ratings and comments', async () => {
    const productId = await product('Validation');
    const me = await register('validation');
    await deliver(me.token, productId);
    for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 3.5 }, { rating: '5' }, { rating: 4, comment: 'x'.repeat(1001) }]) {
      expect((await review(me.token, productId, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('stores comments as plain text', async () => {
    const productId = await product('Text');
    const me = await register('text');
    await deliver(me.token, productId);
    const comment = '<script>alert(1)</script> great';
    expect((await review(me.token, productId, { rating: 5, comment })).body.comment).toBe(comment);
  });
});

describe('public reviews', () => {
  it('summarizes ratings, hides emails and paginates', async () => {
    const productId = await product('Public');
    const ratings = [5, 4, 2];
    const customers = [];
    for (const [i, rating] of ratings.entries()) {
      const me = await register(`pub${i}`);
      await deliver(me.token, productId);
      await review(me.token, productId, { rating, comment: `comment ${rating}` });
      customers.push(me);
    }

    const res = await request(app).get(`/api/products/${productId}/reviews`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.summary).toEqual({ average: 3.7, count: 3, distribution: { '1': 0, '2': 1, '3': 0, '4': 1, '5': 1 } });
    expect(res.body.items.map((r: { rating: number }) => r.rating)).toEqual([2, 4, 5]); // الأحدث أول
    expect(res.body.items[0].author).toBe('Rev P.');
    const text = JSON.stringify(res.body);
    for (const c of customers) expect(text).not.toContain(c.email);

    const paged = await request(app).get(`/api/products/${productId}/reviews?limit=2&page=2`);
    expect(paged.body).toMatchObject({ page: 2, pages: 2 });
    expect(paged.body.items).toHaveLength(1);
    expect((await request(app).get(`/api/products/${productId}/reviews?page=99&limit=2`)).body.page).toBe(2);
  });

  it('puts the average rating on the product and in the shop list', async () => {
    const productId = await product('Shown');
    const empty = await request(app).get(`/api/products/${productId}`);
    expect(empty.body).toMatchObject({ ratingAvg: null, ratingCount: 0 });

    const me = await register('shown');
    await deliver(me.token, productId);
    await review(me.token, productId, { rating: 4 });

    const detail = await request(app).get(`/api/products/${productId}`);
    expect(detail.body).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
    const list = await request(app).get('/api/products?category=Engagement&limit=50');
    expect(list.body.items.find((p: { id: number }) => p.id === productId)).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
  });

  it('returns 404 for archived or invalid products', async () => {
    expect((await request(app).get('/api/products/99999999/reviews')).status).toBe(404);
    expect((await request(app).get('/api/products/abc/reviews')).status).toBe(404);
  });
});

describe('wishlist', () => {
  const ids = async (token: string) => (await request(app).get('/api/wishlist/ids').set(auth(token))).body.ids as number[];

  it('adds and removes products, safely repeated', async () => {
    const a = await product('Wish A');
    const b = await product('Wish B');
    const me = await register('wish');

    expect((await request(app).put(`/api/wishlist/${a}`).set(auth(me.token))).body).toEqual({ wished: true });
    expect((await request(app).put(`/api/wishlist/${a}`).set(auth(me.token))).status).toBe(200); // مكرر
    await request(app).put(`/api/wishlist/${b}`).set(auth(me.token));
    expect((await ids(me.token)).sort()).toEqual([a, b].sort());

    const list = await request(app).get('/api/wishlist').set(auth(me.token));
    expect(list.body.map((p: { id: number }) => p.id)).toEqual([b, a]); // الأحدث أول
    expect(list.body[0]).toHaveProperty('ratingAvg');

    expect((await request(app).delete(`/api/wishlist/${a}`).set(auth(me.token))).body).toEqual({ wished: false });
    expect((await request(app).delete(`/api/wishlist/${a}`).set(auth(me.token))).status).toBe(200); // مكرر
    expect(await ids(me.token)).toEqual([b]);
  });

  it('keeps each customer\'s list private and hides archived products', async () => {
    const a = await product('Wish C');
    const mine = await register('mine');
    const other = await register('other-wish');
    await request(app).put(`/api/wishlist/${a}`).set(auth(mine.token));
    expect(await ids(other.token)).toEqual([]);

    await request(app).patch(`/api/products/${a}`).set(auth(admin)).send({ active: false });
    expect((await request(app).get('/api/wishlist').set(auth(mine.token))).body).toEqual([]);
    expect((await request(app).put(`/api/wishlist/${a}`).set(auth(other.token))).status).toBe(404);
  });

  it('is for signed-in customers only', async () => {
    const a = await product('Wish D');
    expect((await request(app).get('/api/wishlist/ids')).status).toBe(401);
    expect((await request(app).put(`/api/wishlist/${a}`).set(auth(admin))).status).toBe(403);
    const me = await register('badid');
    expect((await request(app).put('/api/wishlist/99999999').set(auth(me.token))).status).toBe(404);
    expect((await request(app).put('/api/wishlist/abc').set(auth(me.token))).status).toBe(404);
  });
});