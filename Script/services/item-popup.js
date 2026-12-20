// =====================================================
// POPUP ẢNH + THÔNG SỐ VẬT TƯ (tra Inventory_Items theo mã code)
// Dùng chung: trang Tạo đơn hàng, trang Theo dõi đơn hàng.
// Cần SweetAlert2 + CSS .item-popup (CSS/order.css).
// =====================================================
import { escapeHtml, findItemByCode, getItemImageUrl } from "./inventory.api.js";

// Cache theo mã (lưu Promise để bấm liên tục không gọi API trùng)
const cache = new Map();

/**
 * Vật tư trong kho theo mã (null nếu chưa có).
 */
export function lookupInventoryItem(code) {
    const key = String(code ?? "").trim();
    if (!key) return Promise.resolve(null);
    if (!cache.has(key)) {
        cache.set(key, findItemByCode(key).catch(error => {
            cache.delete(key);   // lỗi mạng → lần sau tra lại
            throw error;
        }));
    }
    return cache.get(key);
}

const formatNumber = value => Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

/**
 * Mở popup: đang tải → ảnh + thông số vật tư (hoặc báo chưa có trong kho).
 * @param {string} code mã QCode / XCode
 * @param {object} [options]
 * @param {Object} [options.item] vật tư đã có sẵn (bỏ qua bước tra API)
 * @param {Array<[string, string]>} [options.extraRows] thêm dòng [nhãn, HTML] (VD thông tin dòng đặt hàng)
 * @param {string} [options.extraTitle] tiêu đề cho phần thêm
 */
export async function showInventoryItemPopup(code, { item: knownItem = null, extraRows = [], extraTitle = "" } = {}) {
    const cleanCode = String(code ?? "").trim();
    if (!cleanCode && !knownItem) return;

    const extraHtml = extraRows.length
        ? `<div class="item-popup-extra">
                ${extraTitle ? `<h6 class="item-popup-extra-title">${escapeHtml(extraTitle)}</h6>` : ""}
                <dl class="item-popup-info">
                    ${extraRows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${value || '<span class="cell-muted">-</span>'}</dd>`).join("")}
                </dl>
            </div>`
        : "";

    let item = knownItem;
    if (!item) {
        Swal.fire({
            title: escapeHtml(cleanCode),
            html: '<div class="py-3"><span class="spinner-border text-primary"></span></div>',
            showConfirmButton: false,
            showCloseButton: true
        });
        try {
            item = await lookupInventoryItem(cleanCode);
        } catch (error) {
            console.error("Failed to look up inventory item.", error);
            Swal.fire({ icon: "error", title: escapeHtml(cleanCode), text: "Không tra cứu được vật tư. Vui lòng thử lại." });
            return;
        }
        // Người dùng đã đóng popup trong lúc chờ
        if (!Swal.isVisible()) return;
    }

    if (!item) {
        Swal.fire({
            icon: "info",
            title: escapeHtml(cleanCode),
            html: `Mã <b>${escapeHtml(cleanCode)}</b> chưa có trong kho (Inventory_Items).${extraHtml}`,
            confirmButtonText: "Đóng",
            width: extraHtml ? 560 : undefined
        });
        return;
    }

    const imageUrl = getItemImageUrl(item);
    const name = escapeHtml(item.name || cleanCode);
    const row = (label, value) => value ? `<dt>${label}</dt><dd>${value}</dd>` : "";

    Swal.fire({
        title: name,
        html: `
            <div class="item-popup">
                <div class="item-popup-image">
                    ${imageUrl
                        ? `<a href="${imageUrl}" target="_blank" rel="noopener" title="Mở ảnh gốc"><img src="${imageUrl}" alt="${name}"></a>`
                        : '<div class="item-popup-noimage"><i class="bi bi-image"></i><span>Chưa có ảnh — tải ảnh ở trang Lưu kho</span></div>'}
                </div>
                <dl class="item-popup-info">
                    <dt>Mã</dt><dd><span class="code-chip">${escapeHtml(item.code || cleanCode)}</span></dd>
                    <dt>Mô tả</dt><dd>${escapeHtml(item.description) || '<span class="cell-muted">-</span>'}</dd>
                    ${row("Model", escapeHtml(item.model))}
                    ${row("Hãng", escapeHtml(item.brand))}
                    ${row("Loại", escapeHtml(item.type))}
                    ${row("Packing unit", escapeHtml(item.packing_unit))}
                    <dt>Tồn kho</dt><dd><b>${formatNumber(item.stock)}</b></dd>
                </dl>
                ${extraHtml}
            </div>`,
        width: 580,
        showCloseButton: true,
        confirmButtonText: "Đóng"
    });
}
