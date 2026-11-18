# BR-AUTH-001 – Business Requirements: User Login and Session Management

| Attribute | Value |
|---|---|
| Business owner | Digital Channels Product Owner |
| Author | Business Analyst |
| Version / status | 1.0 / Sample for review |
| Related service | Authentication Service |
| Related documents | [API](02-rest-api-and-business-processing.md) · [Mappings](03-api-field-and-business-mapping.md) · [Errors](04-frontend-api-error-mapping.md) · [TDD](06-technical-design.md) · [Delivery backlog](07-delivery-backlog.md) |

## 1. Business background

Customers and bank operations users access payment-platform functions through web and mobile applications. Each application needs to establish the identity of the person using it before protected functions are made available.

The bank requires a common login capability so that credential checks, session handling, and login security behavior are consistent across channels. The Authentication Service will provide that capability. User identity and credential verification remain owned by the User Management Service.

## 2. Business objective

Allow an eligible user to sign in securely, maintain a valid session, and end that session when required. Record successful authentication activity for approved audit and downstream notification use.

## 3. Scope

### In scope

1. Sign in using username and password.
2. Verify credentials and account eligibility through the User Management Service.
3. Apply failed-login and temporary lockout controls.
4. Create a session and issue access and refresh tokens after successful login.
5. Exchange a valid refresh token for a rotated token pair.
6. Log out the current session.
7. Record and publish successful login and logout events.
8. Return consistent, client-safe error responses.

### Out of scope

- User registration, onboarding, and profile maintenance.
- Password reset, forgotten-password, and credential change journeys.
- MFA enrollment or changes to the bank's MFA policy.
- Role and entitlement administration.
- Payment transaction authorization.
- Administrative “log out all devices” capability (future change unless separately approved).

## 4. Actors and systems

| Actor / system | Need / responsibility |
|---|---|
| Web application | Submit login, refresh, and logout requests; display outcomes |
| Mobile application | Submit login, refresh, and logout requests; display outcomes |
| Authentication Service | Orchestrate authentication and own session/token lifecycle |
| User Management Service | Verify credentials and return account eligibility |
| API Gateway | Route requests, enforce edge controls, assign/propagate correlation ID |
| Audit / notification consumers | Consume authentication events asynchronously |

## 5. Business process

```mermaid
flowchart TD
    A["User enters username and password"] --> B["Application submits login"]
    B --> C["Validate request and security controls"]
    C --> D["Verify credentials and account status"]
    D --> E{"Eligible to sign in?"}
    E -- No --> F["Return generic login failure"]
    E -- Yes --> G["Create session and token pair"]
    G --> H["Return successful login response"]
    G --> I["Record login event for publication"]
    I --> J["Publish event asynchronously"]
```

## 6. Business requirements

| ID | Requirement | Priority | Verification |
|---|---|---:|---|
| BR-AUTH-001.01 | The user shall be able to submit username and password through supported web and mobile channels. | Must | API and channel test |
| BR-AUTH-001.02 | The service shall grant access only when credentials are valid and the account is eligible to authenticate. | Must | Positive and negative login tests |
| BR-AUTH-001.03 | The external login response shall not disclose whether a username exists or whether the password is incorrect. | Must | Response comparison/security test |
| BR-AUTH-001.04 | The service shall apply the approved failed-attempt and temporary lockout policy. | Must | Threshold and expiry tests |
| BR-AUTH-001.05 | After successful login, the service shall create a session and issue an access token and refresh token. | Must | API and persistence tests |
| BR-AUTH-001.06 | A user shall be able to renew an active session using a valid refresh token. | Must | Token lifecycle tests |
| BR-AUTH-001.07 | A refresh token shall not be accepted more than once. | Must | Rotation and concurrency tests |
| BR-AUTH-001.08 | A user shall be able to log out from their current session. | Must | Logout and session tests |
| BR-AUTH-001.09 | A successful login and logout shall be recorded for downstream audit/notification processing. | Must* | Outbox and event tests |
| BR-AUTH-001.10 | Passwords and raw tokens shall not be exposed in logs, traces, or Kafka event payloads. | Must | Security/log inspection |

`*` Confirm event consumers and retention obligations with the business owner and Security.

## 7. Business rules

| Rule | Statement |
|---|---|
| RULE-01 | Username and password are mandatory for login. |
| RULE-02 | Only an account status mapped as `ACTIVE` and eligible by policy may sign in. |
| RULE-03 | Unknown username, incorrect password, and ineligible account shall have the same external login failure response. Internal audit may record a restricted reason code. |
| RULE-04 | A failed login increments the applicable attempt counter. A successful login clears the counter according to the approved policy. |
| RULE-05 | Lockout threshold and duration are configuration values owned by Security; they are not hard-coded in the client. |
| RULE-06 | Tokens are issued only after the session and refresh-token records have been committed successfully. |
| RULE-07 | A refresh request consumes the presented refresh token and issues a replacement in one atomic operation. |
| RULE-08 | A previously consumed refresh token is treated as reuse. The associated token family/session is revoked according to the approved security policy. |
| RULE-09 | Logout applies to the authenticated user's current session. A user cannot terminate another user's session. |
| RULE-10 | Logout is safe to repeat; repeating logout does not reactivate a session. |
| RULE-11 | Event publication is asynchronous. A temporary Kafka outage must not cause a committed event to be discarded. |
| RULE-12 | No password, password verifier, raw access token, or raw refresh token may be included in an event or operational log. |

## 8. Business acceptance

### BA-01 – Eligible user signs in

Given the user has an active account  
And the username and password are valid  
When the user submits the login request  
Then the application receives a successful login response with the token and session information defined in API-AUTH-001.

**Related design:** TDD-AUTH-001 §3.1 and §3.2.

### BA-02 – Ineligible login is rejected without disclosing the reason

Given the username is unknown, the password is incorrect, or the account is not eligible  
When the user submits the login request  
Then the application receives the generic login failure response  
And the response does not reveal which condition occurred.

**Related design:** TDD-AUTH-001 §3.2 and §4.1; ERR-AUTH-001 §2.

### BA-03 – Session can be renewed

Given the user has an active session and a valid refresh token  
When the application submits a refresh request  
Then the service returns a new token pair  
And the previous refresh token is no longer usable.

**Related design:** TDD-AUTH-001 §3.4.

### BA-04 – User can log out

Given the user has an active session  
When the user submits a logout request for that session  
Then the session and associated refresh-token family are revoked  
And the service returns the response defined in API-AUTH-001.

**Related design:** TDD-AUTH-001 §3.5.

### BA-05 – Login activity is retained for downstream processing

Given a login operation succeeds  
When the application receives the successful response  
Then a record of the login is retained for audit and notification consumers  
And it is not lost if Kafka or a consumer is unavailable.

**Related design:** TDD-AUTH-001 §5.2 and §7.2.

### BA-06 – Repeated failed logins lock sign-in temporarily

Given the failed login attempts for a username have reached the approved threshold (DEC-01)  
When the user submits a login request, even with the correct password  
Then the application receives the generic login failure response and no session is created  
And after the approved lock duration the user can sign in again.

**Related design:** TDD-AUTH-001 §3.2 and §6; MAP-AUTH-001 §3.

## 9. Non-functional and control requirements

| ID | Requirement |
|---|---|
| NFR-AUTH-01 | All external API traffic shall use HTTPS and approved TLS policy. |
| NFR-AUTH-02 | Password and token values shall be masked or excluded from logs and traces. |
| NFR-AUTH-03 | Credential verification and token signing keys shall be managed by approved security components. |
| NFR-AUTH-04 | Dependency timeouts shall be bounded. Failure of a required security control shall not result in access being granted. |
| NFR-AUTH-05 | Authentication APIs shall expose metrics for request volume, latency, outcome, and dependency failures. |
| NFR-AUTH-06 | The service shall support horizontal scaling without relying on in-memory session state. |
| NFR-AUTH-07 | Performance and availability targets shall be confirmed against the platform NFR baseline before production approval. |

## 10. Assumptions and decisions required

| ID | Question / decision | Owner | Status |
|---|---|---|---|
| DEC-01 | Confirm lockout threshold, counter window, and lock duration. | Security | Open |
| DEC-02 | Confirm access-token and refresh-token lifetimes. Sample values are 15 minutes and 30 days. | Security / PO | Open |
| DEC-03 | Confirm whether login notification is mandatory or optional. | PO | Open |
| DEC-04 | Confirm the exact account statuses that are eligible to authenticate. | User Management owner | Open |
| DEC-05 | Confirm whether immediate access-token revocation is required, or short-lived JWT expiry is acceptable. | Security / Architecture | Open |
| DEC-06 | Confirm whether the first release includes any administrative session revocation. | PO | Out of scope in this sample |

## 11. Traceability

- REST behavior: [API-AUTH-001](02-rest-api-and-business-processing.md)
- Field and business mapping: [MAP-AUTH-001](03-api-field-and-business-mapping.md)
- Frontend error mapping: [ERR-AUTH-001](04-frontend-api-error-mapping.md)
- Persistence and event mapping: [DATA-AUTH-001](05-data-and-kafka-mapping.md)
- Technical design: [TDD-AUTH-001](06-technical-design.md)
- Delivery backlog: [BKL-AUTH-001](07-delivery-backlog.md)
