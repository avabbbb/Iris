import type { UserApiKey } from '../../types';
import { getKeySelectedModelIds } from '../../services/modelRefs';
import { ConnectionRow } from '../agent/ConnectionRow';

interface ChannelListProps {
  userApiKeys: UserApiKey[];
  editingKeyId: string | null;
  providerLabel: (item: UserApiKey) => string;
  onEdit: (item: UserApiKey) => void;
  onDelete: (item: UserApiKey) => void;
  onSetDefault: (id: string) => void;
  t: (key: string, ...args: unknown[]) => string;
}

function displayAddress(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.host + parsed.pathname.replace(/\/$/, '');
  } catch {
    return url;
  }
}

/**
 * AI services as Hark-quiet rows (DESIGN §17.11): status dot · name (+ 默认) · one line
 * "protocol · N models · address" · one action (编辑). Set-default / delete / the full
 * address and verification state are disclosed in place.
 */
export function ChannelList({ userApiKeys, editingKeyId, providerLabel, onEdit, onDelete, onSetDefault, t }: ChannelListProps) {
  const zh = t('settingsExtra.api.edit') === '编辑';
  if (userApiKeys.length === 0) {
    return (
      <div className="conn-well" data-testid="settings-channel-empty">
        <ConnectionRow
          language={zh ? 'zho' : 'en'}
          status="idle"
          name={t('settingsExtra.emptyServicesTitle')}
          state={t('settingsExtra.emptyServicesHint')}
        />
      </div>
    );
  }

  return (
    <div className="conn-well" data-testid="settings-channel-list">
      {userApiKeys.map(item => {
        const label = providerLabel(item);
        const statusTitle = item.status === 'ok'
          ? t('settingsExtra.api.verified')
          : item.status === 'error' ? t('settingsExtra.api.verificationFailed') : t('settingsExtra.api.unverified');
        const models = getKeySelectedModelIds(item).length;
        const address = displayAddress(item.baseUrl) || t('settingsExtra.api.localConfiguration');
        const protocol = item.extraConfig?.requestFormat || item.provider;
        return (
          <ConnectionRow
            key={item.id}
            language={zh ? 'zho' : 'en'}
            testId="settings-channel-row"
            current={editingKeyId === item.id}
            status={item.status === 'ok' ? 'on' : item.status === 'error' ? 'warn' : 'idle'}
            name={(
              <>
                <span title={label}>{label}</span>
                {item.isDefault && <span className="conn-tag">{t('settingsExtra.api.default')}</span>}
              </>
            )}
            state={(
              <>
                <span className="conn-sr">{statusTitle} · </span>
                {protocol} · {zh ? `${models} 个模型` : `${models} model${models === 1 ? '' : 's'}`} · <span title={item.baseUrl}>{address}</span>
              </>
            )}
            action={<button type="button" className="conn-row__action" onClick={() => onEdit(item)}>{t('settingsExtra.api.edit')}</button>}
            details={(
              <>
                <p>{statusTitle} · <span className="conn-mono">{item.baseUrl || t('settingsExtra.api.localConfiguration')}</span></p>
                <div className="conn-row__links">
                  {!item.isDefault && (
                    <button type="button" className="conn-link" onClick={() => onSetDefault(item.id)}>{t('settingsExtra.api.makeDefault')}</button>
                  )}
                  <button type="button" className="conn-link" data-tone="danger" onClick={() => onDelete(item)}>{t('settingsExtra.api.delete')}</button>
                </div>
              </>
            )}
          />
        );
      })}
    </div>
  );
}
