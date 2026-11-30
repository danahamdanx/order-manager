import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { parseAddressInput, parseProfile, validatePassword } from '../accountRules.js';
import { authenticate, authorizeRoles } from '../auth.js';
import { pool, query, queryOne, withTransaction } from '../db.js';
import { HttpError, idOf } from '../errors.js';

export const accountRouter = Router();

const PROFILE_SELECT = `SELECT id, name, email, phone, role, created_at AS "createdAt" FROM users WHERE id = $1`;
const ADDRESS_COLUMNS = `id, label, address, is_default AS "isDefault", created_at AS "createdAt"`;
const MAX_ADDRESSES = 10;

// ---------- الملف الشخصي (كل الأدوار) ----------
accountRouter.get('/profile', authenticate, async (req, res) => {
  res.json(await queryOne(PROFILE_SELECT, [req.user!.user_id]));
});

// الإيميل والدور ما بيتغيروا من هون (بنقرأ بس name و phone)
accountRouter.patch('/profile', authenticate, async (req, res) => {
  const { data, errors } = parseProfile(req.body);
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);

  const sets: string[] = [];
  const params: unknown[] = [];
  if (data.name !== undefined) {
    params.push(data.name);
    sets.push(`name = $${params.length}`);
  }
  if (data.phone !== undefined) {
    params.push(data.phone);
    sets.push(`phone = $${params.length}`);
  }
  params.push(req.user!.user_id);
  await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  res.json(await queryOne(PROFILE_SELECT, [req.user!.user_id]));
});

accountRouter.post('/profile/password', authenticate, async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  const errors: string[] = [];
  if (typeof currentPassword !== 'string' || !currentPassword) errors.push('currentPassword is required');
  const problem = validatePassword(newPassword);
  if (problem) errors.push(problem);
  else if (currentPassword === newPassword) errors.push('the new password must be different from the current one');
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);

  const user = await queryOne<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
    req.user!.user_id,
  ]);
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
    throw new HttpError(400, 'Validation failed', ['currentPassword is incorrect']);
  }

  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
    await bcrypt.hash(newPassword, 10),
    req.user!.user_id,
  ]);
  res.status(204).end();
});

// ---------- العناوين المحفوظة (زبائن) ----------
accountRouter.get('/addresses', authenticate, authorizeRoles('customer'), async (req, res) => {
  res.json(
    await query(`SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, id DESC`, [
      req.user!.user_id,
    ]),
  );
});

accountRouter.post('/addresses', authenticate, authorizeRoles('customer'), async (req, res) => {
  const { data, errors } = parseAddressInput(req.body, true);
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);
  const userId = req.user!.user_id;

  const created = await withTransaction(async (client) => {
    // قفل صف الزبون: طلبات متزامنة ما بتقدر تتخطى الحد أو تعمل عنوانين افتراضيين
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const counted = await client.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM addresses WHERE user_id = $1', [userId]);
    const count = counted.rows[0].c;
    if (count >= MAX_ADDRESSES) throw new HttpError(409, `You can save up to ${MAX_ADDRESSES} addresses`);

    const makeDefault = data.isDefault === true || count === 0; // أول عنوان بيصير افتراضي
    if (makeDefault) await client.query('UPDATE addresses SET is_default = false WHERE user_id = $1', [userId]);

    const inserted = await client.query(
      `INSERT INTO addresses (user_id, label, address, is_default) VALUES ($1, $2, $3, $4) RETURNING ${ADDRESS_COLUMNS}`,
      [userId, data.label, data.address, makeDefault],
    );
    return inserted.rows[0];
  });
  res.status(201).json(created);
});

accountRouter.patch('/addresses/:id', authenticate, authorizeRoles('customer'), async (req, res) => {
  const id = idOf(req.params.id);
  const { data, errors } = parseAddressInput(req.body, false);
  if (errors.length) throw new HttpError(400, 'Validation failed', errors);
  const userId = req.user!.user_id;

  const updated = await withTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const found = await client.query<{ is_default: boolean }>(
      'SELECT is_default FROM addresses WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    if (!found.rows[0]) throw new HttpError(404, 'Address not found');
    // بنغيّر الافتراضي باختيار عنوان ثاني، فما بيصير زبون بلا افتراضي بالغلط
    if (data.isDefault === false && found.rows[0].is_default) {
      throw new HttpError(409, 'Choose another address as the default instead');
    }

    if (data.isDefault === true) await client.query('UPDATE addresses SET is_default = false WHERE user_id = $1', [userId]);

    const sets: string[] = [];
    const params: unknown[] = [];
    const add = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (data.label !== undefined) add('label', data.label);
    if (data.address !== undefined) add('address', data.address);
    if (data.isDefault === true) add('is_default', true);
    if (sets.length > 0) {
      params.push(id, userId);
      await client.query(
        `UPDATE addresses SET ${sets.join(', ')} WHERE id = $${params.length - 1} AND user_id = $${params.length}`,
        params,
      );
    }
    const row = await client.query(`SELECT ${ADDRESS_COLUMNS} FROM addresses WHERE id = $1`, [id]);
    return row.rows[0];
  });
  res.json(updated);
});

accountRouter.delete('/addresses/:id', authenticate, authorizeRoles('customer'), async (req, res) => {
  const id = idOf(req.params.id);
  const userId = req.user!.user_id;

  await withTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const removed = await client.query<{ is_default: boolean }>(
      'DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING is_default',
      [id, userId],
    );
    if (!removed.rows[0]) throw new HttpError(404, 'Address not found');
    // إذا انحذف الافتراضي، أحدث عنوان باقي بيصير الافتراضي
    if (removed.rows[0].is_default) {
      await client.query(
        `UPDATE addresses SET is_default = true
         WHERE id = (SELECT id FROM addresses WHERE user_id = $1 ORDER BY id DESC LIMIT 1)`,
        [userId],
      );
    }
  });
  res.status(204).end();
});