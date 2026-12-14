import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createMemoryIdempotencyStore, withIdempotency, fulfillmentKey, webhookKey, paymentKey } from "../src/idempotency.js";

describe("idempotency", () => {
  test("returns the cached result on retry without rerunning the operation", async () => {
    const store = createMemoryIdempotencyStore();
    let callCount = 0;
    const fn = async () => { callCount++; return { ok: true }; };

    const first = await withIdempotency(store, "test-key", fn);
    const second = await withIdempotency(store, "test-key", fn);

    assert.deepEqual(first, { ok: true });
    assert.deepEqual(second, { ok: true });
    assert.equal(callCount, 1);
  });

  test("releases a failed reservation so the operation can be retried", async () => {
    const store = createMemoryIdempotencyStore();
    let callCount = 0;

    await assert.rejects(
      withIdempotency(store, "retry-key", async () => {
        callCount++;
        throw new Error("temporary failure");
      }),
      /temporary failure/,
    );

    const result = await withIdempotency(store, "retry-key", async () => {
      callCount++;
      return { recovered: true };
    });

    assert.deepEqual(result, { recovered: true });
    assert.equal(callCount, 2);
  });

  test("rejects a concurrent request while the first operation is in progress", async () => {
    const store = createMemoryIdempotencyStore();
    let finish!: (value: string) => void;
    const first = withIdempotency(store, "in-flight-key", () =>
      new Promise<string>((resolve) => { finish = resolve; }),
    );

    await assert.rejects(
      withIdempotency(store, "in-flight-key", async () => "duplicate"),
      /already in progress/,
    );

    finish("completed");
    assert.equal(await first, "completed");
  });

  test("generates canonical keys", () => {
    assert.equal(fulfillmentKey("case_1" as any), "fulfillment:case_1");
    assert.equal(webhookKey("evt_123"), "webhook:evt_123");
    assert.equal(paymentKey("case_1" as any), "payment:case_1");
  });
});
