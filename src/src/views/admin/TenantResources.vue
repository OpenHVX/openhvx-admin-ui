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
} from "@vicons/ionicons5";
import { useRoute } from "vue-router";

// API helpers
import { adminTenantResources } from "@/api/resources";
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
const checked = ref([]);
const agentOptions = ref([]);

const consoleOpen = ref(false);
const consoleWsUrl = ref(null);
const consoleInfo = ref({ tunnelId: "", expiresAt: "" });
const consoleVm = ref(null);

const editVm = ref(null);
const editRef = ref(null);

const tasksApi = makeTasksApi("admin");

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
const pollingDropdown = computed(() =>
  pollingPresets.map((opt) => ({ label: opt.label, key: String(opt.value) }))
);
const pollingLabel = computed(() => {
  const opt = pollingPresets.find((o) => o.value === pollingValue.value);
  return opt ? opt.label : "Custom";
});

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
    title: "Disk",
    key: "disk",
    width: 180,
    render: (r) => {
      const used = Number(r.diskUsedMB || 0) * MB;
      const prov = Number(r.diskProvMB || 0) * MB;
      const per = prov ? pct(used, prov) : 0;
      return h("div", { style: "min-width:160px" }, [
        h(
          "div",
          { style: "font-size:12px;margin-bottom:4px" },
          `${fmtBytes(used)} / ${fmtBytes(prov)}`
        ),
        h(
          "div",
          {
            style:
              "height:8px;background:var(--n-border-color);border-radius:6px;overflow:hidden",
          },
          [h("div", { class: "bar-fill", style: `width:${per}%;height:100%` })]
        ),
      ]);
    },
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

/* ----- selection handling ----- */
function onSel(keys) {
  checked.value = keys;
}

function onPollingSelect(key) {
  const next = Number(key);
  pollingValue.value = Number.isFinite(next) ? next : 0;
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
    state: item.powerState || item.state || "Unknown",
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
      byState: vms.byState || {},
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
  rows.value = (Array.isArray(items) ? items : []).map(normalizeVM);
}

async function loadAgents() {
  try {
    const res = await listAgents();

    const items = res?.data?.data ?? [];
    const arr = Array.isArray(items) ? items : [];

    console.log("Agents response:", arr);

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
