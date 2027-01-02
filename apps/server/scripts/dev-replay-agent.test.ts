import { assert, describe, it } from "@effect/vitest";
import { ProviderSessionId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as AcpRegistryRuntimeCoordinator from "@t3tools/provider-acp-registry/server/AcpRegistryRuntimeCoordinator";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import { AcpRegistryDriver } from "@t3tools/provider-acp-registry/server/driver";
import { makeAcpRegistryAdapter } from "@t3tools/provider-acp-registry/testing";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as DocumentText from "../src/provider/DocumentText.ts";

// The v2 scenarios exist to show subagents and background work in a dev server, which only
// the real adapter decides; this runs the agent process through it.
const layer = Layer.mergeAll(
  DocumentText.layer,
  AcpRegistryRuntimeCoordinator.layer,
  AcpRegistrySupport.layerFromHost.pipe(Layer.provide(FetchHttpClient.layer)),
).pipe(Layer.provideMerge(AdapterHarness.testLayer()));

const decodeSettings = Schema.decodeEffect(AcpRegistryDriver.configSchema);

const openReplay = Effect.fn("openReplay")(function* (scenario: string, v2 = true) {
  const path = yield* Path.Path;
  const cwd = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({
    prefix: "t3-dev-replay-",
  });
  const instanceId = ProviderInstanceId.make(v2 ? "devReplayV2" : "devReplay");
  const settings = yield* decodeSettings({
    source: "local",
    commandPath: process.execPath,
    commandArgs: [
      yield* path.fromFileUrl(new URL("./dev-replay-agent.ts", import.meta.url)),
      ...(v2 ? ["--acp-v2"] : []),
    ],
  });
  const adapter = yield* makeAcpRegistryAdapter({
    selfInvocation: yield* resolveSelfInvocation(),
    instanceId,
    settings,
    environment: { T3_DEV_REPLAY_MAX_DELAY_MS: "20" },
    continuationRequests: { offer: () => Effect.void },
  });
  const harness = yield* AdapterHarness.open(adapter, {
    threadId: ThreadId.make(`thread-dev-replay-${scenario}`),
    providerSessionId: ProviderSessionId.make(`session-dev-replay-${scenario}`),
    modelSelection: { instanceId, model: scenario },
    runtimeMode: "full-access",
    cwd,
  });
  return { harness, thread: yield* harness.ensureThread() };
});

describe("dev-replay-agent", () => {
  it.live("lets a tester stop a Trail Lab turn", () =>
    Effect.gen(function* () {
      const { harness, thread } = yield* openReplay("trail-lab", false);
      const turn = yield* thread.startTurn("Review the trail map");
      yield* harness.awaitEventOf("turn_item.updated");
      yield* turn.interrupt();
      assert.include(["interrupted", "cancelled"], (yield* turn.awaitTerminal()).status);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.live("shows subagents, one of them outliving the turn", () =>
    Effect.gen(function* () {
      const { harness, thread } = yield* openReplay("subagents");
      assert.equal((yield* thread.turn("Split the review")).terminal.status, "completed");
      const statuses = harness.subagents().map((subagent) => subagent.status);
      assert.lengthOf(statuses, 5);
      assert.isTrue(statuses.includes("running"));
      yield* harness.awaitEventOf("subagent.updated", () =>
        harness.subagents().every((subagent) => subagent.status === "completed"),
      );
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.live("leaves a background shell pending after the turn until it exits", () =>
    Effect.gen(function* () {
      const { harness, thread } = yield* openReplay("background-shell");
      assert.equal((yield* thread.turn("Start the dev server")).terminal.status, "completed");
      const pending = yield* harness.awaitEventOf(
        "provider_thread.updated",
        (event) => (event.providerThread.pendingBackgroundTasks?.length ?? 0) > 0,
      );
      assert.equal(
        pending.providerThread.pendingBackgroundTasks?.[0]?.description,
        "pnpm dev --port 4173",
      );
      yield* harness.awaitEventOf(
        "provider_thread.updated",
        (event) => event.providerThread.pendingBackgroundTasks?.length === 0,
      );
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
