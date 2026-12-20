// =====================================================
// TRANG QUẢN LÝ NGƯỜI DÙNG (user-management.html) — chỉ Part Leader
// - Xem thông tin cá nhân của mọi user (collection Users)
// - Cấp / bỏ chức vụ (field position, multi select) cho user
//
// Kiểm tra quyền ở trình duyệt chỉ để ẩn giao diện. Quyền thật phải đặt trong
// API Rules của collection Users (List / View / Update) — xem ghi chú cuối file.
// =====================================================
import * as api from "../services/generic.api.js";
import * as utils from "../utils/utils.js";
import { URL_LOCAL } from "../config.js";
import { getUserRoles } from "../services/issue-roles.js";

const COLLECTION_USERS = "Users";
const ADMIN_ROLE = "part leader";
const DEFAULT_AVATAR = "../Image/LG-Symbol.png";

// Danh sách chức vụ có thể cấp (giống trước đây ở trang Register)
const ROLE_OPTIONS = [
    "Part Leader",
    "Senior Engineer",
    "Purchasing",
    "Technician",
    "Unit Leader",
    "Engineer",
    "Mechanical",
    "Electric",
    "Program",
    "Robot"
];

const state = {
    me: null,
    users: [],
    filtered: [],
    query: "",
    department: "",
    role: "",
    page: 1,
    pageSize: 12,
    editing: null
};

const field = id => document.getElementById(id);

// =====================================================
// HELPERS
// =====================================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

const muted = '<span class="cell-muted">-</span>';
const text = value => value ? escapeHTML(value) : muted;

/** Chức vụ giữ nguyên chữ hoa / thường như trong DB. */
function getPositions(user) {
    const position = user?.position;
    const list = Array.isArray(position) ? position : String(position || "").split(",");
    return list.map(item => String(item).trim()).filter(Boolean);
}

const isPartLeader = user => getUserRoles(user).includes(ADMIN_ROLE);

function getUserName(user) {
    return user?.employee_name || user?.name || user?.email || user?.employee_id || "Người dùng";
}

function getAvatarUrl(user) {
    return user?.avatar
        ? `${URL_LOCAL}/api/files/${COLLECTION_USERS}/${user.id}/${user.avatar}?thumb=100x100`
        : DEFAULT_AVATAR;
}

function formatDate(value) {
    const date = value ? new Date(String(value).replace(" ", "T")) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    const pad = number => String(number).padStart(2, "0");
    return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

function roleChips(user) {
    const positions = getPositions(user);
    return positions.length
        ? positions.map(position => `<span class="um-role-chip ${position.toLowerCase() === ADMIN_ROLE ? "is-leader" : ""}">${escapeHTML(position)}</span>`).join("")
        : '<span class="um-role-chip is-empty">Chưa có chức vụ</span>';
}

// =====================================================
// KIỂM TRA QUYỀN
// Đọc lại user đang đăng nhập từ server (chức vụ trong phiên có thể đã cũ)
// =====================================================

function readSessionUser() {
    try {
        return JSON.parse(sessionStorage.getItem("user") || "null");
    } catch {
        return null;
    }
}

async function loadCurrentUser() {
    const sessionUser = readSessionUser();
    if (!sessionUser?.id) return null;

    const [fresh] = await api.getRecordsByFilter(
        COLLECTION_USERS,
        `id = ${api.quoteFilterValue(sessionUser.id)}`,
        1,
        1
    );
    if (!fresh) return null;

    // Đồng bộ lại phiên (để menu / sidebar hiện đúng chức vụ mới nhất)
    const merged = { ...sessionUser, ...fresh };
    sessionStorage.setItem("user", JSON.stringify(merged));
    return merged;
}

function showView(view) {
    field("umChecking").hidden = view !== "checking";
    field("umDenied").hidden = view !== "denied";
    field("umWorkspace").hidden = view !== "workspace";
}

// =====================================================
// LỌC + VẼ
// =====================================================

function applyFilters() {
    const query = state.query;
    state.filtered = state.users.filter(user =>
        (!state.department || (user.department || "") === state.department) &&
        (!state.role || (state.role === "__none"
            ? getPositions(user).length === 0
            : getPositions(user).some(position => position.toLowerCase() === state.role))) &&
        (!query || [user.employee_id, user.employee_name, user.name, user.email, user.phone_number, user.phone, user.vh_code, user.department]
            .some(value => String(value ?? "").toLowerCase().includes(query)))
    );
}

function renderFilterOptions() {
    const departments = [...new Set(state.users.map(user => user.department).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "vi"));
    field("umDepartmentFilter").innerHTML = '<option value="">Tất cả bộ phận</option>' + departments
        .map(department => `<option value="${escapeHTML(department)}" ${department === state.department ? "selected" : ""}>${escapeHTML(department)}</option>`)
        .join("");

    const roles = getAllRoleOptions();
    field("umRoleFilter").innerHTML = '<option value="">Tất cả chức vụ</option>' +
        `<option value="__none" ${state.role === "__none" ? "selected" : ""}>Chưa có chức vụ</option>` +
        roles.map(role => `<option value="${escapeHTML(role.toLowerCase())}" ${role.toLowerCase() === state.role ? "selected" : ""}>${escapeHTML(role)}</option>`).join("");
}

/** Danh sách chức vụ chuẩn + chức vụ cũ đang có trên user (không làm mất dữ liệu cũ). */
function getAllRoleOptions() {
    const seen = new Set(ROLE_OPTIONS.map(role => role.toLowerCase()));
    const extra = [];
    state.users.flatMap(getPositions).forEach(position => {
        const key = position.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            extra.push(position);
        }
    });
    return [...ROLE_OPTIONS, ...extra.sort((a, b) => a.localeCompare(b))];
}

function renderStats() {
    const format = value => value.toLocaleString("en-US");
    field("statUserCount").textContent = format(state.users.length);
    field("statNoRole").textContent = format(state.users.filter(user => !getPositions(user).length).length);
    field("statPartLeader").textContent = format(state.users.filter(isPartLeader).length);
    field("statDepartment").textContent = format(new Set(state.users.map(user => user.department).filter(Boolean)).size);
}

function renderRow(user) {
    const isMe = user.id === state.me?.id;
    return `
        <tr data-id="${escapeHTML(user.id)}" class="um-row" tabindex="0" title="Bấm để xem chi tiết">
            <td>
                <div class="um-user">
                    <img class="um-avatar" src="${escapeHTML(getAvatarUrl(user))}" alt="" loading="lazy"
                        onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}'">
                    <div class="um-user-text">
                        <span class="um-user-name">${escapeHTML(getUserName(user))}${isMe ? ' <span class="um-me">Bạn</span>' : ""}</span>
                    </div>
                </div>
            </td>
            <td>${user.employee_id ? `<span class="code-chip">${escapeHTML(user.employee_id)}</span>` : muted}</td>
            <td>${text(user.vh_code)}</td>
            <td>${text(user.email)}</td>
            <td>${text(user.phone_number || user.phone)}</td>
            <td>${text(user.department)}</td>
            <td><div class="um-role-chips">${roleChips(user)}</div></td>
            <td>${text(formatDate(user.created))}</td>
            <td class="text-end">
                <button type="button" class="btn btn-sm btn-outline-primary um-edit-btn" data-action="edit-role" data-id="${escapeHTML(user.id)}">
                    <i class="bi bi-person-gear"></i> Cấp role
                </button>
            </td>
        </tr>`;
}

function renderPagination(totalPages) {
    if (totalPages <= 1) {
        field("pagination").innerHTML = "";
        return;
    }
    field("pagination").innerHTML = Array.from({ length: totalPages }, (_, index) => {
        const page = index + 1;
        const active = page === state.page;
        return `<li class="page-item ${active ? "active" : ""}"><button class="page-link" type="button" data-page="${page}" ${active ? 'aria-current="page"' : ""}>${page}</button></li>`;
    }).join("");
}

function renderTable() {
    const list = state.filtered;
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * state.pageSize;
    const pageItems = list.slice(start, start + state.pageSize);

    field("umTable").innerHTML = pageItems.length
        ? pageItems.map(renderRow).join("")
        : `<tr class="empty-row"><td colspan="9" class="text-center text-muted py-4">${state.users.length ? "Không có người dùng nào khớp bộ lọc." : "Chưa có người dùng nào."}</td></tr>`;

    field("pageInfo").textContent = list.length
        ? `Hiển thị ${start + 1}-${Math.min(start + state.pageSize, list.length)} / ${list.length} người dùng`
        : "Không có người dùng nào";
    renderPagination(totalPages);
}

function refresh(resetPage = true) {
    if (resetPage) state.page = 1;
    applyFilters();
    renderFilterOptions();
    renderStats();
    renderTable();
}

// =====================================================
// MODAL: CHI TIẾT + CẤP ROLE
// =====================================================

function renderUserInfo(user) {
    const row = (label, value) => `<div><dt>${label}</dt><dd>${value || muted}</dd></div>`;
    field("roleUserInfo").innerHTML = `
        <div class="um-profile-head">
            <img class="um-profile-avatar" src="${escapeHTML(getAvatarUrl(user))}" alt=""
                onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}'">
            <div>
                <h5>${escapeHTML(getUserName(user))}${user.id === state.me?.id ? ' <span class="um-me">Bạn</span>' : ""}</h5>
                <div class="um-role-chips">${roleChips(user)}</div>
            </div>
        </div>
        <dl class="um-info-list">
            ${row("Mã nhân viên", escapeHTML(user.employee_id))}
            ${row("VH Code", escapeHTML(user.vh_code))}
            ${row("Họ tên", escapeHTML(user.employee_name || user.name))}
            ${row("Email", escapeHTML(user.email))}
            ${row("Số điện thoại", escapeHTML(user.phone_number || user.phone))}
            ${row("Bộ phận", escapeHTML(user.department))}
            ${row("Ngày tạo", escapeHTML(formatDate(user.created)))}
            ${row("Cập nhật", escapeHTML(formatDate(user.updated)))}
        </dl>`;
}

function renderRoleOptions(user) {
    const selected = getPositions(user).map(position => position.toLowerCase());
    field("roleOptions").innerHTML = getAllRoleOptions().map(role => `
        <label class="um-role-option">
            <input type="checkbox" name="role" value="${escapeHTML(role)}" ${selected.includes(role.toLowerCase()) ? "checked" : ""}>
            <span><i class="bi bi-check-lg" aria-hidden="true"></i>${escapeHTML(role)}</span>
        </label>`).join("");
}

function getSelectedRoles() {
    return [...field("roleOptions").querySelectorAll('input[name="role"]:checked')].map(input => input.value);
}

const sameRoles = (a, b) =>
    JSON.stringify(a.map(role => role.toLowerCase()).sort()) === JSON.stringify(b.map(role => role.toLowerCase()).sort());

function updateSubmitState() {
    if (!state.editing) return;
    field("roleSubmit").disabled = sameRoles(getSelectedRoles(), getPositions(state.editing));
}

function openRoleModal(userID) {
    const user = state.users.find(item => item.id === userID);
    if (!user) return;
    state.editing = user;
    renderUserInfo(user);
    renderRoleOptions(user);
    updateSubmitState();
    bootstrap.Modal.getOrCreateInstance(field("roleModal")).show();
}

async function submitRoles(event) {
    event.preventDefault();
    const user = state.editing;
    if (!user) return;

    const roles = getSelectedRoles();
    if (sameRoles(roles, getPositions(user))) return;

    const willBeLeader = roles.some(role => role.toLowerCase() === ADMIN_ROLE);
    const removingLeader = isPartLeader(user) && !willBeLeader;

    if (removingLeader) {
        const leaders = state.users.filter(isPartLeader);
        if (leaders.length <= 1) {
            utils.showError("Phải còn ít nhất 1 Part Leader trong hệ thống.");
            return;
        }
        const isMe = user.id === state.me?.id;
        const confirmed = await utils.showConfirm(
            isMe ? "Bỏ chức vụ Part Leader của chính bạn?" : `Bỏ Part Leader của ${getUserName(user)}?`,
            isMe
                ? "Sau khi lưu, bạn sẽ không vào được trang Quản lý người dùng nữa."
                : "Người này sẽ không còn quyền duyệt task và quản lý người dùng.",
            "Vẫn lưu"
        );
        if (!confirmed) return;
    }

    const button = field("roleSubmit");
    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Đang lưu...';
    try {
        const updated = await api.updateRecord(COLLECTION_USERS, user.id, { position: roles });
        user.position = updated?.position ?? roles;
        user.updated = updated?.updated ?? user.updated;
        utils.showSuccess(`Đã cập nhật chức vụ của ${getUserName(user)}`);
        bootstrap.Modal.getOrCreateInstance(field("roleModal")).hide();

        if (user.id === state.me?.id) {
            state.me.position = user.position;
            const sessionUser = readSessionUser();
            if (sessionUser) {
                sessionUser.position = user.position;
                sessionStorage.setItem("user", JSON.stringify(sessionUser));
            }
            if (!isPartLeader(user)) {
                showView("denied");
                document.querySelectorAll('[data-requires-role]').forEach(element => { element.hidden = true; });
                return;
            }
        }
        refresh(false);
    } catch (error) {
        console.error("Failed to update user roles.", error);
        // PocketBase trả 404 khi API Rule (Update) không cho phép
        utils.showError(/404|not found/i.test(error.message)
            ? "Không có quyền cập nhật người dùng này. Kiểm tra Update rule của collection Users."
            : (error.message || "Không thể cập nhật chức vụ."));
    } finally {
        button.innerHTML = '<i class="bi bi-check-lg"></i> Lưu chức vụ';
        updateSubmitState();
    }
}

// =====================================================
// SỰ KIỆN + INIT
// =====================================================

function bindEvents() {
    field("umSearch").addEventListener("input", event => {
        state.query = event.target.value.trim().toLowerCase();
        refresh();
    });
    field("umDepartmentFilter").addEventListener("change", event => {
        state.department = event.target.value;
        refresh();
    });
    field("umRoleFilter").addEventListener("change", event => {
        state.role = event.target.value;
        refresh();
    });
    field("resetFilters").addEventListener("click", () => {
        state.query = "";
        state.department = "";
        state.role = "";
        field("umSearch").value = "";
        refresh();
    });
    field("pagination").addEventListener("click", event => {
        const button = event.target.closest("[data-page]");
        if (!button) return;
        state.page = Number(button.dataset.page);
        renderTable();
    });

    const tbody = field("umTable");
    tbody.addEventListener("click", event => {
        const row = event.target.closest("tr.um-row");
        if (row) openRoleModal(row.dataset.id);
    });
    tbody.addEventListener("keydown", event => {
        if (event.key !== "Enter") return;
        const row = event.target.closest("tr.um-row");
        if (row) openRoleModal(row.dataset.id);
    });

    field("roleOptions").addEventListener("change", updateSubmitState);
    field("roleForm").addEventListener("submit", submitRoles);
    field("roleModal").addEventListener("hidden.bs.modal", () => { state.editing = null; });
}

async function init() {
    showView("checking");

    try {
        state.me = await loadCurrentUser();
    } catch (error) {
        console.error("Failed to verify current user.", error);
        state.me = readSessionUser();
    }

    if (!isPartLeader(state.me)) {
        showView("denied");
        return;
    }

    bindEvents();
    showView("workspace");
    field("umTable").innerHTML = '<tr><td colspan="9" class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm"></span> Đang tải...</td></tr>';

    try {
        state.users = await api.getAllRecords(COLLECTION_USERS);
        state.users.sort((a, b) => getUserName(a).localeCompare(getUserName(b), "vi"));
        if (state.users.length <= 1) {
            console.warn("Users list returned <= 1 record. Check the List rule of the Users collection.");
        }
    } catch (error) {
        console.error("Failed to load users.", error);
        utils.showError("Không tải được danh sách người dùng.");
    }
    refresh();
}

document.addEventListener("DOMContentLoaded", init);

/*
 * API RULES gợi ý cho collection Users (PocketBase v0.23+; bản cũ dùng @request.data thay @request.body):
 *   List / View: @request.auth.id != ""   (các trang khác cũng cần danh sách user: người yêu cầu, người xử lý issue...)
 *   Update:      (id = @request.auth.id && @request.body.position:isset = false) || @request.auth.position ?= "Part Leader"
 */
