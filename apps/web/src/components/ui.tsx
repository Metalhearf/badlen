import { clsx } from 'clsx';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' }) {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] px-4 py-2.5 text-sm font-medium',
        'transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-brand text-paper hover:brightness-110 active:brightness-95',
        variant === 'outline' && 'border border-line-strong text-ink hover:bg-surface-2',
        variant === 'ghost' && 'text-ink-soft hover:bg-surface-2 hover:text-ink',
        className,
      )}
      {...props}
    />
  );
}

export function TextField({
  label,
  id,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <input
        id={id}
        className={clsx(
          'w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink',
          'placeholder:text-ink-faint focus:border-brand focus:outline-none',
          className,
        )}
        {...props}
      />
    </label>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={clsx(
        'rounded-card border border-line bg-surface p-5 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Chip({
  active,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      className={clsx(
        'rounded-full px-3 py-1 text-xs font-medium tabular-nums transition-colors',
        active ? 'bg-ink text-paper' : 'text-ink-soft hover:bg-surface-2',
        className,
      )}
      {...props}
    />
  );
}
