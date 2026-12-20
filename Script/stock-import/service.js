import * as inventoryApi from "../services/inventory.api.js";

import * as excel from "./excel.js";

import { importState as state } from "./state.js";
import { MAX_EXCEL_LABELS } from "./messages.js";

// Hàm dùng chung cho trang
export {
    normalizeCode,
    parseQuantity,
    buildLabelText,
    getLastLabelSerial
} from "../services/inventory.api.js";
export { isExcelLibraryReady, createTemplateBlob as createExcelTemplate } from "./excel.js";

// =====================================================
// LOAD
// =====================================================
export async function loadMaterials() {
    state.items = await inventoryApi.loadAllItems();
    return state.items;
}

export function getMaterials() {
    return state.items;
}

// =====================================================
// NHẬP VẬT TƯ MỚI (tạo mã mới, nhập tay thông số)
// =====================================================

/**
 * Mã đã có trong kho chưa (không phân biệt hoa thường / khoảng trắng hai đầu).
 */
export function findCachedItemByCode(code) {
    const key = codeKey(code);
    return state.items.find(item => codeKey(item.code) === key) || null;
}

/**
 * Tạo vật tư mới + nhập `quantity` vào kho.
 * printLabels = true → tạo với stock 0, rồi cấp `quantity` số tem + cộng stock (in tem = nhập kho).
 * @param {Object} fields name, code, description, brand, model, type, packing_unit
 * @param {File|null} image
 * @returns {Promise<{ item: Object, labels: string[] }>}
 */
export async function createNewItem(fields, image, quantity, { printLabels = false } = {}) {
    // Tra lại trên server ngay trước khi tạo (người khác có thể vừa tạo cùng mã)
    if (await inventoryApi.findItemByCode(fields.code)) {
        throw new Error(`Mã "${fields.code}" đã có trong kho. Hãy dùng bảng "Cập nhật tồn kho vật tư có sẵn".`);
    }

    const formData = new FormData();
    Object.entries(fields).forEach(([key, value]) => {
        if (value !== "" && value != null) formData.append(key, value);
    });
    formData.append("stock", printLabels ? 0 : quantity);
    formData.append("auto_increment_id", 0);
    if (image) formData.append("image", image);

    const created = await inventoryApi.createItem(formData);
    state.items.push(created);
    if (!printLabels) return { item: created, labels: [] };

    const result = await inventoryApi.reserveLabelSerials(created.code, quantity, { addToStock: true });
    replaceCachedItem(result.item);
    return result;
}

// =====================================================
// NHẬP KHO + IN TEM TỪ EXCEL
//   Tên sản phẩm → name, QCode/XCode → code, Mô tả → description, Đơn vị đóng gói -> packing_unit
//   Số tem (= số lượng cộng vào stock và auto_increment_id):
//     - có Đơn vị đóng gói  → Số lượng / Đơn vị đóng gói (làm tròn lên: gói cuối lẻ vẫn 1 tem)
//     - không có            → Số lượng (tính theo chiếc)
//   Mã chưa có trong kho → tạo mới (stock 0, auto_increment_id 0) rồi mới cộng.
//   Thứ tự xử lý + thứ tự tem in = thứ tự dòng trong file.
// =====================================================

/**
 * Số trong ô Excel: 100 | "100" | "1.000" | "1,000" | "2,5" → number; ô trống → null; sai → NaN.
 */
function parseExcelNumber(text) {
    const value = String(text ?? "").replace(/\s/g, "");
    if (!value) return null;
    if (/^\d{1,3}([.,]\d{3})+$/.test(value)) return Number(value.replace(/[.,]/g, ""));
    return Number(value.replace(",", "."));
}

const isPositive = number => Number.isFinite(number) && number > 0;

/**
 * Kiểm tra 1 dòng + tính số tem.
 * @returns {{ error: string } | { quantity: number, packSize: number|null, labelCount: number, remainder: number }}
 */
function calculateRow(row) {
    if (!row.name) return { error: "Thiếu tên sản phẩm" };
    if (!row.code) return { error: "Thiếu QCode/XCode" };

    const quantity = parseExcelNumber(row.quantity);
    if (quantity === null) return { error: "Thiếu số lượng" };
    if (!isPositive(quantity)) return { error: "Số lượng không hợp lệ" };

    const packSize = parseExcelNumber(row.packSize);
    if (packSize === null) {
        return Number.isInteger(quantity)
            ? { quantity, packSize: null, labelCount: quantity, remainder: 0 }
            : { error: "Số lượng chiếc phải là số nguyên" };
    }
    if (!isPositive(packSize)) return { error: "Đơn vị đóng gói không hợp lệ" };

    const labelCount = Math.ceil(quantity / packSize);
    // Gói cuối không đủ (VD 105 / 10 → 11 gói, gói cuối 5 chiếc)
    const remainder = Number((quantity - (labelCount - 1) * packSize).toFixed(6));
    return {
        quantity,
        packSize,
        labelCount,
        remainder: remainder === packSize ? 0 : remainder
    };
}

// Mã giống nhau nếu chỉ khác khoảng trắng hai đầu / chữ hoa-thường
function codeKey(code) {
    return String(code ?? "").trim().toUpperCase();
}

/**
 * Đọc file và phân loại từng dòng (giữ thứ tự trong file):
 *   ready   → sẽ nhập kho + in tem (action "create": mã mới, "update": mã đã có)
 *   invalid → thiếu / sai dữ liệu, bỏ qua
 * Mã lặp lại trong file: các dòng sau cộng tiếp vào cùng vật tư, số tem nối tiếp.
 * Tải lại danh sách vật tư trước khi so sánh để dùng dữ liệu mới nhất.
 */
export async function readExcelImport(file) {
    const [sheet] = await Promise.all([
        excel.readStockSheet(file),
        loadMaterials()
    ]);

    const itemsByKey = new Map(state.items.map(item => [codeKey(item.code), item]));
    // key → code thật sẽ ghi xuống DB (mã đã có: dùng đúng code trong DB; mã mới: code của dòng đầu tiên)
    const resolvedCodes = new Map();

    const rows = sheet.rows.map(row => {
        const name = row.name.trim();
        const code = row.code.trim();
        const description = row.description.trim();
        const packing_unit = row.packSize?.trim() || null;
        const result = calculateRow({ ...row, name, code, packing_unit });
        const base = { ...row, name, code, description, packing_unit };

        if (result.error) return { ...base, status: "invalid", error: result.error };

        const key = codeKey(code);
        const existing = itemsByKey.get(key);
        const isRepeated = resolvedCodes.has(key);
        if (!isRepeated) resolvedCodes.set(key, existing?.code ?? code);

        return {
            ...base,
            ...result,
            targetCode: resolvedCodes.get(key),
            currentStock: existing ? Number(existing.stock) || 0 : 0,
            action: existing || isRepeated ? "update" : "create",
            isRepeated,
            // Mặc định KHÔNG in tem; người dùng tick dòng nào thì dòng đó mới in
            printLabels: false,
            status: "ready"
        };
    });

    state.excelImport = { ...sheet, fileName: file.name, rows };
    return state.excelImport;
}

export function getExcelImport() {
    return state.excelImport;
}

export function clearExcelImport() {
    state.excelImport = null;
}

export function getReadyRows() {
    return (state.excelImport?.rows ?? []).filter(row => row.status === "ready");
}

/**
 * Tick / bỏ tick "In tem" của 1 dòng (index trong file) hoặc mọi dòng hợp lệ (index = null).
 */
export function setRowPrintLabels(index, checked) {
    const rows = state.excelImport?.rows ?? [];
    (index === null ? rows : [rows[index]])
        .filter(row => row?.status === "ready")
        .forEach(row => { row.printLabels = Boolean(checked); });
}

/**
 * Tổng hợp để hiển thị + kiểm tra trước khi in.
 */
export function getExcelTotals() {
    const rows = state.excelImport?.rows ?? [];
    const ready = rows.filter(row => row.status === "ready");
    const printRows = ready.filter(row => row.printLabels);
    const labelCount = printRows.reduce((sum, row) => sum + row.labelCount, 0);
    return {
        total: rows.length,
        ready: ready.length,
        printRows: printRows.length,
        create: ready.filter(row => row.action === "create").length,
        update: ready.filter(row => row.action === "update").length,
        invalid: rows.filter(row => row.status === "invalid").length,
        done: rows.filter(row => row.status === "done").length,
        failed: rows.filter(row => row.status === "failed").length,
        printed: rows.reduce((sum, row) => sum + (row.labels?.length ?? 0), 0),
        labelCount,
        tooManyLabels: labelCount > MAX_EXCEL_LABELS
    };
}

/**
 * Nhập kho lần lượt từng dòng "ready" theo thứ tự file (dòng lỗi không chặn các dòng khác):
 *   1. Mã chưa có → tạo vật tư (stock 0, auto_increment_id 0)
 *   2. Cấp số tem + cộng stock + cập nhật name/description — cùng một lần ghi
 * @param {(done: number, total: number) => void} onProgress
 * @returns {Promise<{ labels: string[], doneRows: Object[], errors: string[] }>}
 *   labels: toàn bộ tem cần in, đúng thứ tự dòng Excel, trong mỗi dòng số tăng dần
 */
export async function importExcelAndReserveLabels(onProgress = () => { }) {
    const rows = getReadyRows();
    const labels = [];
    const doneRows = [];
    const errors = [];

    for (const [index, row] of rows.entries()) {
        try {
            const existing = await inventoryApi.findItemByCode(row.targetCode);
            if (!existing) {
                const created = await inventoryApi.createItem({
                    name: row.name,
                    code: row.targetCode,
                    description: row.description,
                    packing_unit: row.packing_unit,
                    stock: 0,
                    auto_increment_id: 0
                });
                state.items.push(created);
            }

            const fields = {
                name: row.name,
                packing_unit: row.packing_unit
            };
            if (row.description) fields.description = row.description;   // ô trống → giữ mô tả cũ

            // Tick "In tem": cấp số tem + cộng stock (như cũ). Không tick: chỉ cộng stock.
            const result = row.printLabels
                ? await inventoryApi.reserveLabelSerials(row.targetCode, row.labelCount, {
                    addToStock: true,
                    fields
                })
                : await addStockWithoutLabels(row.targetCode, row.labelCount, fields);
            replaceCachedItem(result.item);

            Object.assign(row, {
                status: "done",
                labels: result.labels,
                stockAfter: result.item.stock,
                item: result.item
            });
            labels.push(...result.labels);
            doneRows.push(row);
        } catch (error) {
            console.error(error);
            row.status = "failed";
            row.error = error.message;
            errors.push(`Dòng ${row.rowNumber} (${row.code}): ${error.message}`);
        }
        onProgress(index + 1, rows.length);
    }

    return { labels, doneRows, errors };
}

/**
 * Cộng stock (cùng số lượng như khi in tem) + cập nhật thông tin vật tư, không cấp số tem.
 * Đọc lại bản ghi mới nhất ngay trước khi ghi (mã lặp trong file cộng dồn đúng).
 * @returns {Promise<{ item: Object, labels: string[] }>}
 */
async function addStockWithoutLabels(code, quantity, fields) {
    const latest = await inventoryApi.findItemByCode(code);
    if (!latest) throw new Error(`Mã "${code}" chưa có trong kho.`);
    const item = await inventoryApi.updateItem(latest.id, {
        ...fields,
        stock: (Number(latest.stock) || 0) + quantity
    });
    return { item, labels: [] };
}

// =====================================================
// CẬP NHẬT TỒN KHO VẬT TƯ CÓ SẴN (tìm kiếm + sửa trực tiếp stock)
// =====================================================

// Từ đồng nghĩa Việt / Anh → 1 từ chuẩn (áp dụng cho cả từ khóa và dữ liệu vật tư)
const SEARCH_SYNONYMS = [
    [/\b(ro ?le|relay)\b/g, "relay"],
    [/\btiep diem\b/g, "contact"],
    [/\bcam bien\b/g, "sensor"],
    [/\bbien tan\b/g, "inverter"],
    [/\bbo nguon|nguon to ong|nguon\b/g, "psu"],
    [/\bbien ap\b/g, "transformer"],
    [/\bbien dong\b/g, "ct"],
    [/\baptomat|cau dao\b/g, "breaker"],
    [/\b(mcb|mccb|elcb)\b/g, "breaker $1"],
    [/\bden bao\b/g, "pilot light"],
    [/\bnut nhan\b/g, "push button"],
    [/\bcong tac hanh trinh\b/g, "limit switch"],
    [/\bdung khan( cap)?\b/g, "emergency stop"],
    [/\bcau dau( day)?\b/g, "terminal block"],
    [/\bquat\b/g, "fan"],
    [/\bday cap|cap dien\b/g, "cable"],
    [/\bmang di day|mang\b/g, "duct"],
    [/\bdong co\b/g, "motor"],
    [/\bman hinh\b/g, "hmi"]
];

function normalizeSearch(value) {
    let text = String(value ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9/.+-]+/g, " ");
    SEARCH_SYNONYMS.forEach(([pattern, replacement]) => { text = text.replace(pattern, replacement); });
    return ` ${text.replace(/\s+/g, " ").trim()} `;
}

/**
 * Tìm vật tư tương đương theo tên / mô tả / model / hãng / loại / mã
 * (không phân biệt dấu, hiểu từ đồng nghĩa: "rơ le" = "relay", "tiếp điểm" = "contact"...).
 * Không cần khớp hết mọi từ: xếp theo số từ khớp, ưu tiên khớp trong tên.
 * @returns {Object[]} tối đa `limit` vật tư
 */
export function searchSimilarItems(keyword, limit = 8) {
    const words = [...new Set(normalizeSearch(keyword).trim().split(" ").filter(Boolean))];
    if (!words.length) return [];
    // Từ ngắn (VD "2", "c") chỉ tính khi khớp nguyên từ
    const matches = (text, word) => word.length >= 3 ? text.includes(word) : text.includes(` ${word} `) || text.includes(` ${word}`);
    const minMatches = words.length <= 2 ? words.length : Math.ceil(words.length / 2);

    return state.items
        .map(item => {
            const name = normalizeSearch(item.name);
            const code = normalizeSearch(item.code);
            const haystack = [item.name, item.code, item.description, item.model, item.brand, item.type, item.packing_unit]
                .map(normalizeSearch)
                .join(" ");
            const matched = words.filter(word => matches(haystack, word));
            if (matched.length < minMatches) return null;
            const score = matched.length * 3 +
                matched.filter(word => matches(name, word)).length * 2 +
                matched.filter(word => matches(code, word)).length;
            return { item, score };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score || String(a.item.name || "").localeCompare(String(b.item.name || ""), "vi"))
        .slice(0, limit)
        .map(entry => entry.item);
}

export function findCachedItem(id) {
    return state.items.find(item => item.id === id) || null;
}

/**
 * Cộng `quantity` vào tồn kho hiện tại của vật tư (theo mã code), kèm sửa các field khác (VD packing_unit).
 * Đọc lại tồn kho mới nhất ngay trước khi ghi để không đè số người khác vừa nhập / xuất.
 * printLabels = true → cấp `quantity` số tem + cộng stock trong cùng một lần ghi.
 * quantity = 0 → chỉ ghi `fields`.
 * @returns {Promise<{ item: Object, oldStock: number, labels: string[] }>}
 */
export async function addStockToItem(item, quantity, { printLabels = false, fields = {} } = {}) {
    const latest = await inventoryApi.findItemByCode(item.code);
    if (!latest) throw new Error(`Không tìm thấy mã "${item.code}" trong kho.`);
    const oldStock = Number(latest.stock) || 0;

    if (quantity > 0 && printLabels) {
        const result = await inventoryApi.reserveLabelSerials(latest.code, quantity, { addToStock: true, fields });
        replaceCachedItem(result.item);
        return { ...result, oldStock };
    }

    const data = { ...fields };
    if (quantity > 0) data.stock = oldStock + quantity;
    const updated = await inventoryApi.updateItem(latest.id, data);
    replaceCachedItem(updated);
    return { item: updated, oldStock, labels: [] };
}


function replaceCachedItem(item) {
    const index = state.items.findIndex(cached => cached.id === item.id);
    if (index >= 0) state.items[index] = item;
    else state.items.push(item);
}
