import { escapeHtml, getItemImageUrl } from "../services/inventory.api.js";
import { importState as state } from "./state.js";

export { escapeHtml };

function renderThumb(item) {
    const imageUrl = getItemImageUrl(item);
    return `
        <div class="material-thumb">
            <i class="bi bi-box-seam" aria-hidden="true"></i>
            ${imageUrl ? `<img src="${imageUrl}" alt="" loading="lazy" onerror="this.remove()">` : ""}
        </div>`;
}

// =====================================================
// FORM NHẬP VẬT TƯ MỚI (tạo mã mới)
// =====================================================
const NEW_ITEM_FIELDS = {
    code: "newItemCode",
    name: "newItemName",
    brand: "newItemBrand",
    model: "newItemModel",
    type: "newItemType",
    packing_unit: "newItemPacking",
    description: "newItemDescription"
};
const REQUIRED_NEW_ITEM_FIELDS = ["code", "name", "description"];

const newItemField = key => document.getElementById(NEW_ITEM_FIELDS[key]);

/**
 * Đọc form: các thông số đã trim (chưa kiểm tra).
 * @returns {{ fields: Object, image: File|null, quantityText: string, printLabels: boolean }}
 */
export function readNewItemForm() {
    const fields = Object.fromEntries(
        Object.keys(NEW_ITEM_FIELDS).map(key => [key, newItemField(key).value.trim()])
    );
    return {
        fields,
        image: document.getElementById("newItemImage").files[0] || null,
        quantityText: document.getElementById("newItemQuantity").value,
        printLabels: document.getElementById("newItemPrint").checked
    };
}

/**
 * Tô đỏ các ô lỗi.
 * @param {{ missing: string[], codeError?: string, quantityError?: string }} errors
 */
export function showNewItemErrors({ missing = [], codeError = "", quantityError = "" }) {
    REQUIRED_NEW_ITEM_FIELDS.forEach(key => newItemField(key).classList.toggle("is-invalid", missing.includes(key)));

    const codeInput = newItemField("code");
    if (codeError) codeInput.classList.add("is-invalid");
    document.getElementById("newItemCodeError").textContent = codeError || "Vui lòng nhập mã.";

    const quantityInput = document.getElementById("newItemQuantity");
    quantityInput.classList.toggle("is-invalid", Boolean(quantityError));
    if (quantityError) document.getElementById("newItemQuantityError").textContent = quantityError;

    // Đưa con trỏ tới ô lỗi đầu tiên
    const first = document.querySelector("#newItemForm .is-invalid");
    first?.focus();
}

export function clearNewItemErrors() {
    document.querySelectorAll("#newItemForm .is-invalid").forEach(element => element.classList.remove("is-invalid"));
}

export function resetNewItemForm() {
    document.getElementById("newItemForm").reset();
    clearNewItemErrors();
}

export function getRequiredNewItemFields() {
    return REQUIRED_NEW_ITEM_FIELDS;
}

export function setNewItemSaving(isSaving, printLabels = false) {
    const button = document.getElementById("newItemSubmit");
    button.disabled = isSaving;
    button.innerHTML = isSaving
        ? '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Đang lưu...'
        : printLabels
            ? '<i class="bi bi-printer" aria-hidden="true"></i> Tạo, nhập kho &amp; in tem'
            : '<i class="bi bi-box-arrow-in-down" aria-hidden="true"></i> Tạo &amp; nhập kho';
}

// =====================================================
// BẢNG CẬP NHẬT TỒN KHO VẬT TƯ CÓ SẴN (sửa trực tiếp stock)
// =====================================================

function renderStockEditRow(item) {
    const stock = Number(item.stock) || 0;
    const name = escapeHtml(item.name || "-");
    return `
        <tr data-id="${escapeHtml(item.id)}" class="stock-edit-row" title="Bấm để xem ảnh và thông số vật tư">
            <td>${renderThumb(item)}</td>
            <td class="col-item">
                <div class="product-name">${name}</div>
                ${item.description ? `<div class="import-item-desc" title="${escapeHtml(item.description)}">${escapeHtml(item.description)}</div>` : ""}
            </td>
            <td>${item.code ? `<span class="code-chip">${escapeHtml(item.code)}</span>` : '<span class="cell-muted">-</span>'}</td>
            <td>
                <input type="text" class="stock-edit-field stock-edit-packing" maxlength="100" ${state.readOnly ? "readonly" : ""}
                    value="${escapeHtml(item.packing_unit ?? "")}" data-original="${escapeHtml(item.packing_unit ?? "")}"
                    placeholder="-" aria-label="Đơn vị đóng gói của ${name}">
            </td>
            <td class="text-end">
                <input type="number" class="stock-edit-field stock-edit-input" min="1" step="1" inputmode="numeric" ${state.readOnly ? "readonly" : ""}
                    value="" placeholder="+0" data-current="${stock}" aria-label="Số lượng thêm cho ${name}">
                <small class="stock-edit-delta" aria-live="polite">Hiện có ${stock}</small>
            </td>
            <td class="text-center">
                <input type="checkbox" class="form-check-input stock-edit-print" ${item.code && !state.readOnly ? "" : "disabled"}
                    aria-label="In tem cho số lượng thêm của ${name}" title="In tem cho số lượng thêm">
            </td>
            <td class="text-end">
                <button type="button" class="btn btn-sm btn-primary stock-edit-save" disabled>
                    <i class="bi bi-check-lg" aria-hidden="true"></i> Lưu
                </button>
            </td>
        </tr>`;
}

function renderStockEditPagination(current, totalPages) {
    const list = document.getElementById("stockEditPagination");
    if (totalPages <= 1) {
        list.innerHTML = "";
        return;
    }
    const pages = [...new Set([1, current - 1, current, current + 1, totalPages])]
        .filter(page => page >= 1 && page <= totalPages)
        .sort((a, b) => a - b);
    const button = (page, content, { active = false, disabled = false, label = "" } = {}) => `
        <li class="page-item ${active ? "active" : ""} ${disabled ? "disabled" : ""}">
            <button type="button" class="page-link" data-page="${page}" ${disabled ? "disabled" : ""}
                ${active ? 'aria-current="page"' : ""} ${label ? `aria-label="${label}"` : ""}>${content}</button>
        </li>`;

    let html = button(current - 1, '<i class="bi bi-chevron-left"></i>', { disabled: current <= 1, label: "Trang trước" });
    pages.forEach((page, index) => {
        if (index && page - pages[index - 1] > 1) html += '<li class="page-item disabled"><span class="page-link">…</span></li>';
        html += button(page, page, { active: page === current });
    });
    html += button(current + 1, '<i class="bi bi-chevron-right"></i>', { disabled: current >= totalPages, label: "Trang sau" });
    list.innerHTML = html;
}

/**
 * Vẽ 1 trang của danh sách vật tư (đã lọc).
 * @returns {number} trang thực sự được vẽ (đã kẹp trong khoảng hợp lệ)
 */
export function renderStockEditTable(items, { page, pageSize, keyword }) {
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
    const current = Math.min(Math.max(1, page), totalPages);
    const start = (current - 1) * pageSize;

    document.getElementById("stockEditTable").innerHTML = items.length
        ? items.slice(start, start + pageSize).map(renderStockEditRow).join("")
        : `<tr><td colspan="7" class="text-center cell-muted py-4">${keyword
            ? `Không tìm thấy vật tư nào khớp "<b>${escapeHtml(keyword)}</b>".`
            : "Kho chưa có vật tư nào."}</td></tr>`;

    document.getElementById("stockEditInfo").textContent = items.length
        ? `${start + 1}–${Math.min(start + pageSize, items.length)} / ${items.length} vật tư`
        : "";
    renderStockEditPagination(current, totalPages);
    return current;
}

/**
 * Cập nhật trạng thái 1 dòng khi nhập số lượng thêm / sửa đơn vị đóng gói: tồn kho sau khi cộng + bật / tắt nút Lưu.
 * @param {number|null} quantity số lượng thêm (0 = để trống, null = không hợp lệ)
 */
export function refreshStockEditRow(row, quantity) {
    const input = row.querySelector(".stock-edit-input");
    const current = Number(input.dataset.current) || 0;
    const print = row.querySelector(".stock-edit-print").checked;
    const packing = row.querySelector(".stock-edit-packing");
    const packingChanged = packing.value.trim() !== packing.dataset.original;

    input.classList.toggle("is-invalid", quantity === null);
    packing.classList.toggle("is-changed", packingChanged);
    row.classList.toggle("is-dirty", Boolean(quantity) || packingChanged);
    // Lưu được khi số lượng hợp lệ và có thay đổi (số lượng thêm hoặc đơn vị đóng gói)
    row.querySelector(".stock-edit-save").disabled = quantity === null || (!quantity && !packingChanged);

    const deltaText = row.querySelector(".stock-edit-delta");
    deltaText.className = `stock-edit-delta ${quantity ? "is-up" : quantity === null ? "is-down" : ""}`;
    deltaText.textContent = quantity === null
        ? "Số nguyên lớn hơn 0"
        : quantity
            ? `${current} → ${current + quantity}${print ? ` · in ${quantity} tem` : ""}`
            : `Hiện có ${current}`;
}

export function setStockEditRowSaving(row, isSaving) {
    row.querySelectorAll("input, button").forEach(element => { element.disabled = isSaving; });
    row.querySelector(".stock-edit-save").innerHTML = isSaving
        ? '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span>'
        : '<i class="bi bi-check-lg" aria-hidden="true"></i> Lưu';
}

// =====================================================
// NHẬP KHO + IN TEM TỪ EXCEL
// =====================================================
const formatNumber = value => Number(value).toLocaleString("vi-VN");

const muted = text => `<span class="cell-muted">${text}</span>`;

function renderStatus(row) {
    switch (row.status) {
        case "invalid":
            return `<span class="excel-status is-error">${escapeHtml(row.error)}</span>`;
        case "failed":
            return `<span class="excel-status is-error" title="${escapeHtml(row.error)}">Lỗi khi nhập</span>`;
        case "done":
            return `<span class="excel-status is-done"><i class="bi bi-check2" aria-hidden="true"></i> Đã nhập</span>
                <small class="import-status-sub">Tồn mới <b>${formatNumber(row.stockAfter ?? 0)}</b></small>`;
        default:
            return row.action === "create"
                ? `<span class="excel-status is-new">Tạo mã mới</span>`
                : `<span class="excel-status is-update">Cộng thêm</span>
                   <small class="import-status-sub">${row.isRepeated
                        ? "Mã lặp trong file, tem nối tiếp"
                        : `Tồn hiện tại ${formatNumber(row.currentStock)}`}</small>`;
    }
}

function renderLabelCell(row) {
    if (row.status === "invalid") return muted("-");

    // Không tick "In tem" → chỉ cộng tồn kho
    if (!row.printLabels && !row.labels?.length) {
        return `${muted("Không in")}<small class="import-status-sub">cộng kho ${formatNumber(row.labelCount)}</small>`;
    }

    const count = `<b class="import-label-count">${formatNumber(row.labelCount)}</b>`;
    if (row.status === "done" && row.labels?.length) {
        const range = row.labels.length > 1
            ? `${row.labels[0]} → ${row.labels[row.labels.length - 1]}`
            : row.labels[0];
        return `${count}<small class="import-status-sub">${escapeHtml(range)}</small>`;
    }
    return row.remainder
        ? `${count}<small class="import-status-sub">gói cuối ${formatNumber(row.remainder)}</small>`
        : count;
}

function renderPrintCell(row, index) {
    if (row.status === "invalid") return "";
    const locked = row.status !== "ready";   // đã nhập / lỗi → không đổi được nữa
    return `
        <input type="checkbox" class="form-check-input import-print-check" data-index="${index}"
            ${row.printLabels || row.labels?.length ? "checked" : ""} ${locked ? "disabled" : ""}
            aria-label="In tem cho dòng ${row.rowNumber}">`;
}

function renderExcelRow(row, index) {
    const quantity = row.status === "invalid" && !Number.isFinite(row.quantity)
        ? (row.quantity ? escapeHtml(row.quantity) : muted("-"))
        : formatNumber(row.quantity);
    const packSize = row.status === "invalid"
        ? (row.packSize ? escapeHtml(row.packSize) : muted("-"))
        : row.packSize ? `${formatNumber(row.packSize)}<small class="cell-muted"> /gói</small>` : muted("Chiếc");

    return `
        <tr class="is-${row.status} ${row.printLabels ? "is-print" : ""}">
            <td class="col-print">${renderPrintCell(row, index)}</td>
            <td class="col-row cell-muted">${row.rowNumber}</td>
            <td class="col-item">
                <div class="product-name">${row.name ? escapeHtml(row.name) : muted("Chưa có tên")}</div>
                <div class="import-item-meta">
                    ${row.code ? `<span class="code-chip">${escapeHtml(row.code)}</span>` : ""}
                    ${row.description
                        ? `<span class="import-item-desc" title="${escapeHtml(row.description)}">${escapeHtml(row.description)}</span>`
                        : ""}
                </div>
            </td>
            <td class="text-end">${quantity}</td>
            <td class="text-end">${packSize}</td>
            <td class="text-end">${renderLabelCell(row)}</td>
            <td>${renderStatus(row)}</td>
        </tr>`;
}

function renderStat(icon, label, value, tone = "") {
    return `
        <div class="import-stat ${tone ? `is-${tone}` : ""}">
            <span class="import-stat-icon"><i class="bi ${icon}" aria-hidden="true"></i></span>
            <span>
                <span class="import-stat-value">${value}</span>
                <span class="import-stat-label">${label}</span>
            </span>
        </div>`;
}

function renderStats(totals) {
    const isFinished = totals.done + totals.failed > 0;
    return isFinished
        ? [
            renderStat("bi-check2-circle", "Đã nhập kho", formatNumber(totals.done), "success"),
            renderStat("bi-x-circle", "Lỗi khi nhập", formatNumber(totals.failed), totals.failed ? "danger" : ""),
            renderStat("bi-slash-circle", "Dòng bỏ qua", formatNumber(totals.invalid), totals.invalid ? "warning" : ""),
            renderStat("bi-qr-code", "Tem đã in", formatNumber(totals.printed), "primary")
        ].join("")
        : [
            renderStat("bi-list-check", "Dòng hợp lệ", `${formatNumber(totals.ready)}<small>/${formatNumber(totals.total)}</small>`, "primary"),
            renderStat("bi-plus-square", "Mã mới sẽ tạo", formatNumber(totals.create)),
            renderStat("bi-exclamation-triangle", "Dòng lỗi (bỏ qua)", formatNumber(totals.invalid), totals.invalid ? "warning" : ""),
            renderStat("bi-qr-code", `Tem sẽ in (${formatNumber(totals.printRows)} dòng)`, formatNumber(totals.labelCount), totals.tooManyLabels ? "danger" : totals.labelCount ? "success" : "")
        ].join("");
}

function renderActionSummary(totals) {
    if (totals.done + totals.failed > 0) {
        return totals.failed
            ? `<i class="bi bi-exclamation-circle text-danger" aria-hidden="true"></i> ${totals.failed} dòng lỗi — rê chuột vào trạng thái để xem lý do.`
            : `<i class="bi bi-check-circle-fill text-success" aria-hidden="true"></i> Đã nhập kho xong. Chọn file khác để nhập tiếp.`;
    }
    if (totals.tooManyLabels) {
        return `<i class="bi bi-exclamation-octagon text-danger" aria-hidden="true"></i> Tổng số tem vượt giới hạn cho một lần in — hãy chia nhỏ file.`;
    }
    if (!totals.ready) {
        return `<i class="bi bi-info-circle" aria-hidden="true"></i> Không có dòng hợp lệ nào để nhập kho.`;
    }
    return `Nhập kho <b>${formatNumber(totals.ready)}</b> dòng · ${totals.labelCount
        ? `in <b>${formatNumber(totals.labelCount)}</b> tem cho <b>${formatNumber(totals.printRows)}</b> dòng đã tick`
        : "không in tem (tick cột <b>In tem</b> ở dòng cần in)"}
        ${totals.invalid ? ` · bỏ qua <b>${totals.invalid}</b> dòng lỗi` : ""}`;
}

/**
 * Bảng xem trước + thống kê + nút in.
 * @param {Object|null} data state.excelImport (null → quay về vùng chọn file)
 * @param {Object} totals service.getExcelTotals() (+ printed)
 */
export function renderExcelPreview(data, totals = null) {
    document.getElementById("excelDropzone").hidden = Boolean(data);
    document.getElementById("excelPreview").hidden = !data;
    if (!data) {
        document.getElementById("excelPreviewBody").innerHTML = "";
        return;
    }

    document.getElementById("excelFileName").textContent = data.fileName;
    document.getElementById("excelFileMeta").textContent =
        `Sheet "${data.sheetName}" · ${data.rows.length} dòng dữ liệu` +
        (data.hasPackSize ? "" : " · không có cột Đơn vị đóng gói (tính theo chiếc)");

    document.getElementById("excelStats").innerHTML = renderStats(totals);
    document.getElementById("excelPreviewBody").innerHTML = data.rows.length
        ? data.rows.map(renderExcelRow).join("")
        : `<tr><td colspan="7" class="text-center cell-muted py-4">Sheet không có dòng dữ liệu nào</td></tr>`;
    document.getElementById("excelActionSummary").innerHTML = renderActionSummary(totals);

    const isFinished = totals.done + totals.failed > 0;

    // Ô "In tem" trên tiêu đề: tick tất cả / một phần / không dòng nào
    const printAll = document.getElementById("excelPrintAll");
    printAll.disabled = isFinished || !totals.ready;
    printAll.checked = totals.ready > 0 && totals.printRows === totals.ready;
    printAll.indeterminate = totals.printRows > 0 && totals.printRows < totals.ready;
    setExcelImportState({
        canImport: !isFinished && totals.ready > 0 && !totals.tooManyLabels,
        labelCount: totals.labelCount
    });
}

/**
 * Nút "In tem & nhập kho": số tem sẽ in / tiến độ đang nhập (done/total).
 */
export function setExcelImportState({ canImport = false, labelCount = 0, progress = null } = {}) {
    const button = document.getElementById("excelImportBtn");
    const isSaving = progress !== null;

    button.disabled = isSaving || !canImport;
    button.innerHTML = isSaving
        ? `<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Đang nhập ${progress.done}/${progress.total}...`
        : canImport && labelCount
            ? `<i class="bi bi-printer" aria-hidden="true"></i> Nhập kho &amp; in ${formatNumber(labelCount)} tem`
            : `<i class="bi bi-box-arrow-in-down" aria-hidden="true"></i> Nhập kho`;

    document.getElementById("excelClearBtn").disabled = isSaving;
}

export function setExcelReading(isReading) {
    document.getElementById("excelFileInput").disabled = isReading;
    document.getElementById("excelDropzone").classList.toggle("is-busy", isReading);
    document.getElementById("excelReadingStatus").innerHTML = isReading
        ? '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Đang đọc file...'
        : "";
}

export function setDropzoneActive(isActive) {
    document.getElementById("excelDropzone").classList.toggle("is-dragover", isActive);
}

export function resetExcelFileInput() {
    document.getElementById("excelFileInput").value = "";
}
