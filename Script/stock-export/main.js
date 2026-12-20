import * as events from "./events.js";
import { canManagePurchasing, showReadOnlyNotice, disableWithin } from "../services/permissions.js";

// =====================================================
// TRANG XUẤT KHO: quét vật tư vào danh sách → sửa số lượng → lưu (trừ kho)
// (chặn truy cập khi chưa đăng nhập: Script/auth/auth.js trong <head>)
// =====================================================
events.bindEvents();
events.render();

// Xuất kho = trừ stock trong Inventory_Items → chỉ chức vụ Purchasing
if (!canManagePurchasing()) {
    showReadOnlyNotice("Bạn chỉ có quyền xem. Xuất kho sẽ trừ tồn kho nên chỉ người có chức vụ Purchasing mới thực hiện được.");
    disableWithin(document.querySelector("main.content"));
}
