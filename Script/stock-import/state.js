export const importState = {
    // Toàn bộ vật tư (bảng "Cập nhật tồn kho vật tư có sẵn", kiểm tra trùng mã khi tạo mới)
    items: [],

    // Bảng cập nhật tồn kho: từ khóa tìm kiếm + trang đang xem
    stockSearch: "",
    stockPage: 1,
    stockPageSize: 10,

    // Không có chức vụ Purchasing → chỉ xem (khóa mọi thao tác ghi)
    readOnly: false,

    // File Excel vừa đọc: { fileName, sheetName, hasDescription, hasPackSize,
    //   rows: [{ rowNumber, name, code, description, quantity, packSize, labelCount, action, status, ... }] }
    excelImport: null
};
