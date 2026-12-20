// =====================================================
// IMPORT EXCEL CHO TRANG THEO DÕI ĐƠN HÀNG
// - Tự nhận bảng theo tiêu đề cột: có "Số linh kiện" → QCode, có "Part NO" → XCode
// - Dòng tiêu đề có thể không nằm ở dòng 1 (tìm trong 20 dòng đầu)
// - Ghép với dữ liệu đã có theo PO No + mã: có rồi → cập nhật (chỉ khi khác), chưa có → thêm
// - Tùy chọn: xóa các dòng trong DB không còn trong file (file là bản mới nhất từ hệ thống)
// =====================================================
import * as api from "../services/generic.api.js";
import { TABS, escapeHTML, parseExcelDate, parseExcelNumber, formatDate } from "./config.js";

const HEADER_SCAN_ROWS = 20;
const IMPORT_CONCURRENCY = 5;
const IMPORT_ERROR_PREVIEW = 8;

export function normalizeHeader(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

/**
 * Giá trị thật của ô (giữ Date / number, lấy kết quả công thức, ghép rich text).
 */
function getCellValue(cell) {
    const value = cell?.value;
    if (value == null) return "";
    if (value instanceof Date || typeof value === "number") return value;
    if (typeof value === "object") {
        if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join("").trim();
        if ("result" in value) return value.result instanceof Date ? value.result : (value.result ?? "");
        if ("text" in value) return String(value.text ?? "").trim();
        if ("error" in value) return "";
    }
    return String(value).trim();
}

const toText = value => value instanceof Date ? formatDate(value.toISOString()) : String(value ?? "").trim();

/**
 * Tìm sheet + dòng tiêu đề của bảng QCode hoặc XCode.
 * @returns {{ tab, worksheet, headerRow, columns: Map<column, number> } | null}
 */
function findSheet(workbook) {
    for (const worksheet of workbook.worksheets) {
        const lastRow = Math.min(worksheet.rowCount, HEADER_SCAN_ROWS);
        for (let rowNumber = 1; rowNumber <= lastRow; rowNumber++) {
            const headers = [];
            worksheet.getRow(rowNumber).eachCell((cell, column) => {
                headers.push([normalizeHeader(toText(getCellValue(cell))), column]);
            });
            if (!headers.length) continue;

            for (const tab of ["qcode", "xcode"]) {
                const { columns: tabColumns, codeField } = TABS[tab];
                const columns = new Map();
                const used = new Set();
                tabColumns.filter(column => column.field).forEach(column => {
                    // Tiêu đề khớp chính xác, mỗi cột Excel chỉ dùng 1 lần
                    // prefixes: chịu được tiêu đề gõ lệch, VD "Ngày dự kiếnn nhận"
                    const matches = (header, index) => !used.has(index) && (
                        column.aliases.includes(header) ||
                        (column.prefixes || []).some(prefix => header.startsWith(prefix))
                    );
                    const match = headers.find(([header, index]) => !used.has(index) && column.aliases.includes(header)) ||
                        headers.find(([header, index]) => matches(header, index));
                    if (match) {
                        columns.set(column, match[1]);
                        used.add(match[1]);
                    }
                });
                const hasCode = [...columns.keys()].some(column => column.field === codeField);
                // Cần cột mã + ít nhất 2 cột khác để chắc là đúng bảng
                if (hasCode && columns.size >= 3) {
                    return { tab, worksheet, headerRow: rowNumber, columns };
                }
            }
        }
    }
    return null;
}

const recordKey = (poNo, code) => `${String(poNo ?? "").trim().toUpperCase()}|${String(code ?? "").trim().toUpperCase()}`;

function isSameValue(column, oldValue, newValue) {
    if (column.type === "number") {
        return (oldValue === "" || oldValue == null ? null : Number(oldValue)) === newValue;
    }
    if (column.type === "date") {
        return String(formatDate(oldValue || "")) === String(formatDate(newValue || ""));
    }
    return String(oldValue ?? "").trim() === String(newValue ?? "");
}

/**
 * Đọc file → thao tác create / update (+ các bản ghi cũ không còn trong file) và lỗi từng dòng.
 * @param {File} file
 * @param {{ qcode: Object[], xcode: Object[] }} records dữ liệu đang có
 */
export async function readImportFile(file, records) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());

    const sheet = findSheet(workbook);
    if (!sheet) {
        throw new Error('Không nhận ra bảng trong file. Cần có cột "Số linh kiện" (QCode) hoặc "Part NO" (XCode) cùng các cột PO No, Qty...');
    }

    const { tab, worksheet, headerRow, columns } = sheet;
    const { codeField } = TABS[tab];

    // Bản ghi đã có, gom theo PO No + mã (1 PO có thể có nhiều dòng cùng mã → hàng đợi)
    const existing = new Map();
    records[tab].forEach(record => {
        const key = recordKey(record.po_no, record[codeField]);
        if (!existing.has(key)) existing.set(key, []);
        existing.get(key).push(record);
    });

    const operations = [];
    const errors = [];
    let unchanged = 0;

    for (let rowNumber = headerRow + 1; rowNumber <= worksheet.rowCount; rowNumber++) {
        const row = worksheet.getRow(rowNumber);
        const data = {};
        const problems = [];
        let hasValue = false;

        columns.forEach((excelColumn, column) => {
            const raw = getCellValue(row.getCell(excelColumn));
            if (raw !== "" && raw != null) hasValue = true;

            if (column.type === "number") {
                const number = parseExcelNumber(raw);
                if (Number.isNaN(number)) problems.push(`${column.label} không phải số: "${toText(raw)}"`);
                else data[column.field] = number;
            } else if (column.type === "date") {
                const date = parseExcelDate(raw);
                if (date === undefined) problems.push(`${column.label} sai định dạng ngày: "${toText(raw)}"`);
                else data[column.field] = date ?? "";
            } else {
                // Ô trống → giá trị mặc định (VD Đơn vị của XCode = VND)
                data[column.field] = toText(raw) || column.defaultValue || "";
            }
        });
        if (!hasValue) continue;   // dòng trống

        const code = data[codeField];
        const fail = message => errors.push({ rowNumber, code, message });
        if (!code) {
            // Dòng tổng cộng / ghi chú cuối bảng (không có mã, không có PO) → bỏ qua im lặng
            if (data.po_no) fail("Thiếu mã");
            continue;
        }
        if (problems.length) { fail(problems.join("; ")); continue; }

        const match = existing.get(recordKey(data.po_no, code))?.shift();
        if (!match) {
            // File không có cột này → vẫn ghi giá trị mặc định khi thêm mới
            TABS[tab].columns.forEach(column => {
                if (column.defaultValue && !(column.field in data)) data[column.field] = column.defaultValue;
            });
            operations.push({ type: "create", rowNumber, code, data });
            continue;
        }

        const changed = {};
        columns.forEach((_, column) => {
            if (!isSameValue(column, match[column.field], data[column.field])) {
                changed[column.field] = data[column.field];
            }
        });
        if (Object.keys(changed).length) {
            operations.push({ type: "update", rowNumber, code, record: match, data: changed });
        } else {
            unchanged++;
        }
    }

    // Có trong DB nhưng không còn trong file
    const stale = [...existing.values()].flat();

    return { tab, sheetName: worksheet.name, operations, errors, unchanged, stale };
}

/**
 * Chạy song song tối đa IMPORT_CONCURRENCY request.
 * @param {Object[]} list danh sách bản ghi của tab (được cập nhật trực tiếp)
 */
export async function runImport(tab, operations, list, onProgress) {
    const { collection } = TABS[tab];
    const results = { created: 0, updated: 0, deleted: 0, failed: [] };
    let next = 0;
    let done = 0;

    async function worker() {
        while (next < operations.length) {
            const operation = operations[next++];
            try {
                if (operation.type === "create") {
                    list.push(await api.createRecord(collection, operation.data));
                    results.created++;
                } else if (operation.type === "update") {
                    const updated = await api.updateRecord(collection, operation.record.id, operation.data);
                    Object.assign(operation.record, updated || operation.data);
                    results.updated++;
                } else {
                    await api.deleteRecord(collection, operation.record.id);
                    const index = list.indexOf(operation.record);
                    if (index >= 0) list.splice(index, 1);
                    results.deleted++;
                }
            } catch (error) {
                results.failed.push({
                    rowNumber: operation.rowNumber,
                    code: operation.code,
                    message: operation.type === "delete" ? `Không xóa được: ${error.message}` : error.message
                });
            }
            onProgress(++done, operations.length);
        }
    }

    await Promise.all(Array.from({ length: Math.min(IMPORT_CONCURRENCY, operations.length) }, worker));
    return results;
}

export function renderErrorList(errors) {
    if (!errors.length) return "";
    const items = errors.slice(0, IMPORT_ERROR_PREVIEW)
        .map(error => `<li>${error.rowNumber ? `Dòng ${error.rowNumber}` : "DB"}${error.code ? ` (${escapeHTML(error.code)})` : ""}: ${escapeHTML(error.message)}</li>`)
        .join("");
    const more = errors.length > IMPORT_ERROR_PREVIEW ? `<li>… và ${errors.length - IMPORT_ERROR_PREVIEW} dòng khác</li>` : "";
    return `<ul class="import-error-list">${items}${more}</ul>`;
}
