import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TextField } from './ui';

afterEach(cleanup);

const field = () => screen.getByLabelText('Courriel') as HTMLInputElement;

describe("a field's own refusal", () => {
  it('says nothing about a box the reader has not edited, even once left', () => {
    render(<TextField label="Courriel" type="email" required />);
    fireEvent.blur(field());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field().getAttribute('aria-invalid')).toBeNull();
  });

  it('says why once an edited box is left, and takes it back once it is fixed', () => {
    render(<TextField label="Courriel" type="email" required />);
    fireEvent.input(field(), { target: { value: 'nobody' } });
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.blur(field());
    expect(screen.getByRole('alert').textContent).toBe(field().validationMessage);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(field().getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);

    fireEvent.input(field(), { target: { value: 'nobody@example.test' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field().getAttribute('aria-invalid')).toBeNull();
  });

  it('says why on a send that the browser refused', () => {
    render(
      <form>
        <TextField label="Courriel" required />
        <button>Envoyer</button>
      </form>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('lets the submit error speak first', () => {
    render(<TextField label="Courriel" required error="Adresse inconnue" />);
    fireEvent.input(field(), { target: { value: '' } });
    fireEvent.blur(field());
    expect(screen.getByRole('alert').textContent).toBe('Adresse inconnue');
  });

  // A rule added in Settings, Categories empties its keyword box, then the refile dialog
  // takes focus; the emptied box must not be called refused.
  it('starts over once its form is emptied after a send', () => {
    render(
      <form data-testid="form">
        <TextField label="Courriel" required />
      </form>,
    );
    fireEvent.input(field(), { target: { value: 'EDF' } });
    (screen.getByTestId('form') as HTMLFormElement).reset();
    fireEvent.blur(field());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
