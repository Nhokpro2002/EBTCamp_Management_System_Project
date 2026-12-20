// =====================================================
// TRANG LỊCH SỬ MUA HÀNG (purchase-history.html) — chỉ xem
// Dữ liệu: Purchase_Receipts (mỗi bản ghi = 1 lần hàng về), tạo từ nút "Nhận hàng"
// ở trang Theo dõi đơn hàng.
// Lọc theo vật tư / dự án / nhà cung cấp / khoảng ngày nhận; thống kê; xuất Excel.
// =====================================================
import * as service from "../order/service.js";
import * as utils from "../utils/utils.js";
import { escapeHTML, formatMoney } from "../order/ui.js";
import { orderPageState } from "../order/state.js";

const state = {
    receipts: [],
    filtered: [],
    projects: [],
    filters: { item: "", project: "", supplier: "", from: "", to: "" },
    page: 1,
    pageSize: 15
};

const field = id => document.getElementById(id);
const muted = '<span class="cell-muted">-</span>';

// =====================================================
// TRA CỨU
// =====================================================

function getDay(value) {
    return String(value || "").slice(0, 10);
}

function formatDay(value) {
    const match = getDay(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

function getTotal(receipt) {
    return (Number(receipt.quantity) || 0) * (Number(receipt.unit_price) || 0);
}

// Vật tư: ưu tiên kho (inventory_item), dự phòng tên trong dòng đặt
function getItemName(receipt) {
    return receipt.expand?.inventory_item?.name || receipt.expand?.order_item?.name || "";
}

function getItemCode(receipt) {
    return receipt.expand?.inventory_item?.code || receipt.expand?.order_item?.code || "";
}

function getProjectName(receipt) {
    return receipt.expand?.project?.name ||
        state.projects.find(project => project.id === receipt.project)?.name || "";
}

function getReceiverName(receipt) {
    const user = receipt.expand?.received_by;
    return user?.employee_name || user?.email || "";
}

// =====================================================
// LỌC + VẼ
// =====================================================

function applyFilters() {
    const { item, project, supplier, from, to } = state.filters;

    state.filtered = state.receipts.filter(receipt => {
        const day = getDay(receipt.received_date);
        return (!item || [getItemName(receipt), getItemCode(receipt)]
                .some(value => value.toLowerCase().includes(item))) &&
            (!project || receipt.project === project) &&
            (!supplier || (receipt.supplier || "") === supplier) &&
            (!from || day >= from) &&
            (!to || day <= to);
    });
}

function renderRow(receipt) {
    const name = getItemName(receipt);
    const code = getItemCode(receipt);
    const project = getProjectName(receipt);
    const receiver = getReceiverName(receipt);

    return `
        <tr>
            <td>${formatDay(receipt.received_date) || muted}</td>
            <td><span class="order-cell-text" title="${escapeHTML(name)}">${escapeHTML(name) || muted}</span></td>
            <td>${code ? `<span class="code-chip">${escapeHTML(code)}</span>` : muted}</td>
            <td>${project ? `<span class="project-chip">${escapeHTML(project)}</span>` : muted}</td>
            <td class="text-end">${formatMoney(receipt.quantity)}</td>
            <td class="text-end">${formatMoney(receipt.unit_price)}</td>
            <td class="order-total">${formatMoney(getTotal(receipt))}</td>
            <td>${receipt.supplier ? escapeHTML(receipt.supplier) : muted}</td>
            <td>${receipt.invoice_no ? escapeHTML(receipt.invoice_no) : muted}</td>
            <td>${receiver ? escapeHTML(receiver) : muted}</td>
            <td>${receipt.note ? `<span class="order-description" title="${escapeHTML(receipt.note)}">${escapeHTML(receipt.note)}</span>` : muted}</td>
        </tr>`;
}

function render() {
    const list = state.filtered;
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    state.page = Math.min(Math.max(1, state.page), totalPages);
    const start = (state.page - 1) * state.pageSize;
    const pageItems = list.slice(start, start + state.pageSize);

    field("historyTable").innerHTML = pageItems.length
        ? pageItems.map(renderRow).join("")
        : `<tr class="empty-row"><td colspan="11" class="text-center text-muted py-4">${state.receipts.length
            ? "Không có lần nhận hàng nào khớp bộ lọc."
            : "Chưa có lịch sử mua hàng. Bấm \"Nhận hàng\" ở trang Theo dõi đơn hàng khi hàng về."}</td></tr>`;

    // Phân trang
    field("pageInfo").textContent = list.length
        ? `Hiển thị ${start + 1}-${Math.min(start + state.pageSize, list.length)} / ${list.length}`
        : "Không có dòng nào";
    field("pagination").innerHTML = list.length
        ? Array.from({ length: totalPages }, (_, index) => {
            const page = index + 1;
            const active = page === state.page;
            return `<li class="page-item ${active ? "active" : ""}"><button class="page-link" type="button" data-page="${page}" ${active ? 'aria-current="page"' : ""}>${page}</button></li>`;
        }).join("")
        : "";

    // Tổng chi phí theo bộ lọc (thanh dưới bảng, dính đáy màn hình khi cuộn)
    const totalAmount = list.reduce((sum, receipt) => sum + getTotal(receipt), 0);
    field("grandTotal").textContent = formatMoney(totalAmount);
}

function refresh() {
    state.page = 1;
    applyFilters();
    render();
}

function renderFilterOptions() {
    field("projectFilter").innerHTML = '<option value="">Tất cả dự án</option>' + state.projects
        .map(project => `<option value="${escapeHTML(project.id)}">${escapeHTML(project.name || "Dự án chưa đặt tên")}</option>`)
        .join("");

    const suppliers = [...new Set(state.receipts.map(receipt => receipt.supplier).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "vi"));
    field("supplierFilter").innerHTML = '<option value="">Tất cả nhà cung cấp</option>' + suppliers
        .map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`)
        .join("");
}

// =====================================================
// EXCEL
// =====================================================

async function exportExcel() {
    if (!state.filtered.length) {
        utils.showWarning("Không có dữ liệu để xuất.");
        return;
    }
    if (!window.ExcelJS) {
        utils.showError("Chưa thể xuất Excel. Vui lòng tải lại trang.");
        return;
    }

    const button = field("btnExportHistory");
    button.disabled = true;
    try {
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet("Lịch sử mua hàng");
        sheet.columns = [
            { header: "Ngày nhận", key: "date", width: 12 },
            { header: "Vật tư", key: "name", width: 30 },
            { header: "QCode/XCode", key: "code", width: 18 },
            { header: "Dự án", key: "project", width: 26 },
            { header: "Số lượng", key: "quantity", width: 10 },
            { header: "Đơn giá", key: "unit_price", width: 14 },
            { header: "Thành tiền", key: "total", width: 16 },
            { header: "Nhà cung cấp", key: "supplier", width: 24 },
            { header: "Số hóa đơn", key: "invoice_no", width: 16 },
            { header: "Người nhận", key: "receiver", width: 22 },
            { header: "Ghi chú", key: "note", width: 30 }
        ];
        state.filtered.forEach(receipt => sheet.addRow({
            date: formatDay(receipt.received_date),
            name: getItemName(receipt),
            code: getItemCode(receipt),
            project: getProjectName(receipt),
            quantity: Number(receipt.quantity) || 0,
            unit_price: Number(receipt.unit_price) || 0,
            total: getTotal(receipt),
            supplier: receipt.supplier || "",
            invoice_no: receipt.invoice_no || "",
            receiver: getReceiverName(receipt),
            note: receipt.note || ""
        }));
        ["unit_price", "total"].forEach(key => { sheet.getColumn(key).numFmt = "#,##0"; });
        sheet.getRow(1).font = { bold: true };

        const buffer = await workbook.xlsx.writeBuffer();
        const url = URL.createObjectURL(new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `lich-su-mua-hang-${new Date().toISOString().slice(0, 10)}.xlsx`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
        console.error("Failed to export purchase history.", error);
        utils.showError("Không thể xuất Excel.");
    } finally {
        button.disabled = false;
    }
}

// =====================================================
// SỰ KIỆN + INIT
// =====================================================

function bindEvents() {
    const filters = state.filters;
    const inputs = [
        ["itemFilter", "input", "item", value => value.trim().toLowerCase()],
        ["projectFilter", "change", "project", value => value],
        ["supplierFilter", "change", "supplier", value => value],
        ["fromDate", "change", "from", value => value],
        ["toDate", "change", "to", value => value]
    ];
    inputs.forEach(([id, event, key, transform]) => {
        field(id).addEventListener(event, () => {
            filters[key] = transform(field(id).value);
            refresh();
        });
    });

    field("resetFilters").addEventListener("click", () => {
        Object.keys(filters).forEach(key => { filters[key] = ""; });
        inputs.forEach(([id]) => { field(id).value = ""; });
        refresh();
    });

    field("pagination").addEventListener("click", event => {
        const button = event.target.closest("[data-page]");
        if (!button) return;
        state.page = Number(button.dataset.page);
        render();
    });

    field("btnExportHistory").addEventListener("click", exportExcel);
}

async function init() {
    bindEvents();
    field("historyTable").innerHTML = '<tr><td colspan="11" class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm me-2"></span>Đang tải lịch sử...</td></tr>';

    const [receiptsResult, projectsResult] = await Promise.allSettled([
        service.loadPurchaseReceipts(),
        service.loadReferenceData()
    ]);
    if (receiptsResult.status === "rejected") {
        console.error("Failed to load purchase receipts.", receiptsResult.reason);
        utils.showError("Không tải được lịch sử mua hàng.");
    }
    state.receipts = receiptsResult.status === "fulfilled" ? receiptsResult.value : [];

    if (projectsResult.status === "fulfilled") {
        state.projects = orderPageState.projects;
    }

    renderFilterOptions();
    refresh();
}

document.addEventListener("DOMContentLoaded", init);
