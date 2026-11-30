import { Router } from 'express';
import { displayName, parseReviewInput } from '../accountRules.js';
import { authenticate, authorizeRoles } from '../auth.js';
import { PRODUCT_SELECT } from '../catalog.js';
import { pool, query, queryOne } from '../db.js';
import { HttpError, idOf } from '../errors.js';
import { parsePaging } from '../validation.js';

export const engagementRouter = Router();

// الأهلية: الزبون استلم هالمنتج (طلب بحالة delivered)
async function hasReceived(userId: number, productId: number): Promise<boolean> {
  const row = await queryOne<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM orders o JOIN order_items oi ON oi.order_id = o.id
       WHERE o.user_id = $1 AND oi.product_id = $2 AND o.status = 'delivered') AS ok`,
    [userId, productId],
  );
  return row?.ok === true;
}

async function assertProduct(id: number, activeOnly: boolean) {
  const row = await queryOne('SELECT id FROM products WHERE id = $1' + (activeOnly ? ' AND active = true' : ''), [id]);
  if (!row) throw new HttpError(404, 'Product not found');
}

// ---------- التقييمات ----------
// عام. الاسم بيظهر مختصر (Lina H.) وما في إيميلات
engagementRouter.get('/products/:id/reviews', async (req, res) => {
  const id = idOf(req.params.id);
  await assertProduct(id, true);
  const { limit, page } = parsePaging({ page: req.query.page, limit: req.query.limit }, 10, 50);

  const groups = await query<{ rating: number; count: number }>(
    'SELECT rating, COUNT(*)::int AS count FROM reviews WHERE product_id = $1 GROUP BY rating',
    [id],
  );
  const distribution: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  let total = 0;
  let sum = 0;
  for (const g of groups) {
    distribution[String(g.rating)] = g.count;
    total += g.count;
    sum += g.rating * g.count;
  }

  const pages = Math.max(1, Math.ceil(total / limit));
  const current = Math.min(page, pages);
  const rows = await query<{ id: number; rating: number; comment: string; createdAt: Date; author: string }>(
    `SELECT r.id, r.rating, r.comment, r.created_at AS "createdAt", u.name AS author
     FROM reviews r JOIN users u ON u.id = r.user_id
     WHERE r.product_id = $1 ORDER BY r.created_at DESC, r.id DESC LIMIT $2 OFFSET $3`,
    [id, limit, (current - 1) * limit],
  );

  res.json({
    items: rows.map((r) => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, author: displayName(r.author) })),
    total,
    page: current,
    pages,
    summary: { average: total > 0 ? Math.round((sum / total) * 10) / 10 : null, count: total, distribution },
  });
});

engagementRouter.get('/products/:id/review-status', authenticate, authorizeRoles('customer'), async (req, res) => {
  const id = idOf(req.params.id);
  const userId = req.user!.user_id;
  const [eligible, review] = await Promise.all([
    hasReceived(userId, id),
    queryOne(
      `SELECT id, rating, comment, created_at AS "createdAt" FROM reviews WHERE user_id = $1 AND product_id = $2`,
      [userId, id],
    ),
  ]);
  res.json({ eligible, review: review ?? null });
});

const REVIEW_COLUMNS = `id, rating, comment, created_at AS "createdAt"`;

engagementRouter.post('/products/:id/review', authenticate, authorizeRoles('customer'), async (req, res) => {
  const id = idOf(req.params.id);
  await assertProduct(id, false);
  const { data, errors } = parseReviewInput(req.body, true);
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);

  const userId = req.user!.user_id;
  if (!(await hasReceived(userId, id))) {
    throw new HttpError(403, 'You can review a product after it has been delivered to you');
  }

  try {
    const created = await queryOne(
      `INSERT INTO reviews (user_id, product_id, rating, comment) VALUES ($1, $2, $3, $4) RETURNING ${REVIEW_COLUMNS}`,
      [userId, id, data.rating, data.comment ?? ''],
    );
    res.status(201).json(created);
  } catch (err) {
    // 23505: عنده تقييم لهالمنتج (القيد UNIQUE بالقاعدة، فحتى الطلبات المتزامنة ما بتمر)
    if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'You have already reviewed this product');
    throw err;
  }
});

engagementRouter.patch('/products/:id/review', authenticate, authorizeRoles('customer'), async (req, res) => {
  const id = idOf(req.params.id);
  const { data, errors } = parseReviewInput(req.body, false);
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);

  const sets: string[] = ['updated_at = now()'];
  const params: unknown[] = [];
  if (data.rating !== undefined) {
    params.push(data.rating);
    sets.push(`rating = $${params.length}`);
  }
  if (data.comment !== undefined) {
    params.push(data.comment);
    sets.push(`comment = $${params.length}`);
  }
  params.push(req.user!.user_id, id);
  const updated = await queryOne(
    `UPDATE reviews SET ${sets.join(', ')} WHERE user_id = $${params.length - 1} AND product_id = $${params.length}
     RETURNING ${REVIEW_COLUMNS}`,
    params,
  );
  if (!updated) throw new HttpError(404, 'Review not found');
  res.json(updated);
});

engagementRouter.delete('/products/:id/review', authenticate, authorizeRoles('customer'), async (req, res) => {
  const result = await pool.query('DELETE FROM reviews WHERE user_id = $1 AND product_id = $2', [
    req.user!.user_id,
    idOf(req.params.id),
  ]);
  if (result.rowCount === 0) throw new HttpError(404, 'Review not found');
  res.status(204).end();
});

// ---------- المفضلة (زبائن) ----------
engagementRouter.get('/wishlist/ids', authenticate, authorizeRoles('customer'), async (req, res) => {
  const rows = await query<{ productId: number }>(
    'SELECT product_id AS "productId" FROM wishlist_items WHERE user_id = $1',
    [req.user!.user_id],
  );
  res.json({ ids: rows.map((r) => r.productId) });
});

engagementRouter.get('/wishlist', authenticate, authorizeRoles('customer'), async (req, res) => {
  res.json(
    await query(
      `${PRODUCT_SELECT} JOIN wishlist_items w ON w.product_id = p.id AND w.user_id = $1
       WHERE p.active = true ORDER BY w.created_at DESC, p.id DESC LIMIT 200`,
      [req.user!.user_id],
    ),
  );
});

// الإضافة والحذف idempotent: تكرار الطلب ما بيعمل ضرر
engagementRouter.put('/wishlist/:productId', authenticate, authorizeRoles('customer'), async (req, res) => {
  const productId = idOf(req.params.productId);
  await assertProduct(productId, true);
  await pool.query('INSERT INTO wishlist_items (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
    req.user!.user_id,
    productId,
  ]);
  res.json({ wished: true });
});

engagementRouter.delete('/wishlist/:productId', authenticate, authorizeRoles('customer'), async (req, res) => {
  await pool.query('DELETE FROM wishlist_items WHERE user_id = $1 AND product_id = $2', [
    req.user!.user_id,
    idOf(req.params.productId),
  ]);
  res.json({ wished: false });
});