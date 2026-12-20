import * as inventoryApi from "../services/inventory.api.js";
import * as ui from "./ui.js";
import * as utils from "../utils/utils.js";

import { inventoryItemPageMessage } from "./inventory_items_page_message.js"
import { inventoryVariable } from "./state.js";

export { parseScannedCode } from "../services/inventory.api.js";

/**
 * Chuyển trang trên danh sách đang lọc (search / brand / QR).
 */
export function changePage(page) {
    if (page < 1 || page > inventoryVariable.totalPages)
        return;
    inventoryVariable.currentInventoryPage = page;
    ui.renderCurrentPage();
}

/**
 * Load toàn bộ vật tư (tất cả các trang của PocketBase).
 */
export async function loadInventoryItemData() {
    try {
        const items = await inventoryApi.loadAllItems();
        inventoryVariable.inventoryItemFull = items;
        return items;
    } catch (error) {
        console.log(error);
    }
}

/**
 * Load lại data từ database và vẽ lại bảng
 * (giữ nguyên search / brand / QR filter và trang đang xem).
 */
export async function reloadInventory() {
    await loadInventoryItemData();

    if (inventoryVariable.scanItems) {
        try {
            inventoryVariable.scanItems = await inventoryApi.findItemsByCode(inventoryVariable.scanCode);
            ui.renderScanFilter(inventoryVariable.scanCode, inventoryVariable.scanItems.length);
        } catch (error) {
            console.error(error);
        }
    }

    ui.applyFilter(false);
    ui.renderInventoryStats(inventoryVariable.inventoryItemFull);
}

// =====================================================
// SỬA TRỰC TIẾP TRÊN BẢNG (packing_unit, stock)
// =====================================================

const INLINE_FIELDS = {
    packing_unit: {
        parse: value => ({ ok: true, value: value.trim() }),
        success: inventoryItemPageMessage.packingUnitUpdated,
        failed: inventoryItemPageMessage.packingUnitFailed
    },
    stock: {
        // Số nguyên ≥ 0
        parse: value => {
            const text = value.trim();
            const number = Number(text);
            return text !== "" && Number.isInteger(number) && number >= 0
                ? { ok: true, value: number }
                : { ok: false };
        },
        success: inventoryItemPageMessage.stockUpdated,
        failed: inventoryItemPageMessage.stockFailed,
        invalid: inventoryItemPageMessage.stockInvalid
    }
};

/**
 * Kiểm tra + chuẩn hóa giá trị vừa nhập.
 * @returns {{ ok: boolean, value?: any }}
 */
export function parseInlineValue(field, rawValue) {
    const config = INLINE_FIELDS[field];
    return config ? config.parse(String(rawValue ?? "")) : { ok: false };
}

export function getInlineInvalidMessage(field) {
    return INLINE_FIELDS[field]?.invalid || inventoryItemPageMessage.updateFailed;
}

/**
 * Lưu một field của vật tư (sửa trực tiếp trên bảng).
 * Đồng bộ lại bản ghi trong state để lọc / phân trang / thống kê không dùng giá trị cũ.
 * @returns {Promise<{ ok: boolean, value?: any }>} giá trị đã lưu (theo server)
 */
export async function updateItemField(itemID, field, value) {
    const config = INLINE_FIELDS[field];
    if (!config) return { ok: false };

    try {
        const updated = await inventoryApi.updateItem(itemID, { [field]: value });
        const savedValue = updated?.[field] ?? value;

        [inventoryVariable.inventoryItemFull, inventoryVariable.scanItems || []].forEach(list => {
            const item = list.find(entry => entry.id === itemID);
            if (item) item[field] = savedValue;
        });

        if (field === "stock") {
            ui.renderInventoryStats(inventoryVariable.inventoryItemFull);
        }

        utils.showSuccess(config.success);
        return { ok: true, value: savedValue };
    } catch (error) {
        console.error(error);
        utils.showError(config.failed);
        return { ok: false };
    }
}

// =====================================================
// LỊCH SỬ MUA THEO THÁNG (từ Order_Items)
// =====================================================

/**
 * Tháng / năm của 1 dòng đặt hàng: lấy theo đơn hàng tháng (Orders), thiếu thì theo
 * field month của dòng + năm của ngày yêu cầu / ngày tạo.
 */
function getOrderItemMonth(orderItem) {
    const order = orderItem.expand?.order;
    const fallbackDate = new Date(String(orderItem.request_date || orderItem.created || "").replace(" ", "T"));
    const fallbackYear = Number.isNaN(fallbackDate.getTime()) ? 0 : fallbackDate.getFullYear();
    const fallbackMonth = Number.isNaN(fallbackDate.getTime()) ? 0 : fallbackDate.getMonth() + 1;

    const month = Number(order?.month) || Number(orderItem.month) || fallbackMonth;
    const year = Number(order?.year) || fallbackYear;
    return { month, year };
}

/**
 * Số lượng đã mua của vật tư, gom theo tháng (mới nhất trước).
 * Bỏ các dòng đã hủy (status Cancelled).
 * @returns {Promise<{ months: Array<{ month, year, quantity, lines, projects: string[] }>, total: number }>}
 */
export async function loadPurchaseByMonth(item) {
    const orderItems = await inventoryApi.loadOrderItemsOfItem(item);
    const groups = new Map();

    orderItems
        .filter(orderItem => String(orderItem.status || "").toLowerCase() !== "cancelled")
        .forEach(orderItem => {
            const { month, year } = getOrderItemMonth(orderItem);
            const key = `${year}-${String(month).padStart(2, "0")}`;
            if (!groups.has(key)) groups.set(key, { month, year, quantity: 0, lines: 0, projects: new Set() });
            const group = groups.get(key);
            group.quantity += Number(orderItem.order_quantity) || 0;
            group.lines += 1;
            const projectName = orderItem.expand?.project?.name;
            if (projectName) group.projects.add(projectName);
        });

    const months = [...groups.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([, group]) => ({ ...group, projects: [...group.projects] }));

    return { months, total: months.reduce((sum, group) => sum + group.quantity, 0) };
}

// =====================================================
// ẢNH VẬT TƯ (field image)
// =====================================================

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;   // mặc định của field file trong PocketBase

/**
 * Tải ảnh lên cho vật tư và đồng bộ lại state.
 * @returns {Promise<Object|null>} bản ghi sau khi cập nhật, null nếu lỗi
 */
export async function uploadItemImage(itemID, file) {
    if (!file?.type?.startsWith("image/")) {
        utils.showError(inventoryItemPageMessage.imageInvalid);
        return null;
    }
    if (file.size > MAX_IMAGE_SIZE) {
        utils.showError(inventoryItemPageMessage.imageTooLarge);
        return null;
    }

    try {
        const formData = new FormData();
        formData.append("image", file);
        const updated = await inventoryApi.updateItem(itemID, formData);

        [inventoryVariable.inventoryItemFull, inventoryVariable.scanItems || []].forEach(list => {
            const item = list.find(entry => entry.id === itemID);
            if (item) item.image = updated.image;
        });

        utils.showSuccess(inventoryItemPageMessage.imageUpdated);
        return updated;
    } catch (error) {
        console.error(error);
        utils.showError(inventoryItemPageMessage.imageFailed);
        return null;
    }
}

export async function deleteItem(IDList) {
    try {
        for (const id of IDList) {
            await inventoryApi.deleteItem(id);
        }

        utils.showSuccess(inventoryItemPageMessage.deleteSuccess);
    } catch (error) {
        console.error(error);
        utils.showError(inventoryItemPageMessage.deleteFailed);
    }
}

// =====================================================
// LỌC BẰNG QUÉT QR TRÊN TRANG
// =====================================================

let scanFilterVersion = 0;

/**
 * Lọc bảng theo code vừa quét (tra trực tiếp trong database).
 * @returns {Promise<number>} số vật tư tìm được
 */
export async function applyScanFilter(code) {
    const version = ++scanFilterVersion;

    inventoryVariable.scanCode = code;
    ui.renderScanFilter(code, "loading");

    const items = await inventoryApi.findItemsByCode(code);
    // Đã quét mã khác hoặc đã bỏ lọc trong lúc chờ → bỏ kết quả cũ
    if (version !== scanFilterVersion) {
        return items.length;
    }

    inventoryVariable.scanItems = items;
    ui.renderScanFilter(code, items.length);
    ui.applyFilter();
    return items.length;
}

export function clearScanFilter() {
    scanFilterVersion++;
    inventoryVariable.scanCode = "";
    inventoryVariable.scanItems = null;
    ui.renderScanFilter("");
    ui.applyFilter();
}
