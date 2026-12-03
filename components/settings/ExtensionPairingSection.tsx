import React from 'react';
import { getExtensionBridge, type ExtensionBridgeStatus } from '../../services/extensionBridge';
import { getLlmTransportMode } from '../../services/llmCorsProxy';
import { ConnectionRow } from '../agent/ConnectionRow';

interface ExtensionPairingSectionProps {
    /** Kept for callers; Iris is dark-only. */
    isDark?: boolean;
    t: (key: string, ...args: unknown[]) => string;
}

type StatusTone = 'ok' | 'wait' | 'warn' | 'idle';

const STATUS_TONE: Record<ExtensionBridgeStatus, StatusTone> = {
    unconfigured: 'idle',
    'not-installed': 'warn',
    idle: 'idle',
    connecting: 'wait',
    none: 'idle',
    pending: 'wait',
    approved: 'ok',
    rejected: 'warn',
    revoked: 'warn',
    disconnected: 'warn',
    unsupported: 'warn',
};

/**
 * 网页画布与 Iris 浏览器插件的配对入口。批准与撤销只在插件 popup 中完成，
 * 这里只负责发起配对、展示状态和主动断开，避免网页单方面自批准。
 */
export function ExtensionPairingSection({ t }: ExtensionPairingSectionProps) {
    const copy = (name: string, ...args: unknown[]) => t('settingsExtra.extension.' + name, ...args);
    const bridge = getExtensionBridge();
    const state = React.useSyncExternalStore(bridge.subscribe, bridge.getState);
    const { status } = state;
    // 网关请求（OpenCode / RunningHub 文档）走插件直连还是同源代理；state 变化时随之重算。
    const transport = getLlmTransportMode(bridge);

    // 打开设置时静默探测一次（不发起配对），已批准的画布会直接恢复连接。
    React.useEffect(() => {
        if (bridge.getState().status === 'idle') void bridge.connect();
    }, [bridge]);

    const connected = status === 'approved' || status === 'pending' || status === 'none';
    const canPair = status === 'none' || status === 'rejected' || status === 'revoked' || status === 'disconnected' || status === 'idle';
    const canRetry = status === 'not-installed';
    const zh = /[\u4e00-\u9fff]/.test(copy('title'));
    const tone = STATUS_TONE[status];
    const action = canPair
        ? <button type="button" className="conn-row__action" onClick={() => void bridge.connect({ requestPairing: true })}>{copy('pair')}</button>
        : canRetry
            ? <button type="button" className="conn-row__action" onClick={() => void bridge.connect()}>{copy('retry')}</button>
            : connected
                ? <button type="button" className="conn-row__action" onClick={() => bridge.disconnect()}>{copy('disconnect')}</button>
                : undefined;

    return (
        <div className="conn-well" data-testid="extension-pairing">
            <ConnectionRow
                language={zh ? 'zho' : 'en'}
                status={tone === 'ok' ? 'on' : tone === 'idle' ? 'idle' : 'warn'}
                name={copy('title')}
                state={<span aria-live="polite">{copy('status.' + status)}{state.extensionVersion ? ` · ${copy('version', state.extensionVersion)}` : ''}</span>}
                action={action}
                details={(
                    <>
                        <p>{copy('details')}</p>
                        <p data-testid="llm-transport-mode" data-mode={transport}>{copy('transport.label')}：{copy('transport.' + transport)}</p>
                        {canPair && connected && (
                            <div className="conn-row__links">
                                <button type="button" className="conn-link" onClick={() => bridge.disconnect()}>{copy('disconnect')}</button>
                            </div>
                        )}
                    </>
                )}
            />
        </div>
    );
}
