import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { TextField } from './ui';

beforeEach(() => i18n.changeLanguage('en'));
afterEach(cleanup);

it('lets the keyboard reach the switch that shows a password', () => {
  render(<TextField label="Password" type="password" />);
  expect(screen.getByRole('button', { name: 'Show password' }).tabIndex).toBe(0);
});
