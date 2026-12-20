// =====================================================
// TRANG THEO DÕI ĐƠN HÀNG (order-tracking.html)
// 2 bảng chuyển bằng tab, dữ liệu import từ file Excel tải về từ hệ thống công ty:
//   QCode → Qcode_Order_Received (item_number, remained_qty, item_cost, request_date,
//           item_spec, po_no, po_date, expected_date_of_receipt) — Tổng tiền tự tính
//   XCode → Xcode_Order_Received (creation_date, part_no, item_desc, po_no, order_date,
//           expected_date_of_receipt, order_qty, remain_qty, price, unit)
// Bấm vào 1 dòng → tra mã trong Inventory_Items (field code) → popup ảnh + mô tả vật tư.
// =====================================================
import * as api from "../services/generic.api.js";
import * as utils from "../utils/utils.js";
import { showInventoryItemPopup } from "../services/item-popup.js";
import { TABS, escapeHTML, formatDate, formatNumber } from "./config.js";
import { readImportFile, runImport, renderErrorList } from "./import.js";

const state = {
    tab: location.hash === "#xcode" ? "xcode" : "qcode",
    records: { qcode: [], xcode: [] },
    loaded: { qcode: false, xcode: false },
    loadFailed: { qcode: false, xcode: false },
    filtered: [],
    query: "",
    po: "",
    remain: "",
    page: 1,
    pageSize: 15
};

const field = id => document.getElementById(id);
const config = () => TABS[state.tab];

// =====================================================
// LỌC + VẼ
// =====================================================

function sortRecords(tab) {
    const { codeField } = TABS[tab];
    state.records[tab].sort((a, b) =>
        String(b.po_no || "").localeCompare(String(a.po_no || "")) ||
        String(a[codeField] || "").localeCompare(String(b[codeField] || ""))
    );
}

function applyFilters() {
    const { searchFields, remainField } = config();
    const query = state.query;
    state.filtered = state.records[state.tab].filter(record => {
        const remain = Number(record[remainField]) || 0;
        return (!state.po || String(record.po_no || "") === state.po) &&
            (!state.remain || (state.remain === "remaining" ? remain > 0 : remain <= 0)) &&
            (!query || searchFields.some(key => String(record[key] ?? "").toLowerCase().includes(query)));
    });
}

function renderHead() {
    field("trackingHead").innerHTML = config().columns
        .map(column => `<th class="${column.className || ""}">${escapeHTML(column.label)}</th>`)
        .join("");
}

function renderPagination(totalPages) {
    if (totalPages <= 1) {
        field("pagination").innerHTML = "";
        return;
    }
    const current = state.page;
    // Hiện trang đầu, cuối và 2 trang quanh trang hiện tại
    const pages = [...new Set([1, current - 2, current - 1, current, current + 1, current + 2, totalPages])]
        .filter(page => page >= 1 && page <= totalPages)
        .sort((a, b) => a - b);

    const button = (page, content, { active = false, disabled = false, label = "" } = {}) => `
        <li class="page-item ${active ? "active" : ""} ${disabled ? "disabled" : ""}">
            <button class="page-link" type="button" data-page="${page}" ${disabled ? "disabled" : ""}
                ${active ? 'aria-current="page"' : ""} ${label ? `aria-label="${label}"` : ""}>${content}</button>
        </li>`;

    let html = button(current - 1, '<i class="bi bi-chevron-left"></i>', { disabled: current <= 1, label: "Trang trước" });
    pages.forEach((page, index) => {
        if (index && page - pages[index - 1] > 1) {
            html += '<li class="page-item disabled"><span class="page-link">…</span></li>';
        }
        html += button(page, page, { active: page === current });
    });
    html += button(current + 1, '<i class="bi bi-chevron-right"></i>', { disabled: current >= totalPages, label: "Trang sau" });
    field("pagination").innerHTML = html;
}

function renderTable() {
    const { columns, label, codeField } = config();
    const list = state.filtered;
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * state.pageSize;
    const pageItems = list.slice(start, start + state.pageSize);

    let emptyText = "Không có dòng nào khớp bộ lọc.";
    if (state.loadFailed[state.tab]) emptyText = `Không tải được dữ liệu ${label}. Kiểm tra collection ${config().collection} và API Rules rồi tải lại trang.`;
    else if (!state.loaded[state.tab]) emptyText = '<span class="spinner-border spinner-border-sm"></span> Đang tải...';
    else if (!state.records[state.tab].length) emptyText = `Chưa có dữ liệu ${label}. Bấm "Import Excel" để nhập file tải từ hệ thống.`;

    field("trackingTable").innerHTML = pageItems.length
        ? pageItems.map(record => `
            <tr class="tracking-row" data-id="${escapeHTML(record.id)}" tabindex="0"
                title="Bấm để xem ảnh vật tư ${escapeHTML(record[codeField])}">
                ${columns.map(column => `<td class="${column.className || ""}">${column.render(record)}</td>`).join("")}
            </tr>`).join("")
        : `<tr class="empty-row"><td colspan="${columns.length}" class="text-center text-muted py-4">${emptyText}</td></tr>`;

    field("pageInfo").textContent = list.length
        ? `Hiển thị ${start + 1}-${Math.min(start + state.pageSize, list.length)} / ${list.length}`
        : "Không có dòng nào";
    renderPagination(totalPages);

    // Tổng tiền chỉ có ở bảng QCode (Remained Qty × Item Cost)
    const { getTotal } = config();
    field("grandTotalBox").hidden = !getTotal;
    if (getTotal) {
        const total = list.reduce((sum, record) => sum + getTotal(record), 0);
        field("grandTotal").textContent = formatNumber(total, 2) || "0";
    }
}

function renderTabs() {
    document.querySelectorAll(".price-tab").forEach(button => {
        const active = button.dataset.tab === state.tab;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
    });
    field("countQcode").textContent = state.records.qcode.length || "";
    field("countXcode").textContent = state.records.xcode.length || "";

    const poList = [...new Set(state.records[state.tab].map(record => String(record.po_no || "")).filter(Boolean))]
        .sort((a, b) => b.localeCompare(a));
    if (state.po && !poList.includes(state.po)) state.po = "";
    field("poFilter").innerHTML = '<option value="">Tất cả PO</option>' + poList
        .map(po => `<option value="${escapeHTML(po)}" ${po === state.po ? "selected" : ""}>${escapeHTML(po)}</option>`)
        .join("");
}

function refresh(resetPage = true) {
    if (resetPage) state.page = 1;
    applyFilters();
    renderTabs();
    renderHead();
    renderTable();
}

function switchTab(tab) {
    if (state.tab === tab) return;
    state.tab = tab;
    state.po = "";
    history.replaceState(null, "", `#${tab}`);
    refresh();
}

// =====================================================
// POPUP ẢNH VẬT TƯ (tra Inventory_Items theo code)
// =====================================================

function showItemPopup(record) {
    const { codeField } = config();
    showInventoryItemPopup(record[codeField]);
}

function bindRowClick() {
    const tbody = field("trackingTable");
    const open = row => {
        const record = state.records[state.tab].find(item => item.id === row.dataset.id);
        if (record) showItemPopup(record);
    };
    tbody.addEventListener("click", event => {
        const row = event.target.closest("tr.tracking-row");
        if (row) open(row);
    });
    tbody.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const row = event.target.closest("tr.tracking-row");
        if (!row) return;
        event.preventDefault();
        open(row);
    });
}

// =====================================================
// IMPORT EXCEL
// =====================================================

async function handleImportFile(file) {
    if (!/\.xlsx$/i.test(file.name)) {
        utils.showError("Vui lòng chọn file Excel định dạng .xlsx.");
        return;
    }
    if (!window.ExcelJS) {
        utils.showError("Chưa tải được thư viện đọc Excel. Vui lòng tải lại trang.");
        return;
    }

    let parsed;
    try {
        parsed = await readImportFile(file, state.records);
    } catch (error) {
        console.error("Failed to read tracking file.", error);
        utils.showError(error.message || "Không đọc được file Excel.");
        return;
    }

    const { tab, sheetName, operations, errors, unchanged, stale } = parsed;
    if (!state.loaded[tab]) {
        utils.showError(`Chưa tải xong dữ liệu ${TABS[tab].label} hiện có, không thể so sánh. Vui lòng tải lại trang.`);
        return;
    }
    switchTab(tab);   // file thuộc tab kia → chuyển tab để xem kết quả

    const label = TABS[tab].label;
    const creates = operations.filter(operation => operation.type === "create").length;
    const updates = operations.length - creates;

    if (!operations.length && !stale.length) {
        await Swal.fire({
            icon: errors.length ? "error" : "info",
            title: errors.length ? "Không có dòng nào nhập được" : "Dữ liệu đã giống file",
            html: `File <b>${escapeHTML(file.name)}</b> (${label}): ${unchanged} dòng không đổi${errors.length ? `, ${errors.length} dòng lỗi` : ""}.${renderErrorList(errors)}`
        });
        return;
    }

    const confirmation = await Swal.fire({
        icon: "question",
        title: `Import bảng ${label}?`,
        html: `
            <div class="import-summary">
                <div class="text-muted small">Sheet "${escapeHTML(sheetName)}" → ${escapeHTML(TABS[tab].collection)}</div>
                <div><b>${creates}</b> dòng mới sẽ được thêm</div>
                <div><b>${updates}</b> dòng đã có sẽ được cập nhật</div>
                ${unchanged ? `<div><b>${unchanged}</b> dòng không thay đổi</div>` : ""}
                ${errors.length ? `<div class="is-error"><b>${errors.length}</b> dòng lỗi sẽ bị bỏ qua</div>` : ""}
            </div>
            ${renderErrorList(errors)}
            ${stale.length ? `
                <label class="import-stale-option">
                    <input type="checkbox" class="form-check-input" id="importDeleteStale">
                    Xóa <b>${stale.length}</b> dòng đang có trên web nhưng không còn trong file
                </label>` : ""}`,
        showCancelButton: true,
        confirmButtonText: "Import",
        cancelButtonText: "Hủy",
        preConfirm: () => ({ deleteStale: !!document.getElementById("importDeleteStale")?.checked })
    });
    if (!confirmation.isConfirmed) return;

    const allOperations = [
        ...operations,
        ...(confirmation.value.deleteStale
            ? stale.map(record => ({ type: "delete", record, code: record[TABS[tab].codeField] }))
            : [])
    ];
    if (!allOperations.length) return;

    Swal.fire({
        title: "Đang import...",
        html: `<span id="importProgress">0 / ${allOperations.length}</span>`,
        allowOutsideClick: false,
        allowEscapeKey: false,
        didOpen: () => Swal.showLoading()
    });
    const results = await runImport(tab, allOperations, state.records[tab], (done, total) => {
        const progress = document.getElementById("importProgress");
        if (progress) progress.textContent = `${done} / ${total}`;
    });

    sortRecords(tab);
    refresh();

    const allErrors = [...errors, ...results.failed].sort((a, b) => (a.rowNumber || 0) - (b.rowNumber || 0));
    await Swal.fire({
        icon: results.failed.length ? "warning" : "success",
        title: results.failed.length ? "Import xong, có dòng lỗi" : "Import thành công",
        html: `
            <div class="import-summary">
                <div>Đã thêm: <b>${results.created}</b></div>
                <div>Đã cập nhật: <b>${results.updated}</b></div>
                ${results.deleted ? `<div>Đã xóa: <b>${results.deleted}</b></div>` : ""}
                ${allErrors.length ? `<div class="is-error">Lỗi / bỏ qua: <b>${allErrors.length}</b></div>` : ""}
            </div>
            ${renderErrorList(allErrors)}`
    });
}

// =====================================================
// XUẤT EXCEL (bảng đang xem, theo bộ lọc)
// =====================================================

async function exportFiltered() {
    const list = state.filtered;
    if (!list.length) {
        utils.showWarning("Không có dòng nào để xuất.");
        return;
    }
    if (!window.ExcelJS) {
        utils.showError("Chưa tải được thư viện Excel. Vui lòng tải lại trang.");
        return;
    }

    const button = field("btnExportFiltered");
    button.disabled = true;
    try {
        const { columns, label } = config();
        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet(label);
        worksheet.columns = columns.map(column => ({
            header: column.label,
            key: column.field || column.key,
            width: column.type === "date" ? 14 : column.type === "number" || column.value ? 14 : 24
        }));
        list.forEach(record => {
            const row = {};
            columns.forEach(column => {
                const key = column.field || column.key;
                if (column.value) row[key] = column.value(record);
                else if (column.type === "date") row[key] = formatDate(record[column.field]);
                else if (column.type === "number") row[key] = record[column.field] === "" || record[column.field] == null ? null : Number(record[column.field]);
                else row[key] = record[column.field] ?? "";
            });
            worksheet.addRow(row);
        });
        worksheet.getRow(1).font = { bold: true };
        worksheet.views = [{ state: "frozen", ySplit: 1 }];

        const buffer = await workbook.xlsx.writeBuffer();
        const url = URL.createObjectURL(new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }));
        const link = document.createElement("a");
        const today = new Date();
        link.href = url;
        link.download = `theo-doi-don-hang-${label.toLowerCase()}-${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, "0")}${String(today.getDate()).padStart(2, "0")}.xlsx`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
        console.error("Failed to export tracking data.", error);
        utils.showError("Không thể xuất Excel.");
    } finally {
        button.disabled = false;
    }
}

// =====================================================
// SỰ KIỆN + INIT
// =====================================================

function bindEvents() {
    document.querySelectorAll(".price-tab").forEach(button => {
        button.addEventListener("click", () => switchTab(button.dataset.tab));
    });

    field("trackingSearch").addEventListener("input", event => {
        state.query = event.target.value.trim().toLowerCase();
        refresh();
    });
    field("poFilter").addEventListener("change", event => {
        state.po = event.target.value;
        refresh();
    });
    field("remainFilter").addEventListener("change", event => {
        state.remain = event.target.value;
        refresh();
    });
    field("resetFilters").addEventListener("click", () => {
        state.query = "";
        state.po = "";
        state.remain = "";
        field("trackingSearch").value = "";
        field("remainFilter").value = "";
        refresh();
    });

    field("pagination").addEventListener("click", event => {
        const button = event.target.closest("[data-page]");
        if (!button || button.disabled) return;
        state.page = Number(button.dataset.page);
        renderTable();
    });

    const fileInput = field("trackingImportFile");
    field("btnImportTracking").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";   // chọn lại cùng file vẫn bắt được change
        if (!file) return;
        const button = field("btnImportTracking");
        button.disabled = true;
        try {
            await handleImportFile(file);
        } finally {
            button.disabled = false;
        }
    });

    field("btnExportFiltered").addEventListener("click", exportFiltered);
    bindRowClick();
}

async function init() {
    bindEvents();
    refresh();

    const tabs = Object.keys(TABS);
    const results = await Promise.allSettled(tabs.map(tab => api.getAllRecords(TABS[tab].collection)));
    const failed = [];
    results.forEach((result, index) => {
        const tab = tabs[index];
        if (result.status === "fulfilled") {
            state.records[tab] = result.value;
            state.loaded[tab] = true;
            sortRecords(tab);
        } else {
            // loaded vẫn false → import không so sánh với danh sách rỗng (tránh tạo trùng)
            console.error(`Failed to load ${TABS[tab].collection}.`, result.reason);
            state.loadFailed[tab] = true;
            failed.push(TABS[tab].collection);
        }
    });
    if (failed.length) utils.showError(`Không tải được dữ liệu: ${failed.join(", ")}`);
    refresh();
}

document.addEventListener("DOMContentLoaded", init);
