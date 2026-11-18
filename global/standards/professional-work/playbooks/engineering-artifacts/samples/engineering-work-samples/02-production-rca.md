# Production RCA: Payment processing backlog and stuck statuses

| Field | Value |
|---|---|
| Incident | INC-2026-1107 |
| Service | `payment-worker` |
| Severity | SEV-2 |
| Date | 7 Nov 2026 |
| Authors | Development / Production Support |
| Status | Corrective actions in progress |
| Related | [QE defect PAY-QE-1842](01-qe-defect.md) |

## 1. Summary

Between 09:42 and 10:31 ICT, payment processing fell behind. Kafka consumer lag rose from approximately 200 to 48,000 records. A subset of payments remained in `PROCESSING` after downstream calls timed out.

The backlog was cleared after core banking latency returned to normal and worker capacity was increased. Reconciliation identified 37 payments requiring status checks. No duplicate settlement was found in the initial reconciliation.

## 2. Impact

- 1,284 payments were processed later than the normal service target.
- Maximum observed processing delay was 34 minutes.
- 37 payment records required manual status reconciliation.
- Merchant status queries returned `PROCESSING` for affected payments.
- No confirmed duplicate debit or financial loss as of report time.

Figures are based on Kafka metrics, database queries and the operations reconciliation sheet.

## 3. Timeline

All times ICT.

| Time | Event |
|---|---|
| 09:42 | Consumer lag begins rising |
| 09:47 | Consumer-lag alert fires |
| 09:51 | Elevated downstream timeout rate confirmed |
| 10:02 | Core banking reports elevated response latency |
| 10:08 | Worker concurrency reduced to protect downstream |
| 10:16 | Core banking latency returns to normal |
| 10:19 | Worker replicas increased from 6 to 9 |
| 10:31 | Lag returns to normal range |
| 11:05 | Reconciliation finds 37 stuck payments |
| 12:20 | Status checks complete; no duplicate settlement found |

## 4. Technical sequence

Core banking response time increased during infrastructure activity. The worker's HTTP client timed out after two seconds. Some requests had already been committed by core banking before the response was lost.

The worker retried the Kafka record. Core banking returned `DUPLICATE_REFERENCE`. The worker treated that response as a generic failure and did not reconcile the original request's outcome.

```mermaid
flowchart TD
 A[Kafka payment event] --> B[Payment worker]
 B --> C[Call core banking]
 C --> D{Response before timeout?}
 D -- Yes --> E[Persist final status]
 D -- No --> F[Retry event]
 F --> G[Core returns duplicate reference]
 G --> H[Handler treats as failure]
 H --> I[Payment remains PROCESSING]
 C --> J[Downstream latency rises]
 J --> K[Worker throughput falls]
 K --> L[Kafka lag grows]
```

## 5. Root cause

**Primary root cause:** The retry path assumes that an HTTP timeout means the downstream operation did not complete. That assumption is incorrect. When core banking has accepted the payment but the response is late or lost, the retry receives `DUPLICATE_REFERENCE`; the worker handles it as a failure instead of reconciling the original outcome. The payment remains in `PROCESSING`.

**Contributing factors**

1. No status-reconciliation step exists for an ambiguous downstream outcome.
2. The two-second timeout is shorter than the observed latency during the infrastructure activity.
3. Retries increased pressure while the downstream system was already slow.
4. Monitoring covered consumer lag but not the age of payments stuck in `PROCESSING`.

Scaling was a recovery measure, not the root cause.

## 6. Five whys

| Why? | Finding |
|---|---|
| Why did payments remain `PROCESSING`? | The worker did not set a terminal status after `DUPLICATE_REFERENCE`. |
| Why was that response returned? | The worker retried after the first request timed out. |
| Why did the first request time out? | Core banking latency exceeded the client timeout. |
| Why did retry not resolve the payment? | Timeout is treated as proof of failure; original outcome is not queried. |
| Why was the gap not caught? | Tests did not cover acceptance followed by a delayed/lost response. |

## 7. Recovery

- Confirmed core banking availability and normal response latency.
- Reduced worker concurrency while the downstream system was degraded.
- Increased worker replicas after downstream latency recovered.
- Queried core banking by client reference for affected payments.
- Updated 37 payment records only after confirming downstream outcomes.
- Reconciled the affected window against the core banking transaction report.

## 8. Corrective actions

| ID | Action | Type | Owner | Due |
|---|---|---|---|---|
| A1 | On duplicate reference, query downstream status and reconcile | Code | Payment team | 21 Nov |
| A2 | Add test: downstream accepts, response is delayed/lost | Test | QE + Developer | 18 Nov |
| A3 | Alert on payments stuck in `PROCESSING` over five minutes | Monitoring | SRE | 20 Nov |
| A4 | Review timeout/retry policy with core banking | Design | Designer + Core team | 24 Nov |
| A5 | Add retry-rate and downstream-latency dashboard panels | Monitoring | SRE | 19 Nov |

## 9. Verification

The incident is considered addressed when:

- Timeout-after-acceptance reaches the correct final status.
- Reprocessing cannot create a second downstream payment.
- Integration tests pass in the release pipeline.
- The stuck-payment alert is verified in a test environment.
- No recurrence is observed for 14 days after deployment.

## 10. Lessons

- A timeout is an unknown outcome, not a rejection.
- Idempotency must protect the business operation, not only Kafka delivery.
- Consumer-lag alerts show throughput issues; business-state-age alerts show customer impact.
- Scaling must be coordinated with downstream capacity.

## Related engineering work

The [Kafka Parallel Consumer PoC](03-kafka-parallel-consumer-poc.md) evaluates throughput and per-key concurrency. It does not, by itself, fix ambiguous downstream outcomes.
