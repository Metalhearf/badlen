import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

const { stubSession } = await import('../test/doubles/auth');
let session: { user: null; loading: boolean; leftOnPurpose: boolean } = {
  user: null,
  loading: false,
  leftOnPurpose: false,
};
stubSession(() => session);
const { ProtectedRoute } = await import('./ProtectedRoute');

function SignIn() {
  const { state } = useLocation();
  return <p>connexion {JSON.stringify(state)}</p>;
}

function mount() {
  return render(
    <MemoryRouter initialEntries={['/budget?period=3m#flux']}>
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/budget" element={<p>budget</p>} />
        </Route>
        <Route path="/connexion" element={<SignIn />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

/** Audit finding: a sign-in always landed on the dashboard, even after a session expiry. */
describe('a signed-out visit to a guarded page', () => {
  it('hands the sign-in page the address that was asked for', () => {
    session = { user: null, loading: false, leftOnPurpose: false };
    mount();
    expect(screen.getByText(/^connexion/).textContent).toBe(
      'connexion {"from":"/budget?period=3m#flux"}',
    );
  });

  it('hands over nothing after the reader signed out on purpose', () => {
    session = { user: null, loading: false, leftOnPurpose: true };
    mount();
    expect(screen.getByText(/^connexion/).textContent).toBe('connexion null');
  });
});
