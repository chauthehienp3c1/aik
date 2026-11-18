# ERR-AUTH-001 – Authentication API Error Mapping to Web and Mobile

| Attribute | Value |
|---|---|
| Owner | BA with Web/Mobile leads |
| Version / status | 1.0 / Sample for review |
| API source | [API-AUTH-001](02-rest-api-and-business-processing.md) |
| Business rules | [BR-AUTH-001](01-business-requirements.md) |
| Field mapping | [MAP-AUTH-001](03-api-field-and-business-mapping.md) |
| Technical design | [TDD-AUTH-001](06-technical-design.md) |

## 1. Purpose

Define how web and mobile clients interpret Authentication Service errors and what the user sees. The client must not display internal service messages or infer security-sensitive information from response differences.

## 2. Mapping table

| API operation | HTTP / API code | Client action | User-facing message key | Suggested English text |
|---|---|---|---|---|
| Login | 400 `REQ-INVALID` | Keep form open; highlight invalid fields using `details` when safe | `AUTH.FORM_INVALID` | Check the information entered and try again. |
| Login | 401 `AUTH-FAILED` | Stay on login screen; do not identify which credential was wrong | `AUTH.LOGIN_FAILED` | The username or password is incorrect. |
| Login | 429 `AUTH-THROTTLED` | Prevent immediate resubmission; show retry guidance if `Retry-After` is supplied | `AUTH.TOO_MANY_REQUESTS` | Too many attempts. Please wait and try again. |
| Login | 503 `AUTH-DEPENDENCY-UNAVAILABLE` | Keep entered username; do not retain password longer than necessary; allow retry | `COMMON.TEMPORARY_UNAVAILABLE` | Sign-in is temporarily unavailable. Please try again later. |
| Login | 500 `AUTH-INTERNAL-ERROR` | Show generic error; log correlation ID in client diagnostics | `COMMON.GENERAL_ERROR` | We could not complete your request. Please try again. |
| Refresh | 400 `REQ-INVALID` | Clear malformed refresh request; proceed through standard session recovery | `AUTH.SESSION_EXPIRED` | Your session has expired. Please sign in again. |
| Refresh | 401 `SESSION-INVALID` | Clear local tokens; navigate to login | `AUTH.SESSION_EXPIRED` | Your session has expired. Please sign in again. |
| Refresh | 429 `AUTH-THROTTLED` | Apply bounded retry/backoff; avoid refresh loops | `COMMON.TEMPORARY_UNAVAILABLE` | Please wait a moment and try again. |
| Refresh | 503 `AUTH-DEPENDENCY-UNAVAILABLE` | Retry only under client retry policy; do not discard a still-valid access token solely because refresh failed | `COMMON.TEMPORARY_UNAVAILABLE` | We cannot renew your session right now. |
| Logout | 204 | Clear local session and navigate to signed-out state | — | — |
| Logout | 401 `AUTH-UNAUTHENTICATED` | Clear local tokens and navigate to login | `AUTH.SESSION_EXPIRED` | Your session has expired. Please sign in again. |
| Logout | 403 `AUTH-SESSION-FORBIDDEN` | Do not retry with another session ID; show generic action failure | `COMMON.GENERAL_ERROR` | We could not complete your request. |
| Any | Unknown code / unexpected status | Use generic fallback; attach correlation ID to diagnostics | `COMMON.GENERAL_ERROR` | Something went wrong. Please try again. |

## 3. Client behavior rules

1. Use localized message keys; do not display backend `message` text by default.
2. Do not show separate messages for unknown username, wrong password, disabled account, or account lockout.
3. Never log passwords, access tokens, or refresh tokens in client logs or crash reports.
4. Store tokens only in platform-approved secure storage.
5. On `SESSION-INVALID`, clear both access and refresh tokens and require a new login.
6. On refresh `503`, do not create a tight retry loop. Apply bounded backoff and preserve the current access token only until its actual expiry.
7. Include `correlationId` in support diagnostics, but do not expose internal stack traces or service names.
8. For 429, honor `Retry-After` when present. Do not invent a retry interval if the server does not provide one.

## 4. Error response contract

Example 401:

```json
{
  "code": "AUTH-FAILED",
  "message": "Authentication failed.",
  "correlationId": "4c2a...",
  "timestamp": "2026-11-18T10:00:00Z",
  "details": []
}
```

Example 400 with safe field details:

```json
{
  "code": "REQ-INVALID",
  "message": "Request validation failed.",
  "correlationId": "4c2a...",
  "timestamp": "2026-11-18T10:00:00Z",
  "details": [
    {
      "field": "username",
      "reason": "REQUIRED"
    }
  ]
}
```

`details` must never contain the submitted password, token values, user existence, or internal exception details.

## 5. Frontend error handling flow

```mermaid
flowchart TD
    A["Receive API response"] --> B{"HTTP status"}
    B -- "200 / 204" --> C["Complete requested action"]
    B -- "400" --> D["Show field/form validation"]
    B -- "401 login" --> E["Show generic login failure"]
    B -- "401 refresh" --> F["Clear tokens; require sign-in"]
    B -- "429" --> G["Apply retry guidance"]
    B -- "503" --> H["Show temporary service message"]
    B -- "403 logout" --> I["Show generic action failure"]
    B -- "Other" --> J["Show generic fallback"]
    D --> K["Record correlation ID in diagnostics"]
    E --> K
    F --> K
    G --> K
    H --> K
    I --> K
    J --> K
```

## 6. QE test cases

| Test ID | Scenario | Expected client behavior |
|---|---|---|
| FE-AUTH-01 | Login 401 for unknown username | Same message as wrong password |
| FE-AUTH-02 | Login 401 for wrong password | Generic login failure; no username disclosure |
| FE-AUTH-03 | Login 400 missing username | Validation message for username |
| FE-AUTH-04 | Login 429 | Retry guidance; no immediate repeated calls |
| FE-AUTH-05 | Login 503 | Temporary unavailable message |
| FE-AUTH-06 | Refresh 401 | Clear tokens and navigate to login |
| FE-AUTH-07 | Refresh 503 | No infinite refresh loop |
| FE-AUTH-08 | Logout 204 | Clear local session |
| FE-AUTH-09 | Unknown API error code | Generic fallback |
| FE-AUTH-10 | Any error with correlation ID | ID available in support diagnostics; no secret values logged |

## 7. Related documents

- [BR-AUTH-001](01-business-requirements.md)
- [API-AUTH-001](02-rest-api-and-business-processing.md)
- [MAP-AUTH-001](03-api-field-and-business-mapping.md)
- [TDD-AUTH-001](06-technical-design.md)
- [BKL-AUTH-001](07-delivery-backlog.md)
