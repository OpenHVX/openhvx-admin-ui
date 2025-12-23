<!-- src/views/admin/TenantResources.vue -->
<template>
  <div class="page">
    <!-- ===== Toolbar (title, quick actions) ===== -->
    <page-toolbar
      :title="`Resources — ${tenantId}`"
      :subtitle="overviewSubtitle"
      :show-divider="true"
    >
      <template #badges>
        <n-tag round size="small" type="info">{{ tenantId }}</n-tag>
      </template>

      <template #actions>
        <n-space :size="8" wrap>
          <CreateVMButton
            :tenant-id="tenantId"
            :agents="agentOptions"
            :disks="availableDisks"
            @created="refreshAll"
            @error="onTaskError"
            @failed="onTaskError"
            :can-create="true"
          />

          <n-input
            v-model:value="q"
            size="small"
            placeholder="Search (name, agent, IP)…"
            clearable
            style="max-width: 260px"
          >
            <template #prefix>
              <n-icon><SearchOutline /></n-icon>
            </template>
          </n-input>

          <n-button
            size="small"
            quaternary
            :loading="loading"
            @click="refreshAll"
            title="Refresh"
          >
            <template #icon>
              <n-icon><RefreshOutline /></n-icon>
            </template>
            Refresh
          </n-button>

          <n-dropdown
            trigger="click"
            :options="pollingDropdown"
            @select="onPollingSelect"
          >
            <n-button size="small" quaternary title="Auto refresh interval">
              <template #icon>
                <n-icon><TimeOutline /></n-icon>
              </template>
              Auto: {{ pollingLabel }}
            </n-button>
          </n-dropdown>
        </n-space>
      </template>
    </page-toolbar>

    <!-- ===== KPIs (tenant scope) ===== -->
    <n-grid
      responsive="screen"
      cols="1 s:2 m:3 l:4"
      x-gap="12"
      y-gap="12"
      class="kpi-grid"
    >
      <n-grid-item>
        <stat-card title="VMs (total)">
          {{ fmtInt(ov.vms.total) }}
          <template #footer>
            <div class="kpi-line">
              <span>Running: {{ fmtInt(ov.vms.byState.Running || 0) }}</span>
              <span>Off: {{ fmtInt(ov.vms.byState.Off || 0) }}</span>
              <span>Saved: {{ fmtInt(ov.vms.byState.Saved || 0) }}</span>
            </div>
          </template>
        </stat-card>
      </n-grid-item>

      <n-grid-item>
        <stat-card title="vCPU">{{ fmtInt(ov.compute.vcpus) }}</stat-card>
      </n-grid-item>

      <n-grid-item>
        <stat-card title="Provisioned RAM">
          <span v-if="ov.compute.memMB">
            {{ Math.round(ov.compute.memMB / 1024) }} GB
          </span>
          <span v-else>—</span>
        </stat-card>
      </n-grid-item>

      <n-grid-item>
        <stat-card title="Storage (used / provisioned)">
          {{ fmtBytes(ov.storage.usedMB * MB) }} /
          {{ fmtBytes(ov.storage.provisionedMB * MB) }}
          <template #footer>
            <n-progress
              type="line"
              :percentage="storagePct"
              :height="8"
              :indicator-placement="'inside'"
            >
              <template #default>
                <div style="font-size: 11px">{{ storagePct.toFixed(0) }}%</div>
              </template>
            </n-progress>
          </template>
        </stat-card>
      </n-grid-item>
    </n-grid>

    <!-- ===== VM table ===== -->
    <n-card size="small" :bordered="true" class="block">
      <template #header>
        <div class="card-head">
          <div>Virtual Machines</div>
        </div>
      </template>

      <n-data-table
        :loading="loading"
        :columns="cols"
        :data="filtered"
        :bordered="false"
        size="small"
        :row-key="rowKey"
        checkable
        @update:checked-row-keys="onSel"
      />
    </n-card>

    <!-- ===== Storage table ===== -->
    <n-card size="small" :bordered="true" class="block">
      <template #header>
        <div class="card-head">
          <div>Storage</div>
          <n-tag size="small" round type="info">
            {{ storageRows.length }} disks
          </n-tag>
        </div>
      </template>
      <template #header-extra>
        <n-space :size="8">
          <n-button size="small" type="primary" @click="openCreateDiskModal">
            <template #icon>
              <n-icon><AddOutline /></n-icon>
            </template>
            New disk
          </n-button>
        </n-space>
      </template>

      <n-data-table
        :loading="loading"
        :columns="storageCols"
        :data="storageFiltered"
        :bordered="false"
        size="small"
        :row-key="storageRowKey"
        :pagination="false"
      />
    </n-card>

    <n-modal
      v-model:show="createDisk.show"
      preset="card"
      :mask-closable="false"
      title="Create disk"
      style="max-width: 480px"
    >
      <n-space vertical :size="16">
        <n-alert v-if="createDisk.error" type="error" :bordered="false">
          {{ createDisk.error }}
        </n-alert>

        <n-form
          ref="createDiskFormRef"
          :model="createDisk.form"
          :rules="createDiskRules"
          label-placement="top"
          size="small"
        >
          <n-form-item label="Disk name" path="name">
            <n-input
              v-model:value="createDisk.form.name"
              placeholder="e.g. disk-app-01"
            />
          </n-form-item>

          <n-form-item label="Size (GB)" path="sizeGB">
            <n-input-number
              v-model:value="createDisk.form.sizeGB"
              :min="1"
              :max="5120"
              :show-button="false"
              placeholder="e.g. 128"
            />
          </n-form-item>

          <n-form-item label="Source image" path="imageId">
            <n-select
              v-model:value="createDisk.form.imageId"
              :options="diskImageOptions"
              :loading="diskImagesLoading"
              filterable
              placeholder="Select an image from the catalog"
            />
          </n-form-item>

          <n-alert
            v-if="!diskImagesLoading && !diskImageOptions.length"
            type="warning"
            :bordered="false"
          >
            No images available. Import or publish an image before creating a
            disk.
          </n-alert>
        </n-form>
      </n-space>

      <template #footer>
        <n-space justify="end">
          <n-button quaternary @click="closeCreateDiskModal">Cancel</n-button>
          <n-button
            type="primary"
            :loading="createDisk.loading"
            @click="submitCreateDisk"
          >
            Create disk
          </n-button>
        </n-space>
      </template>
    </n-modal>

    <!-- ===== Serial Console modal ===== -->
    <ConsoleModal
      :show="consoleOpen"
      :vm-name="consoleVm?.name"
      :tunnel-id="consoleInfo.tunnelId"
      :expires-at="consoleInfo.expiresAt"
      :ws-url="consoleWsUrl"
      @update:show="consoleOpen = $event"
      @reconnect="reconnectConsole"
      @closed="onConsoleClosed"
    />

    <!-- ===== Edit VM modal (opened programmatically) ===== -->
    <EditVMButton
      v-if="editVm"
      ref="editRef"
      :hide-trigger="true"
      :vm="editVm"
      :tenant-id="tenantId"
      :agent-id="editVm.agentId"
      @updated="refreshAll"
    />
  </div>
</template>

<script setup>
import {
  NGrid,
  NGridItem,
  NCard,
  NProgress,
  NDataTable,
  NButton,
  NSpace,
  NIcon,
  NTag,
  NInput,
  NDropdown,
  NModal,
  NForm,
  NFormItem,
  NInputNumber,
  NSelect,
  NAlert,
  useDialog,
  useMessage,
} from "naive-ui";
import {
  h,
  computed,
  onMounted,
  onBeforeUnmount,
  ref,
  nextTick,
  watch,
  reactive,
} from "vue";
import PageToolbar from "@/components/common/PageToolbar.vue";
import StatCard from "@/components/common/StatCard.vue";
import {
  SearchOutline,
  RefreshOutline,
  EllipsisHorizontal,
  TrashOutline,
  PowerSharp,
  TerminalOutline,
  CreateOutline,
  TimeOutline,
  AddOutline,
} from "@vicons/ionicons5";
import { useRoute } from "vue-router";

// API helpers
import { adminTenantResources, adminImages } from "@/api/resources";
import { tenantOverview } from "@/api/metrics";
import { listAgents } from "@/api/agents";
import { adminEnqueueTask, makeTasksApi } from "@/api/tasks";

import CreateVMButton from "@/components/admin/CreateVMButton.vue";
import EditVMButton from "@/components/admin/EditVMButton.vue";
import ConsoleModal from "@/components/console/ConsoleModal.vue";
import { fmtInt, fmtBytes, pct } from "@/lib/format";

/* ----- constants / reactive state ----- */
const MB = 1024 * 1024;
const route = useRoute();
const tenantId = decodeURIComponent(route.params.tenantId);

const message = useMessage();
const dialog = useDialog();

const loading = ref(true);
const q = ref("");
const ov = ref({
  vms: { total: 0, byState: {} },
  compute: { vcpus: 0, memMB: 0 },
  storage: { usedMB: 0, provisionedMB: 0 },
  tasks: { last24h: { queued: 0, done: 0, error: 0 } },
});
const rows = ref([]);
const storageRows = ref([]);
const checked = ref([]);
const agentOptions = ref([]);

const consoleOpen = ref(false);
const consoleWsUrl = ref(null);
const consoleInfo = ref({ tunnelId: "", expiresAt: "" });
const consoleVm = ref(null);

const editVm = ref(null);
const editRef = ref(null);

const tasksApi = makeTasksApi("admin");
const createDiskFormRef = ref(null);
const createDisk = reactive({
  show: false,
  loading: false,
  error: "",
  form: {
    name: "",
    sizeGB: 64,
    imageId: "",
  },
});
const createDiskRules = {
  name: {
    required: true,
    trigger: ["blur", "input"],
    message: "Disk name is required",
  },
  sizeGB: {
    required: true,
    type: "number",
    trigger: ["blur", "change"],
    validator: (_, value) =>
      Number(value) > 0 || new Error("Disk size must be greater than zero"),
  },
  imageId: {
    required: true,
    trigger: ["blur", "change"],
    message: "Source image is required",
  },
};
const deletingDiskId = ref("");
const diskImages = ref([]);
const diskImagesLoading = ref(false);
const diskImageOptions = computed(() =>
  diskImages.value.map((img) => {
    const sizeGB = img.sizeBytes ? Math.round(img.sizeBytes / 1024 ** 3) : null;
    const labelParts = [
      img.name || img.id,
      img.os || img.kind || null,
      sizeGB ? `${sizeGB} GB` : null,
    ]
      .filter(Boolean)
      .join(" • ");
    return {
      label: labelParts || img.id,
      value: img.id,
      meta: img,
    };
  })
);

const pollingPresets = [
  { label: "Off", value: 0 },
  { label: "5 s", value: 5_000 },
  { label: "15 s", value: 15_000 },
  { label: "30 s", value: 30_000 },
  { label: "1 min", value: 60_000 },
  { label: "5 min", value: 300_000 },
];
const pollingValue = ref(0);
const pollingTimer = ref(null);
const pollingBusy = ref(false);

/* ----- derived values ----- */
const overviewSubtitle = computed(() => {
  const t = ov.value.tasks?.last24h || {};
  return `Tenant overview — 24h tasks: queued ${fmtInt(
    t.queued
  )}, done ${fmtInt(t.done)}, error ${fmtInt(t.error)}`;
});
const storagePct = computed(() => {
  const used = ov.value.storage.usedMB * MB;
  const prov = ov.value.storage.provisionedMB * MB;
  return prov ? (used / prov) * 100 : 0;
});
const filtered = computed(() => {
  const term = (q.value || "").toLowerCase().trim();
  if (!term) return rows.value;
  return rows.value.filter((r) => {
    const name = String(r.name || "").toLowerCase();
    const agent = String(r.agentId || "").toLowerCase();
    const ips = (r.ips || []).join(" ").toLowerCase();
    return name.includes(term) || agent.includes(term) || ips.includes(term);
  });
});
const storageFiltered = computed(() => {
  const term = (q.value || "").toLowerCase().trim();
  if (!term) return storageRows.value;
  return storageRows.value.filter((disk) => {
    const name = String(disk.name || "").toLowerCase();
    const agent = String(disk.agentId || "").toLowerCase();
    const state = String(disk.state || "").toLowerCase();
    const attached =
      typeof disk.attachedTo === "string"
        ? disk.attachedTo.toLowerCase()
        : String(
            disk.attachedTo?.name || disk.attachedTo?.refId || ""
          ).toLowerCase();
    return (
      name.includes(term) ||
      agent.includes(term) ||
      state.includes(term) ||
      attached.includes(term)
    );
  });
});
const pollingDropdown = computed(() =>
  pollingPresets.map((opt) => ({ label: opt.label, key: String(opt.value) }))
);
const pollingLabel = computed(() => {
  const opt = pollingPresets.find((o) => o.value === pollingValue.value);
  return opt ? opt.label : "Custom";
});
const availableDisks = computed(() =>
  storageRows.value.filter(
    (disk) =>
      disk.stateKey === "unattached" &&
      !disk.orphaned &&
      !disk.attachedTo &&
      disk.refId
  )
);

/* ----- table config ----- */
const rowKey = (r) => `${r.agentId}::${r.guid || r.id || r.name}`;
const renderIcon = (icon) => () => h(NIcon, null, { default: () => h(icon) });

function actionsMenu(r) {
  const state = String(r.state || "Unknown");
  const canStart = state !== "Running";
  const canStop =
    state === "Running" || state === "Paused" || state === "Saved";
  return [
    { key: "edit", label: "Edit", icon: renderIcon(CreateOutline) },
    {
      key: "console",
      label: "Serial console",
      icon: renderIcon(TerminalOutline),
    },
    { type: "divider" },
    {
      key: "start",
      label: "Start",
      icon: renderIcon(PowerSharp),
      disabled: !canStart,
    },
    {
      key: "off",
      label: "Shutdown",
      icon: renderIcon(PowerSharp),
      disabled: !canStop,
    },
    {
      key: "restart",
      label: "Restart",
      icon: renderIcon(PowerSharp),
      disabled: !canStop,
    },
    { type: "divider" },
    {
      key: "delete",
      label: "Delete",
      icon: renderIcon(TrashOutline),
      props: { style: "color: var(--n-error-color)" },
    },
  ];
}

function onAction(key, r) {
  if (key === "edit") return openEdit(r);
  if (key === "console") return openConsole(r);
  if (key === "start") return power(r, "start");
  if (key === "off") return power(r, "off");
  if (key === "restart") return power(r, "restart");
  if (key === "delete") return removeVM(r);
}

const cols = [
  {
    title: "Name",
    key: "name",
    ellipsis: true,
    render: (r) =>
      h("div", { class: "vm-name" }, [
        h("strong", r.name || "—"),
        r.display && r.display !== r.name
          ? h("div", { class: "muted" }, r.display)
          : null,
      ]),
  },
  {
    title: "Agent",
    key: "agentId",
    render: (r) => h("code", { style: "font-size:12px" }, r.agentId),
  },
  {
    title: "Provider",
    key: "provider",
    width: 110,
    render: (r) => r.provider || "—",
  },
  {
    title: "State",
    key: "state",
    render: (r) => {
      const s = String(r.state || "Unknown");
      const type =
        s === "Running"
          ? "success"
          : s === "Off"
          ? "default"
          : s === "Saved"
          ? "warning"
          : "info";
      return h(
        NTag,
        { size: "small", type, round: true },
        { default: () => s }
      );
    },
  },
  {
    title: "vCPU",
    key: "cpu",
    width: 70,
    render: (r) => fmtInt(r.cpu || r.cpuCount || 0),
  },
  {
    title: "RAM",
    key: "ramMB",
    width: 100,
    render: (r) => (r.ramMB ? `${Math.round(r.ramMB / 1024)} GB` : "—"),
  },
  {
    title: "vSwitch",
    key: "switches",
    render: (r) => {
      const arr = r.switches || [];
      if (!arr.length) return "—";
      return h(
        NSpace,
        { size: 4, wrap: true },
        {
          default: () =>
            arr
              .slice(0, 3)
              .map((sw) =>
                h(NTag, { size: "small", round: true }, { default: () => sw })
              ),
        }
      );
    },
  },
  {
    title: "IP",
    key: "ips",
    width: 170,
    render: (r) => ((r.ips || []).length ? r.ips.join(", ") : "—"),
  },
  {
    title: "",
    key: "actions",
    width: 56,
    align: "right",
    render: (r) =>
      h(
        NDropdown,
        {
          options: actionsMenu(r),
          onSelect: (k) => onAction(k, r),
          placement: "bottom-end",
        },
        {
          default: () =>
            h(
              NButton,
              {
                quaternary: true,
                size: "small",
                circle: true,
                title: "Actions",
              },
              {
                icon: () =>
                  h(NIcon, null, { default: () => h(EllipsisHorizontal) }),
              }
            ),
        }
      ),
  },
];

const storageRowKey = (disk) =>
  disk.key ||
  `${disk.agentId || "agent"}::${disk.refId || disk.id || disk.name}`;

function storageStateType(stateKey) {
  switch (stateKey) {
    case "attached":
      return "success";
    case "unattached":
      return "default";
    case "mismatch":
      return "warning";
    case "notfound":
      return "error";
    default:
      return "info";
  }
}

const storageCols = [
  {
    title: "Disk",
    key: "name",
    minWidth: 200,
    render: (disk) =>
      h("div", { class: "vm-name" }, [
        h("strong", disk.name || disk.refId || "—"),
        disk.refId && disk.refId !== disk.name
          ? h("div", { class: "muted" }, disk.refId)
          : null,
      ]),
  },
  {
    title: "Agent",
    key: "agentId",
    width: 200,
    render: (disk) =>
      disk.agentId ? h("code", { style: "font-size:12px" }, disk.agentId) : "—",
  },
  {
    title: "Size",
    key: "sizeMB",
    width: 140,
    render: (disk) => fmtBytes((Number(disk.sizeMB) || 0) * MB),
  },
  {
    title: "Used",
    key: "usedBytes",
    width: 160,
    render: (disk) => {
      const used = Number(disk.usedBytes) || 0;
      const total =
        Number(disk.sizeBytes) ||
        (Number(disk.sizeMB) || 0) * MB ||
        Number(disk.size) ||
        0;
      const per = total ? pct(used, total) : 0;
      return h("div", { style: "min-width:150px" }, [
        h(
          "div",
          { style: "font-size:12px;margin-bottom:4px" },
          `${fmtBytes(used)} / ${fmtBytes(total)}`
        ),
        h(
          "div",
          {
            style:
              "height:6px;background:var(--n-border-color);border-radius:4px;overflow:hidden",
          },
          [
            h("div", {
              class: "bar-fill",
              style: `width:${per}%;height:100%`,
            }),
          ]
        ),
      ]);
    },
  },
  {
    title: "State",
    key: "state",
    width: 120,
    render: (disk) =>
      h(
        NTag,
        {
          size: "small",
          round: true,
          type: storageStateType(disk.stateKey),
        },
        { default: () => disk.state || "Unknown" }
      ),
  },
  {
    title: "Attached to",
    key: "attachedTo",
    minWidth: 180,
    render: (disk) => formatAttachedLabel(disk.attachedTo),
  },
  {
    title: "",
    key: "storageActions",
    width: 60,
    align: "right",
    render: (disk) => renderDiskActions(disk),
  },
];

function formatAttachedLabel(attached) {
  if (!attached) return "—";
  if (typeof attached === "string") return attached;
  const name = attached.name || attached.displayName || "";
  const ref = attached.refId || attached.id || attached.guid || "";
  if (name && ref && name !== ref) return `${name} (${ref})`;
  return name || ref || "—";
}

function renderDiskActions(disk) {
  const disabled =
    disk.stateKey === "attached" && !disk.orphaned && disk.attachedTo;
  const key = disk.key || disk.refId || disk.id;
  const loading = deletingDiskId.value === key;
  return h(
    NButton,
    {
      quaternary: true,
      size: "small",
      circle: true,
      title: disabled ? "Detach the disk before deleting it" : "Delete disk",
      disabled,
      loading,
      onClick: () => {
        if (disabled || loading) return;
        confirmDeleteDisk(disk);
      },
    },
    {
      icon: () => h(NIcon, null, { default: () => h(TrashOutline) }),
    }
  );
}

/* ----- selection handling ----- */
function onSel(keys) {
  checked.value = keys;
}

function onPollingSelect(key) {
  const next = Number(key);
  pollingValue.value = Number.isFinite(next) ? next : 0;
}

/* ----- storage actions ----- */
function openCreateDiskModal() {
  createDisk.error = "";
  createDisk.show = true;
  if (!diskImages.value.length && !diskImagesLoading.value) {
    loadDiskImages();
  }
}

function closeCreateDiskModal() {
  createDisk.show = false;
}

async function loadDiskImages() {
  try {
    diskImagesLoading.value = true;

    const res = await adminImages();
    console.log(res.data);
    const items = res?.data?.data || res?.data || [];
    diskImages.value = Array.isArray(items) ? items : [];
  } catch (e) {
    diskImages.value = [];
    message.error(
      e?.response?.data?.message || e.message || "Failed to load disk images"
    );
  } finally {
    diskImagesLoading.value = false;
  }
}

async function submitCreateDisk() {
  try {
    await createDiskFormRef.value?.validate();
  } catch {
    return;
  }

  const sizeMB = Math.round(Number(createDisk.form.sizeGB || 0) * 1024);
  if (!sizeMB) return;

  createDisk.loading = true;
  try {
    await adminEnqueueTask({
      tenantId,
      target: {
        kind: "storage",
      },
      action: "storage.create",
      data: {
        name: createDisk.form.name,
        sizeMB,
        imageId: createDisk.form.imageId,
      },
      meta: { capability: "storage.create" },
    });
    message.success(`Creation requested for disk ${createDisk.form.name}`);
    createDisk.show = false;
    createDisk.error = "";
    createDisk.form.name = "";
    createDisk.form.sizeGB = 64;
    createDisk.form.imageId = diskImageOptions.value[0]?.value || "";
    refreshAll({ silent: true });
  } catch (e) {
    const handled = handleApiError(e, "storage.create");
    if (!handled) {
      createDisk.error =
        e?.response?.data?.message || e.message || "Failed to create disk";
    }
  } finally {
    createDisk.loading = false;
  }
}

function confirmDeleteDisk(disk) {
  dialog.warning({
    title: `Delete disk ${disk.name || disk.refId || disk.id}?`,
    content: "This action is irreversible.",
    positiveText: "Delete",
    negativeText: "Cancel",
    onPositiveClick: () => deleteDisk(disk),
  });
}

async function deleteDisk(disk) {
  const key = disk.key || disk.refId || disk.id;
  deletingDiskId.value = key;
  try {
    await adminEnqueueTask({
      tenantId,
      target: {
        kind: "storage",
        ...(disk.agentId ? { agentId: disk.agentId } : {}),
        refId: disk.refId || disk.id,
      },
      action: "storage.delete",
      data: { diskId: disk.refId || disk.id },
      meta: { capability: "storage.delete" },
    });
    message.success(
      `Deletion requested for disk ${disk.name || disk.refId || disk.id}`
    );
    await refreshAll({ silent: true });
  } catch (e) {
    handleApiError(e, "storage.delete");
  } finally {
    deletingDiskId.value = "";
  }
}

/* ----- API mapping (GET resources) ----- */
const toNumber = (val) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};
const bytesToMB = (val) => toNumber(val) / MB;

function normalizeVM(item = {}) {
  const guid = item.guid || item.id || item.refId || null;
  const nics = Array.isArray(item.networkAdapters)
    ? item.networkAdapters
    : Array.isArray(item.nics)
    ? item.nics
    : [];
  const nicIps = Array.isArray(nics)
    ? nics.flatMap((n) => {
        const ips = n?.ips || n?.ipAddresses || [];
        return (Array.isArray(ips) ? ips : []).map((ip) =>
          typeof ip === "string" ? ip : ip?.address || ip?.ip || ""
        );
      })
    : [];
  const ips = Array.isArray(item.ips) && item.ips.length ? item.ips : nicIps;
  const switches =
    Array.isArray(item.switches) && item.switches.length
      ? item.switches
      : Array.isArray(nics)
      ? nics
          .map((n) => n?.switch || n?.switchId || n?.network || n?.networkId)
          .filter(Boolean)
      : [];
  const disks = Array.isArray(item.storage)
    ? item.storage
    : Array.isArray(item.disks)
    ? item.disks
    : [];
  const diskProvMB =
    item.diskProvMB ??
    disks.reduce((a, d) => {
      const mb =
        toNumber(d?.vhd?.sizeMB) ||
        toNumber(d?.sizeMB) ||
        (d?.sizeBytes ? bytesToMB(d.sizeBytes) : 0);
      return a + mb;
    }, 0);
  const diskUsedMB =
    item.diskUsedMB ??
    disks.reduce((a, d) => {
      const mb =
        toNumber(d?.vhd?.fileSizeMB) ||
        toNumber(d?.usedMB) ||
        (d?.usedBytes
          ? bytesToMB(d.usedBytes)
          : d?.sizeBytes
          ? bytesToMB(d.sizeBytes)
          : 0);
      return a + mb;
    }, 0);

  const providerLabel = (() => {
    if (item.provider?.hyperv || item.kind === "vm" || item.kind === "hyperv")
      return "Hyper-V";
    if (typeof item.provider === "string") return item.provider;
    if (item.provider?.type) return String(item.provider.type);
    return item.kind ? String(item.kind).toUpperCase() : "";
  })();

  return {
    tenantId,
    agentId: item.agentId || item.agent || "",
    guid,
    id: guid,
    name: item.name || "—",
    display: item.displayName || "",
    state: item.powerState || "Unknown",
    cpu:
      toNumber(item.cpu?.vcpus) ||
      toNumber(item.configuration?.cpu?.count) ||
      toNumber(item.cpuCount) ||
      (typeof item.cpu === "number" ? item.cpu : 0) ||
      0,
    ramMB:
      toNumber(item.memoryMb) ||
      toNumber(item.memoryMB) ||
      toNumber(item.configuration?.memory?.startupMB) ||
      toNumber(item.memoryAssignedMB) ||
      0,
    switches,
    ips: ips.filter(Boolean),
    diskProvMB,
    diskUsedMB,
    provider: providerLabel,
    generation:
      item.provider?.hyperv?.generation ?? item.generation ?? item.gen ?? null,
    firmware:
      item.firmware ??
      (item.provider?.hyperv?.secureBoot !== undefined
        ? { secureBoot: !!item.provider.hyperv.secureBoot }
        : item.secureBoot !== undefined
        ? { secureBoot: !!item.secureBoot }
        : undefined),
  };
}

function normalizeStorage(item = {}) {
  const refId = item.refId || item.resourceId || item.id || item.name;
  const stateRaw = String(item.state || "Unknown");
  const stateKey = stateRaw.toLowerCase();
  const key = `${item.agentId || "agent"}::${refId || item.name || ""}`;
  const sizeMB =
    toNumber(item.sizeMB) ||
    (item.sizeBytes ? bytesToMB(item.sizeBytes) : 0) ||
    toNumber(item.capacityMB);
  const sizeBytes =
    toNumber(item.sizeBytes) ||
    toNumber(item.disk?.sizeBytes) ||
    toNumber(item.disk?.sizeMB ? item.disk.sizeMB * MB : 0) ||
    sizeMB * MB;
  const usedBytes =
    toNumber(item.usedBytes) ||
    toNumber(item.usedMB) * MB ||
    toNumber(item.disk?.usedBytes) ||
    toNumber(item.disk?.usedMB ? item.disk.usedMB * MB : 0);
  return {
    tenantId,
    agentId: item.agentId || "",
    id: refId,
    refId,
    key,
    name: item.name || refId || "—",
    sizeMB,
    sizeBytes,
    usedBytes,
    state: stateRaw,
    stateKey,
    attachedTo: item.attachedTo || item.attachedVm || null,
    orphaned: !!item.orphaned,
    assignedAt: item.assignedAt,
    ha: !!item.ha,
    value: refId,
  };
}

function normalizeStateCounts(map = {}) {
  const result = {};
  Object.entries(map || {}).forEach(([key, value]) => {
    if (!key) return;
    const normalizedKey = normalizeStateKey(key);
    result[normalizedKey] = (result[normalizedKey] || 0) + toNumber(value);
  });
  return result;
}

function normalizeStateKey(key) {
  const lc = String(key || "").toLowerCase();
  if (lc === "running") return "Running";
  if (lc === "off" || lc === "stopped") return "Off";
  if (lc === "saved" || lc === "saving") return "Saved";
  if (lc === "paused") return "Paused";
  if (lc === "unknown") return "Unknown";
  if (!key) return "Unknown";
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function computeVmStateCounts(list = []) {
  const counts = {};
  (list || []).forEach((item) => {
    const key = normalizeStateKey(item?.state);
    counts[key] = (counts[key] || 0) + 1;
  });
  return {
    total: Array.isArray(list) ? list.length : 0,
    byState: counts,
  };
}

/* ----- API loaders ----- */
async function loadOverview() {
  const res = await tenantOverview(tenantId);
  const raw = res?.data?.data ?? res?.data ?? res;
  if (!raw) return;

  const entry = Array.isArray(raw)
    ? raw.find((item) => item?.tenantId === tenantId) || raw[0]
    : raw;
  if (!entry) return;

  const quotas = entry.quotas || {};
  const vmQuota = quotas.vmCount || {};
  const cpuQuota = quotas.cpu || {};
  const memQuota = quotas.memoryMB || quotas.memoryMb || {};
  const storageQuota = quotas.storageMB || quotas.storageMb || {};

  const vms = entry.vms || {
    total: toNumber(vmQuota.used),
    byState: {},
  };
  const compute = entry.compute || {
    vcpus: toNumber(cpuQuota.used),
    memMB: toNumber(memQuota.used),
  };
  const storage = entry.storage || {
    usedMB: toNumber(storageQuota.used),
    provisionedMB: toNumber(storageQuota.limit),
  };

  ov.value = {
    vms: {
      total: toNumber(vms.total) || toNumber(vmQuota.used),
      byState: normalizeStateCounts(vms.byState || {}),
    },
    compute: {
      vcpus: toNumber(compute.vcpus) || toNumber(cpuQuota.used),
      memMB: toNumber(compute.memMB) || toNumber(memQuota.used),
    },
    storage: {
      usedMB: toNumber(storage.usedMB) || toNumber(storageQuota.used),
      provisionedMB:
        toNumber(storage.provisionedMB) || toNumber(storageQuota.limit),
    },
    tasks: entry.tasks || { last24h: { queued: 0, done: 0, error: 0 } },
  };
}

async function loadResources() {
  const res = await adminTenantResources(tenantId);
  const items = res?.data?.items || res?.data?.data || res?.data || [];
  const vmList = [];
  const storageList = [];
  (Array.isArray(items) ? items : []).forEach((item) => {
    const kind = String(item.kind || "").toLowerCase();
    if (kind === "storage") {
      storageList.push(normalizeStorage(item));
    } else if (kind === "vm" || !kind) {
      vmList.push(normalizeVM(item));
    }
  });
  rows.value = vmList;
  storageRows.value = storageList;

  const vmStats = computeVmStateCounts(vmList);
  ov.value = {
    ...ov.value,
    vms: {
      total: vmStats.total,
      byState: vmStats.byState,
    },
  };
}

async function loadAgents() {
  try {
    const res = await listAgents();

    const items = res?.data?.data ?? [];
    const arr = Array.isArray(items) ? items : [];

    agentOptions.value = arr
      .filter(Boolean)
      .map((a) => ({
        label: a.displayName ?? a.name ?? a.id ?? a.agentId,
        value: a.id ?? a.agentId,
        agentId: a.agentId ?? a.id,
        host: a.host,
      }))
      .sort((x, y) => String(x.label).localeCompare(String(y.label)));
  } catch (e) {
    message.error(
      e?.response?.data?.message || e.message || "Failed to load agents"
    );
    agentOptions.value = [];
  }
}

/* ----- refresh orchestrator ----- */
async function refreshAll(opts) {
  const options =
    opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
  const silent = !!options.silent;
  if (!silent) loading.value = true;
  try {
    await Promise.all([loadOverview(), loadResources(), loadAgents()]);
  } catch (e) {
    message.error(
      e?.response?.data?.message || e.message || "Failed to load data"
    );
  } finally {
    if (!silent) loading.value = false;
  }
}

function clearPollingTimer() {
  if (pollingTimer.value) {
    clearInterval(pollingTimer.value);
    pollingTimer.value = null;
  }
}

async function runPollingRefresh() {
  if (loading.value || pollingBusy.value) return;
  pollingBusy.value = true;
  try {
    await refreshAll({ silent: true });
  } finally {
    pollingBusy.value = false;
  }
}

watch(
  () => pollingValue.value,
  (val) => {
    clearPollingTimer();
    if (val > 0) {
      runPollingRefresh();
      pollingTimer.value = setInterval(runPollingRefresh, val);
    }
  },
  { immediate: true }
);

onBeforeUnmount(clearPollingTimer);

onMounted(refreshAll);

watch(
  diskImageOptions,
  (opts) => {
    if (!opts.find((opt) => opt.value === createDisk.form.imageId)) {
      createDisk.form.imageId = opts[0]?.value || "";
    }
  },
  { immediate: true }
);

/* ----- error handling (quota-aware) ------------------------------------- */
function handleApiError(e, context = "action") {
  const status = e?.response?.status;
  const code = e?.response?.data?.code || e?.code;
  const msg =
    e?.response?.data?.message ||
    e?.response?.data?.error ||
    e?.message ||
    "Action failed";
  const details = e?.response?.data?.details;

  // Treat HTTP 409 as quota exceeded even if code is missing (Axios default msg is unhelpful)
  if (code === "QUOTA_EXCEEDED" || status === 409) {
    const reasons =
      details?.reasons ||
      details?.reason ||
      (typeof msg === "string" && msg.includes("Quota exceeded")
        ? [msg.replace(/^.*Quota exceeded:? ?/i, "")]
        : []);
    const list =
      Array.isArray(reasons) && reasons.length
        ? `\n\nDetails:\n- ${reasons.join("\n- ")}`
        : "";

    dialog.error({
      title: "Quota exceeded",
      content:
        `The tenant has reached one or more quota limits.\n` +
        `Action: ${context}${list}`,
      positiveText: "OK",
    });
    return true;
  }

  // Other validation errors
  if (status === 422) {
    dialog.warning({
      title: "Invalid request",
      content: msg || "Please check the form values.",
      positiveText: "OK",
    });
    return true;
  }

  // Fallback
  message.error(msg);
  return false;
}

// Hook errors from CreateVMButton (the component should emit error/failed with the axios error)
function onTaskError(e) {
  handleApiError(e, "vm.create");
}

/* ----- task helpers (actions) ------------------------------------------- */
function vmTarget(r) {
  return { kind: "vm", agentId: r.agentId, refId: r.guid || r.id || r.name };
}

async function power(r, state) {
  try {
    await adminEnqueueTask({
      tenantId,
      target: vmTarget(r),
      action: "vm.power",
      data: { guid: r.guid || r.id || r.name, state },
    });
    message.success(`Action "${state}" sent to ${r.name}`);
  } catch (e) {
    handleApiError(e, `vm.power:${state}`);
  }
}

function removeVM(r) {
  dialog.warning({
    title: `Delete ${r.name}?`,
    content: "This action is irreversible.",
    positiveText: "Delete",
    negativeText: "Cancel",
    onPositiveClick: async () => {
      try {
        await adminEnqueueTask({
          tenantId,
          target: vmTarget(r),
          action: "vm.delete",
          data: { guid: r.guid, forceStop: true },
        });
        message.success(`Deletion requested for ${r.name}`);
      } catch (e) {
        handleApiError(e, "vm.delete");
      }
    },
  });
}

/* ----- serial console flow ----- */
async function openConsole(r) {
  consoleVm.value = r;
  consoleOpen.value = true;
  consoleWsUrl.value = null;

  try {
    const res = await tasksApi.enqueueTask({
      tenantId,
      target: vmTarget(r),
      action: "console.serial.open",
      data: {},
    });

    const c = res?.console || res?._console || res?.data?.console;
    if (!c?.wsUrl) throw new Error("Invalid response (missing wsUrl)");

    consoleInfo.value = {
      tunnelId: c.tunnelId || "",
      expiresAt: c.expiresAt || "",
    };
    consoleWsUrl.value = c.wsUrl;
  } catch (e) {
    consoleOpen.value = false;
    handleApiError(e, "console.serial.open");
  }
}

function reconnectConsole() {
  if (consoleVm.value) openConsole(consoleVm.value);
}

function onConsoleClosed() {
  consoleWsUrl.value = null;
  consoleVm.value = null;
}

/* ----- edit modal flow ----- */
async function openEdit(r) {
  editVm.value = r;
  await nextTick();
  editRef.value?.open();
}
</script>

<style scoped>
.page {
  display: grid;
  gap: 12px;
}
.block {
  margin-top: 8px;
}

.two-col {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}
@media (min-width: 1100px) {
  .two-col {
    grid-template-columns: 1fr 1fr;
  }
}

.bar-fill {
  background: var(--n-primary-color);
}
.kpi-line {
  display: flex;
  gap: 12px;
  font-size: 12px;
  opacity: 0.9;
}

.kpi-grid :deep(.n-card) {
  min-height: var(--kpi-h, 128px);
  display: flex;
  flex-direction: column;
}
.kpi-grid :deep(.n-card__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.kpi-grid :deep(.n-card__footer) {
  margin-top: auto;
}

.metric-big {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.2;
}
.bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}
.bar-row :deep(.n-progress) {
  flex: 1;
}
.pct {
  min-width: 36px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
}

.vm-name .muted {
  font-size: 11px;
  opacity: 0.75;
}
</style>
