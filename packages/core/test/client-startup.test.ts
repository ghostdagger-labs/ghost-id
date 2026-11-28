import { expect, test } from "bun:test";

import { createGhostId, MemoryIdentityStore } from "../src/index.js";
import { baseConfig, VECTOR_MNEMONIC, STRONG_PASSWORD } from "./helpers.js";

for (const factory of ["createUnlockFlow", "createManagementFlow"] as const) {
  test(`${factory} resolves the persisted selection after initialization`, async () => {
    const seedClient = createGhostId(baseConfig());
    const stored = await seedClient.vault.restoreIdentity({
      mnemonic: VECTOR_MNEMONIC,
      password: STRONG_PASSWORD,
      label: "Reopened identity"
    });
    const store = new MemoryIdentityStore();
    await store.putIdentity(stored);
    await store.setSetting("selection.activeIdentityId", stored.id);
    seedClient.dispose();

    const client = createGhostId(baseConfig({ store }));
    try {
      expect(client.vault.getActiveIdentityId()).toBeUndefined();
      const flow = await client[factory]();
      expect(client.vault.getActiveIdentityId()).toBe(stored.id);
      expect(flow.snapshot().identity.id).toBe(stored.id);
      flow.dispose();
    } finally {
      client.dispose();
    }
  });

  test(`${factory} does not substitute a persisted selection for an explicit target`, async () => {
    const client = createGhostId(baseConfig());
    try {
      await client.vault.restoreIdentity({ mnemonic: VECTOR_MNEMONIC, password: STRONG_PASSWORD });
      await expect(client[factory]("missing-identity")).rejects.toMatchObject({
        code: "IDENTITY_NOT_FOUND"
      });
    } finally {
      client.dispose();
    }
  });
}
