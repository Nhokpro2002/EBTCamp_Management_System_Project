import { inventoryVariable } from "./state.js";
import { URL_LOCAL } from "../config.js";
import { escapeHtml, getItemImageUrl } from "../services/inventory.api.js";
import { canManagePurchasing } from "../services/permissions.js";

// Quyền sửa dữ liệu kho (chức vụ Purchasing)
export const canEdit = canManagePurchasing();

export { escapeHtml };

const COLLECTION_USERS = "Users";

const tbody = document.getElementById("inventoryTable");


export function changeIconAvatar() {
    const dropdownAvatar = document.querySelector('.dropdown img');
    const userData = JSON.parse(sessionStorage.getItem("user"));
    if (!dropdownAvatar || !userData) return;
    dropdownAvatar.src =
        `${URL_LOCAL}/api/files/${COLLECTION_USERS}/${userData.id}/${userData.avatar}?t=${Date.now()}`;
}

export function changeTopbarText() {
    const topbarText = document.querySelector('.topbar .text-muted');
    const userData = JSON.parse(sessionStorage.getItem("user"));
    if (!topbarText || !userData) return;
    topbarText.textContent = `Chào mừng trở lại, ${userData.employee_id} 👋`;
}

// Mức tồn kho: hết hàng / thấp (< 10) / trung bình (< 30) / đủ
function getStockStatus(stock) {
    const value = Number(stock) || 0;
    if (value <= 0) return { className: "is-out", label: "Hết hàng" };
    if (value < 10) return { className: "is-low", label: "Sắp hết" };
    if (value < 30) return { className: "is-medium", label: "Còn ít" };
    return { className: "is-high", label: "Còn hàng" };
}

function renderThumbContent(imageUrl, name) {
    return `<i class="bi bi-box-seam thumb-placeholder" aria-hidden="true"></i>
        ${imageUrl ? `<img src="${imageUrl}" alt="${name}" loading="lazy" onerror="this.remove()">` : ""}`;
}

/**
 * Sau khi tải ảnh: thay ảnh trong ô (không vẽ lại cả bảng).
 * isUploading = true → hiện spinner trên ô.
 */
export function refreshThumbCell(label, item, isUploading = false) {
    if (!label) return;
    label.classList.toggle("is-uploading", isUploading);
    if (isUploading) return;

    const imageUrl = getItemImageUrl(item);
    label.querySelectorAll(".thumb-placeholder, img").forEach(element => element.remove());
    label.insertAdjacentHTML("afterbegin", renderThumbContent(
        imageUrl ? `${imageUrl}?t=${Date.now()}` : "",
        escapeHtml(item.name)
    ));
    label.title = imageUrl ? "Bấm để đổi ảnh" : "Bấm để tải ảnh lên";
}

function renderInventoryRow(item) {
    const imageUrl = getItemImageUrl(item);
    const stock = Number(item.stock) || 0;
    const status = getStockStatus(stock);
    const name = escapeHtml(item.name);

    // Không có quyền Purchasing → chỉ xem (không tải ảnh, không sửa packing unit / stock)
    const readOnly = !canEdit;
    const editTitle = readOnly ? "Chỉ người có chức vụ Purchasing mới sửa được" : "Sửa rồi nhấn Enter hoặc bấm ra ngoài để lưu, Esc để hủy";

    return `
        <tr data-item-id="${escapeHtml(item.id)}">
            <td class="col-check">
                <input type="checkbox" class="form-check-input row-checkbox"
                    value="${escapeHtml(item.id)}" aria-label="Chọn ${name}">
            </td>
            <td>
                ${readOnly
                    ? `<div class="material-thumb">${renderThumbContent(imageUrl, name)}</div>`
                    : `<label class="material-thumb thumb-upload" title="${imageUrl ? "Bấm để đổi ảnh" : "Bấm để tải ảnh lên"}">
                    ${renderThumbContent(imageUrl, name)}
                    <span class="thumb-upload-overlay" aria-hidden="true"><i class="bi bi-camera"></i></span>
                    <input type="file" class="thumb-input" accept="image/*" hidden aria-label="Tải ảnh cho ${name}">
                </label>`}
            </td>
            <td><div class="product-name">${name}</div></td>
            <td class="col-description">
                ${item.description
                    ? `<div class="description-cell" title="${escapeHtml(item.description)}">${escapeHtml(item.description)}</div>`
                    : '<span class="cell-muted">-</span>'}
            </td>
            <td>${item.code ? `<span class="code-chip">${escapeHtml(item.code)}</span>` : '<span class="cell-muted">-</span>'}</td>
            <td class="col-packing-unit">
                <input type="text" class="form-control form-control-sm packing-unit-input inline-edit-input" data-field="packing_unit"
                    value="${escapeHtml(item.packing_unit ?? "")}"
                    data-original="${escapeHtml(item.packing_unit ?? "")}"
                    placeholder="-" maxlength="100" ${readOnly ? "readonly" : ""}
                    aria-label="Packing unit của ${name}"
                    title="${editTitle}">
            </td>
            <td>
                <label class="stock-badge stock-edit ${status.className} ${readOnly ? "is-readonly" : ""}" title="${status.label} — ${editTitle}">
                    <span class="stock-dot" aria-hidden="true"></span>
                    <input type="number" class="stock-input inline-edit-input" data-field="stock"
                        value="${stock}" data-original="${stock}" min="0" step="1" inputmode="numeric" ${readOnly ? "readonly" : ""}
                        aria-label="Stock của ${name}">
                </label>
            </td>
        </tr>`;
}

/**
 * Sau khi sửa stock: đổi màu / nhãn mức tồn của ô và cập nhật các ô thống kê.
 */
export function refreshStockCell(input, stock) {
    const badge = input.closest(".stock-badge");
    if (!badge) return;

    const status = getStockStatus(stock);
    badge.classList.remove("is-out", "is-low", "is-medium", "is-high");
    badge.classList.add(status.className);
    badge.title = `${status.label} — sửa rồi nhấn Enter hoặc bấm ra ngoài để lưu, Esc để hủy`;
}

function renderEmptyRow() {
    const message = inventoryVariable.scanItems
        ? `Không tìm thấy vật tư có mã <b>${escapeHtml(inventoryVariable.scanCode)}</b>`
        : "Không có vật tư nào";

    return `
        <tr class="empty-row">
            <td colspan="7">
                <div class="empty-state">
                    <i class="bi bi-inbox" aria-hidden="true"></i>
                    <span>${message}</span>
                </div>
            </td>
        </tr>`;
}

export function renderTable(filteredList) {
    tbody.innerHTML = filteredList.length
        ? filteredList.map(renderInventoryRow).join("")
        : renderEmptyRow();

    // Bảng vừa vẽ lại → không còn dòng nào được chọn
    updateSelectionState();
    renderPagination();
    renderPageInfo();
}

// ---------- Checkbox / selection ----------

function getRowCheckboxes() {
    return [...tbody.querySelectorAll(".row-checkbox")];
}

export function getSelectedItemIDs() {
    return getRowCheckboxes()
        .filter(checkbox => checkbox.checked)
        .map(checkbox => checkbox.value);
}

export function setAllRowsChecked(checked) {
    getRowCheckboxes().forEach(checkbox => {
        checkbox.checked = checked;
    });
    updateSelectionState();
}

/**
 * Đồng bộ ô "chọn tất cả", màu dòng được chọn và thanh Delete theo các ô đang tick.
 */
export function updateSelectionState() {
    const checkboxes = getRowCheckboxes();
    const checkedCount = checkboxes.filter(checkbox => checkbox.checked).length;

    const checkAll = document.getElementById("checkAllItems");
    if (checkAll) {
        checkAll.disabled = checkboxes.length === 0;
        checkAll.checked = checkboxes.length > 0 && checkedCount === checkboxes.length;
        checkAll.indeterminate = checkedCount > 0 && checkedCount < checkboxes.length;
    }

    checkboxes.forEach(checkbox => {
        checkbox.closest("tr").classList.toggle("is-selected", checkbox.checked);
    });

    // "Xem chi tiết" chỉ hiện khi đang chọn đúng 1 dòng
    document.getElementById("btnViewDetail").hidden = checkedCount !== 1;

    const selectionBar = document.getElementById("selectionBar");
    document.getElementById("selectionCount").textContent = checkedCount;
    selectionBar.classList.toggle("show", checkedCount > 0);
    // Ẩn thì không cho tab vào các nút bên trong
    selectionBar.inert = checkedCount === 0;
}

// ---------- Popup chi tiết vật tư ----------

function formatDateTime(value) {
    const date = value ? new Date(String(value).replace(" ", "T")) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    const pad = number => String(number).padStart(2, "0");
    return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Popup ảnh + thông tin chi tiết của 1 vật tư.
 */
export function showItemDetail(item) {
    const imageUrl = getItemImageUrl(item);
    const name = escapeHtml(item.name || item.code || "Vật tư");
    const stock = Number(item.stock) || 0;
    const status = getStockStatus(stock);
    const muted = '<span class="cell-muted">-</span>';
    const row = (label, value) => `<dt>${label}</dt><dd>${value || muted}</dd>`;

    Swal.fire({
        title: name,
        html: `
            <div class="item-popup">
                <div class="item-popup-image">
                    ${imageUrl
                        ? `<a href="${imageUrl}" target="_blank" rel="noopener" title="Mở ảnh gốc"><img src="${imageUrl}" alt="${name}" onerror="this.closest('.item-popup-image').classList.add('is-broken')"></a>`
                        : ""}
                    <div class="item-popup-noimage"><i class="bi bi-image"></i><span>Chưa có ảnh — bấm vào ô ảnh trên bảng để tải lên</span></div>
                </div>
                <dl class="item-popup-info">
                    ${row("QCode/XCode", item.code ? `<span class="code-chip">${escapeHtml(item.code)}</span>` : "")}
                    ${row("Tên sản phẩm", name)}
                    ${row("Mô tả", escapeHtml(item.description))}
                    ${item.model ? row("Model", escapeHtml(item.model)) : ""}
                    ${item.brand ? row("Hãng", escapeHtml(item.brand)) : ""}
                    ${row("Packing unit", escapeHtml(item.packing_unit))}
                    ${row("Stock", `<span class="stock-badge ${status.className}"><span class="stock-dot" aria-hidden="true"></span><b>${stock.toLocaleString("en-US")}</b>&nbsp;· ${status.label}</span>`)}
                    ${row("Số tem đã in", Number(item.auto_increment_id) ? String(Number(item.auto_increment_id)) : "")}
                    ${row("Ngày tạo", formatDateTime(item.created))}
                    ${row("Cập nhật", formatDateTime(item.updated))}
                </dl>
                <section class="item-purchase" id="itemPurchaseHistory" data-item-id="${escapeHtml(item.id)}">
                    <h6 class="item-purchase-title"><i class="bi bi-cart-check" aria-hidden="true"></i> Lịch sử mua theo tháng</h6>
                    <div class="item-purchase-body">
                        <span class="spinner-border spinner-border-sm text-primary" aria-hidden="true"></span> Đang tải...
                    </div>
                </section>
            </div>`,
        width: 640,
        showCloseButton: true,
        confirmButtonText: "Đóng"
    });
}

/**
 * Vẽ bảng "Lịch sử mua theo tháng" trong popup chi tiết (nếu popup vẫn đang mở đúng vật tư).
 * @param {{ months: Array, total: number } | null} history null = lỗi tải
 */
export function renderPurchaseHistory(itemID, history) {
    const section = document.getElementById("itemPurchaseHistory");
    if (!section || section.dataset.itemId !== itemID) return;
    const body = section.querySelector(".item-purchase-body");
    const format = value => Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

    if (!history) {
        body.innerHTML = '<span class="item-purchase-error"><i class="bi bi-exclamation-circle"></i> Không tải được lịch sử mua.</span>';
        return;
    }
    if (!history.months.length) {
        body.innerHTML = '<span class="cell-muted">Vật tư này chưa có trong đơn hàng tháng nào.</span>';
        return;
    }

    body.innerHTML = `
        <div class="item-purchase-summary">
            Đã mua trong <b>${history.months.length}</b> tháng · tổng <b>${format(history.total)}</b>
        </div>
        <div class="item-purchase-table-wrap">
            <table class="item-purchase-table">
                <thead>
                    <tr><th>Tháng</th><th class="text-end">Số lượng</th><th class="text-end">Số lần đặt</th><th>Dự án</th></tr>
                </thead>
                <tbody>
                    ${history.months.map(group => `
                        <tr>
                            <td><span class="item-purchase-month">${group.month ? `Tháng ${group.month}` : "Không rõ tháng"}${group.year ? `/${group.year}` : ""}</span></td>
                            <td class="text-end"><b>${format(group.quantity)}</b></td>
                            <td class="text-end">${group.lines}</td>
                            <td>${group.projects.length ? escapeHtml(group.projects.join(", ")) : '<span class="cell-muted">-</span>'}</td>
                        </tr>`).join("")}
                </tbody>
            </table>
        </div>`;
}

export function setDeleteSaving(isSaving) {
    const button = document.getElementById("btnDeleteSelected");
    button.disabled = isSaving;
    button.innerHTML = isSaving
        ? '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Đang xóa...'
        : '<i class="bi bi-trash"></i> Xóa';
}

// ---------- Pagination ----------

function renderPageInfo() {
    const total = inventoryVariable.inventoryItemFiltered.length;
    const start = total ? (inventoryVariable.currentInventoryPage - 1) * inventoryVariable.pageSize + 1 : 0;
    const end = Math.min(start + inventoryVariable.pageSize - 1, total);

    document.getElementById("pageInfo").innerHTML =
        `Hiển thị <b>${start}–${end}</b> / <b>${total}</b> vật tư`;
}

export function renderPagination() {
    const pagination = document.getElementById("pagination");
    const { currentInventoryPage: current, totalPages } = inventoryVariable;

    const pageButton = (page, content, { active = false, disabled = false, label = "" } = {}) => `
        <li class="page-item ${active ? "active" : ""} ${disabled ? "disabled" : ""}">
            <button type="button" class="page-link page-btn" data-page="${page}"
                ${disabled ? "disabled" : ""} ${active ? 'aria-current="page"' : ""}
                ${label ? `aria-label="${label}"` : ""}>${content}</button>
        </li>`;

    let html = pageButton(current - 1, '<i class="bi bi-chevron-left"></i>', {
        disabled: current <= 1,
        label: "Trang trước"
    });

    for (let i = 1; i <= totalPages; i++) {
        html += pageButton(i, i, { active: i === current });
    }

    html += pageButton(current + 1, '<i class="bi bi-chevron-right"></i>', {
        disabled: current >= totalPages,
        label: "Trang sau"
    });

    pagination.innerHTML = html;
}

// ---------- Thống kê ----------

export function renderInventoryStats(items) {
    const stocks = items.map(item => Number(item.stock) || 0);
    const format = value => value.toLocaleString("en-US");

    document.getElementById("statTotalItems").textContent = format(items.length);
    document.getElementById("statTotalUnits").textContent = format(stocks.reduce((sum, stock) => sum + stock, 0));
    document.getElementById("statLowStock").textContent = format(stocks.filter(stock => stock > 0 && stock < 10).length);
    document.getElementById("statOutOfStock").textContent = format(stocks.filter(stock => stock <= 0).length);
}

/**
 * Lọc danh sách (theo QR nếu đang lọc QR, rồi theo search + brand)
 * và vẽ trang hiện tại. Phân trang tính trên danh sách đã lọc.
 * @param {boolean} resetPage true: về trang 1, false: giữ trang hiện tại
 */
export function applyFilter(resetPage = true) {
    const source = inventoryVariable.scanItems ?? inventoryVariable.inventoryItemFull;
    const keyword = inventoryVariable.searchKeyword;
    // Quét tem "AAAA-51" vào ô tìm kiếm → cũng tìm theo code "AAAA"
    const keywordCode = keyword.replace(/-\d+$/, "");

    inventoryVariable.inventoryItemFiltered =
        source.filter(item => {
            const matchSearch =
                keyword == "" ||
                // Model không hiện trên bảng nhưng vẫn tìm được
                [item.name, item.description, item.model, item.code].some(value =>
                    String(value ?? "").toLowerCase().includes(keyword)
                ) ||
                (keywordCode !== keyword &&
                    String(item.code ?? "").toLowerCase() === keywordCode);

            const matchBrand =
                inventoryVariable.selectedBrand == "" ||
                item.brand == inventoryVariable.selectedBrand;

            return matchSearch && matchBrand;
        });

    inventoryVariable.totalPages = Math.max(1, Math.ceil(
        inventoryVariable.inventoryItemFiltered.length / inventoryVariable.pageSize
    ));
    inventoryVariable.currentInventoryPage = resetPage
        ? 1
        : Math.min(inventoryVariable.currentInventoryPage, inventoryVariable.totalPages);

    renderCurrentPage();
}

export function renderCurrentPage() {
    const start = (inventoryVariable.currentInventoryPage - 1) * inventoryVariable.pageSize;
    renderTable(
        inventoryVariable.inventoryItemFiltered.slice(start, start + inventoryVariable.pageSize)
    );
}

// ---------- Lọc bằng quét QR ----------

/**
 * Hiện/ẩn thanh "QR filter" phía trên bảng.
 * @param {string} code code đang lọc ("" để ẩn)
 * @param {"loading"|number} state "loading" hoặc số kết quả
 */
export function renderScanFilter(code, state) {
    const bar = document.getElementById("scanFilterBar");
    if (!code) {
        bar.hidden = true;
        bar.innerHTML = "";
        return;
    }

    const status = state === "loading"
        ? '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Đang tìm...'
        : `${state} kết quả`;

    bar.innerHTML = `
        <i class="bi bi-qr-code-scan" aria-hidden="true"></i>
        <span>Lọc theo QR: <b>${escapeHtml(code)}</b></span>
        <span class="scan-filter-count ${state === 0 ? "is-empty" : ""}">${status}</span>
        <button type="button" class="btn btn-sm btn-light" id="clearScanFilterBtn" aria-label="Bỏ lọc QR">
            <i class="bi bi-x-lg"></i> Bỏ lọc
        </button>`;
    bar.hidden = false;
}

