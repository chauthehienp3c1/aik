# QE Defect: Payment stuck in PROCESSING after core banking timeout

| Field | Value |
|---|---|
| Defect ID | PAY-QE-1842 |
| Status | Open — confirmed |
| Severity / Priority | High / P1 |
| Environment | SIT-2 |
| Build | `payment-worker 2.18.0-rc3` |
| Found by / date | QE / 12 Nov 2026 |
| Related | [RCA INC-2026-1107](02-production-rca.md) (linked on 13 Nov 2026, when the RCA was issued) |

## Summary

When core banking accepts a payment but its response arrives after the worker's HTTP timeout, the worker retries the Kafka event. Core banking rejects the retry as a duplicate reference. The payment record remains `PROCESSING`.

## Preconditions

- Payment worker is running in SIT-2.
- Core banking stub can delay a successful response by more than two seconds.
- The payment uses a unique client reference.

## Steps to reproduce

1. Submit payment `PAY-20261112-00981`.
2. Configure the stub to accept the payment, then delay its response by three seconds.
3. Allow the worker's two-second HTTP timeout to occur.
4. Allow Kafka to redeliver the event.
5. Query the payment status and inspect worker logs.

## Expected result

The worker resolves the ambiguous outcome using the client reference or a downstream status query. The payment reaches `ACCEPTED` if core banking accepted it. Reprocessing must not create a second payment.

## Actual result

- First request is accepted by core banking.
- Worker times out before receiving the response.
- Worker retries the same event.
- Core banking returns `DUPLICATE_REFERENCE`.
- Worker handles the response as a generic failure.
- Payment remains `PROCESSING`.

## Evidence

Payment table:

| payment_id | status | updated_at |
|---|---|---|
| PAY-20261112-00981 | PROCESSING | 2026-11-12 10:14:08.221 |

Worker log:

```text
10:14:05.104 INFO  payment=PAY-20261112-00981 submitting to core
10:14:07.106 WARN  payment=PAY-20261112-00981 downstream request timed out
10:14:08.219 INFO  payment=PAY-20261112-00981 retrying attempt=2
10:14:08.221 ERROR payment=PAY-20261112-00981 core response=DUPLICATE_REFERENCE
10:14:08.222 ERROR payment=PAY-20261112-00981 processing failed
```

```mermaid
sequenceDiagram
 participant K as Kafka
 participant W as Payment worker
 participant D as Payment DB
 participant C as Core banking
 K->>W: Payment event
 W->>D: Set PROCESSING
 W->>C: Submit payment
 C->>C: Accept and persist
 Note over W,C: Response arrives after client timeout
 W--xC: Timeout
 K->>W: Redeliver event
 W->>C: Submit same reference
 C-->>W: DUPLICATE_REFERENCE
 W->>D: No terminal status update
```

## QE assessment

A client timeout does not prove that the downstream operation failed. This reproduces in SIT-2 the path that the [RCA](02-production-rca.md) section 5 identifies as the root cause of INC-2026-1107; this report records the observed behaviour only.

## Retest criteria

- Payment reaches the correct terminal status.
- Exactly one downstream payment exists for the client reference.
- Redelivery does not create a second business operation.
- Genuine downstream rejection still follows the rejection path.
- Regression test covers timeout-after-acceptance.

## Actions

| Action | Owner | Target |
|---|---|---|
| Fix duplicate-reference handling and add unit tests (RCA A1) | Developer | 21 Nov |
| Add the timeout-after-acceptance test (RCA A2) | QE + Developer | 18 Nov |
| Retest in SIT-2 | QE | After the A1 build is deployed |

Close only after recording the deployed build and retest evidence.
