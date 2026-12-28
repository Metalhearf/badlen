import { useTranslation } from 'react-i18next';

/** The line under the form offering the other of the two forms this screen can be. */
export function ModeSwitch({
  mode,
  onSwitch,
}: {
  mode: 'login' | 'register';
  onSwitch: () => void;
}) {
  const { t } = useTranslation('auth');
  return (
    <button
      onClick={onSwitch}
      className="mt-6 inline-flex items-center text-sm text-ink-soft hover:text-ink pointer-coarse:min-h-9"
    >
      {/* One inline child: as separate flex items, the space before the action collapses. */}
      {mode === 'login' ? (
        <span>
          {t('switch.toRegisterPrompt')}{' '}
          <span className="text-brand">{t('switch.toRegisterAction')}</span>
        </span>
      ) : (
        <span>
          {t('switch.toLoginPrompt')}{' '}
          <span className="text-brand">{t('switch.toLoginAction')}</span>
        </span>
      )}
    </button>
  );
}
