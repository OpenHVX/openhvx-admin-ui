<template>
  <div class="page">
    <page-toolbar title="Overview">
      <!-- Right-side toolbar actions -->
      <template #actions>
        <n-space :size="6" wrap>
          <n-tag size="small" type="warning" round>
            Queued: {{ fmtInt(overview.tasks.last24h.queued) }}
          </n-tag>
          <n-tag size="small" type="success" round>
            Done: {{ fmtInt(overview.tasks.last24h.done) }}
          </n-tag>
          <n-tag size="small" type="error" round>
            Error: {{ fmtInt(overview.tasks.last24h.error) }}
          </n-tag>
        </n-space>
      </template>
    </page-toolbar>

    <n-spin :show="loading">
      <n-grid
        responsive="screen"
        cols="1 s:2 m:3 l:4 xl:6"
        x-gap="12"
        y-gap="12"
        class="kpi-grid"
        style="--kpi-h: 128px"
      >
        <n-grid-item>
          <stat-card title="Agents (online)">
            {{ fmtInt(overview.agents.online) }}/{{
              fmtInt(overview.agents.total)
            }}
            <template #footer>
              <n-progress
                type="line"
                :percentage="agentsPctOnline"
                :height="8"
                processing
              />
            </template>
          </stat-card>
        </n-grid-item>

        <n-grid-item>
          <stat-card title="Tenants" :value="fmtInt(overview.tenants.total)" />
        </n-grid-item>

        <n-grid-item>
          <stat-card title="VMs (global)" :value="fmtInt(overview.vms.total)">
            <template #footer>
              <div class="kpi-line">
                <span
                  >Running:
                  {{ fmtInt(overview.vms.byState.Running || 0) }}</span
                >
                <span>Off: {{ fmtInt(overview.vms.byState.Off || 0) }}</span>
                <span
                  >Saved: {{ fmtInt(overview.vms.byState.Saved || 0) }}</span
                >
              </div>
            </template>
          </stat-card>
        </n-grid-item>

        <n-grid-item>
          <stat-card
            title="CPU Cores (global)"
            :value="fmtInt(overview.compute.cpuCores)"
          />
        </n-grid-item>

        <n-grid-item>
          <stat-card
            title="RAM (global)"
            :value="
              overview.compute.memMB
                ? Math.round(overview.compute.memMB / 1024) + ' GB'
                : '—'
            "
          />
        </n-grid-item>

        <n-grid-item>
          <stat-card title="Storage (global)">
            {{ fmtBytes(dsUsedBytes) }} /
            {{ fmtBytes(overview.datastores.totalBytes) }}
            <template #footer>
              <n-progress
                type="line"
                :percentage="dsUsedPct"
                :height="8"
                processing
              />
            </template>
          </stat-card>
        </n-grid-item>
      </n-grid>

      <div class="block two-col">
        <n-card title="Compute by agent" size="small" :bordered="true">
          <n-data-table
            :columns="colsCompute"
            :data="tableCompute"
            :bordered="false"
            size="small"
          />
        </n-card>

        <n-card
          title="Recent tasks"
          size="small"
          :bordered="true"
          class="tasks-card"
        >
          <div class="tasks-table">
            <n-data-table
              :columns="colsTasks"
              :data="latestTasks"
              :bordered="false"
              size="small"
            />
          </div>
        </n-card>
      </div>
    </n-spin>
  </div>
</template>

<script setup>
import { onMounted, ref, computed, h } from "vue";
import {
  NGrid,
  NGridItem,
  NCard,
  NProgress,
  NTag,
  NSpace,
  NDataTable,
  NSpin,
} from "naive-ui";
import PageToolbar from "@/components/common/PageToolbar.vue";
import StatCard from "@/components/common/StatCard.vue";
import { adminOverview, adminCompute } from "@/api/metrics";
import { fmtInt, fmtBytes, pct } from "@/lib/format";

const loading = ref(true);
const overview = ref({
  agents: { total: 0, online: 0, offline: 0 },
  tenants: { total: 0 },
  vms: { total: 0, byState: {} },
  compute: { cpuCores: 0, memMB: 0 },
  datastores: { totalBytes: 0, freeBytes: 0 },
  tasks: { last24h: { queued: 0, done: 0, error: 0 } },
});
const tableCompute = ref([]);
const latestTasks = computed(() => overview.value.tasks?.latest || []);

const agentsPctOnline = computed(() =>
  pct(overview.value.agents.online, overview.value.agents.total)
);
const datastoreTotals = computed(
  () =>
    overview.value.datastores ||
    overview.value.storage || { totalBytes: 0, freeBytes: 0 }
);
const dsUsedBytes = computed(() => {
  const total = Number(datastoreTotals.value.totalBytes) || 0;
  const free = Number(datastoreTotals.value.freeBytes) || 0;
  return Math.max(total - free, 0);
});
const dsUsedPct = computed(() =>
  pct(dsUsedBytes.value, datastoreTotals.value.totalBytes || 0)
);

// Tables
const colsCompute = [
  { title: "Agent", key: "agentId" },
  { title: "Hostname", key: "hostname" },
  { title: "CPU Cores", key: "cpuCores", render: (r) => fmtInt(r.cpuCores) },
  {
    title: "RAM",
    key: "memMB",
    render: (r) => (r.memMB ? Math.round(r.memMB / 1024) + " GB" : "—"),
  },
  { title: "OS", key: "os" },
];

const colsTasks = [
  { title: "Action", key: "action" },
  { title: "Tenant", key: "tenantId" },
  { title: "Agent", key: "agentId" },
  {
    title: "Status",
    key: "status",
    render: (row) =>
      h(
        NTag,
        {
          size: "small",
          round: true,
          type:
            row.status === "done"
              ? "success"
              : row.status === "error"
              ? "error"
              : "info",
        },
        { default: () => row.status || "unknown" }
      ),
  },
  {
    title: "Queued",
    key: "queuedAt",
    render: (row) => formatTs(row.queuedAt),
  },
  {
    title: "Finished",
    key: "finishedAt",
    render: (row) => formatTs(row.finishedAt),
  },
  {
    title: "Error",
    key: "error",
    ellipsis: true,
    render: (row) => (row.error ? row.error.split("\n")[0] : "—"),
  },
];

const numberOrZero = (val) => {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
};

function formatTs(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function normalizeStorageTotals(input = {}) {
  const capacity = input.capacity || {};
  const total =
    numberOrZero(
      input.totalBytes ??
        input.total ??
        capacity.totalBytes ??
        capacity.total ??
        0
    ) || 0;
  const used = numberOrZero(
    input.usedBytes ?? capacity.usedBytes ?? input.used ?? 0
  );
  const freeCandidate =
    input.freeBytes ??
    input.availableBytes ??
    input.availBytes ??
    capacity.availBytes ??
    capacity.availableBytes;
  const free =
    freeCandidate !== undefined
      ? numberOrZero(freeCandidate)
      : Math.max(total - used, 0);

  return {
    totalBytes: total,
    usedBytes: Math.min(total, Math.max(used, 0)),
    freeBytes: Math.min(total, Math.max(free, 0)),
    byStorage: input.byStorage || [],
  };
}

onMounted(async () => {
  loading.value = true;
  try {
    const [o, c] = await Promise.all([
      adminOverview(),
      adminCompute(),
    ]);
    const payload = o.data?.data ?? o.data ?? {};
    const storageInput = payload.datastores || payload.storage || {};
    const normalizedStorage = normalizeStorageTotals(storageInput);
    overview.value = {
      ...overview.value,
      ...payload,
      agents: { ...overview.value.agents, ...(payload.agents || {}) },
      tenants: { ...overview.value.tenants, ...(payload.tenants || {}) },
      vms: { ...overview.value.vms, ...(payload.vms || {}) },
      compute: { ...overview.value.compute, ...(payload.compute || {}) },
      datastores: {
        ...overview.value.datastores,
        ...normalizedStorage,
      },
      tasks: {
        ...overview.value.tasks,
        ...(payload.tasks || {}),
        last24h: {
          ...overview.value.tasks.last24h,
          ...(payload.tasks?.last24h || {}),
        },
      },
    };
    tableCompute.value = c.data?.byAgent || [];
  } finally {
    loading.value = false;
  }
});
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
.kpi-grid :deep(.n-grid-item),
.kpi-grid :deep(.n-card),
.kpi-grid :deep(.n-card__content),
.kpi-grid :deep(.n-card__footer) {
  overflow: visible;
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

.tasks-table {
  max-height: 360px;
  overflow: auto;
}

/* Mobile/tablet: allow cards to grow */
@media (max-width: 960px) {
  .kpi-grid :deep(.n-card) {
    min-height: 0;
    height: auto;
  }
  .kpi-grid :deep(.n-card__content) {
    justify-content: flex-start;
  }
}
</style>
