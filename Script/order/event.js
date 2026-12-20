// =====================================================
// SỰ KIỆN TRANG TẠO ĐƠN HÀNG (order.html)
// =====================================================
import * as ui from "./ui.js";
import * as service from "./service.js";
import * as utils from "../utils/utils.js";
import { showInventoryItemPopup } from "../services/item-popup.js";

import { orderPageState } from "./state.js";
import { orderPageMessage } from "./message.js";

const NUMBER_FIELDS = new Set(["order_quantity"]);

export function initEvents({ onCreateMonthOrder }) {
    initFilterEvents();
    initTableEvents();
    initActionEvents();
    initAddItemEvents();

    document.getElementById("btnCreateMonthOrder").addEventListener("click", onCreateMonthOrder);
}

// =====================================================
// BỘ LỌC: dự án, tên sản phẩm, QCode/XCode
// =====================================================

export function applyFilters() {
    orderPageState.currentPage = 1;
    service.filterItems();
    ui.renderTable();
}

/**
 * Gắn sự kiện cho các ô lọc có trên trang (dùng chung với trang Theo dõi).
 * @param {Function} onChange - gọi sau khi lọc lại
 */
export function bindFilterInputs(onChange = applyFilters) {
    const filters = orderPageState.filters;
    const normalizeText = value => value.trim().toLowerCase();
    const inputs = [
        ["projectFilter", "change", "project", value => value],
        ["monthFilter", "change", "order", value => value],
        ["nameFilter", "input", "name", normalizeText],
        ["codeFilter", "input", "code", normalizeText],
        ["statusFilter", "change", "status", value => value]
    ];

    inputs.forEach(([id, event, key, transform]) => {
        const element = document.getElementById(id);
        element?.addEventListener(event, () => {
            filters[key] = transform(element.value);
            onChange();
        });
    });

    document.getElementById("resetFilters")?.addEventListener("click", () => {
        Object.assign(filters, { order: "", project: "", name: "", code: "", status: "" });
        inputs.forEach(([id]) => {
            const element = document.getElementById(id);
            if (element) element.value = "";
        });
        onChange();
    });

    document.getElementById("pagination").addEventListener("click", event => {
        const button = event.target.closest("[data-page]");
        if (!button) return;
        orderPageState.currentPage = Number(button.dataset.page);
        ui.renderTable();
    });
}

function initFilterEvents() {
    bindFilterInputs();
}

// =====================================================
// BẢNG: sửa trực tiếp, chọn dòng
// =====================================================

function initTableEvents() {
    const tbody = document.getElementById("orderTable");

    // Sửa ô nào → ghi ngay vào state (chuyển trang / lọc không mất), đánh dấu "chưa lưu"
    const onFieldEdit = event => {
        const input = event.target.closest(".order-field");
        if (!input) return;

        const row = input.closest("tr");
        const item = service.findItem(row.dataset.id);
        if (!item) return;

        const field = input.dataset.field;
        item[field] = NUMBER_FIELDS.has(field)
            ? (input.value === "" ? "" : Number(input.value))
            : input.value;
        item._dirty = true;
        ui.refreshRow(row, item);
        ui.renderGrandTotal();

        // Sửa dòng nào thì tự tick dòng đó để bấm Lưu luôn
        const checkbox = row.querySelector(".row-checkbox");
        if (!checkbox.checked) {
            checkbox.checked = true;
            ui.updateSelectionState();
        }
    };
    tbody.addEventListener("input", onFieldEdit);
    tbody.addEventListener("change", event => {
        if (event.target.matches(".row-checkbox")) {
            ui.updateSelectionState();
            return;
        }
        onFieldEdit(event);
    });

    // Bấm vào chỗ trống trên dòng cũng chọn / bỏ chọn dòng đó
    tbody.addEventListener("click", event => {
        if (event.target.closest("input, select, button, a, textarea, label")) return;
        const checkbox = event.target.closest("tr")?.querySelector(".row-checkbox");
        if (!checkbox) return;
        checkbox.checked = !checkbox.checked;
        ui.updateSelectionState();
    });

    document.getElementById("checkAll").addEventListener("change", event => {
        ui.setAllRowsChecked(event.target.checked);
    });

    document.getElementById("btnClearSelection").addEventListener("click", () => {
        ui.setAllRowsChecked(false);
    });

    // Chọn đúng 1 dòng → "Xem chi tiết": ảnh + thông số vật tư (tra Inventory_Items theo mã)
    document.getElementById("viewItemDetail")?.addEventListener("click", () => {
        const [item] = getSelectedItems();
        if (item) showOrderItemDetail(item);
    });
}

function showOrderItemDetail(item) {
    const code = String(item.code || "").trim();
    // Dòng gắn relation inventory_item → dùng luôn dữ liệu kho đã tải; không có thì tra theo mã
    const knownItem = orderPageState.inventory.find(entry => entry.id === item.inventory_item) ||
        (code && orderPageState.inventory.find(entry => String(entry.code || "").trim() === code)) ||
        null;
    const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
    const currency = service.getItemCurrency(item);
    const quantity = Number(item.order_quantity) || 0;
    const unitPrice = Number(item.unit_price) || 0;

    showInventoryItemPopup(code, {
        item: knownItem,
        extraTitle: "Dòng đặt hàng",
        extraRows: [
            ["Tên trong đơn", escape(item.name)],
            ["Số lượng đặt", `<b>${quantity.toLocaleString("en-US")}</b>`],
            // formatPrice trả về HTML (số + <small> tiền tệ), số đã được định dạng sẵn
            ["Đơn giá", unitPrice ? ui.formatPrice(unitPrice, currency) : ""],
            ["Thành tiền", unitPrice ? `<b>${ui.formatPrice(quantity * unitPrice, currency)}</b>` : ""],
            ["Dự án", escape(service.getProjectName(item))],
            ["Người yêu cầu", escape(service.getRequesterName(item))]
        ]
    });
}

// =====================================================
// THANH THAO TÁC: Lưu / Xuất Excel / Xóa
// =====================================================

function getSelectedItems() {
    return ui.getSelectedIDs().map(service.findItem).filter(Boolean);
}

function initActionEvents() {
    document.getElementById("saveSelected").addEventListener("click", async () => {
        const items = getSelectedItems();
        if (!items.length) {
            utils.showWarning(orderPageMessage.noItemsSelected);
            return;
        }
        if (!items.every(service.isValidItem)) {
            utils.showWarning(orderPageMessage.invalidRow);
            return;
        }

        ui.setActionsBusy(true, "saveSelected");
        try {
            const { failed } = await service.saveItems(items);
            if (failed) utils.showError(orderPageMessage.saveItemFailed);
            else utils.showSuccess(orderPageMessage.saveItemSuccess);
        } finally {
            ui.setActionsBusy(false);
            // Có thể đổi dự án → lọc lại
            service.filterItems();
            ui.renderTable();
        }
    });

    document.getElementById("exportExcelSelected").addEventListener("click", async () => {
        const items = getSelectedItems();
        if (!items.length) {
            utils.showWarning(orderPageMessage.noItemsSelected);
            return;
        }

        ui.setActionsBusy(true, "exportExcelSelected");
        try {
            await service.exportExcel(items, `don-hang-thang-${orderPageState.monthOrder?.month ?? ""}`);
        } catch (error) {
            console.error("Failed to export order items.", error);
            utils.showError(window.ExcelJS ? orderPageMessage.exportFailed : orderPageMessage.exportNotReady);
        } finally {
            ui.setActionsBusy(false);
        }
    });

    document.getElementById("deleteSelected").addEventListener("click", async () => {
        const ids = ui.getSelectedIDs();
        if (!ids.length) {
            utils.showWarning(orderPageMessage.noItemsSelected);
            return;
        }

        const confirmation = await Swal.fire({
            icon: "warning",
            title: `Xóa ${ids.length} vật tư khỏi đơn?`,
            text: orderPageMessage.deleteConfirm,
            showCancelButton: true,
            confirmButtonText: "Xóa",
            cancelButtonText: "Hủy",
            confirmButtonColor: "#dc2626"
        });
        if (!confirmation.isConfirmed) return;

        ui.setActionsBusy(true, "deleteSelected");
        try {
            const { failed } = await service.deleteItems(ids);
            if (failed) utils.showError(orderPageMessage.deleteFailed);
            else utils.showSuccess(orderPageMessage.deleteItemSuccess);
        } finally {
            ui.setActionsBusy(false);
            service.filterItems();
            ui.renderTable();
        }
    });
}

// =====================================================
// THÊM VẬT TƯ VÀO ĐƠN: cửa sổ danh sách kho, chọn nhiều
//   - Tích chọn vật tư (giữ lựa chọn khi tìm kiếm / chuyển trang), nhập số lượng từng dòng
//   - Đơn giá + tiền tệ tự lấy từ bảng giá X_Code / Q_Code theo mã
// =====================================================

const PICKER_PAGE_SIZE = 10;

const picker = {
    query: "",
    onlySelected: false,
    page: 1,
    // id vật tư → số lượng
    selected: new Map()
};

function todayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function findInventoryItem(id) {
    return orderPageState.inventory.find(item => item.id === id);
}

function getPickerList() {
    const query = picker.query;
    return orderPageState.inventory.filter(item =>
        (!picker.onlySelected || picker.selected.has(item.id)) &&
        (!query || [item.name, item.code, item.description]
            .some(value => String(value ?? "").toLowerCase().includes(query)))
    );
}

function getSelections() {
    return [...picker.selected.entries()]
        .map(([id, order_quantity]) => ({ item: findInventoryItem(id), order_quantity }))
        .filter(selection => selection.item);
}

function renderPicker() {
    const list = getPickerList();
    const totalPages = Math.max(1, Math.ceil(list.length / PICKER_PAGE_SIZE));
    picker.page = Math.min(Math.max(1, picker.page), totalPages);
    const start = (picker.page - 1) * PICKER_PAGE_SIZE;
    const pageItems = list.slice(start, start + PICKER_PAGE_SIZE);

    ui.renderPickerRows(pageItems, picker.selected);
    ui.renderPickerPagination({
        page: picker.page,
        totalPages,
        first: list.length ? start + 1 : 0,
        last: Math.min(start + PICKER_PAGE_SIZE, list.length),
        total: list.length
    });
    ui.setPickerCheckAll(pageItems.map(item => item.id), picker.selected);
    ui.renderPickerSummary(getSelections());
}

function setSelected(row, checked) {
    const id = row.dataset.id;
    const quantityInput = row.querySelector(".picker-quantity");
    if (checked) {
        const quantity = Math.max(1, Math.floor(Number(quantityInput.value) || 1));
        picker.selected.set(id, quantity);
        quantityInput.value = quantity;
    } else {
        picker.selected.delete(id);
    }
    quantityInput.disabled = !checked;
    row.classList.toggle("is-selected", checked);
    row.querySelector(".picker-check").checked = checked;
}

function initAddItemEvents() {
    const modalElement = document.getElementById("createOrderModal");
    const modal = bootstrap.Modal.getOrCreateInstance(modalElement);
    const form = document.getElementById("createOrderForm");
    const field = id => document.getElementById(id);
    const tbody = field("pickerTable");

    field("btnAddItem").addEventListener("click", () => {
        if (!orderPageState.monthOrder) return;

        picker.query = "";
        picker.onlySelected = false;
        picker.page = 1;
        picker.selected.clear();
        field("pickerSearch").value = "";
        field("pickerOnlySelected").checked = false;
        form.querySelectorAll(".is-invalid").forEach(element => element.classList.remove("is-invalid"));

        // Mặc định: dự án đang lọc, người đang đăng nhập, hôm nay
        field("createProject").value = orderPageState.filters.project;
        const currentUserID = service.getCurrentUserID();
        field("createRequester").value = orderPageState.users.some(user => user.id === currentUserID) ? currentUserID : "";
        field("createRequestDate").value = todayISO();

        renderPicker();
        modal.show();
    });
    modalElement.addEventListener("shown.bs.modal", () => field("pickerSearch").focus());

    // Tìm kiếm / chỉ hiện đã chọn / phân trang
    field("pickerSearch").addEventListener("input", event => {
        picker.query = event.target.value.trim().toLowerCase();
        picker.page = 1;
        renderPicker();
    });
    field("pickerOnlySelected").addEventListener("change", event => {
        picker.onlySelected = event.target.checked;
        picker.page = 1;
        renderPicker();
    });
    field("pickerPagination").addEventListener("click", event => {
        const button = event.target.closest("[data-picker-page]");
        if (!button) return;
        picker.page = Number(button.dataset.pickerPage);
        renderPicker();
    });

    // Tích chọn 1 dòng / tất cả dòng của trang
    tbody.addEventListener("change", event => {
        const row = event.target.closest("tr[data-id]");
        if (!row) return;
        if (event.target.matches(".picker-check")) {
            setSelected(row, event.target.checked);
            ui.setPickerCheckAll([...tbody.querySelectorAll("tr[data-id]")].map(tr => tr.dataset.id), picker.selected);
            ui.renderPickerSummary(getSelections());
        }
    });
    field("pickerCheckAll").addEventListener("change", event => {
        tbody.querySelectorAll("tr[data-id]").forEach(row => setSelected(row, event.target.checked));
        ui.renderPickerSummary(getSelections());
    });

    // Bấm vào chỗ trống trên dòng cũng chọn / bỏ chọn
    tbody.addEventListener("click", event => {
        if (event.target.closest("input, button, a, label")) return;
        const row = event.target.closest("tr[data-id]");
        if (!row) return;
        setSelected(row, !picker.selected.has(row.dataset.id));
        ui.setPickerCheckAll([...tbody.querySelectorAll("tr[data-id]")].map(tr => tr.dataset.id), picker.selected);
        ui.renderPickerSummary(getSelections());
    });

    // Số lượng từng dòng
    tbody.addEventListener("input", event => {
        if (!event.target.matches(".picker-quantity")) return;
        const row = event.target.closest("tr[data-id]");
        if (!picker.selected.has(row.dataset.id)) return;
        const quantity = Number(event.target.value);
        event.target.classList.toggle("is-invalid", !(Number.isInteger(quantity) && quantity > 0));
        picker.selected.set(row.dataset.id, quantity);
        ui.renderPickerSummary(getSelections());
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();

        const common = {
            project: field("createProject").value,
            requester: field("createRequester").value,
            request_date: field("createRequestDate").value
        };
        const checks = [
            [!common.project, "createProject", orderPageMessage.createProjectRequired],
            [!common.requester, "createRequester", orderPageMessage.createRequesterRequired],
            [!common.request_date, "createRequestDate", orderPageMessage.createDateRequired]
        ];
        form.querySelectorAll(".picker-common .is-invalid").forEach(element => element.classList.remove("is-invalid"));
        const failedChecks = checks.filter(([failed]) => failed);
        if (failedChecks.length) {
            failedChecks.forEach(([, id]) => field(id).classList.add("is-invalid"));
            utils.showWarning(failedChecks[0][2]);
            return;
        }

        let selections = getSelections();
        if (!selections.length) {
            utils.showWarning(orderPageMessage.createItemRequired);
            return;
        }
        const badQuantity = selections.find(({ order_quantity }) => !(Number.isInteger(order_quantity) && order_quantity > 0));
        if (badQuantity) {
            utils.showWarning(`${orderPageMessage.createQuantityInvalid} (${badQuantity.item.name})`);
            return;
        }

        // Vật tư đã có trong đơn cho dự án này → hỏi thêm dòng mới hay bỏ qua
        const duplicates = selections.filter(({ item }) => service.findDuplicateItem({ item, project: common.project }));
        if (duplicates.length) {
            const answer = await Swal.fire({
                icon: "question",
                title: `${duplicates.length} vật tư đã có trong đơn của dự án này`,
                html: `<div class="text-start small">${duplicates.slice(0, 8).map(({ item }) => `• ${ui.escapeHTML(item.name)}`).join("<br>")}${duplicates.length > 8 ? "<br>…" : ""}</div>`,
                showDenyButton: true,
                showCancelButton: true,
                confirmButtonText: "Vẫn thêm dòng mới",
                denyButtonText: "Bỏ qua vật tư trùng",
                cancelButtonText: "Quay lại"
            });
            if (answer.isDismissed) return;
            if (answer.isDenied) {
                const duplicateIDs = new Set(duplicates.map(({ item }) => item.id));
                selections = selections.filter(({ item }) => !duplicateIDs.has(item.id));
                if (!selections.length) return;
            }
        }

        const submitButton = field("createOrderSubmit");
        submitButton.disabled = true;
        try {
            const { added, failed } = await service.addItems(selections, common);
            if (added.length) {
                modal.hide();
                service.filterItems();
                ui.renderTable();
            }
            const missingPrice = added.filter(item => !(Number(item.unit_price) > 0)).length;
            if (failed.length) {
                await Swal.fire({
                    icon: added.length ? "warning" : "error",
                    title: added.length ? `Đã thêm ${added.length}, lỗi ${failed.length} vật tư` : orderPageMessage.addItemFailed,
                    html: `<div class="text-start small">${failed.slice(0, 8).map(({ item, message }) => `• ${ui.escapeHTML(item.name)}: ${ui.escapeHTML(message)}`).join("<br>")}</div>`
                });
            } else {
                utils.showSuccess(`Đã thêm ${added.length} vật tư vào đơn hàng.` +
                    (missingPrice ? ` ${missingPrice} vật tư chưa có giá trong bảng giá.` : ""));
            }
        } catch (error) {
            console.error("Failed to add order items.", error);
            utils.showError(orderPageMessage.addItemFailed);
        } finally {
            ui.renderPickerSummary(getSelections());
        }
    });
}
