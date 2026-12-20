import * as api from "../services/generic.api.js";
import * as utils from "../utils/utils.js";

import { orderPageState } from "./state.js";

const COLLECTION_ORDERS = "Orders";
const COLLECTION_ORDER_ITEMS = "Order_Items";
const COLLECTION_USERS = "Users";
const COLLECTION_PROJECTS = "Projects";
const COLLECTION_INVENTORY_ITEMS = "Inventory_Items";
export const COLLECTION_PURCHASE_RECEIPTS = "Purchase_Receipts";

// Các field của Order_Items được sửa trên bảng (tháng đi theo đơn hàng, không sửa)
const EDITABLE_FIELDS = ["order_quantity", "unit_price", "requester", "request_date", "project"];

// Trạng thái từng dòng vật tư (Order_Items.status)
//   Requested → Ordered (đã đặt NCC) → Partially received → Received; hoặc Cancelled
export const ITEM_STATUS = {
    REQUESTED: "Requested",
    ORDERED: "Ordered",
    PARTIALLY_RECEIVED: "Partially received",
    RECEIVED: "Received",
    CANCELLED: "Cancelled"
};

export function getCurrentMonth() {
    return new Date().getMonth() + 1;
}

export function getCurrentYear() {
    return new Date().getFullYear();
}

// =====================================================
// LOAD
// =====================================================

export async function loadReferenceData() {
    const [users, projects, inventory] = await Promise.all([
        api.getAllRecords(COLLECTION_USERS, { sort: "employee_name" }),
        api.getAllRecords(COLLECTION_PROJECTS, { sort: "name" }),
        api.getAllRecords(COLLECTION_INVENTORY_ITEMS, { sort: "name" })
    ]);
    orderPageState.users = users;
    orderPageState.projects = projects;
    orderPageState.inventory = inventory;
}

// =====================================================
// BẢNG GIÁ (X_Code: part_no → price, Q_Code: q_code → new_price)
// =====================================================

const COLLECTION_X_CODE = "X_Code";
const COLLECTION_Q_CODE = "Q_Code";
export const DEFAULT_CURRENCY = "VND";

function priceKey(code) {
    return String(code ?? "").trim().toUpperCase();
}

/**
 * Tải 2 bảng giá → orderPageState.prices: Map(mã viết hoa → { price, currency, source }).
 * Mã có ở cả 2 bảng: ưu tiên X_Code. Bảng nào lỗi thì bỏ qua (vẫn thêm được, giá = 0).
 */
export async function loadPrices() {
    const [xResult, qResult] = await Promise.allSettled([
        api.getAllRecords(COLLECTION_X_CODE),
        api.getAllRecords(COLLECTION_Q_CODE)
    ]);
    const prices = new Map();

    if (qResult.status === "fulfilled") {
        qResult.value.forEach(record => prices.set(priceKey(record.q_code), {
            price: Number(record.new_price) || 0,
            currency: "USD",   // QCode luôn USD
            source: "QCode"
        }));
    } else {
        console.warn("Không tải được bảng giá QCode.", qResult.reason);
    }
    if (xResult.status === "fulfilled") {
        xResult.value.forEach(record => prices.set(priceKey(record.part_no), {
            price: Number(record.price) || 0,
            currency: "VND",   // XCode luôn VND
            source: "XCode"
        }));
    } else {
        console.warn("Không tải được bảng giá XCode.", xResult.reason);
    }

    orderPageState.prices = prices;
    return prices;
}

/**
 * Giá của vật tư theo mã (QCode/XCode), không có trong bảng giá → null.
 */
export function getPriceForCode(code) {
    return orderPageState.prices?.get(priceKey(code)) || null;
}

/**
 * Tiền tệ của dòng đặt hàng (dòng cũ chưa có currency coi như VND).
 */
export function getItemCurrency(item) {
    return item.currency || DEFAULT_CURRENCY;
}

/**
 * Tổng tiền tách theo tiền tệ: [{ currency, total }], VND trước.
 */
export function getTotalsByCurrency(items) {
    const totals = new Map();
    items.forEach(item => {
        const currency = getItemCurrency(item);
        totals.set(currency, (totals.get(currency) || 0) + getTotal(item));
    });
    return [...totals.entries()]
        .map(([currency, total]) => ({ currency, total }))
        .sort((a, b) => (a.currency === DEFAULT_CURRENCY ? -1 : b.currency === DEFAULT_CURRENCY ? 1 : a.currency.localeCompare(b.currency)));
}

/**
 * Đơn hàng (Orders) của một tháng trong năm, chưa có thì trả về null.
 * Đơn tạo trước khi có field year (year = 0 / trống) của cùng tháng được nhận làm đơn
 * của năm hiện tại và gán luôn year để lần sau tìm đúng.
 */
export async function findMonthOrder(month, year = getCurrentYear()) {
    const records = await api.getAllRecords(COLLECTION_ORDERS, {
        filter: `month = ${Number(month)} && year = ${Number(year)}`,
        sort: "created"
    });
    if (records[0]) return records[0];

    if (Number(year) !== getCurrentYear()) return null;

    const [legacy] = await api.getAllRecords(COLLECTION_ORDERS, {
        filter: `month = ${Number(month)} && year = 0`,
        sort: "created"
    });
    if (!legacy) return null;
    // Người không có quyền sửa Orders (chỉ xem) → dùng luôn đơn cũ, không gán year
    if (orderPageState.readOnly) return legacy;
    try {
        return await api.updateRecord(COLLECTION_ORDERS, legacy.id, { year: Number(year) });
    } catch (error) {
        console.warn("Could not set year on legacy order.", error);
        return legacy;
    }
}

/**
 * Tạo đơn hàng cho tháng (mỗi tháng / năm chỉ 1 đơn: đã có thì dùng lại đơn cũ).
 */
export async function createMonthOrder(month, year = getCurrentYear()) {
    const existing = await findMonthOrder(month, year);
    if (existing) return existing;
    return api.createRecord(COLLECTION_ORDERS, {
        month: Number(month),
        year: Number(year)
    });
}

/**
 * Tất cả đơn hàng, mới nhất trước.
 */
export async function loadMonthOrders() {
    const orders = await api.getAllRecords(COLLECTION_ORDERS, { sort: "-year,-month,-created" });
    orderPageState.monthOrders = orders;
    return orders;
}

/**
 * Vật tư của 1 đơn hàng (orderID) hoặc của mọi đơn hàng (không truyền orderID).
 */
export async function loadItems(orderID = "") {
    const items = await api.getAllRecords(COLLECTION_ORDER_ITEMS, {
        filter: orderID ? `order = ${api.quoteFilterValue(orderID)}` : `order != ""`,
        expand: "requester,project,order",
        sort: "-request_date,-created"
    });
    orderPageState.items = items.map(normalizeItem);
    return orderPageState.items;
}

/**
 * Chuẩn hóa bản ghi từ PocketBase để UI dùng trực tiếp.
 * request_date: "2026-11-04 00:00:00.000Z" → "2026-11-04"
 */
function normalizeItem(record) {
    return {
        ...record,
        month: Number(record.month) || Number(record.expand?.order?.month) || "",
        order_quantity: Number(record.order_quantity) || 0,
        unit_price: Number(record.unit_price) || 0,
        request_date: String(record.request_date || "").slice(0, 10),
        received_quantity: Number(record.received_quantity) || 0,
        // Dòng cũ chưa có status coi như mới yêu cầu
        status: record.status || ITEM_STATUS.REQUESTED,
        _dirty: false
    };
}

/**
 * Số lượng còn chờ về (không âm).
 */
export function getRemainingQuantity(item) {
    return Math.max(0, (Number(item.order_quantity) || 0) - (Number(item.received_quantity) || 0));
}

/**
 * Còn nhận hàng được không (chưa nhận đủ, chưa hủy).
 */
export function canReceive(item) {
    return item.status !== ITEM_STATUS.CANCELLED &&
        item.status !== ITEM_STATUS.RECEIVED &&
        getRemainingQuantity(item) > 0;
}

/**
 * Đánh dấu dòng vật tư đã đặt với nhà cung cấp (Requested → Ordered).
 */
export async function markItemOrdered(item) {
    const updated = await api.updateRecord(COLLECTION_ORDER_ITEMS, item.id, { status: ITEM_STATUS.ORDERED });
    item.status = updated?.status || ITEM_STATUS.ORDERED;
    return item;
}

// =====================================================
// LỊCH SỬ MUA HÀNG (Purchase_Receipts)
// =====================================================

export async function loadPurchaseReceipts() {
    return api.getAllRecords(COLLECTION_PURCHASE_RECEIPTS, {
        expand: "inventory_item,project,received_by,order_item",
        sort: "-received_date,-created"
    });
}

// =====================================================
// TÍNH TOÁN / TRA CỨU
// =====================================================

export function getTotal(item) {
    return (Number(item.order_quantity) || 0) * (Number(item.unit_price) || 0);
}

export function getRequesterName(item) {
    const user = orderPageState.users.find(entry => entry.id === item.requester) ||
        item.expand?.requester;
    return user?.employee_name || user?.email || "";
}

export function getProjectName(item) {
    const project = orderPageState.projects.find(entry => entry.id === item.project) ||
        item.expand?.project;
    return project?.name || "";
}

export function findItem(id) {
    return orderPageState.items.find(item => item.id === id);
}

export function getCurrentUserID() {
    try {
        return JSON.parse(sessionStorage.getItem("user"))?.id || "";
    } catch {
        return "";
    }
}

export function isValidItem(item) {
    return Number(item.order_quantity) >= 0 && Number(item.unit_price) >= 0;
}

// =====================================================
// LỌC
// =====================================================

export function filterItems() {
    const { order, project, name, code, status } = orderPageState.filters;

    orderPageState.filtered = orderPageState.items.filter(item =>
        (!order || item.order === order) &&
        (!status || (status === "pending" ? canReceive(item) : item.status === status)) &&
        (!project || item.project === project) &&
        (!name || String(item.name || "").toLowerCase().includes(name)) &&
        (!code || String(item.code || "").toLowerCase().includes(code))
    );
    return orderPageState.filtered;
}

// =====================================================
// SAVE / ADD / DELETE (trang Tạo đơn hàng)
// =====================================================

function pickEditableData(item) {
    const data = {};
    EDITABLE_FIELDS.forEach(field => {
        data[field] = item[field];
    });
    data.order_quantity = Number(item.order_quantity) || 0;
    data.unit_price = Number(item.unit_price) || 0;
    return data;
}

/**
 * Lưu các vật tư đã chọn. Bản ghi lưu thành công được cập nhật lại trong state.
 * @returns {Promise<{ saved: number, failed: number }>}
 */
export async function saveItems(items) {
    const results = await Promise.allSettled(items.map(item =>
        api.updateRecord(COLLECTION_ORDER_ITEMS, item.id, pickEditableData(item))
    ));

    let failed = 0;
    results.forEach((result, index) => {
        if (result.status === "fulfilled") {
            Object.assign(items[index], normalizeItem({ ...items[index], ...result.value }));
        } else {
            failed += 1;
            console.error("Không lưu được vật tư trong đơn.", items[index].id, result.reason);
        }
    });
    return { saved: items.length - failed, failed };
}

/**
 * Thêm 1 vật tư (từ kho) vào đơn hàng của tháng đang làm việc.
 */
/**
 * Thêm nhiều vật tư (chọn từ kho) vào đơn của tháng. Đơn giá + tiền tệ lấy từ bảng giá.
 * @param {Array<{ item: Object, order_quantity: number }>} selections
 * @param {{ project: string, requester: string, request_date: string }} common
 * @returns {Promise<{ added: Object[], failed: Array<{ item: Object, message: string }> }>}
 */
export async function addItems(selections, common) {
    const results = await Promise.allSettled(selections.map(({ item, order_quantity }) => {
        const price = getPriceForCode(item.code);
        return addItem({
            item,
            order_quantity,
            unit_price: price?.price ?? 0,
            currency: price?.currency || DEFAULT_CURRENCY,
            ...common
        });
    }));

    const added = [];
    const failed = [];
    results.forEach((result, index) => {
        if (result.status === "fulfilled") added.push(result.value);
        else failed.push({ item: selections[index].item, message: result.reason?.message || "Lỗi không xác định" });
    });
    return { added, failed };
}

export async function addItem({ item, project, order_quantity, unit_price, currency = DEFAULT_CURRENCY, requester, request_date }) {
    const monthOrder = orderPageState.monthOrder;
    const record = await api.createRecord(COLLECTION_ORDER_ITEMS, {
        currency,
        order: monthOrder.id,
        month: Number(monthOrder.month),
        inventory_item: item.id,
        name: item.name || "",
        code: item.code || "",
        description: item.description || "",
        order_quantity,
        unit_price,
        requester,
        request_date,
        project,
        status: ITEM_STATUS.REQUESTED,
        received_quantity: 0
    });
    const newItem = normalizeItem(record);
    orderPageState.items.unshift(newItem);
    return newItem;
}

/**
 * @returns {Promise<{ deleted: number, failed: number }>}
 */
export async function deleteItems(ids) {
    const results = await Promise.allSettled(
        ids.map(id => api.deleteRecord(COLLECTION_ORDER_ITEMS, id))
    );

    const deletedIDs = new Set(ids.filter((_, index) => results[index].status === "fulfilled"));
    orderPageState.items = orderPageState.items.filter(item => !deletedIDs.has(item.id));
    return { deleted: deletedIDs.size, failed: ids.length - deletedIDs.size };
}

/**
 * Đơn hàng đang làm việc đã có vật tư này (cùng code + tên) cho dự án này chưa?
 */
export function findDuplicateItem({ item, project }) {
    return orderPageState.items.find(entry =>
        entry.project === project &&
        String(entry.code || "") === String(item.code || "") &&
        String(entry.name || "") === String(item.name || "")
    );
}

// =====================================================
// EXCEL
// =====================================================

export async function exportExcel(items, fileName = "don-hang") {
    if (!window.ExcelJS) {
        throw new Error("ExcelJS not loaded");
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Đơn hàng");

    sheet.columns = [
        { header: "Tên sản phẩm", key: "name", width: 28 },
        { header: "Tháng", key: "month", width: 8 },
        { header: "QCode/XCode", key: "code", width: 18 },
        { header: "Mô tả", key: "description", width: 36 },
        { header: "Số lượng", key: "order_quantity", width: 10 },
        { header: "Đơn giá", key: "unit_price", width: 14 },
        { header: "Tiền tệ", key: "currency", width: 8 },
        { header: "Tổng", key: "total", width: 16 },
        { header: "Người yêu cầu", key: "requester", width: 24 },
        { header: "Ngày yêu cầu", key: "request_date", width: 14 },
        { header: "Dự án", key: "project", width: 28 },
        { header: "Trạng thái", key: "status", width: 16 },
        { header: "Đã nhận", key: "received_quantity", width: 10 }
    ];

    items.forEach(item => {
        sheet.addRow({
            name: item.name,
            month: Number(item.month) || "",
            code: item.code,
            description: item.description,
            order_quantity: Number(item.order_quantity) || 0,
            unit_price: Number(item.unit_price) || 0,
            currency: getItemCurrency(item),
            total: getTotal(item),
            requester: getRequesterName(item),
            // File Excel: ngày dạng dd/mm/yyyy (database vẫn lưu yyyy-mm-dd)
            request_date: utils.formatDateDisplay(item.request_date),
            project: getProjectName(item),
            status: item.status || "",
            received_quantity: Number(item.received_quantity) || 0
        });
    });

    ["unit_price", "total"].forEach(key => {
        sheet.getColumn(key).numFmt = "#,##0";
    });

    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.alignment = { horizontal: "center", vertical: "middle" };

    sheet.eachRow(row => {
        row.eachCell(cell => {
            cell.border = {
                top: { style: "thin" },
                left: { style: "thin" },
                bottom: { style: "thin" },
                right: { style: "thin" }
            };
        });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
