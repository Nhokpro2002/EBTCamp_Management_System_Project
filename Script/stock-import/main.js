import * as service from "./service.js";
import * as events from "./events.js";
import * as utils from "../utils/utils.js";
import { importState as state } from "./state.js";
import { canManagePurchasing, showReadOnlyNotice, disableWithin } from "../services/permissions.js";

import { importPageMessage as message } from "./messages.js";

// =====================================================
// TRANG NHẬP KHO: tạo / in tem QR + quét để cộng kho
// (chặn truy cập khi chưa đăng nhập: Script/auth/auth.js trong <head>)
// =====================================================
events.bindEvents();

// Không có chức vụ Purchasing → chỉ xem: khóa nhập Excel, form tạo mới, bảng sửa tồn kho
if (!canManagePurchasing()) {
    state.readOnly = true;
    showReadOnlyNotice("Bạn chỉ có quyền xem tồn kho. Chỉ người có chức vụ Purchasing mới được nhập kho, tạo vật tư mới hoặc sửa tồn kho.");
    disableWithin(document.getElementById("newItemForm"));
    document.getElementById("excelFileInput").disabled = true;
    document.getElementById("excelDropzone").classList.add("is-disabled");
}

try {
    await service.loadMaterials();
    events.renderStockTable();
} catch (error) {
    console.error(error);
    utils.showError(message.loadFailed);
}
