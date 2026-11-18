# MAP-AUTH-001 – API Field and Business Mapping

| Attribute | Value |
|---|---|
| Owner | Business Analyst / Integration Analyst |
| Version / status | 1.0 / Sample for review |
| API contract | [API-AUTH-001](02-rest-api-and-business-processing.md) |
| Business rules | [BR-AUTH-001](01-business-requirements.md) |
| Data mapping | [DATA-AUTH-001](05-data-and-kafka-mapping.md) |
| Technical design | [TDD-AUTH-001](06-technical-design.md) |

## 1. Purpose

This document defines how fields received by the REST API are validated, normalized, mapped to the Authentication Service domain, and used in business processing. It is the field-level reference for developers and QE.

## 2. Login request mapping

Source: `POST /api/v1/auth/login`

| API field | Required | Validation / transformation | Domain field | Use |
|---|---:|---|---|---|
| `username` | Yes | Apply identity normalization agreed with User Management; do not invent case conversion | `loginIdentifier` | Credential verification |
| `password` | Yes | Preserve exact characters; never trim, persist, or log | `credentialInput` (transient only) | Credential verification |
| `deviceId` | No | Preserve as opaque value; validate length/charset | `deviceReference` | Session metadata |
| `deviceType` | No | Map `WEB`, `MOBILE`, `OTHER`; unknown values rejected if enum is strict | `clientType` | Session/event metadata |
| `X-Correlation-ID` | Gateway supplied | Accept validated value or use gateway-generated value | `correlationId` | Logs, trace, outbox event |

### Login response mapping

| Domain/source | API response field | Mapping rule |
|---|---|---|
| Signed JWT | `accessToken` | Return exactly once created; do not log |
| Newly generated opaque refresh value | `refreshToken` | Return raw value once; persist only HMAC hash |
| Constant | `tokenType` | `Bearer` |
| Configured access-token expiry | `expiresIn` | Remaining lifetime in seconds |
| Configured refresh-token expiry | `refreshExpiresIn` | Lifetime in seconds |
| Generated session UUID | `sessionId` | Return opaque identifier |
| Token issue timestamp | `issuedAt` | ISO-8601 UTC |

## 3. Login business decision table

| Condition | Internal outcome | Public HTTP / code | Side effect |
|---|---|---|---|
| Request invalid | `REQUEST_INVALID` | 400 `REQ-INVALID` | No User Management call |
| User not found | `CREDENTIAL_FAILURE` | 401 `AUTH-FAILED` | Increment failure counter |
| Password incorrect | `CREDENTIAL_FAILURE` | 401 `AUTH-FAILED` | Increment failure counter |
| Account inactive/ineligible | `ACCOUNT_INELIGIBLE` | 401 `AUTH-FAILED` | Apply policy-defined counter behavior |
| Account lockout active | `LOCKED` | 401 `AUTH-FAILED` | No token/session creation |
| Credential service timeout | `DEPENDENCY_FAILURE` | 503 `AUTH-DEPENDENCY-UNAVAILABLE` | No token/session creation |
| Redis attempt-control unavailable | `SECURITY_CONTROL_UNAVAILABLE` | 503 `AUTH-DEPENDENCY-UNAVAILABLE` | Fail closed |
| Eligible account and valid credentials | `AUTHENTICATED` | 200 | Create session, token, outbox |

Unknown username, wrong password, ineligible account, and account lockout share the same external login failure. Do not expose internal outcome names to the client.

## 4. Refresh request mapping

Source: `POST /api/v1/auth/refresh`

| API field | Validation | Domain field | Use |
|---|---|---|---|
| `refreshToken` | Required, size bounded, exact value preserved | `presentedRefreshToken` (transient) | HMAC lookup; never log |
| `X-Correlation-ID` | Gateway validated | `correlationId` | Trace and event correlation |

### Refresh business decision table

| Condition | Internal outcome | Public response | Side effect |
|---|---|---|---|
| Missing token | `REQUEST_INVALID` | 400 `REQ-INVALID` | None |
| Token not found | `TOKEN_INVALID` | 401 `SESSION-INVALID` | None |
| Token expired/revoked | `TOKEN_INVALID` | 401 `SESSION-INVALID` | None |
| Token already consumed | `TOKEN_REUSE` | 401 `SESSION-INVALID` | Revoke family/session; record security event |
| Session/user no longer eligible | `SESSION_INVALID` | 401 `SESSION-INVALID` | No replacement token |
| Valid token | `ROTATED` | 200 | Consume old; insert replacement atomically |
| DB unavailable | `DEPENDENCY_FAILURE` | 503 | No successful response |

## 5. Logout request mapping

Source: `POST /api/v1/auth/logout`

| Source | Validation / transformation | Domain field |
|---|---|---|
| JWT `sub` claim | Validate signature, issuer, audience, expiry | `authenticatedUserId` |
| JWT `sid` claim | Required session reference | `authenticatedSessionId` |
| Request `sessionId` | Required UUID/opaque ID according to API schema | `requestedSessionId` |
| `X-Correlation-ID` | Gateway validated | `correlationId` |

Business rule: the requested session must belong to the authenticated user. In the current-session flow, require the request session ID to match the authenticated `sid` claim. A separate administrative operation would require a separately approved authorization model.

## 6. Validation and error ownership

| Validation | Owner | Failure |
|---|---|---|
| JSON parse, content type, mandatory fields | API layer | 400 |
| Username/password business verification | User Management + Auth orchestration | 401 generic |
| Account eligibility | User Management policy, enforced by Auth | 401 generic |
| Failed-attempt policy | Auth + Redis | 401 generic or 503 if control unavailable |
| Token validity/rotation | Auth + PostgreSQL | 401 generic |
| Session ownership | Auth | 403 |
| Dependency timeout/unavailability | Integration layer | 503 |
| Unexpected exception | Service exception handler | 500 |

## 7. Mapping flow

```mermaid
flowchart LR
    REQ["Web/Mobile JSON request"] --> VALID["API schema validation"]
    VALID --> NORM["Field normalization"]
    NORM --> DOMAIN["Authentication domain command"]
    DOMAIN --> RULE["Business rules and dependency calls"]
    RULE --> RESULT["Domain result"]
    RESULT --> MAP["Response/error mapping"]
    MAP --> RESP["HTTP response to client"]
```

## 8. Data handling rules

- `password`, `refreshToken`, and `accessToken` are sensitive transient values.
- Do not persist the raw password or raw refresh token.
- Do not include tokens in logs, tracing attributes, exception messages, or Kafka events.
- Username may be personal data; use masking or a stable internal user reference in logs.
- All timestamps are UTC.
- Field additions or changes require coordinated updates to API-AUTH-001, this mapping, the TDD, and affected Rally stories.

## 9. Related documents

- [BR-AUTH-001](01-business-requirements.md)
- [API-AUTH-001](02-rest-api-and-business-processing.md)
- [ERR-AUTH-001](04-frontend-api-error-mapping.md)
- [DATA-AUTH-001](05-data-and-kafka-mapping.md)
- [TDD-AUTH-001](06-technical-design.md)
- [RALLY-AUTH-001](07-rally-backlog.md)
