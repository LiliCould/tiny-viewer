import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, Check, ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PLUGIN_SOURCE_IDS, type PluginSourceId } from '../../../shared/constants/plugin';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import styles from './PluginInstallDialog.module.css';

const PROXY_SOURCE_IDS = PLUGIN_SOURCE_IDS.filter(
  (id): id is Exclude<PluginSourceId, 'direct'> => id !== 'direct',
);
const DEFAULT_PROXY: PluginSourceId = 'gh-proxy.com';
const BACKUP_PROXY_ID: PluginSourceId = 'ghproxy.net';
const DIRECT_MODE = 'direct' as const;
const PROXY_MODE = 'proxy' as const;

export interface PluginInstallRequest {
  id: string;
  sourceId: PluginSourceId;
  remember: boolean;
}

export interface PluginInstallDialogProps {
  open: boolean;
  pluginId: string | null;
  pluginName: string;
  pluginDescription: string;
  downloadSource: PluginSourceId;
  onOpenChange(open: boolean): void;
  onInstall(request: PluginInstallRequest): Promise<void>;
}

function ProxySelect({
  value,
  onChange,
  label,
  menuLabel,
  backupLabel,
}: {
  value: PluginSourceId;
  onChange(sourceId: PluginSourceId): void;
  label: string;
  menuLabel: string;
  backupLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.select} ref={rootRef}>
      <button
        type="button"
        className={styles['select-trigger']}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
        }}
      >
        <span>{value}</span>
        <ChevronDown className={styles['select-icon']} aria-hidden="true" />
      </button>
      {open ? (
        <div className={styles['select-menu']} role="listbox" aria-label={menuLabel}>
          {PROXY_SOURCE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="option"
              aria-selected={id === value}
              className={styles['select-option']}
              onClick={() => {
                onChange(id);
                setOpen(false);
              }}
            >
              <span>
                {id}
                {id === BACKUP_PROXY_ID ? (
                  <span className={styles['option-sub']}>{backupLabel}</span>
                ) : null}
              </span>
              {id === value ? <Check className={styles.check} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PluginInstallDialog({
  open,
  pluginId,
  pluginName,
  pluginDescription,
  downloadSource,
  onOpenChange,
  onInstall,
}: PluginInstallDialogProps) {
  const { t } = useTranslation();
  const groupName = useId();
  const [mode, setMode] = useState<'direct' | 'proxy'>(PROXY_MODE);
  const [proxy, setProxy] = useState<PluginSourceId>(DEFAULT_PROXY);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorPayload | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setMode(downloadSource === DIRECT_MODE ? DIRECT_MODE : PROXY_MODE);
    setProxy(downloadSource === DIRECT_MODE ? DEFAULT_PROXY : downloadSource);
    setRemember(false);
    setBusy(false);
    setError(null);
  }, [open, downloadSource]);

  const title = t('settings.settingsPluginsInstallTitle', { name: pluginName });
  const errorMessage = error
    ? error.params === undefined
      ? t(ERROR_MESSAGE_KEYS[error.code])
      : t(ERROR_MESSAGE_KEYS[error.code], error.params)
    : null;

  async function handleInstall(): Promise<void> {
    if (pluginId === null || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onInstall({
        id: pluginId,
        sourceId: mode === DIRECT_MODE ? 'direct' : proxy,
        remember,
      });
      setBusy(false);
      onOpenChange(false);
    } catch (caught) {
      setError(decodeTinyViewerError(caught).toPayload());
      setBusy(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!busy) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog}>
          <div className={styles.header}>
            <div className={styles.heading}>
              <Dialog.Title className={styles.title}>{title}</Dialog.Title>
              <Dialog.Description className={styles.description}>
                {pluginDescription}
              </Dialog.Description>
            </div>
            <button
              type="button"
              className={styles['close-button']}
              aria-label={t('common.close')}
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              <X className={styles.icon} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.body}>
            <div className={styles.options} role="radiogroup" aria-label={title}>
              <div className={styles.option}>
                <label className={styles['option-radio']}>
                  <input
                    type="radio"
                    className={styles['radio-input']}
                    name={groupName}
                    checked={mode === DIRECT_MODE}
                    disabled={busy}
                    onChange={() => setMode(DIRECT_MODE)}
                  />
                  <span className={styles['option-body']}>
                    <span className={styles['option-title']}>
                      {t('settings.settingsPluginsInstallFromDirect')}{' '}
                      <span className={styles.badge}>{t('settings.settingsSourcesOfficial')}</span>
                    </span>
                    <span className={styles['option-desc']}>
                      {t('settings.settingsPluginsInstallFromDirectDesc')}
                    </span>
                  </span>
                </label>
              </div>

              <div className={styles.option}>
                <label className={styles['option-radio']}>
                  <input
                    type="radio"
                    className={styles['radio-input']}
                    name={groupName}
                    checked={mode === PROXY_MODE}
                    disabled={busy}
                    onChange={() => setMode(PROXY_MODE)}
                  />
                  <span className={styles['option-body']}>
                    <span className={styles['option-title']}>
                      {t('settings.settingsPluginsInstallFromProxy')}{' '}
                      <span className={styles.badge}>
                        {t('settings.settingsPluginsInstallFromProxyBadge')}
                      </span>
                    </span>
                    <span className={styles['option-desc']}>
                      {t('settings.settingsPluginsInstallFromProxyDesc')}
                    </span>
                  </span>
                </label>
                {mode === PROXY_MODE ? (
                  <div className={styles['proxy-row']}>
                    <ProxySelect
                      value={proxy}
                      onChange={setProxy}
                      label={t('settings.settingsPluginsProxyLabel')}
                      menuLabel={t('settings.settingsPluginsProxyLabel')}
                      backupLabel={t('settings.settingsSourcesBackup')}
                    />
                    <span className={styles.hint}>{t('settings.settingsPluginsProxyHint')}</span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className={styles.warning}>
              <AlertTriangle className={styles['warning-icon']} aria-hidden="true" />
              <span>{t('settings.settingsPluginsProxyWarning')}</span>
            </div>

            <label className={styles['checkbox-line']}>
              <input
                type="checkbox"
                checked={remember}
                disabled={busy}
                onChange={(event) => setRemember(event.target.checked)}
              />
              <span>{t('settings.settingsPluginsRememberSource')}</span>
            </label>

            {errorMessage ? (
              <p role="alert" className={styles.error}>
                {errorMessage}
              </p>
            ) : null}

            {busy ? (
              <div
                className={styles.progress}
                role="progressbar"
                aria-label={t('settings.settingsPluginsProgressLabel')}
              >
                <span className={styles['progress-bar']} />
              </div>
            ) : null}
          </div>

          <div className={styles.footer}>
            <span role="status" className={styles.status}>
              {busy ? t('settings.settingsPluginsDownloading') : ''}
            </span>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles['secondary-button']}
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className={styles['accent-button']}
                disabled={busy}
                onClick={() => {
                  void handleInstall();
                }}
              >
                {busy
                  ? t('settings.settingsPluginsDownloadingButton')
                  : t('settings.settingsPluginsStartDownload')}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
