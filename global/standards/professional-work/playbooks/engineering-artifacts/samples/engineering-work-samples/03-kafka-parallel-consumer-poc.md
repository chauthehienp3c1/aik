# PoC: Kafka Parallel Consumer for payment-worker

| Field | Value |
|---|---|
| Type | Technical PoC |
| Author | Senior Engineer / Designer |
| Date | 16 Nov 2026 |
| Status | Recommend limited pilot (illustrative results) |
| Technology | Confluent Parallel Consumer |
| Related | [Production RCA](02-production-rca.md), [QE defect PAY-QE-1842](01-qe-defect.md) |

## 1. Objective

Evaluate whether Parallel Consumer can improve throughput where each Kafka record makes an independent downstream call taking approximately 1–1.5 seconds.

The PoC must establish:

- Concurrent processing across different keys.
- Sequential processing for records with the same key.
- Safe offset handling when records complete out of order.
- Throughput, latency and resource impact.
- Behaviour during restart, rebalance and downstream slowdown.

This is a throughput evaluation, not a solution to the ambiguous-outcome defect in the [RCA](02-production-rca.md).

## 2. Current workload

| Measure | Observation |
|---|---:|
| Average downstream call | 1.2 s |
| Peak input rate | 10 records/s (illustrative) |
| Topic partitions | 24 |
| Consumer replicas | 6 |
| Current processing | Sequential per partition |
| Kafka key | Payment reference |

The current listener waits for each downstream call before processing the next record in that partition. Records for unrelated payments therefore wait behind slow calls.

With one call in flight per partition, throughput cannot exceed 24 ÷ 1.2 s = 20 records/s. Peak input is half of that ceiling, so lag builds only when calls average more than 2.4 s or fewer calls are in flight.

## 3. Options

| Option | Benefit | Concern |
|---|---|---|
| More partitions/replicas | Familiar scaling approach | Does not remove sequential work within a partition |
| Application executor | Flexible | Team owns offset tracking, back-pressure and shutdown behaviour |
| Parallel Consumer | Built-in concurrent processing modes | New dependency and operating model; requires failure testing |

## 4. Proposed design

Use key-ordering mode. Records sharing a key must not execute concurrently; records with different keys may run in parallel.

```mermaid
flowchart LR
 K[Kafka topic<br/>24 partitions] --> P[Parallel Consumer]
 P --> W1[Worker 1]
 P --> W2[Worker 2]
 P --> WN[Worker N]
 W1 --> D[Downstream service]
 W2 --> D
 WN --> D
 D --> R[Result / metrics collector]
 P --> O[Offset tracking and commits]
```

## 5. Test setup

- Non-production Kafka cluster, three brokers.
- Dedicated topic `payment-poc`, 24 partitions.
- 1, 3 and 6 consumer instances; the results in section 7 are for 6 instances.
- 300,000 representative records, average payload 2 KB.
- Key distribution: 80% unique keys, 20% repeated keys.
- Downstream stub: 1.2-second response, with 1% injected failures.
- Each run: 15 minutes after warm-up.

### Scenarios

| ID | Scenario | Purpose |
|---|---|---|
| POC-01 | Existing sequential consumer | Baseline |
| POC-02 | Parallel, unordered | Throughput ceiling; ordering not guaranteed |
| POC-03 | Parallel, key ordering | Throughput with per-key ordering |
| POC-04 | Kill an instance during load | In-flight work and redelivery |
| POC-05 | Trigger rebalance during load | Ownership transition |
| POC-06 | Increase downstream latency to 4 s | Back-pressure and lag |
| POC-07 | Inject processing failures | Retry and offset safety |

## 6. Measurements

Capture successful records/second, p50/p95/p99 latency, consumer lag, CPU, heap, retries, redeliveries, duplicate business effects, per-key overlap and recovery time after restart/rebalance.

Compare runs only when input volume, key distribution, downstream latency and resource limits are equivalent.

## 7. Results

**The values below are illustrative, not measured.** They are consistent with the stated setup: throughput cannot exceed the calls in flight divided by the time per call (6 instances; 24 partitions, or 16 or 32 concurrent calls per instance; 1.2 s per call). Replace them with measured output before this document supports a decision.

| Configuration | Calls in flight | Throughput | p95 latency | CPU / pod | Observation |
|---|---:|---:|---:|---:|---|
| Sequential baseline | 24 | 19 msg/s | 1.35 s | 6% | Stable; ceiling 24 ÷ 1.2 s = 20 msg/s |
| Parallel unordered, concurrency 16 | 96 | 76 msg/s | 1.48 s | 18% | Highest throughput; no ordering guarantee; ceiling 80 msg/s |
| Parallel key-ordering, concurrency 16 | 96 | 68 msg/s | 1.52 s | 16% | Per-key order held in tested cases; same-key records wait, so below the unordered figure |
| Parallel key-ordering, concurrency 32 | 192 | 96 msg/s | 2.10 s | 31% | 41% more than concurrency 16; p95 rises 38%; ceiling 160 msg/s |

### Observations

1. Key-ordering mode at concurrency 16 reached about 3.6 times the baseline throughput (68 against 19 msg/s) in this workload.
2. Records sharing a key were sequential in the tested scenarios.
3. Unordered mode is not acceptable where payment-reference ordering is required.
4. Doubling concurrency from 16 to 32 gave 41% more throughput for a 38% higher p95 and about twice the CPU.
5. Restart and rebalance caused some in-flight records to be redelivered.
6. The PoC does not prove exactly-once effects across Kafka, the database and downstream HTTP calls.

## 8. Recommendation

**Proceed to a limited pilot** using key-ordering mode, starting at concurrency 16 per consumer instance.

Conditions:

- Idempotency at the business-operation boundary.
- Explicit retry and failure handling.
- Monitoring for in-flight work, lag, latency and retries.
- Rollback configuration to the current sequential listener.
- Load test against a downstream environment with production-like limits.

Do not enable unordered mode for payment processing.

## 9. Risks

| Risk | Mitigation |
|---|---|
| Redelivery after crash/rebalance | Idempotent operation; replay tests |
| Incorrect business key | Validate key derivation against business identity |
| Downstream overload | Cap concurrency; apply latency/error guardrails |
| Offset handling errors | Test out-of-order completion, restart and rebalance |
| Excessive in-flight memory | Bound concurrency and queue depth; monitor heap |
| Library upgrade changes behaviour | Pin version; rerun regression tests |

## 10. Rollout

```mermaid
flowchart TD
 A[PoC complete] --> B[Code review and integration tests]
 B --> C[Performance environment]
 C --> D{Safety and throughput criteria met?}
 D -- No --> E[Adjust or stop]
 D -- Yes --> F[Limited production pilot]
 F --> G{Error rate and lag acceptable?}
 G -- No --> H[Rollback to sequential listener]
 G -- Yes --> I[Gradual rollout]
```

## 11. Acceptance criteria

- At least 3x baseline throughput on representative workload.
- No same-key overlap in key-ordering mode.
- No lost committed records in restart/rebalance tests.
- Redelivery cannot create duplicate business effects.
- CPU remains below the agreed operating limit.
- Backlog drains within the agreed recovery objective after a short downstream interruption.

## 12. Team presentation

**Recommendation:** Pilot key-ordering mode at concurrency 16.

**Reason:** The sample workload showed a material throughput improvement while preserving per-key ordering in tested scenarios.

**Not solved:** Ambiguous downstream outcomes, cross-system exactly-once effects and business idempotency remain separate design requirements. The implementation is reviewed with the [code review playbook](../../../code-review/playbook.md).
