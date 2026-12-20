import * as service from "./service.js";
import * as ui from "./ui.js";
import * as qrLabel from "./qr-label.js";
import * as utils from "../utils/utils.js";
import { showInventoryItemPopup } from "../services/item-popup.js";

import { importState as state } from "./state.js";
import { importPageMessage as message, excelImportMessage, MAX_LABELS } from "./messages.js";

export function bindEvents() {
    bindNewItemEvents();
    bindStockEditEvents();
    bindExcelImportEvents();
}

/**
 * Mở cửa sổ in (phải gọi ngay trong cú bấm, nếu không trình duyệt chặn pop-up).
 * @returns {Window|null|false} null = không cần in, false = bị chặn / thiếu thư viện
 */
function openPrintWindowIfNeeded(printLabels) {
    if (!printLabels) return null;
    if (!qrLabel.isQrLibraryReady()) {
        utils.showError(message.qrLibraryMissing);
        return false;
    }
    const printWindow = qrLabel.openPrintWindow();
    if (!printWindow) {
        utils.showError(message.printBlocked);
        return false;
    }
    return printWindow;
}

// =====================================================
// 1. NHẬP VẬT TƯ MỚI (tạo mã mới, nhập tay thông số)
// Có in tem: tạo với stock 0 → cấp số tem + cộng số lượng. Không in: tạo với stock = số lượng.
// =====================================================
function bindNewItemEvents() {
    const form = document.getElementById("newItemForm");
    const printCheckbox = document.getElementById("newItemPrint");

    printCheckbox.addEventListener("change", () => ui.setNewItemSaving(false, printCheckbox.checked));
    form.addEventListener("input", event => event.target.classList.remove("is-invalid"));
    form.addEventListener("reset", () => {
        ui.clearNewItemErrors();
        setTimeout(() => ui.setNewItemSaving(false, printCheckbox.checked));
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (state.readOnly) return;
        const { fields, image, quantityText, printLabels } = ui.readNewItemForm();

        // Kiểm tra
        const missing = ui.getRequiredNewItemFields().filter(key => !fields[key]);
        const existing = fields.code ? service.findCachedItemByCode(fields.code) : null;
        const codeError = existing
            ? `Mã "${existing.code}" đã có trong kho (${existing.name || "-"}). Dùng bảng Cập nhật tồn kho bên dưới.`
            : "";
        const quantity = service.parseQuantity(quantityText);
        const quantityError = !quantity
            ? message.quantityInvalid
            : printLabels && quantity > MAX_LABELS ? message.labelCountInvalid : "";
        if (missing.length || codeError || quantityError) {
            ui.showNewItemErrors({ missing, codeError, quantityError });
            return;
        }

        const printWindow = openPrintWindowIfNeeded(printLabels);
        if (printWindow === false) return;

        ui.setNewItemSaving(true);
        try {
            const { item, labels } = await service.createNewItem(fields, image, quantity, { printLabels });
            if (printWindow) qrLabel.printQrLabels(printWindow, labels);
            utils.showSuccess(message.newItemCreated(item, quantity, labels.length));
            ui.resetNewItemForm();
            renderStockTable(false);
        } catch (error) {
            console.error(error);
            printWindow?.close();
            utils.showError(error.message || message.saveFailed);
        } finally {
            ui.setNewItemSaving(false, printCheckbox.checked);
        }
    });
}

// =====================================================
// 2. CẬP NHẬT TỒN KHO VẬT TƯ CÓ SẴN (bảng giống Lưu kho, sửa trực tiếp stock)
// Tick "In tem" + tồn kho tăng → in tem cho phần tăng thêm.
// =====================================================

function getFilteredItems() {
    const keyword = state.stockSearch;
    if (keyword) return service.searchSimilarItems(keyword, Infinity);
    return [...service.getMaterials()].sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || ""), "vi"));
}

/**
 * Vẽ lại bảng theo từ khóa + trang hiện tại.
 * @param {boolean} resetPage true: về trang 1
 */
export function renderStockTable(resetPage = true) {
    if (resetPage) state.stockPage = 1;
    state.stockPage = ui.renderStockEditTable(getFilteredItems(), {
        page: state.stockPage,
        pageSize: state.stockPageSize,
        keyword: state.stockSearch
    });
}

/**
 * Ô "Số lượng thêm": để trống → 0, số nguyên > 0 → số đó, còn lại → null (không hợp lệ).
 */
function parseAddQuantity(value) {
    const text = String(value ?? "").trim();
    if (!text) return 0;
    const number = Number(text);
    return Number.isInteger(number) && number > 0 ? number : null;
}

async function saveStockRow(row) {
    if (state.readOnly) return;
    const item = service.findCachedItem(row.dataset.id);
    const input = row.querySelector(".stock-edit-input");
    const packingInput = row.querySelector(".stock-edit-packing");
    const quantity = parseAddQuantity(input.value);
    if (!item) return;
    if (quantity === null) {
        utils.showError(message.addQuantityInvalid);
        input.focus();
        return;
    }

    const packing = packingInput.value.trim();
    const packingChanged = packing !== packingInput.dataset.original;
    if (!quantity && !packingChanged) return;

    const printLabels = row.querySelector(".stock-edit-print").checked && quantity > 0;
    if (printLabels && quantity > MAX_LABELS) {
        utils.showError(message.labelCountInvalid);
        input.focus();
        return;
    }

    const printWindow = openPrintWindowIfNeeded(printLabels);
    if (printWindow === false) return;

    ui.setStockEditRowSaving(row, true);
    try {
        const fields = packingChanged ? { packing_unit: packing } : {};
        // Cộng thêm vào tồn kho hiện có của mã (không ghi đè)
        const { item: updated, oldStock, labels } = await service.addStockToItem(item, quantity, { printLabels, fields });
        if (printWindow) qrLabel.printQrLabels(printWindow, labels);
        utils.showSuccess(message.stockRowSaved(updated, {
            oldStock: quantity ? oldStock : null,
            packingChanged,
            labels: labels.length
        }));
        renderStockTable(false);
    } catch (error) {
        console.error(error);
        printWindow?.close();
        utils.showError(error.message || message.stockSaveFailed);
        ui.setStockEditRowSaving(row, false);
        ui.refreshStockEditRow(row, parseAddQuantity(input.value));
    }
}

function bindStockEditEvents() {
    const search = document.getElementById("stockEditSearch");
    const tbody = document.getElementById("stockEditTable");
    const refreshRow = row => ui.refreshStockEditRow(row, parseAddQuantity(row.querySelector(".stock-edit-input").value));

    search.addEventListener("input", () => {
        state.stockSearch = search.value.trim();
        renderStockTable();
    });

    document.getElementById("stockEditPagination").addEventListener("click", event => {
        const button = event.target.closest("[data-page]");
        if (!button || button.disabled) return;
        state.stockPage = Number(button.dataset.page);
        renderStockTable(false);
    });

    // Sửa tồn kho / đơn vị đóng gói / tick In tem → cập nhật chênh lệch + nút Lưu
    tbody.addEventListener("input", event => {
        const row = event.target.closest("tr[data-id]");
        if (row && event.target.matches(".stock-edit-input, .stock-edit-packing")) refreshRow(row);
    });
    tbody.addEventListener("change", event => {
        const row = event.target.closest("tr[data-id]");
        if (row && event.target.matches(".stock-edit-print")) refreshRow(row);
    });

    // Enter = Lưu, Esc = trả lại giá trị cũ của ô đang sửa
    tbody.addEventListener("keydown", event => {
        const input = event.target.closest(".stock-edit-input, .stock-edit-packing");
        if (!input) return;
        const row = input.closest("tr[data-id]");
        if (event.key === "Enter") {
            event.preventDefault();
            saveStockRow(row);
        } else if (event.key === "Escape") {
            // Ô số lượng thêm → để trống; ô đơn vị đóng gói → giá trị cũ
            input.value = input.dataset.original ?? "";
            refreshRow(row);
        }
    });

    tbody.addEventListener("click", event => {
        const button = event.target.closest(".stock-edit-save");
        if (button && !button.disabled) saveStockRow(button.closest("tr[data-id]"));
        if (button) return;

        // Bấm vào chỗ khác trên dòng (không phải ô nhập / nút / ô tick) → popup ảnh + thông số vật tư
        if (event.target.closest("input, button, select, textarea, label, a")) return;
        const row = event.target.closest("tr[data-id]");
        const item = row && service.findCachedItem(row.dataset.id);
        if (item) showInventoryItemPopup(item.code, { item });
    });
}

// =====================================================
// NHẬP KHO + IN TEM TỪ EXCEL
// Chọn / kéo thả file → đọc + xem trước (số tem từng dòng, dòng lỗi) → bấm "In tem & nhập kho"
// → tạo mã mới (nếu cần) + cộng stock + cấp số tem lần lượt từng dòng → in tất cả tem một lần.
// =====================================================
function renderExcel() {
    ui.renderExcelPreview(service.getExcelImport(), service.getExcelTotals());
}

function resetExcel() {
    service.clearExcelImport();
    ui.resetExcelFileInput();
    ui.renderExcelPreview(null);
}

async function readExcelFile(file) {
    if (!service.isExcelLibraryReady()) {
        utils.showError(excelImportMessage.libraryMissing);
        return;
    }
    if (!/\.xlsx$/i.test(file.name)) {
        utils.showError(excelImportMessage.invalidFile);
        ui.resetExcelFileInput();
        return;
    }

    ui.setExcelReading(true);
    try {
        await service.readExcelImport(file);
        renderExcel();
        // Danh sách vật tư vừa được tải lại → cập nhật gợi ý mã ở ô in lẻ
        renderStockTable(false);
    } catch (error) {
        console.error(error);
        resetExcel();
        utils.showError(error.message || excelImportMessage.readFailed);
    } finally {
        ui.setExcelReading(false);
    }
}

async function importExcelAndPrint() {
    if (state.readOnly) return;
    const totals = service.getExcelTotals();
    if (!totals.ready) {
        utils.showError(excelImportMessage.nothingToImport);
        return;
    }
    if (totals.tooManyLabels) {
        utils.showError(excelImportMessage.tooManyLabels(totals.labelCount));
        return;
    }
    const needsPrint = totals.labelCount > 0;
    if (needsPrint && !qrLabel.isQrLibraryReady()) {
        utils.showError(message.qrLibraryMissing);
        return;
    }

    const confirmed = await utils.showConfirm(
        excelImportMessage.confirmTitle(totals.ready, totals.labelCount),
        excelImportMessage.confirmText(totals.create, totals.printRows),
        excelImportMessage.confirmButton
    );
    if (!confirmed) return;

    // Mở cửa sổ in ngay sau cú bấm xác nhận, nếu không trình duyệt chặn pop-up
    // Chỉ mở cửa sổ in khi có dòng tick "In tem" (mở ngay sau cú bấm, nếu không trình duyệt chặn pop-up)
    const printWindow = needsPrint ? qrLabel.openPrintWindow() : null;
    if (needsPrint && !printWindow) {
        utils.showError(message.printBlocked);
        return;
    }

    ui.setExcelImportState({ progress: { done: 0, total: totals.ready } });
    try {
        const { labels, doneRows, errors } = await service.importExcelAndReserveLabels((done, total) => {
            ui.setExcelImportState({ progress: { done, total } });
        });

        // Tem in đúng thứ tự dòng trong file (trong mỗi dòng số tăng dần)
        if (labels.length && printWindow) qrLabel.printQrLabels(printWindow, labels);
        else printWindow?.close();

        renderStockTable(false);

        if (!doneRows.length) {
            utils.showPopup("Error", excelImportMessage.allFailed(errors), "error");
        } else if (errors.length) {
            utils.showPopup("Warning", excelImportMessage.partialFailed(doneRows.length, errors), "warning");
        } else {
            utils.showSuccess(excelImportMessage.imported(doneRows.length, labels.length));
        }
    } catch (error) {
        console.error(error);
        printWindow?.close();
        utils.showError(error.message || message.printFailed);
    } finally {
        // Bảng hiện trạng thái "Đã nhập" / "Lỗi khi nhập" của từng dòng
        renderExcel();
    }
}

async function downloadTemplate() {
    if (!service.isExcelLibraryReady()) {
        utils.showError(excelImportMessage.libraryMissing);
        return;
    }
    const blob = await service.createExcelTemplate();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "mau-nhap-kho.xlsx";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function bindExcelImportEvents() {
    const fileInput = document.getElementById("excelFileInput");
    const dropzone = document.getElementById("excelDropzone");

    fileInput.addEventListener("change", () => {
        const file = fileInput.files[0];
        if (file) readExcelFile(file);
    });

    // Kéo thả file vào vùng chọn
    ["dragenter", "dragover"].forEach(type => dropzone.addEventListener(type, event => {
        event.preventDefault();
        ui.setDropzoneActive(true);
    }));
    ["dragleave", "dragend"].forEach(type => dropzone.addEventListener(type, event => {
        if (!dropzone.contains(event.relatedTarget)) ui.setDropzoneActive(false);
    }));
    dropzone.addEventListener("drop", event => {
        event.preventDefault();
        ui.setDropzoneActive(false);
        const file = event.dataTransfer?.files[0];
        if (file && !fileInput.disabled) readExcelFile(file);
    });

    // Tick "In tem" từng dòng / tất cả dòng
    document.getElementById("excelPreviewBody").addEventListener("change", event => {
        const checkbox = event.target.closest(".import-print-check");
        if (!checkbox) return;
        service.setRowPrintLabels(Number(checkbox.dataset.index), checkbox.checked);
        renderExcel();
    });
    document.getElementById("excelPrintAll").addEventListener("change", event => {
        service.setRowPrintLabels(null, event.target.checked);
        renderExcel();
    });

    document.getElementById("excelImportBtn").addEventListener("click", importExcelAndPrint);
    document.getElementById("excelClearBtn").addEventListener("click", resetExcel);
    document.getElementById("excelTemplateBtn").addEventListener("click", downloadTemplate);
}
