import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth/useAuth';
import type { Address, Profile } from '../types';

const errorText = (err: unknown) =>
  err instanceof ApiError ? [err.message, ...err.details].join(': ') : 'Something went wrong';

function ProfileForm() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get<Profile>('/profile')
      .then((p) => {
        if (!active) return;
        setProfile(p);
        setName(p.name);
        setPhone(p.phone ?? '');
      })
      .catch((err: Error) => {
        if (active) setMessage({ kind: 'error', text: err.message });
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!name.trim()) {
      setMessage({ kind: 'error', text: 'Name is required.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api.patch<Profile>('/profile', { name: name.trim(), phone: phone.trim() });
      setProfile(saved);
      if (user) updateUser({ ...user, name: saved.name });
      setMessage({ kind: 'ok', text: 'Profile saved.' });
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card account-card" aria-label="Profile">
      <h2>Profile</h2>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="p-name">Name</label>
          <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </div>
        <div className="field">
          <label htmlFor="p-email">Email</label>
          <input id="p-email" value={profile?.email ?? ''} readOnly />
          <span className="muted small">Your email is used to sign in and cannot be changed here.</span>
        </div>
        <div className="field">
          <label htmlFor="p-phone">Phone (optional)</label>
          <input id="p-phone" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" inputMode="tel" />
        </div>
        {message && <p className={message.kind === 'ok' ? 'success' : 'alert-error'} role="status">{message.text}</p>}
        <button className="btn btn-primary" type="submit" disabled={saving || !profile}>
          {saving ? 'Saving…' : 'Save profile'}
        </button>
      </form>
    </section>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (next.length < 8) return setMessage({ kind: 'error', text: 'The new password must be at least 8 characters.' });
    if (next !== confirm) return setMessage({ kind: 'error', text: 'The new passwords do not match.' });
    setSaving(true);
    setMessage(null);
    try {
      await api.post('/profile/password', { currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setConfirm('');
      setMessage({ kind: 'ok', text: 'Password changed.' });
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card account-card" aria-label="Change password">
      <h2>Change password</h2>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </div>
        <div className="field">
          <label htmlFor="pw-new">New password</label>
          <input id="pw-new" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        </div>
        <div className="field">
          <label htmlFor="pw-confirm">Repeat the new password</label>
          <input id="pw-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        </div>
        {message && <p className={message.kind === 'ok' ? 'success' : 'alert-error'} role="status">{message.text}</p>}
        <button className="btn btn-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </section>
  );
}

function AddressForm({ initial, onDone, onCancel }: { initial: Address | null; onDone: () => void; onCancel: () => void }) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!label.trim() || address.trim().length < 5) {
      setError('Enter a label and an address of at least 5 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const body = { label: label.trim(), address: address.trim() };
      if (initial) await api.patch(`/addresses/${initial.id}`, body);
      else await api.post('/addresses', body);
      onDone();
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="address-form" noValidate>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="a-label">Label</label>
          <input id="a-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Home" />
        </div>
        <div className="field">
          <label htmlFor="a-address">Address</label>
          <input id="a-address" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" />
        </div>
      </div>
      {error && <p className="alert-error" role="alert">{error}</p>}
      <div className="row-gap">
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save address'}</button>
        <button className="btn btn-secondary" type="button" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

function AddressBook() {
  const [items, setItems] = useState<Address[] | null>(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<Address[]>('/addresses')
      .then((list) => {
        if (active) setItems(list);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [version]);

  const reload = () => {
    setEditing(null);
    setVersion((v) => v + 1);
  };

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <section className="card account-card" aria-label="Saved addresses">
      <div className="admin-head" style={{ marginBottom: 8 }}>
        <h2>Saved addresses</h2>
        {editing === null && (items?.length ?? 0) < 10 && (
          <button className="btn btn-secondary" onClick={() => setEditing('new')}>
            <i className="ti ti-plus" aria-hidden="true" /> Add address
          </button>
        )}
      </div>
      {error && <p className="alert-error" role="alert">{error}</p>}

      {editing && <AddressForm initial={editing === 'new' ? null : editing} onDone={reload} onCancel={() => setEditing(null)} />}

      {items && items.length === 0 && !editing && <p className="muted">No saved addresses yet. Saved addresses are filled in for you at checkout.</p>}
      <ul className="address-list">
        {items?.map((a) => (
          <li key={a.id}>
            <div>
              <strong>{a.label}</strong> {a.isDefault && <span className="badge badge-ok">Default</span>}
              <p className="muted" style={{ margin: 0 }}>{a.address}</p>
            </div>
            <div className="row-gap">
              {!a.isDefault && (
                <button className="link-btn link-brand" onClick={() => act(() => api.patch(`/addresses/${a.id}`, { isDefault: true }))}>
                  Make default
                </button>
              )}
              <button className="link-btn link-brand" onClick={() => setEditing(a)}>Edit</button>
              <button
                className="link-btn"
                onClick={() => {
                  if (window.confirm(`Delete "${a.label}"?`)) void act(() => api.delete(`/addresses/${a.id}`));
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AccountPage() {
  const { user } = useAuth();
  return (
    <>
      <h1 className="page-title">My account</h1>
        <p className="muted">Manage your profile, password, and saved addresses.</p>
      <div className="account-grid">
        <ProfileForm />
        <PasswordForm />
        {user?.role === 'customer' && <AddressBook />}
      </div>
    </>
  );
}