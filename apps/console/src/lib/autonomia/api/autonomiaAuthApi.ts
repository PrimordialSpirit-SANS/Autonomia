import { t } from "../../../i18n/core";
import { apiFetch } from "../../../services/api";
import type { AutonomiaConsoleUser } from "../types";

// 內建帳號系統的會話客戶端。gateway 的 /api/auth/* 回應是第一方訊息,
// 錯誤文字可直接顯示(與公開推理面的「不信任上游訊息」原則不同)。

interface AuthError {
  code: string;
  message: string;
}

async function readAuthError(response: Response): Promise<AuthError> {
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  // gateway 的 /api/auth/* 錯誤形狀是扁平信封 {error: string, code}：
  // error 是訊息字串，穩定碼在頂層 code。修復前只讀 payload.error.code
  // —— 對字串取 .code 恆為 undefined，導致所有 auth 錯誤的 code 都退化
  // 為 "request_failed"（email_taken、registration_disabled 等穩定碼被丟失
  // 未來若以 code 分流 UX 即會踩雷）。相容物件信封（{error:{message,code}}）
  // 作為後備。
  const code =
    (typeof payload?.code === "string" && payload.code) ||
    (typeof payload?.error === "object" && payload.error !== null ? payload.error.code : null) ||
    "request_failed";
  return {
    code: String(code),
    message: String(payload?.error || "") || t("errors.authRequestFailed"),
  };
}

export class AutonomiaAuthError extends Error {
  readonly code: string;

  constructor(error: AuthError) {
    super(error.message);
    this.name = "AutonomiaAuthError";
    this.code = error.code;
  }
}

export async function fetchAutonomiaSession(signal?: AbortSignal): Promise<AutonomiaConsoleUser | null> {
  let response: Response;
  try {
    response = await apiFetch("/auth/me", { signal });
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    throw new AutonomiaAuthError({
      code: "connection_error",
      message: t("errors.authConnectionFailed"),
    });
  }
  if (response.status === 401) return null;
  if (!response.ok) throw new AutonomiaAuthError(await readAuthError(response));
  const payload = await response.json();
  return (payload?.user as AutonomiaConsoleUser) ?? null;
}

export async function loginAutonomiaAccount(email: string, password: string): Promise<AutonomiaConsoleUser> {
  const response = await apiFetch("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new AutonomiaAuthError(await readAuthError(response));
  const payload = await response.json();
  return payload.user as AutonomiaConsoleUser;
}

export async function registerAutonomiaAccount(
  email: string,
  username: string,
  password: string,
): Promise<AutonomiaConsoleUser | null> {
  const response = await apiFetch("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, username, password }),
  });
  if (!response.ok) throw new AutonomiaAuthError(await readAuthError(response));
  const payload = await response.json();
  // 防帳號枚舉部署下,重複信箱回 202 {ok, message} 而非使用者物件;
  // 回 null 由 UI 引導改走登入(回應不揭露信箱是否已被註冊)。
  return (payload?.user as AutonomiaConsoleUser | undefined) ?? null;
}

// S-17 修復:登出原為 fire-and-forget —— 伺服器端失敗(網路閃斷、403
// origin 設定錯、5xx)時 cookie 並未刪除,UI 卻假裝已登出;下一次整頁載入
// 又自動恢復登入。失敗必須讓呼叫端知道,由 UI 提示「登出未完成」。
export async function logoutAutonomiaAccount(): Promise<void> {
  const response = await apiFetch("/auth/logout", { method: "POST" });
  if (!response.ok) throw new AutonomiaAuthError(await readAuthError(response));
}
