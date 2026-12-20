// =====================================================
// PHÂN QUYỀN GIAO DIỆN
// Tạo / sửa / xóa dữ liệu kho + đơn hàng (Inventory_Items, Orders, Order_Items)
// chỉ dành cho user có position "Purchasing". Mọi người đã đăng nhập đều xem được.
//
// Đây chỉ là ẩn / khóa giao diện. Quyền thật do API Rules của PocketBase quyết định:
//   List / View:            @request.auth.id != ""
//   Create / Update / Delete: @request.auth.position ?= "Purchasing"
// =====================================================
import { getUserRoles } from "./issue-roles.js";

// "Purchasing Specialist" là tên role cũ, coi như Purchasing
const PURCHASING_ROLES = ["purchasing", "purchasing specialist"];

export function readSessionUser() {
    try {
        return JSON.parse(sessionStorage.getItem("user") || "null");
    } catch {
        return null;
    }
}

/**
 * User được tạo / sửa / xóa vật tư, đơn hàng hay không.
 */
export function canManagePurchasing(user = readSessionUser()) {
    return getUserRoles(user).some(role => PURCHASING_ROLES.includes(role));
}

/**
 * Hiện thanh "Chế độ chỉ xem" ngay dưới tiêu đề trang (một lần).
 * @param {string} text nội dung giải thích
 */
export function showReadOnlyNotice(text = "Bạn chỉ có quyền xem. Chỉ người có chức vụ Purchasing mới được thêm, sửa, xóa dữ liệu ở trang này.") {
    if (document.getElementById("readOnlyNotice")) return;
    const notice = document.createElement("div");
    notice.id = "readOnlyNotice";
    notice.className = "readonly-notice";
    notice.setAttribute("role", "status");
    notice.innerHTML = `<i class="bi bi-eye" aria-hidden="true"></i><span>${text}</span>`;

    const header = document.querySelector("main.content > header.topbar, main.content > .topbar, main.content > header");
    if (header) header.insertAdjacentElement("afterend", notice);
    else document.querySelector("main.content")?.prepend(notice);
}

/**
 * Khóa (disabled) mọi ô nhập / nút trong vùng, trừ các phần tử có [data-readonly-allow].
 */
export function disableWithin(root) {
    root?.querySelectorAll("input, select, textarea, button").forEach(element => {
        if (!element.closest("[data-readonly-allow]")) element.disabled = true;
    });
}
