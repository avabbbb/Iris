import type { WorkflowGenerationCapability } from '../components/workflow/inputResolver';
import type { WorkflowGenerationReferenceRole } from '../components/workflow/types';
import type { MultimodalSlotKind } from './aiGatewayTypes';

export type UserScriptReferenceKind = MultimodalSlotKind;

/**
 * User Provider 的“脚本”是受限 JSON mapping，而不是任意 JavaScript。
 * 这样浏览器只执行固定的请求解释器，不需要 eval/new Function，也不给配置读取
 * Canvas、React、localforage 或原始凭据的机会。
 */
export type UserScriptValue =
  | string
  | number
  | boolean
  | null
  | { $path: string }
  | { $map: { path: string; item: UserScriptValue; where?: { path: string; equals: string | number | boolean | null } } }
  | UserScriptValue[]
  | { [key: string]: UserScriptValue };

export interface UserScriptRequestDefinition {
  method?: 'POST' | 'PUT' | 'PATCH' | 'GET' | 'DELETE';
  path?: string;
  headers?: Record<string, UserScriptValue>;
  body?: UserScriptValue;
}

export interface UserScriptResponseDefinition {
  kind: 'image' | 'video' | 'text';
  mediaUrlPath?: string;
  base64Path?: string;
  mimeTypePath?: string;
  textPath?: string;
  taskIdPath?: string;
  statusPath?: string;
  errorPath?: string;
  successStatuses?: string[];
  failureStatuses?: string[];
}

export interface UserScriptCancelDefinition {
  request: UserScriptRequestDefinition;
  successPath?: string;
}

export interface UserScriptProviderDefinition {
  id: string;
  name?: string;
  version?: string;
  /** 只允许 HTTPS，禁止把任意本机/内网地址交给用户配置。 */
  endpoint: string;
  capabilities: readonly WorkflowGenerationCapability[];
  supportedReferenceKinds: readonly UserScriptReferenceKind[];
  supportedReferenceRoles: readonly WorkflowGenerationReferenceRole[];
  maxReferences: Readonly<Record<UserScriptReferenceKind, number>>;
  /** 参考媒体总像素范围（宽×高）；只对声明的类型做前置校验。 */
  referencePixelRange?: Readonly<Partial<Record<UserScriptReferenceKind, { min?: number; max?: number }>>>;
  auth?: { header: string; prefix?: string };
  request: UserScriptRequestDefinition;
  response: UserScriptResponseDefinition;
  poll?: {
    request: UserScriptRequestDefinition;
    response: UserScriptResponseDefinition;
    intervalMs?: number;
    timeoutMs?: number;
  };
  cancel?: UserScriptCancelDefinition;
}

export interface UserScriptCredential {
  /** 只用于审计/错误关联；mapping 不可通过 path 访问它。 */
  referenceId: string;
  /** 由宿主在发出 HTTP 请求的最后一步读取，永不进入脚本 mapping context。 */
  read: () => string | undefined;
}

export interface UserScriptExecutionOptions {
  credential?: UserScriptCredential;
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
  sleep?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
}

export type UserScriptProviderResult = {
  status: 'succeeded';
  result: { mediaUrl?: string; mimeType?: string; text?: string };
};
