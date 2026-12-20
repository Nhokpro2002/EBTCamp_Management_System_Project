// =====================================================
// TRANG TẠO ĐƠN HÀNG (order.html)
// Mỗi tháng 1 đơn hàng (Orders) chung cho mọi dự án.
// Người dùng chọn tháng lên đơn (mặc định tháng hiện tại, có thể chọn các tháng tới):
//   - tháng chưa có đơn → hiện nút "Tạo đơn hàng tháng M/YYYY"
//   - đã có đơn        → bảng vật tư trong đơn (Order_Items): thêm / sửa / xóa / xuất Excel
// Tháng đang chọn nằm trên URL (?month=12&year=2026) để tải lại trang vẫn giữ.
// =====================================================
import * as service from "./service.js";
import * as ui from "./ui.js";
import * as event from "./event.js";
import * as utils from "../utils/utils.js";

import { orderPageState } from "./state.js";
import { orderPageMessage } from "./message.js";
import { canManagePurchasing, showReadOnlyNotice } from "../services/permissions.js";

// Các tháng được chọn: từ MONTHS_BACK tháng trước tới MONTHS_AHEAD tháng sau
const MONTHS_BACK = 2;
const MONTHS_AHEAD = 12;

const currentMonth = service.getCurrentMonth();
const currentYear = service.getCurrentYear();

// Tháng đang lên đơn
const selected = { month: currentMonth, year: currentYear };
let openSequence = 0;

const monthLabel = (month = selected.month, year = selected.year) => `${month}/${year}`;
const monthValue = (month, year) => `${year}-${String(month).padStart(2, "0")}`;

/**
 * Danh sách tháng cho ô chọn: [{ month, year }], cũ → mới.
 */
function getSelectableMonths() {
    return Array.from({ length: MONTHS_BACK + MONTHS_AHEAD + 1 }, (_, index) => {
        const date = new Date(currentYear, currentMonth - 1 - MONTHS_BACK + index, 1);
        return { month: date.getMonth() + 1, year: date.getFullYear() };
    });
}

/**
 * Tháng lấy từ URL (?month=&year=); không hợp lệ / ngoài khoảng cho phép → tháng hiện tại.
 */
function readMonthFromURL() {
    const params = new URLSearchParams(location.search);
    const month = Number(params.get("month"));
    const year = Number(params.get("year"));
    const allowed = getSelectableMonths().some(option => option.month === month && option.year === year);
    return allowed ? { month, year } : { month: currentMonth, year: currentYear };
}

function writeMonthToURL() {
    const params = new URLSearchParams(location.search);
    if (selected.month === currentMonth && selected.year === currentYear) {
        params.delete("month");
        params.delete("year");
    } else {
        params.set("month", selected.month);
        params.set("year", selected.year);
    }
    const query = params.toString();
    history.replaceState(null, "", location.pathname + (query ? `?${query}` : "") + location.hash);
}

function renderMonthSelect() {
    const select = document.getElementById("orderMonthSelect");
    select.innerHTML = getSelectableMonths().map(({ month, year }) => {
        const isCurrent = month === currentMonth && year === currentYear;
        const value = monthValue(month, year);
        return `<option value="${value}" ${value === monthValue(selected.month, selected.year) ? "selected" : ""}>` +
            `Tháng ${month}/${year}${isCurrent ? " (tháng này)" : ""}</option>`;
    }).join("");
}

// =====================================================
// MỞ / TẠO ĐƠN CỦA THÁNG ĐANG CHỌN
// =====================================================

/**
 * Tìm đơn của tháng đang chọn rồi hiện (bỏ qua kết quả cũ nếu người dùng đã đổi tháng khác).
 */
async function loadSelectedMonth() {
    const sequence = ++openSequence;
    // Bỏ bảng của tháng cũ (kể cả các dòng đang tick / thanh thao tác)
    orderPageState.monthOrder = null;
    orderPageState.items = [];
    orderPageState.filtered = [];
    ui.renderTable();
    ui.renderMonthOrderState("loading", monthLabel());
    try {
        const monthOrder = await service.findMonthOrder(selected.month, selected.year);
        if (sequence !== openSequence) return;
        await openMonthOrder(monthOrder, sequence);
    } catch (error) {
        if (sequence !== openSequence) return;
        console.error("Failed to load month order.", error);
        utils.showError(orderPageMessage.loadDataFailed);
        ui.renderMonthOrderState("empty", monthLabel());
    }
}

/**
 * Hiện đơn hàng của tháng (hoặc màn hình "chưa có đơn" nếu monthOrder = null).
 */
async function openMonthOrder(monthOrder, sequence = openSequence) {
    orderPageState.monthOrder = monthOrder;
    orderPageState.items = [];
    orderPageState.filtered = [];
    orderPageState.currentPage = 1;

    if (!monthOrder) {
        ui.renderMonthOrderState("empty", monthLabel());
        return;
    }

    ui.renderMonthOrderState("ready", monthLabel(Number(monthOrder.month) || selected.month, Number(monthOrder.year) || selected.year));
    ui.renderLoading();
    await service.loadItems(monthOrder.id);
    if (sequence !== openSequence) return;
    service.filterItems();
    ui.renderTable();
}

async function handleCreateMonthOrder() {
    const button = document.getElementById("btnCreateMonthOrder");
    button.disabled = true;
    try {
        const monthOrder = await service.createMonthOrder(selected.month, selected.year);
        utils.showSuccess(`${orderPageMessage.createOrderSuccess} (${monthLabel()})`);
        await openMonthOrder(monthOrder, ++openSequence);
    } catch (error) {
        console.error("Failed to create month order.", error);
        utils.showError(orderPageMessage.createOrderFailed);
    } finally {
        button.disabled = false;
    }
}

/**
 * Đổi tháng: còn dòng sửa chưa lưu → hỏi trước.
 */
async function handleMonthChange(event) {
    const [year, month] = event.target.value.split("-").map(Number);
    if (month === selected.month && year === selected.year) return;

    const unsaved = orderPageState.items.filter(item => item._dirty).length;
    if (unsaved) {
        const answer = await Swal.fire({
            icon: "warning",
            title: "Có thay đổi chưa lưu",
            text: `${unsaved} dòng của đơn tháng ${monthLabel()} đã sửa nhưng chưa lưu. Chuyển tháng sẽ bỏ các thay đổi này.`,
            showCancelButton: true,
            confirmButtonText: "Vẫn chuyển",
            cancelButtonText: "Ở lại"
        });
        if (!answer.isConfirmed) {
            event.target.value = monthValue(selected.month, selected.year);
            return;
        }
    }

    selected.month = month;
    selected.year = year;
    writeMonthToURL();
    await loadSelectedMonth();
}

// =====================================================
// INIT
// =====================================================

async function init() {
    orderPageState.editable = true;
    // Không có chức vụ Purchasing → chỉ xem: ẩn Thêm vật tư / Tạo đơn tháng / Lưu / Xóa
    orderPageState.readOnly = !canManagePurchasing();
    if (orderPageState.readOnly) {
        ["saveSelected", "deleteSelected"].forEach(id => document.getElementById(id)?.classList.add("d-none"));
        showReadOnlyNotice("Bạn chỉ có quyền xem đơn hàng. Chỉ người có chức vụ Purchasing mới được tạo đơn, thêm, sửa hoặc xóa vật tư trong đơn.");
    }
    Object.assign(selected, readMonthFromURL());

    event.initEvents({ onCreateMonthOrder: handleCreateMonthOrder });
    renderMonthSelect();
    document.getElementById("orderMonthSelect").addEventListener("change", handleMonthChange);
    ui.renderMonthOrderState("loading", monthLabel());

    try {
        await Promise.all([
            service.loadReferenceData(),
            // Bảng giá X_Code / Q_Code: đơn giá khi thêm vật tư vào đơn
            service.loadPrices()
        ]);
        ui.renderFilterOptions();
    } catch (error) {
        console.error("Failed to initialize the order page.", error);
        utils.showError(orderPageMessage.loadDataFailed);
    }

    await loadSelectedMonth();
}

document.addEventListener("DOMContentLoaded", init);
