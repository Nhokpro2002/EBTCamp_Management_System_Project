// =====================================================
// TRANG THEO DÕI ĐƠN HÀNG — cấu hình 2 bảng + helper ngày / số
// Dữ liệu tải từ hệ thống công ty (file Excel) rồi import lên:
//   QCode → collection Qcode_Order_Received
//   XCode → collection Xcode_Order_Received
// =====================================================

export function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

const muted = '<span class="cell-muted">-</span>';

// =====================================================
// NGÀY
// Lưu DB dạng "yyyy-mm-dd" (field date hay text đều nhận), hiện UI dạng dd-mm-yyyy
// =====================================================

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const pad = number => String(number).padStart(2, "0");

function toISODate(year, month, day) {
    if (year < 100) year += 2000;
    const date = new Date(Date.UTC(year, month - 1, day));
    // Chặn ngày không tồn tại (VD 31-02-26)
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Giá trị ô ngày trong Excel → "yyyy-mm-dd".
 * Nhận: ô kiểu Date | số serial Excel | "dd-mm-yy" | "dd-mm-yyyy" | "dd/mm/yy" | "yyyy-mm-dd" | "15-Nov-26".
 * @returns {string|null|undefined} chuỗi ngày, null nếu ô trống, undefined nếu không đọc được
 */
export function parseExcelDate(value) {
    if (value == null || value === "") return null;

    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return undefined;
        // ExcelJS trả Date theo UTC
        return toISODate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate()) ?? undefined;
    }

    if (typeof value === "number") {
        // Serial Excel (1900 date system): 25569 = 1970-01-01
        if (value < 1 || value > 100000) return undefined;
        return parseExcelDate(new Date(Math.round((value - 25569) * 86400000)));
    }

    const text = String(value).trim();
    if (!text) return null;

    // yyyy-mm-dd (có thể kèm giờ phía sau)
    let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (match) return toISODate(+match[1], +match[2], +match[3]) ?? undefined;

    // dd-mm-yy | dd-mm-yyyy
    match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s|$)/);
    if (match) return toISODate(+match[3], +match[2], +match[1]) ?? undefined;

    // dd-Mon-yy | dd-Mon-yyyy
    match = text.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{2}|\d{4})$/);
    if (match) {
        const month = MONTH_NAMES.indexOf(match[2].toLowerCase()) + 1;
        if (month) return toISODate(+match[3], month, +match[1]) ?? undefined;
    }

    return undefined;
}

/**
 * Ngày trong DB → dd-mm-yyyy để hiển thị.
 */
export function formatDate(value) {
    const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : String(value ?? "");
}

// =====================================================
// SỐ
// =====================================================

/**
 * Số trong ô Excel: 1200 | "1,200" | "1.200" | "1,234.56" | "1.234,56" | "12,5" → number.
 * @returns {number|null} null nếu trống, NaN nếu sai
 */
export function parseExcelNumber(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number") return value;

    let text = String(value).replace(/\s/g, "");
    if (!text) return null;
    const lastComma = text.lastIndexOf(",");
    const lastDot = text.lastIndexOf(".");

    if (lastComma >= 0 && lastDot >= 0) {
        // Dấu xuất hiện sau cùng là dấu thập phân
        text = lastComma > lastDot
            ? text.replace(/\./g, "").replace(",", ".")
            : text.replace(/,/g, "");
    } else if (/^-?\d{1,3}([.,]\d{3})+$/.test(text)) {
        text = text.replace(/[.,]/g, "");      // 1,200 | 1.200.000 → hàng nghìn
    } else {
        text = text.replace(",", ".");
    }
    return Number(text);
}

export function formatNumber(value, maxDecimals = 2) {
    const number = Number(value);
    if (value === "" || value == null || !Number.isFinite(number)) return "";
    return number.toLocaleString("en-US", { maximumFractionDigits: maxDecimals });
}

// =====================================================
// RENDER Ô
// =====================================================

const codeCell = value => value ? `<span class="code-chip">${escapeHTML(value)}</span>` : muted;
const textCell = (value, className = "") =>
    value ? `<span class="${className}" title="${escapeHTML(value)}">${escapeHTML(value)}</span>` : muted;
const dateCell = value => value ? `<span class="tracking-date">${escapeHTML(formatDate(value))}</span>` : muted;
const numberCell = (value, maxDecimals) => {
    const text = formatNumber(value, maxDecimals);
    return text ? text : muted;
};
const remainCell = value => {
    const text = formatNumber(value, 2);
    if (!text) return muted;
    return `<span class="remain-chip ${Number(value) > 0 ? "is-open" : "is-done"}">${text}</span>`;
};

// =====================================================
// 2 BẢNG
// columns: thứ tự cột trên UI (và khi xuất Excel)
//   field: tên field DB (không có = cột tự tính)
//   aliases: tiêu đề cột trong file Excel (đã chuẩn hóa: bỏ dấu, chữ thường, bỏ ký tự đặc biệt)
//   type: "text" | "number" | "date"
// =====================================================

// Q: Tổng tiền = Remained Qty × Item Cost
export function getQcodeTotal(record) {
    const total = (Number(record.remained_qty) || 0) * (Number(record.item_cost) || 0);
    return Math.round(total * 10000) / 10000;
}

export const TABS = {
    qcode: {
        collection: "Qcode_Order_Received",
        label: "QCode",
        codeField: "item_number",
        searchFields: ["item_number", "item_spec", "po_no"],
        remainField: "remained_qty",
        getTotal: getQcodeTotal,
        columns: [
            { field: "item_number", label: "Số linh kiện", type: "text", aliases: ["solinhkien", "itemnumber", "itemno"], render: r => codeCell(r.item_number) },
            { field: "remained_qty", label: "Remained Qty", type: "number", className: "text-end", aliases: ["reaminedqty", "remainedqty", "remainqty", "remainingqty"], render: r => remainCell(r.remained_qty) },
            { field: "item_cost", label: "Item Cost", type: "number", className: "text-end", aliases: ["itemcost", "cost", "unitcost"], render: r => numberCell(r.item_cost, 4) },
            { key: "total", label: "Tổng tiền", className: "text-end", value: getQcodeTotal, render: r => `<strong>${formatNumber(getQcodeTotal(r), 4) || 0}</strong>` },
            { field: "request_date", label: "Ngày yêu cầu", type: "date", aliases: ["ngayyeucau", "requestdate"], render: r => dateCell(r.request_date) },
            { field: "item_spec", label: "Item-Spec", type: "text", aliases: ["itemspec", "spec"], render: r => textCell(r.item_spec, "order-description tracking-spec") },
            { field: "po_no", label: "PO No", type: "text", aliases: ["pono", "ponumber"], render: r => codeCell(r.po_no) },
            { field: "po_date", label: "Ngày PO", type: "date", aliases: ["ngaypo", "podate"], render: r => dateCell(r.po_date) },
            { field: "expected_date_of_receipt", label: "Ngày dự kiến nhận", type: "date", aliases: ["ngaydukiennhan", "ngaydukien", "expecteddate", "expecteddateofreceipt"], prefixes: ["ngaydukie", "ngaydk", "expected"], render: r => dateCell(r.expected_date_of_receipt) }
        ]
    },
    xcode: {
        collection: "Xcode_Order_Received",
        label: "XCode",
        codeField: "part_no",
        searchFields: ["part_no", "item_desc", "po_no", "unit"],
        remainField: "remain_qty",
        getTotal: null,
        columns: [
            { field: "creation_date", label: "Creation Date", type: "date", aliases: ["creationdate"], render: r => dateCell(r.creation_date) },
            { field: "part_no", label: "Part NO", type: "text", aliases: ["partno", "partnumber"], render: r => codeCell(r.part_no) },
            { field: "item_desc", label: "Item Desc", type: "text", aliases: ["itemdesc", "itemdescription", "description"], render: r => textCell(r.item_desc, "order-description tracking-spec") },
            { field: "po_no", label: "PO No", type: "text", aliases: ["pono", "ponumber"], render: r => codeCell(r.po_no) },
            { field: "order_date", label: "Order Date", type: "date", aliases: ["orderdate"], render: r => dateCell(r.order_date) },
            { field: "expected_date_of_receipt", label: "Ngày dự kiến nhận", type: "date", aliases: ["ngaydukiennhan", "ngaydukien", "expecteddate", "expecteddateofreceipt"], prefixes: ["ngaydukie", "ngaydk", "expected"], render: r => dateCell(r.expected_date_of_receipt) },
            { field: "order_qty", label: "Order Qty", type: "number", className: "text-end", aliases: ["orderqty", "orderquantity"], render: r => numberCell(r.order_qty, 2) },
            { field: "remain_qty", label: "Remain Qty", type: "number", className: "text-end", aliases: ["remainqty", "remainedqty", "reaminedqty", "remainingqty"], render: r => remainCell(r.remain_qty) },
            { field: "price", label: "Giá", type: "number", className: "text-end", aliases: ["gia", "price", "unitprice", "dongia"], render: r => numberCell(r.price, 2) },
            { field: "unit", label: "Đơn vị", type: "text", defaultValue: "VND", aliases: ["donvi", "unit", "uom", "currency", "tiente"], render: r => textCell(r.unit) }
        ]
    }
};
