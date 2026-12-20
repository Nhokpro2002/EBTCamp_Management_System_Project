// =====================================================
// TRANG BẢNG GIÁ (price-list.html)
// 2 bảng giá, chuyển bằng tab:
//   XCode → collection X_Code (part_no, eng_name, viet_name, description, maker, currency, price, part_no_status)
//   QCode → collection Q_Code (q_code, items_name, description, currency, new_price)
// - Sửa giá trực tiếp trên bảng (Enter / bấm ra ngoài = lưu, Esc = hủy)
// - Nút "Thêm mới": thêm 1 mặt hàng MỚI (mã chưa có trong bảng giá), người dùng tự nhập
// =====================================================
import * as api from "../services/generic.api.js";
import * as utils from "../utils/utils.js";

// Cấu hình từng tab
const TABS = {
    xcode: {
        collection: "X_Code",
        label: "XCode",
        codeField: "part_no",
        nameField: "eng_name",
        priceField: "price",
        // Tiền tệ cố định của bảng: XCode luôn VND
        currency: "VND",
        searchFields: ["part_no", "eng_name", "viet_name", "description", "maker"],
        columns: [
            { key: "part_no", label: "Part No (XCode)", render: item => codeChip(item.part_no) },
            { key: "eng_name", label: "Tên tiếng Anh", render: item => textCell(item.eng_name, "price-name") },
            { key: "viet_name", label: "Tên tiếng Việt", render: item => textCell(item.viet_name, "price-name") },
            { key: "description", label: "Mô tả", render: item => textCell(item.description, "order-description") },
            { key: "maker", label: "Hãng", render: item => textCell(item.maker) },
            { key: "price", label: "Giá", className: "text-end", render: item => priceInput(item) },
            { key: "part_no_status", label: "Trạng thái", render: item => statusChip(item.part_no_status) }
        ],
        formFields: [
            { key: "part_no", label: "Part No (XCode)", required: true, col: 6, code: true },
            { key: "maker", label: "Hãng", col: 6 },
            { key: "eng_name", label: "Tên tiếng Anh", required: true, col: 6 },
            { key: "viet_name", label: "Tên tiếng Việt", col: 6 },
            { key: "description", label: "Mô tả", col: 12 },
            { key: "price", label: "Giá (VND)", required: true, col: 6, type: "price" }
        ],
        // Giá trị cố định khi thêm mới
        defaults: { part_no_status: "Active" }
    },
    qcode: {
        collection: "Q_Code",
        label: "QCode",
        codeField: "q_code",
        nameField: "items_name",
        priceField: "new_price",
        // Tiền tệ cố định của bảng: QCode luôn USD
        currency: "USD",
        searchFields: ["q_code", "items_name", "description"],
        columns: [
            { key: "q_code", label: "QCode", render: item => codeChip(item.q_code) },
            { key: "items_name", label: "Tên sản phẩm", render: item => textCell(item.items_name, "price-name") },
            { key: "description", label: "Mô tả", render: item => textCell(item.description, "order-description") },
            { key: "new_price", label: "Giá mới", className: "text-end", render: item => priceInput(item) }
        ],
        formFields: [
            { key: "q_code", label: "QCode", required: true, col: 6, code: true },
            { key: "items_name", label: "Tên sản phẩm", required: true, col: 6 },
            { key: "description", label: "Mô tả", col: 12 },
            { key: "new_price", label: "Giá mới (USD)", required: true, col: 6, type: "price" }
        ],
        defaults: {}
    }
};

const state = {
    tab: location.hash === "#qcode" ? "qcode" : "xcode",
    records: { xcode: [], qcode: [] },
    filtered: [],
    query: "",
    maker: "",
    page: 1,
    pageSize: 15
};

const field = id => document.getElementById(id);
const config = () => TABS[state.tab];

// =====================================================
// HELPERS HIỂN THỊ
// =====================================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

const muted = '<span class="cell-muted">-</span>';

function codeChip(code) {
    return code ? `<span class="code-chip">${escapeHTML(code)}</span>` : muted;
}

function textCell(text, className = "") {
    return text ? `<span class="${className}" title="${escapeHTML(text)}">${escapeHTML(text)}</span>` : muted;
}

function statusChip(status) {
    if (!status) return muted;
    const active = String(status).toLowerCase() === "active";
    return `<span class="item-status-chip ${active ? "item-status-received" : "item-status-requested"}">${escapeHTML(status)}</span>`;
}

function getPrice(item) {
    return Number(item[config().priceField]) || 0;
}

function priceInput(item) {
    const price = getPrice(item);
    // Luôn hiện tiền tệ của bảng (XCode = VND, QCode = USD)
    const currency = config().currency;
    return `
        <label class="price-edit" title="Sửa rồi nhấn Enter hoặc bấm ra ngoài để lưu, Esc để hủy">
            <input type="number" class="price-input" min="0" step="any" inputmode="decimal"
                value="${price}" data-original="${price}" data-id="${escapeHTML(item.id)}"
                aria-label="Giá của ${escapeHTML(item[config().codeField])}">
            <span class="price-currency">${escapeHTML(currency)}</span>
        </label>`;
}

// =====================================================
// LỌC + VẼ
// =====================================================

function applyFilters() {
    const { searchFields } = config();
    const query = state.query;
    state.filtered = state.records[state.tab].filter(item =>
        (!state.maker || item.maker === state.maker) &&
        (!query || searchFields.some(key => String(item[key] ?? "").toLowerCase().includes(query)))
    );
}

function renderHead() {
    field("priceHead").innerHTML = config().columns
        .map(column => `<th class="${column.className || ""}">${escapeHTML(column.label)}</th>`)
        .join("");
}

function renderTable() {
    const { columns } = config();
    const list = state.filtered;
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * state.pageSize;
    const pageItems = list.slice(start, start + state.pageSize);

    field("priceTable").innerHTML = pageItems.length
        ? pageItems.map(item => `<tr data-id="${escapeHTML(item.id)}">${columns
            .map(column => `<td class="${column.className || ""}">${column.render(item)}</td>`)
            .join("")}</tr>`).join("")
        : `<tr class="empty-row"><td colspan="${columns.length}" class="text-center text-muted py-4">${state.records[state.tab].length
            ? "Không có mã nào khớp bộ lọc."
            : `Chưa có dữ liệu ${config().label}. Bấm "Thêm mới" để thêm.`}</td></tr>`;

    field("pageInfo").textContent = list.length
        ? `Hiển thị ${start + 1}-${Math.min(start + state.pageSize, list.length)} / ${list.length}`
        : "Không có dòng nào";
    field("pagination").innerHTML = list.length > state.pageSize
        ? Array.from({ length: totalPages }, (_, index) => {
            const page = index + 1;
            const active = page === state.page;
            return `<li class="page-item ${active ? "active" : ""}"><button class="page-link" type="button" data-page="${page}" ${active ? 'aria-current="page"' : ""}>${page}</button></li>`;
        }).join("")
        : "";
}

function renderTabs() {
    document.querySelectorAll(".price-tab").forEach(button => {
        const active = button.dataset.tab === state.tab;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
    });
    field("countXcode").textContent = state.records.xcode.length || "";
    field("countQcode").textContent = state.records.qcode.length || "";

    // Lọc theo hãng chỉ có ở XCode (Q_Code không có field maker)
    const makerFilter = field("makerFilter");
    makerFilter.hidden = state.tab !== "xcode";
    const makers = [...new Set(state.records.xcode.map(item => item.maker).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "vi"));
    makerFilter.innerHTML = '<option value="">Tất cả hãng</option>' + makers
        .map(maker => `<option value="${escapeHTML(maker)}" ${maker === state.maker ? "selected" : ""}>${escapeHTML(maker)}</option>`)
        .join("");
}

function refresh(resetPage = true) {
    if (resetPage) state.page = 1;
    applyFilters();
    renderTabs();
    renderHead();
    renderTable();
}

// =====================================================
// SỬA GIÁ TRỰC TIẾP
// =====================================================

function parsePrice(text) {
    const value = String(text ?? "").trim();
    const number = Number(value);
    return value !== "" && Number.isFinite(number) && number >= 0 ? number : null;
}

async function savePrice(input) {
    if (input.disabled) return;

    const price = parsePrice(input.value);
    if (price === null) {
        utils.showError("Giá phải là số từ 0 trở lên.");
        input.value = input.dataset.original;
        return;
    }
    if (String(price) === input.dataset.original) {
        input.value = input.dataset.original;
        return;
    }

    // Nhớ tab của ô đang sửa (người dùng có thể đổi tab trong lúc chờ lưu)
    const tab = state.tab;
    const { collection, priceField } = TABS[tab];
    const item = state.records[tab].find(record => record.id === input.dataset.id);
    if (!item) return;

    input.disabled = true;
    input.classList.add("is-saving");
    try {
        const updated = await api.updateRecord(collection, item.id, { [priceField]: price, currency: TABS[tab].currency });
        item[priceField] = Number(updated?.[priceField] ?? price);
        input.value = item[priceField];
        input.dataset.original = String(item[priceField]);
        utils.showSuccess(`Đã cập nhật giá ${item[TABS[tab].codeField]}`);
    } catch (error) {
        console.error("Failed to update price.", error);
        utils.showError("Không thể cập nhật giá.");
        input.value = input.dataset.original;
    } finally {
        input.disabled = false;
        input.classList.remove("is-saving");
    }
}

function bindPriceEditing() {
    const tbody = field("priceTable");
    tbody.addEventListener("keydown", event => {
        const input = event.target.closest(".price-input");
        if (!input) return;
        if (event.key === "Enter") {
            event.preventDefault();
            input.blur();
        } else if (event.key === "Escape") {
            input.value = input.dataset.original;
            input.blur();
        }
    });
    // focusout nổi bọt lên tbody (blur thì không)
    tbody.addEventListener("focusout", event => {
        const input = event.target.closest(".price-input");
        if (input) savePrice(input);
    });
}

// =====================================================
// THÊM MỚI (modal)
// =====================================================

function renderFormFields() {
    const { formFields, label, currency } = config();
    field("priceModalTitle").textContent = `Thêm mới ${label}`;
    field("priceFormFields").innerHTML = formFields.map(formField => {
        const id = `priceField_${formField.key}`;
        const required = formField.required ? ' <span class="text-danger">*</span>' : "";
        let control;
        if (formField.type === "price") {
            control = `<div class="input-group"><input type="number" class="form-control" id="${id}" data-key="${formField.key}" min="0" step="any" inputmode="decimal"><span class="input-group-text">${currency}</span></div>`;
        } else {
            control = `<input type="text" class="form-control" id="${id}" data-key="${formField.key}" maxlength="300"
                ${formField.code ? 'autocomplete="off"' : ""}>`;
        }
        const help = formField.code
            ? '<div class="form-text">Mã mới, chưa có trong bảng giá.</div>'
            : "";
        return `<div class="col-md-${formField.col}"><label class="form-label" for="${id}">${escapeHTML(formField.label)}${required}</label>${control}${help}</div>`;
    }).join("");
}

/**
 * Thêm mới = mặt hàng MỚI, chưa có trong bảng giá: người dùng tự nhập toàn bộ thông tin.
 */
function openAddModal() {
    renderFormFields();
    bootstrap.Modal.getOrCreateInstance(field("priceModal")).show();
}

async function submitAdd(event) {
    event.preventDefault();
    const tab = state.tab;
    const { collection, codeField, priceField, formFields, defaults, label, currency } = TABS[tab];

    // Tiền tệ cố định theo bảng: XCode = VND, QCode = USD
    const data = { ...defaults, currency };
    formFields.forEach(formField => {
        const value = field(`priceField_${formField.key}`).value;
        data[formField.key] = formField.type === "price" ? parsePrice(value) : value.trim();
    });

    // Kiểm tra
    field("priceForm").querySelectorAll(".is-invalid").forEach(element => element.classList.remove("is-invalid"));
    const missing = formFields.filter(formField =>
        formField.required && (data[formField.key] === null || data[formField.key] === "")
    );
    if (missing.length) {
        missing.forEach(formField => field(`priceField_${formField.key}`).classList.add("is-invalid"));
        utils.showWarning(missing.some(formField => formField.key === priceField) && data[priceField] === null
            ? "Giá phải là số từ 0 trở lên."
            : `Vui lòng nhập ${missing.map(formField => formField.label).join(", ")}.`);
        return;
    }

    const code = data[codeField].toUpperCase();
    if (state.records[tab].some(record => String(record[codeField] || "").trim().toUpperCase() === code)) {
        field(`priceField_${codeField}`).classList.add("is-invalid");
        utils.showWarning(`${label} "${data[codeField]}" đã có trong bảng giá.`);
        return;
    }

    const submitButton = field("priceSubmit");
    submitButton.disabled = true;
    try {
        const created = await api.createRecord(collection, data);
        state.records[tab].unshift(created);
        bootstrap.Modal.getOrCreateInstance(field("priceModal")).hide();
        utils.showSuccess(`Đã thêm ${label} ${created[codeField] || data[codeField]}`);
        state.query = "";
        state.maker = "";
        field("priceSearch").value = "";
        refresh();
    } catch (error) {
        console.error("Failed to create price record.", error);
        utils.showError(`Không thể thêm: ${error.message}`);
    } finally {
        submitButton.disabled = false;
    }
}

// =====================================================
// IMPORT EXCEL
//   - Tự nhận loại file theo cột: part_no → XCode, q_code → QCode (tự chuyển tab)
//   - Mã đã có → cập nhật (chỉ các ô có dữ liệu), mã mới → thêm
//   - Xem trước số dòng thêm / cập nhật / lỗi rồi mới lưu
// =====================================================

// Tên cột chấp nhận (đã chuẩn hóa: bỏ dấu, chữ thường, bỏ ký tự không phải chữ/số)
const IMPORT_COLUMNS = {
    xcode: {
        part_no: ["partno", "xcode", "partnumber"],
        eng_name: ["engname", "englishname", "tentienganh"],
        viet_name: ["vietname", "vietnamesename", "tentiengviet"],
        description: ["description", "mota"],
        maker: ["maker", "hang", "hangsanxuat", "brand"],
        currency: ["currency", "tiente"],
        price: ["price", "gia", "dongia"],
        part_no_status: ["partnostatus", "status", "trangthai"]
    },
    qcode: {
        q_code: ["qcode"],
        items_name: ["itemsname", "itemname", "tensanpham", "name"],
        description: ["description", "mota"],
        currency: ["currency", "tiente"],
        new_price: ["newprice", "price", "gia", "giamoi"]
    }
};

const IMPORT_CONCURRENCY = 5;
const IMPORT_ERROR_PREVIEW = 8;

function normalizeHeader(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function getCellText(cell) {
    const value = cell?.value;
    if (value == null) return "";
    if (typeof value === "object") {
        if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join("").trim();
        if ("result" in value) return String(value.result ?? "").trim();
        if ("text" in value) return String(value.text ?? "").trim();
    }
    return String(value).trim();
}

/**
 * Số trong ô Excel: 50000 | "50.000" | "50,000" | "12.5" | "12,5" → number; trống → null; sai → NaN.
 */
function parseImportNumber(text) {
    const value = String(text ?? "").replace(/\s/g, "");
    if (!value) return null;
    if (/^\d{1,3}([.,]\d{3})+$/.test(value)) return Number(value.replace(/[.,]/g, ""));
    return Number(value.replace(",", "."));
}

/**
 * Tìm sheet + dòng tiêu đề có cột mã (part_no hoặc q_code).
 * @returns {{ tab: "xcode"|"qcode", worksheet, headerRow: number, columns: Record<string, number> } | null}
 */
function findImportSheet(workbook) {
    for (const worksheet of workbook.worksheets) {
        const lastRow = Math.min(worksheet.rowCount, 15);
        for (let rowNumber = 1; rowNumber <= lastRow; rowNumber++) {
            const headers = [];
            worksheet.getRow(rowNumber).eachCell((cell, column) => {
                headers.push([normalizeHeader(getCellText(cell)), column]);
            });

            for (const tab of ["xcode", "qcode"]) {
                const columns = {};
                Object.entries(IMPORT_COLUMNS[tab]).forEach(([key, aliases]) => {
                    const match = headers.find(([header]) => aliases.includes(header));
                    if (match) columns[key] = match[1];
                });
                if (columns[TABS[tab].codeField]) {
                    return { tab, worksheet, headerRow: rowNumber, columns };
                }
            }
        }
    }
    return null;
}

/**
 * Đọc file → danh sách thao tác (create / update) + lỗi từng dòng.
 */
async function readImportFile(file) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());

    const sheet = findImportSheet(workbook);
    if (!sheet) {
        throw new Error('Không tìm thấy cột "part_no" (XCode) hoặc "q_code" (QCode) trong file.');
    }

    const { tab, worksheet, headerRow, columns } = sheet;
    const { codeField, nameField, priceField, currency, defaults } = TABS[tab];
    const existingByCode = new Map(
        state.records[tab].map(record => [String(record[codeField] || "").trim().toUpperCase(), record])
    );
    const seen = new Set();
    const operations = [];
    const errors = [];

    for (let rowNumber = headerRow + 1; rowNumber <= worksheet.rowCount; rowNumber++) {
        const row = worksheet.getRow(rowNumber);
        const raw = {};
        Object.entries(columns).forEach(([key, column]) => { raw[key] = getCellText(row.getCell(column)); });
        if (!Object.values(raw).some(Boolean)) continue;   // dòng trống

        const code = raw[codeField];
        const key = code.toUpperCase();
        const fail = message => errors.push({ rowNumber, code, message });

        if (!code) { fail("Thiếu mã"); continue; }
        if (seen.has(key)) { fail("Mã bị lặp trong file"); continue; }
        seen.add(key);

        // Chỉ lấy các ô có dữ liệu (cập nhật không xóa giá trị cũ)
        const data = {};
        let invalid = "";
        Object.keys(columns).forEach(field => {
            const value = raw[field];
            if (!value) return;
            if (field === priceField) {
                const number = parseImportNumber(value);
                if (!(Number.isFinite(number) && number >= 0)) invalid = `Giá không hợp lệ: "${value}"`;
                else data[field] = number;
            } else if (field === "currency") {
                // Bỏ qua cột tiền tệ trong file: XCode luôn VND, QCode luôn USD
                return;
            } else {
                data[field] = value;
            }
        });
        if (invalid) { fail(invalid); continue; }

        const existing = existingByCode.get(key);
        if (existing) {
            delete data[codeField];   // giữ nguyên mã đang có trong DB
            if (!Object.keys(data).length) { fail("Không có dữ liệu nào để cập nhật"); continue; }
            // Luôn ghi đúng tiền tệ của bảng (sửa luôn bản ghi cũ lỡ có tiền tệ sai)
            data.currency = currency;
            operations.push({ type: "update", rowNumber, code: existing[codeField], record: existing, data });
        } else {
            if (!data[nameField]) { fail(`Mã mới nhưng thiếu ${nameField}`); continue; }
            if (data[priceField] === undefined) { fail(`Mã mới nhưng thiếu ${priceField}`); continue; }
            operations.push({
                type: "create",
                rowNumber,
                code,
                data: { ...defaults, ...data, currency }
            });
        }
    }

    return { tab, sheetName: worksheet.name, operations, errors };
}

/**
 * Chạy song song tối đa IMPORT_CONCURRENCY request.
 */
async function runImport(tab, operations, onProgress) {
    const { collection } = TABS[tab];
    const results = { created: 0, updated: 0, failed: [] };
    let next = 0;
    let done = 0;

    async function worker() {
        while (next < operations.length) {
            const operation = operations[next++];
            try {
                if (operation.type === "create") {
                    const created = await api.createRecord(collection, operation.data);
                    state.records[tab].push(created);
                    results.created++;
                } else {
                    const updated = await api.updateRecord(collection, operation.record.id, operation.data);
                    Object.assign(operation.record, updated || operation.data);
                    results.updated++;
                }
            } catch (error) {
                results.failed.push({ rowNumber: operation.rowNumber, code: operation.code, message: error.message });
            }
            onProgress(++done, operations.length);
        }
    }

    await Promise.all(Array.from({ length: Math.min(IMPORT_CONCURRENCY, operations.length) }, worker));
    return results;
}

function renderErrorList(errors) {
    if (!errors.length) return "";
    const items = errors.slice(0, IMPORT_ERROR_PREVIEW)
        .map(error => `<li>Dòng ${error.rowNumber}${error.code ? ` (${escapeHTML(error.code)})` : ""}: ${escapeHTML(error.message)}</li>`)
        .join("");
    const more = errors.length > IMPORT_ERROR_PREVIEW ? `<li>… và ${errors.length - IMPORT_ERROR_PREVIEW} dòng khác</li>` : "";
    return `<ul class="import-error-list">${items}${more}</ul>`;
}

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
        parsed = await readImportFile(file);
    } catch (error) {
        console.error("Failed to read price file.", error);
        utils.showError(error.message || "Không đọc được file Excel.");
        return;
    }

    const { tab, operations, errors } = parsed;
    // File thuộc tab kia → chuyển tab để xem kết quả
    if (tab !== state.tab) {
        state.tab = tab;
        state.maker = "";
        history.replaceState(null, "", `#${tab}`);
        refresh();
    }

    const label = TABS[tab].label;
    const creates = operations.filter(operation => operation.type === "create").length;
    const updates = operations.length - creates;

    if (!operations.length) {
        await Swal.fire({
            icon: "error",
            title: "Không có dòng nào nhập được",
            html: `File <b>${escapeHTML(file.name)}</b> (${label}): ${errors.length} dòng lỗi.${renderErrorList(errors)}`
        });
        return;
    }

    const confirmation = await Swal.fire({
        icon: "question",
        title: `Import bảng giá ${label}?`,
        html: `
            <div class="import-summary">
                <div><b>${creates}</b> mã mới sẽ được thêm</div>
                <div><b>${updates}</b> mã đã có sẽ được cập nhật</div>
                ${errors.length ? `<div class="is-error"><b>${errors.length}</b> dòng lỗi sẽ bị bỏ qua</div>` : ""}
            </div>
            ${renderErrorList(errors)}`,
        showCancelButton: true,
        confirmButtonText: "Import",
        cancelButtonText: "Hủy"
    });
    if (!confirmation.isConfirmed) return;

    Swal.fire({
        title: "Đang import...",
        html: `<span id="importProgress">0 / ${operations.length}</span>`,
        allowOutsideClick: false,
        allowEscapeKey: false,
        didOpen: () => Swal.showLoading()
    });
    const results = await runImport(tab, operations, (done, total) => {
        const progress = document.getElementById("importProgress");
        if (progress) progress.textContent = `${done} / ${total}`;
    });

    state.records[tab].sort((a, b) =>
        String(a[TABS[tab].codeField] || "").localeCompare(String(b[TABS[tab].codeField] || ""))
    );
    refresh();

    const allErrors = [...errors, ...results.failed].sort((a, b) => a.rowNumber - b.rowNumber);
    await Swal.fire({
        icon: results.failed.length ? "warning" : "success",
        title: results.failed.length ? "Import xong, có dòng lỗi" : "Import thành công",
        html: `
            <div class="import-summary">
                <div>Đã thêm: <b>${results.created}</b></div>
                <div>Đã cập nhật: <b>${results.updated}</b></div>
                ${allErrors.length ? `<div class="is-error">Lỗi / bỏ qua: <b>${allErrors.length}</b></div>` : ""}
            </div>
            ${renderErrorList(allErrors)}`
    });
}

// =====================================================
// SỰ KIỆN + INIT
// =====================================================

function bindEvents() {
    document.querySelectorAll(".price-tab").forEach(button => {
        button.addEventListener("click", () => {
            if (state.tab === button.dataset.tab) return;
            state.tab = button.dataset.tab;
            state.maker = "";
            history.replaceState(null, "", `#${state.tab}`);
            refresh();
        });
    });

    field("priceSearch").addEventListener("input", event => {
        state.query = event.target.value.trim().toLowerCase();
        refresh();
    });
    field("makerFilter").addEventListener("change", event => {
        state.maker = event.target.value;
        refresh();
    });
    field("resetFilters").addEventListener("click", () => {
        state.query = "";
        state.maker = "";
        field("priceSearch").value = "";
        refresh();
    });
    field("pagination").addEventListener("click", event => {
        const button = event.target.closest("[data-page]");
        if (!button) return;
        state.page = Number(button.dataset.page);
        renderTable();
    });

    field("btnAddPrice").addEventListener("click", openAddModal);

    const importInput = field("priceImportFile");
    field("btnImportPrice").addEventListener("click", () => importInput.click());
    importInput.addEventListener("change", async () => {
        const file = importInput.files[0];
        importInput.value = "";   // chọn lại cùng file vẫn chạy
        if (!file) return;

        const button = field("btnImportPrice");
        button.disabled = true;
        try {
            await handleImportFile(file);
        } finally {
            button.disabled = false;
        }
    });
    field("priceForm").addEventListener("submit", submitAdd);
    field("priceModal").addEventListener("shown.bs.modal", () => field(`priceField_${config().codeField}`)?.focus());
    bindPriceEditing();
}

async function init() {
    bindEvents();
    renderHead();
    field("priceTable").innerHTML = `<tr><td colspan="${config().columns.length}" class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm me-2"></span>Đang tải bảng giá...</td></tr>`;

    const [xResult, qResult] = await Promise.allSettled([
        api.getAllRecords(TABS.xcode.collection, { sort: "part_no" }),
        api.getAllRecords(TABS.qcode.collection, { sort: "q_code" })
    ]);
    if (xResult.status === "fulfilled") state.records.xcode = xResult.value;
    else { console.error(xResult.reason); utils.showError("Không tải được bảng giá XCode."); }
    if (qResult.status === "fulfilled") state.records.qcode = qResult.value;
    else { console.error(qResult.reason); utils.showError("Không tải được bảng giá QCode."); }

    refresh();
}

document.addEventListener("DOMContentLoaded", init);
