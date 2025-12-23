<!-- /components/admin/CreateVMButtons.vue -->
<template>
  <n-tooltip trigger="hover" :disabled="canOpenModal">
    <template #trigger>
      <n-button
        size="small"
        type="primary"
        :disabled="!canOpenModal"
        @click="openModal"
      >
        <template #icon>
          <n-icon><AddOutline /></n-icon>
        </template>
        Create a VM
      </n-button>
    </template>
    <span>{{ tooltipText }}</span>
  </n-tooltip>

  <n-modal
    v-model:show="show"
    preset="card"
    title="Create a VM"
    style="max-width: 720px"
  >
    <n-form
      :model="form"
      :rules="rules"
      ref="formRef"
      label-placement="left"
      label-width="180"
      @submit.prevent="submit"
    >
      <n-form-item label="Tenant ID" path="tenantId">
        <n-input v-model:value="form.tenantId" disabled />
      </n-form-item>

      <!-- Optional agent -->
      <n-form-item label="Agent (optional)" path="agentId">
        <n-select
          v-if="agentOptions?.length"
          v-model:value="form.agentId"
          :options="agentOptions"
          placeholder="Leave empty for automatic election"
          filterable
          clearable
        />
        <n-input
          v-else
          v-model:value="form.agentId"
          placeholder="Agent ID (e.g. HOST-...) — empty = auto election"
          clearable
        />
      </n-form-item>

      <n-form-item label="VM name" path="name">
        <n-input v-model:value="form.name" placeholder="e.g. vm-demo" />
      </n-form-item>

      <!-- Disk selection -->
      <n-form-item label="Disk" path="diskId">
        <n-select
          v-model:value="form.diskId"
          :options="diskOptions"
          placeholder="Select an unattached disk"
          :disabled="!diskOptions.length"
          filterable
        />
      </n-form-item>

      <n-alert
        v-if="!diskOptions.length"
        type="warning"
        :bordered="false"
        style="margin-bottom: 12px"
      >
        No unattached disks are available for this tenant. Create a disk first
        from the Storage section.
      </n-alert>

      <!-- Fixed to Gen 2 -->
      <n-form-item label="Generation">
        <n-tag type="success" size="small">Gen 2 (forced)</n-tag>
      </n-form-item>

      <!-- Network profile (optional) -->
      <n-form-item label="Network profile" path="networkProfileId">
        <n-select
          v-model:value="form.networkProfileId"
          :options="networkProfileOptions"
          :loading="netProfilesLoading"
          filterable
          clearable
          placeholder="Tenant default if empty"
        />
      </n-form-item>

      <n-grid cols="1 s:2" x-gap="12">
        <n-grid-item>
          <n-form-item label="vCPU" path="cpu">
            <n-input-number v-model:value="form.cpu" :min="1" :max="64" />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="RAM" path="ram">
            <n-input
              v-model:value="form.ram"
              placeholder="e.g. 2GB or 2048MB"
            />
          </n-form-item>
        </n-grid-item>
      </n-grid>

      <n-form-item label="Dynamic memory" path="dynamic_memory">
        <n-switch v-model:value="form.dynamic_memory" />
      </n-form-item>

      <n-grid cols="1 s:2" x-gap="12" v-if="form.dynamic_memory">
        <n-grid-item>
          <n-form-item label="Min RAM" path="min_ram">
            <n-input v-model:value="form.min_ram" placeholder="e.g. 1GB" />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="Max RAM" path="max_ram">
            <n-input v-model:value="form.max_ram" placeholder="e.g. 4GB" />
          </n-form-item>
        </n-grid-item>
      </n-grid>

      <n-form-item label="User (VM)" path="ci_user">
        <n-input v-model:value="form.ci_user" placeholder="e.g. ubuntu" />
      </n-form-item>

      <n-form-item label="SSH public key" path="ci_ssh_key">
        <n-input
          v-model:value="form.ci_ssh_key"
          type="textarea"
          placeholder="ssh-ed25519 AAAAC3... user@host"
          :autosize="{ minRows: 2, maxRows: 4 }"
        />
      </n-form-item>

      <n-form-item label="Network (cloud-init)" path="ci_network_mode">
        <n-select
          v-model:value="form.ci_network_mode"
          :options="[
            { label: 'DHCP (default)', value: 'dhcp' },
            { label: 'Static', value: 'static' },
          ]"
        />
      </n-form-item>

      <n-grid v-if="form.ci_network_mode === 'static'" cols="1 s:3" x-gap="12">
        <n-grid-item>
          <n-form-item label="Address (CIDR)" path="ci_ip">
            <n-input v-model:value="form.ci_ip" placeholder="10.200.0.50/24" />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="Gateway" path="ci_gw">
            <n-input v-model:value="form.ci_gw" placeholder="10.200.0.1" />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="DNS" path="ci_dns">
            <n-input
              v-model:value="form.ci_dns"
              placeholder="1.1.1.1,9.9.9.9"
            />
          </n-form-item>
        </n-grid-item>
      </n-grid>
    </n-form>

    <template #action>
      <n-space justify="end">
        <n-button quaternary @click="show = false">Cancel</n-button>
        <n-button type="primary" :loading="submitting" @click="submit">
          Create
        </n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup>
import {
  NButton,
  NIcon,
  NModal,
  NForm,
  NFormItem,
  NInput,
  NSelect,
  NInputNumber,
  NGrid,
  NGridItem,
  NSpace,
  NSwitch,
  NTooltip,
  NTag,
  NAlert,
  useMessage,
} from "naive-ui";
import { ref, watch, computed } from "vue";
import { AddOutline } from "@vicons/ionicons5";
import { adminEnqueueTask } from "@/api/tasks";
// import { adminNetworkProfiles } from "@/api/networks"; // when ready

const props = defineProps({
  tenantId: { type: String, required: true },
  agents: { type: Array, default: () => [] },
  canCreate: { type: Boolean, default: true },
  disabledReason: {
    type: String,
    default: "You don't have permission to create VMs.",
  },
  disks: { type: Array, default: () => [] },
});

// ⬇️ IMPORTANT: new emits so le parent peut catcher les erreurs (409, etc.)
const emit = defineEmits(["created", "error", "failed"]);

const show = ref(false);
const submitting = ref(false);
const formRef = ref(null);
const message = useMessage();

const agentOptions = computed(() => props.agents);
const diskOptions = computed(() =>
  (props.disks || []).map((disk) => {
    const sizeGB = disk.sizeMB ? Math.round(disk.sizeMB / 1024) : null;
    const sizeLabel = sizeGB ? `${sizeGB} GB` : "";
    const stateLabel = disk.state ? `• ${disk.state}` : "";
    const label = [disk.name || disk.refId, disk.agentId, sizeLabel]
      .filter(Boolean)
      .join(" • ");
    return {
      label: `${label} ${stateLabel}`.trim(),
      value: disk.value || disk.refId || disk.id,
      meta: disk,
    };
  })
);
const hasDisks = computed(() => diskOptions.value.length > 0);
const canOpenModal = computed(() => props.canCreate && hasDisks.value);
const tooltipText = computed(() =>
  hasDisks.value
    ? props.disabledReason
    : "Create or free a disk before provisioning a VM."
);

// Network profiles
const netProfilesLoading = ref(false);
const networkProfiles = ref([]);
const networkProfileOptions = computed(() =>
  networkProfiles.value.map((n) => ({
    label: n.name || n.id,
    value: n.id,
    meta: n,
  }))
);

const form = ref({
  tenantId: props.tenantId,
  agentId: "", // empty = auto election
  name: "",
  diskId: "",
  cpu: 2,
  ram: "2GB",
  dynamic_memory: true,
  min_ram: "1GB",
  max_ram: "4GB",
  networkProfileId: "",
  ci_user: "ubuntu",
  ci_ssh_key: "",
  ci_network_mode: "dhcp",
  ci_ip: "",
  ci_gw: "",
  ci_dns: "",
});
watch(
  () => props.tenantId,
  (v) => (form.value.tenantId = v)
);
watch(
  diskOptions,
  (opts) => {
    if (!opts.find((opt) => opt.value === form.value.diskId)) {
      form.value.diskId = opts[0]?.value || "";
    }
  },
  { immediate: true }
);

async function loadNetworkProfiles() {
  try {
    netProfilesLoading.value = true;
    // const { data } = await adminNetworkProfiles({ tenantId: props.tenantId });
    // networkProfiles.value = data?.data || [];
    networkProfiles.value = []; // placeholder if API not ready
  } catch {
    networkProfiles.value = [];
  } finally {
    netProfilesLoading.value = false;
  }
}
function openModal() {
  show.value = true;
  if (!networkProfiles.value.length) loadNetworkProfiles();
}

/** Rules */
const rules = {
  tenantId: {
    required: true,
    message: "Tenant is required",
    trigger: ["blur", "change"],
  },
  name: {
    required: true,
    message: "Name is required",
    trigger: ["blur", "change"],
  },
  diskId: {
    required: true,
    message: "Disk is required",
    trigger: ["blur", "change"],
  },
  cpu: {
    required: true,
    type: "number",
    message: "vCPU is required",
    trigger: "change",
  },
  ram: { required: true, message: "RAM is required", trigger: "blur" },
  ci_user: { required: true, message: "User is required", trigger: "blur" },
  ci_ssh_key: {
    required: true,
    message: "Public SSH key is required",
    trigger: "blur",
  },
  ci_ip: {
    validator: () =>
      form.value.ci_network_mode === "static" ? !!form.value.ci_ip : true,
    message: "CIDR address is required",
    trigger: "blur",
  },
  ci_gw: {
    validator: () =>
      form.value.ci_network_mode === "static" ? !!form.value.ci_gw : true,
    message: "Gateway is required",
    trigger: "blur",
  },
};

async function submit() {
  try {
    await formRef.value?.validate();
  } catch {
    return;
  }

  submitting.value = true;
  try {
    const cloudInit = {
      hostname: form.value.name,
      user: form.value.ci_user,
      ssh_authorized_keys: [form.value.ci_ssh_key],
      enableSerial: true,
      serialReboot: false,
      network:
        form.value.ci_network_mode === "static"
          ? {
              mode: "static",
              address: form.value.ci_ip,
              gateway: form.value.ci_gw,
              nameservers: form.value.ci_dns
                ? form.value.ci_dns
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                : [],
            }
          : { mode: "dhcp" },
    };

    const target = {
      kind: "vm",
      ...(form.value.agentId ? { agentId: form.value.agentId } : {}),
    };

    const payload = {
      tenantId: form.value.tenantId,
      target,
      action: "vm.create",
      data: {
        name: form.value.name,
        generation: 2, // forced Gen2
        ram: form.value.ram, // string; backend enrich -> memoryMB for quotas
        cpu: form.value.cpu,
        dynamic_memory: form.value.dynamic_memory,
        ...(form.value.dynamic_memory
          ? { min_ram: form.value.min_ram, max_ram: form.value.max_ram }
          : {}),
        diskId: form.value.diskId,
        cloudInit,
        ...(form.value.networkProfileId
          ? { networkProfileId: form.value.networkProfileId }
          : {}),
      },
      meta: { capability: "vm.create" },
    };

    await adminEnqueueTask(payload);
    message.success(`Creation requested for ${form.value.name}`);
    show.value = false;
    emit("created");
  } catch (e) {
    // ⬇️ Propager l’erreur au parent (qui gère 409/QUOTA_EXCEEDED proprement)
    emit("error", e);
    emit("failed", e);
    // Pas de message.error ici pour éviter le doublon avec le parent.
  } finally {
    submitting.value = false;
  }
}
</script>
