<script setup lang="ts">
import {
  CreateIdentityFlowHost,
  IdentityFlowHost,
  JoinIdentityFlowHost,
  RestoreIdentityFlowHost,
  SelectIdentity,
  ShareIdentityFlowHost,
  UnlockFlowHost,
  Welcome,
  useGhostId,
  useIdentities
} from "@ghostid/vue";
import { ref } from "vue";

type LiveFlow = "inventory" | "create" | "restore" | "unlock" | "share" | "join" | "management";

const emit = defineEmits<{
  event: [name: string, payload?: unknown];
}>();

const { client } = useGhostId();
const { identities, pending, error, refresh, select } = useIdentities();
const flow = ref<LiveFlow>("inventory");
const flowGeneration = ref(0);
const selectedId = ref<string>();

function launch(next: Exclude<LiveFlow, "inventory">) {
  flow.value = next;
  flowGeneration.value += 1;
  emit("event", `${next}-flow-started`);
}

async function unlockIdentity(id: string) {
  selectedId.value = id;
  await select(id);
  launch("unlock");
}

async function manageIdentity(id: string) {
  selectedId.value = id;
  await client.vault.selectIdentity?.(id);
  launch("management");
}

async function shareIdentity(id: string) {
  selectedId.value = id;
  await client.vault.selectIdentity?.(id);
  launch("share");
}

async function finishFlow() {
  flow.value = "inventory";
  selectedId.value = undefined;
  await refresh();
  emit("event", "flow-exited");
}

function restartFlow() {
  flowGeneration.value += 1;
  emit("event", `${flow.value}-flow-restarted`);
}
</script>

<template>
  <div data-ghostid-part="live-workbench">
    <template v-if="flow === 'inventory'">
      <p v-if="pending" role="status">Reading the real IndexedDB vault…</p>
      <p v-else-if="error" role="alert">{{ String(error) }}</p>
      <SelectIdentity
        v-else-if="identities.length"
        :identities="identities"
        @select="unlockIdentity"
        @create="launch('create')"
        @restore="launch('restore')"
        @link="launch('join')"
      />
      <Welcome v-else @continue="launch('create')" />

      <nav v-if="!identities.length" aria-label="Real identity acquisition paths">
        <button type="button" data-workbench-action @click="launch('restore')">
          Restore from seed
        </button>
        <button type="button" data-workbench-action @click="launch('join')">
          Link from another device
        </button>
      </nav>

      <section v-if="identities.length" data-workbench-management>
        <h2>Real management flows</h2>
        <p>Name, address, and timestamps remain available without decrypting a seed.</p>
        <button
          v-for="identity in identities"
          :key="identity.id"
          type="button"
          data-workbench-action
          @click="manageIdentity(identity.id)"
        >
          Manage {{ identity.label }}
        </button>
        <button
          v-for="identity in identities"
          :key="`share:${identity.id}`"
          type="button"
          data-workbench-action
          :disabled="identity.locked"
          @click="shareIdentity(identity.id)"
        >
          Share {{ identity.label }}{{ identity.locked ? " (unlock first)" : "" }}
        </button>
      </section>
      <button type="button" data-workbench-action @click="refresh">Refresh real vault</button>
    </template>

    <template v-else>
      <div data-workbench-flow-navigation>
        <button type="button" data-workbench-action @click="finishFlow">
          Return to identities
        </button>
        <p>
          Running the real <strong>{{ flow }}</strong> controller from <code>@ghostid/core</code>.
        </p>
      </div>
      <CreateIdentityFlowHost
        v-if="flow === 'create'"
        :key="flowGeneration"
        @exit="finishFlow"
        @restart="restartFlow"
      />
      <RestoreIdentityFlowHost
        v-else-if="flow === 'restore'"
        :key="flowGeneration"
        @exit="finishFlow"
        @restart="restartFlow"
      />
      <UnlockFlowHost
        v-else-if="flow === 'unlock' && selectedId"
        :key="flowGeneration"
        @all-identities="finishFlow"
        @exit="finishFlow"
        @forgot-password="launch('restore')"
        @restart="restartFlow"
      />
      <ShareIdentityFlowHost
        v-else-if="flow === 'share' && selectedId"
        :key="flowGeneration"
        @exit="finishFlow"
        @restart="restartFlow"
      />
      <JoinIdentityFlowHost
        v-else-if="flow === 'join'"
        :key="flowGeneration"
        @exit="finishFlow"
        @restart="restartFlow"
      />
      <IdentityFlowHost
        v-else-if="flow === 'management' && selectedId"
        :key="flowGeneration"
        @exit="finishFlow"
        @restart="restartFlow"
      />
    </template>
  </div>
</template>
