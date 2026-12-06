/**
 * 认证相关类型定义
 * 基于原项目 src/modules/login.js 和 src/core/connection.js
 */

// 登录凭据
export interface LoginCredentials {
  apiBase: string;
  managementKey: string;
  rememberPassword?: boolean;
}

/**
 * How a management session authenticates. A key session sends a bearer key; a keyless session
 * relies on the hub trusting the client's network and sends no Authorization header.
 */
export type ManagementCredential = { kind: 'key'; managementKey: string } | { kind: 'keyless' };

export type SessionKind = ManagementCredential['kind'];

// 认证状态
export interface AuthState {
  isAuthenticated: boolean;
  /** Set while authenticated; null otherwise. */
  sessionKind: SessionKind | null;
  apiBase: string;
  /** Bearer key of a key session. Always empty for keyless sessions. */
  managementKey: string;
  rememberPassword: boolean;
  serverVersion: string | null;
  serverBuildDate: string | null;
  supportsPlugin: boolean;
}

// 连接状态
export type ConnectionStatus = 'connected' | 'disconnected' | 'connecting' | 'error';
