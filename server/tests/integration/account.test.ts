import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import app from '../../src/app';
import { pool } from '../../src/db';
import { auth, login } from '../helpers';

afterAll(async () => {
  await pool.end();
});

let seq = 0;
const register = async (label: string) => {
  const email = `acct-${label}-${++seq}-${Date.now()}@test.com`;
  const res = await request(app).post('/api/auth/register').send({ name: `Acct ${label}`, email, password: 'password123' });
  return { token: res.body.token as string, email, id: res.body.user.id as number };
};

describe('profile', () => {
  it('shows and updates the profile, and clears the phone', async () => {
    const me = await register('profile');
    const before = await request(app).get('/api/profile').set(auth(me.token));
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ id: me.id, email: me.email, phone: null, role: 'customer' });
    expect(JSON.stringify(before.body)).not.toMatch(/hash|password/i);

    const patched = await request(app).patch('/api/profile').set(auth(me.token)).send({ name: '  New Name ', phone: '0568 336 420' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ name: 'New Name', phone: '0568 336 420' });
    expect((await request(app).get('/api/auth/me').set(auth(me.token))).body.name).toBe('New Name');

    const cleared = await request(app).patch('/api/profile').set(auth(me.token)).send({ phone: '' });
    expect(cleared.body.phone).toBeNull();
  });

  it('cannot change the email or the role', async () => {
    const me = await register('immutable');
    const res = await request(app)
      .patch('/api/profile')
      .set(auth(me.token))
      .send({ name: 'Still Me', email: 'hacker@test.com', role: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: me.email, role: 'customer' });
  });

  it('rejects bad input and guests', async () => {
    const me = await register('badprofile');
    for (const body of [{ name: '' }, { name: 'x'.repeat(101) }, { phone: 'abc' }, {}]) {
      expect((await request(app).patch('/api/profile').set(auth(me.token)).send(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await request(app).get('/api/profile')).status).toBe(401);
  });

  it('works for staff too', async () => {
    const admin = await login('admin@example.com', 'Admin123!');
    await request(app).post('/api/staff').set(auth(admin)).send({ name: 'Acct Staff', email: 'acct-staff@test.com', password: 'password123' });
    const staff = await login('acct-staff@test.com', 'password123');
    const res = await request(app).patch('/api/profile').set(auth(staff)).send({ name: 'Staff Renamed' });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('staff');
  });
});

describe('password', () => {
  const change = (token: string, body: object) => request(app).post('/api/profile/password').set(auth(token)).send(body);

  it('changes the password after checking the current one', async () => {
    const me = await register('password');
    const done = await change(me.token, { currentPassword: 'password123', newPassword: 'brand-new-pass' });
    expect(done.status).toBe(204);

    const oldLogin = await request(app).post('/api/auth/login').send({ email: me.email, password: 'password123' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post('/api/auth/login').send({ email: me.email, password: 'brand-new-pass' });
    expect(newLogin.status).toBe(200);
  });

  it('rejects a wrong current password, weak or identical new ones, and over-long ones', async () => {
    const me = await register('badpassword');
    expect((await change(me.token, { currentPassword: 'wrong-password', newPassword: 'another-pass-1' })).status).toBe(400);
    expect((await change(me.token, { currentPassword: 'password123', newPassword: 'short' })).status).toBe(400);
    expect((await change(me.token, { currentPassword: 'password123', newPassword: 'password123' })).status).toBe(400);
    expect((await change(me.token, { currentPassword: 'password123', newPassword: 'a'.repeat(73) })).status).toBe(400);
    expect((await change(me.token, { newPassword: 'another-pass-1' })).status).toBe(400);
    expect((await request(app).post('/api/profile/password').send({})).status).toBe(401);

    // وبعد كل هالمحاولات، كلمة السر القديمة لسا شغالة
    expect((await request(app).post('/api/auth/login').send({ email: me.email, password: 'password123' })).status).toBe(200);
  });

  it('applies the same length limit at sign up', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Long', email: `long-${Date.now()}@test.com`, password: 'a'.repeat(73) });
    expect(res.status).toBe(400);
  });
});

describe('saved addresses', () => {
  const add = (token: string, body: object) => request(app).post('/api/addresses').set(auth(token)).send(body);
  const list = async (token: string) => (await request(app).get('/api/addresses').set(auth(token))).body as { id: number; label: string; isDefault: boolean }[];
  const defaultsOf = async (userId: number) =>
    (await pool.query<{ c: number }>('SELECT COUNT(*)::int AS c FROM addresses WHERE user_id = $1 AND is_default', [userId])).rows[0].c;

  it('makes the first address the default and keeps one default', async () => {
    const me = await register('addr');
    const home = await add(me.token, { label: 'Home', address: 'Rafidia St 12, Nablus' });
    expect(home.status).toBe(201);
    expect(home.body.isDefault).toBe(true);

    const work = await add(me.token, { label: 'Work', address: 'Al-Quds St 5, Nablus' });
    expect(work.body.isDefault).toBe(false);

    const switched = await request(app).patch(`/api/addresses/${work.body.id}`).set(auth(me.token)).send({ isDefault: true });
    expect(switched.body.isDefault).toBe(true);
    const all = await list(me.token);
    expect(all.map((a) => [a.label, a.isDefault])).toEqual([['Work', true], ['Home', false]]);
    expect(await defaultsOf(me.id)).toBe(1);
  });

  it('refuses to un-default the only default, and promotes another when it is deleted', async () => {
    const me = await register('addr2');
    const a = (await add(me.token, { label: 'A', address: 'Street A 1, Nablus' })).body;
    const b = (await add(me.token, { label: 'B', address: 'Street B 2, Nablus' })).body;

    expect((await request(app).patch(`/api/addresses/${a.id}`).set(auth(me.token)).send({ isDefault: false })).status).toBe(409);
    expect((await request(app).delete(`/api/addresses/${a.id}`).set(auth(me.token))).status).toBe(204);
    expect((await list(me.token)).map((x) => [x.id, x.isDefault])).toEqual([[b.id, true]]);

    expect((await request(app).delete(`/api/addresses/${b.id}`).set(auth(me.token))).status).toBe(204);
    expect(await list(me.token)).toEqual([]);
  });

  it('edits the label and address', async () => {
    const me = await register('addr3');
    const a = (await add(me.token, { label: 'Home', address: 'Street A 1, Nablus' })).body;
    const res = await request(app).patch(`/api/addresses/${a.id}`).set(auth(me.token)).send({ label: 'Parents', address: 'Street C 3, Nablus' });
    expect(res.body).toMatchObject({ label: 'Parents', address: 'Street C 3, Nablus', isDefault: true });
  });

  it('keeps addresses private to their owner', async () => {
    const owner = await register('owner');
    const other = await register('other');
    const a = (await add(owner.token, { label: 'Home', address: 'Street A 1, Nablus' })).body;

    expect(await list(other.token)).toEqual([]);
    expect((await request(app).patch(`/api/addresses/${a.id}`).set(auth(other.token)).send({ label: 'Mine' })).status).toBe(404);
    expect((await request(app).delete(`/api/addresses/${a.id}`).set(auth(other.token))).status).toBe(404);
    expect((await list(owner.token))[0].label).toBe('Home');
  });

  it('validates input and limits the number of addresses', async () => {
    const me = await register('limit');
    for (const body of [{}, { label: '', address: 'Street A 1' }, { label: 'X', address: 'abc' }, { label: 'X', address: 'Street A 1', isDefault: 'yes' }]) {
      expect((await add(me.token, body)).status, JSON.stringify(body)).toBe(400);
    }
    for (let i = 1; i <= 10; i++) expect((await add(me.token, { label: `L${i}`, address: `Street ${i} Nablus` })).status).toBe(201);
    expect((await add(me.token, { label: 'L11', address: 'Street 11 Nablus' })).status).toBe(409);
  });

  it('is for customers only', async () => {
    const admin = await login('admin@example.com', 'Admin123!');
    expect((await request(app).get('/api/addresses').set(auth(admin))).status).toBe(403);
    expect((await request(app).get('/api/addresses')).status).toBe(401);
  });

  it('never ends up with two defaults, even under concurrent requests', async () => {
    const me = await register('race');
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => add(me.token, { label: `R${i}`, address: `Street ${i} Nablus`, isDefault: true })),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await defaultsOf(me.id)).toBe(1);
  });
});