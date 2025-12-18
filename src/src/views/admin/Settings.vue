<template>
  <div class="page settings">
    <page-toolbar
      title="Settings"
      subtitle="Manage Personal Access Tokens"
      :show-divider="true"
    />

    <n-card title="Personal access tokens" size="small" :bordered="true">
      <n-alert type="warning" :bordered="false" style="margin-bottom: 12px">
        Tokens are shown only once after creation. Store them securely and avoid
        sharing them outside automation workflows.
      </n-alert>

      <div class="pane-head">
        <p class="description">
          Full-access tokens for the admin API (admin-api.*). They inherit your
          current permissions.
        </p>
        <n-space :size="8">
          <n-button
            size="small"
            quaternary
            :loading="state.loading"
            @click="fetchPats({ force: true })"
          >
            <template #icon>
              <n-icon><RefreshOutline /></n-icon>
            </template>
            Refresh
          </n-button>
          <n-button size="small" type="primary" @click="openCreate">
            <template #icon>
              <n-icon><AddOutline /></n-icon>
            </template>
            New PAT
          </n-button>
        </n-space>
      </div>

      <n-text depth="3" class="endpoint-hint">
        Use the <code>Authorization: Bearer &lt;token&gt;</code> header against
        the admin-api.* host.
      </n-text>

      <n-alert
        v-if="state.error"
        type="error"
        :bordered="false"
        style="margin: 12px 0"
      >
        {{ state.error }}
      </n-alert>

      <n-data-table
        :columns="columns"
        :data="state.rows"
        :loading="state.loading"
        :bordered="false"
        :pagination="false"
        size="small"
        :row-key="rowKey"
      />
    </n-card>

    <n-modal
      v-model:show="createModal.show"
      preset="card"
      :mask-closable="false"
      style="max-width: 520px"
      title="New admin PAT"
    >
      <n-space vertical :size="16">
        <n-alert v-if="createModal.error" type="error" :bordered="false">
          {{ createModal.error }}
        </n-alert>

        <n-form :model="createModal.form" label-placement="top" size="small">
          <n-form-item label="Label (optional)">
            <n-input
              v-model:value="createModal.form.label"
              placeholder="e.g. Terraform pipeline"
              maxlength="64"
            />
          </n-form-item>

          <n-form-item label="Expiration (days)">
            <n-input-number
              v-model:value="createModal.form.expiresInDays"
              :min="1"
              :max="365"
              placeholder="Default policy"
              :show-button="false"
            />
          </n-form-item>
          <n-text depth="3" style="font-size: 12px">
            Leave empty to apply the server-side default expiration.
          </n-text>
        </n-form>

        <n-alert
          v-if="createModal.token"
          type="success"
          :bordered="true"
          class="token-alert"
        >
          <strong>Token created.</strong> Copy and store it now — it won't be
          shown again.
          <div class="token-preview-full">
            <code>{{ createModal.token }}</code>
            <n-button
              secondary
              size="tiny"
              style="margin-left: 8px"
              @click="copyToken"
            >
              <template #icon>
                <n-icon><CopyOutline /></n-icon>
              </template>
              Copy
            </n-button>
          </div>
        </n-alert>
      </n-space>

      <template #footer>
        <n-space justify="end">
          <n-button quaternary @click="closeCreateModal">Close</n-button>
          <n-button
            v-if="!createModal.token"
            type="primary"
            :loading="createModal.loading"
            @click="submitCreate"
          >
            Create PAT
          </n-button>
        </n-space>
      </template>
    </n-modal>
  </div>
</template>

<script setup>
import { reactive, onMounted, h } from "vue";
import {
  NCard,
  NDataTable,
  NButton,
  NSpace,
  NAlert,
  NIcon,
  NText,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NModal,
  NTag,
  NPopconfirm,
} from "naive-ui";
import {
  AddOutline,
  RefreshOutline,
  TrashOutline,
  CopyOutline,
} from "@vicons/ionicons5";
import PageToolbar from "@/components/common/PageToolbar.vue";
import { useMessage } from "naive-ui";
import { useApi } from "@/composables/useApi";
import { listAdminPats, createAdminPat, deleteAdminPat } from "@/api/auth";

const message = useMessage();
const { guard } = useApi();

const state = reactive({
  rows: [],
  loading: false,
  loaded: false,
  error: "",
  revokingId: null,
});

onMounted(() => {
  fetchPats();
});

async function fetchPats({ force = false } = {}) {
  if (state.loading && !force) return;
  if (state.loaded && !force) return;
  state.loading = true;
  state.error = "";
  try {
    const data = await guard(listAdminPats());
    state.rows = normalizeRows(data);
    state.loaded = true;
  } catch (err) {
    state.error =
      err?.response?.data?.error || err?.message || "Failed to load PATs";
  } finally {
    state.loading = false;
  }
}

const createModal = reactive({
  show: false,
  loading: false,
  error: "",
  token: "",
  form: { label: "", expiresInDays: null },
});

function openCreate() {
  resetCreateForm();
  createModal.show = true;
  createModal.token = "";
  createModal.error = "";
}

function closeCreateModal() {
  createModal.show = false;
}

function resetCreateForm() {
  createModal.form.label = "";
  createModal.form.expiresInDays = null;
}

async function submitCreate() {
  createModal.loading = true;
  createModal.error = "";
  try {
    const payload = {};
    const label = createModal.form.label?.trim();
    if (label) payload.label = label;
    if (createModal.form.expiresInDays)
      payload.expiresInDays = createModal.form.expiresInDays;

    const data = await guard(createAdminPat(payload));
    createModal.token = data?.token || data?.access_token || data?.value || "";
    message.success("PAT created");
    await fetchPats({ force: true });
  } catch (err) {
    createModal.error =
      err?.response?.data?.error || err?.message || "Unable to create PAT";
  } finally {
    createModal.loading = false;
  }
}

async function copyToken() {
  if (!createModal.token) return;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(createModal.token);
    } else {
      throw new Error("Clipboard API unavailable");
    }
    message.success("Token copied");
  } catch (err) {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = createModal.token;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      message.success("Token copied");
    } catch {
      message.error(err?.message || "Unable to copy token");
    }
  }
}

function normalizeRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.pats)) return payload.pats;
  return [];
}

function getPatId(row) {
  return (
    row?.id ||
    row?.patId ||
    row?.tokenId ||
    row?.token ||
    row?.value ||
    row?.label ||
    `pat-${
      row?.createdAt || row?.lastUsedAt || Math.random().toString(36).slice(2)
    }`
  );
}

function rowKey(row) {
  return getPatId(row);
}

function getTokenPreview(row) {
  return (
    row?.maskedToken ||
    row?.tokenPreview ||
    row?.prefix ||
    row?.token_prefix ||
    (row?.id ? `${String(row.id).slice(0, 6)}…` : "••••")
  );
}

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "—";
  return d.toLocaleString();
}

function isExpired(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() < Date.now();
}

const columns = [
  {
    title: "Label",
    key: "label",
    render: (row) => row.label || h("span", { class: "muted" }, "—"),
  },
  {
    title: "Token",
    key: "token",
    render: (row) =>
      h("code", { class: "token-preview-inline" }, getTokenPreview(row)),
  },
  {
    title: "Created",
    key: "createdAt",
    render: (row) => formatDate(row.createdAt),
  },
  {
    title: "Last used",
    key: "lastUsedAt",
    render: (row) => formatDate(row.lastUsedAt),
  },
  {
    title: "Expires",
    key: "expiresAt",
    render: (row) => {
      if (!row.expiresAt) return h("span", { class: "muted" }, "— (default)");
      const expired = isExpired(row.expiresAt);
      return h(
        NTag,
        {
          size: "small",
          round: true,
          type: expired ? "error" : "success",
        },
        { default: () => formatDate(row.expiresAt) }
      );
    },
  },
  {
    title: "",
    key: "actions",
    width: 120,
    align: "right",
    render: (row) =>
      h(
        NPopconfirm,
        {
          positiveText: "Revoke",
          negativeText: "Cancel",
          type: "error",
          onPositiveClick: () => revokePat(row),
        },
        {
          default: () => "Revoke this token?",
          trigger: () =>
            h(
              NButton,
              {
                size: "tiny",
                quaternary: true,
                type: "error",
                loading: state.revokingId === getPatId(row),
              },
              {
                icon: () => h(NIcon, { component: TrashOutline }),
                default: () => "Revoke",
              }
            ),
        }
      ),
  },
];

async function revokePat(row) {
  const patId = getPatId(row);
  if (!patId) return;
  state.revokingId = patId;
  try {
    await guard(deleteAdminPat(patId));
    message.success("PAT revoked");
    await fetchPats({ force: true });
  } catch (err) {
    state.error = err?.response?.data?.error || err?.message || state.error;
  } finally {
    if (state.revokingId === patId) state.revokingId = null;
  }
}
</script>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.pane-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}
.description {
  margin: 0;
  font-size: 13px;
  color: var(--n-text-color-3);
}
.endpoint-hint {
  display: block;
  margin-bottom: 12px;
}
.token-preview-inline {
  font-family: SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  background: var(--n-fill-color);
  padding: 2px 6px;
  border-radius: 4px;
}
.token-preview-full {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-family: SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  word-break: break-all;
}
.muted {
  color: var(--n-text-color-3);
  font-size: 12px;
}
@media (max-width: 600px) {
  .pane-head {
    flex-direction: column;
  }
  .token-preview-full {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
