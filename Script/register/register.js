import { URL_LOCAL } from "../config.js";

const USERS = "users";

let touched = {
    employee_id: false,
    employee_name: false,
    vh_code: false,
    phone_number: false,
    email: false,
    password: false,
    passwordConfirm: false,
    department: false

};

// =====================================================
// KIỂM TRA DỮ LIỆU CÓ NGHĨA
// =====================================================

const EMAIL_DOMAIN = "lgdisplay.com";
const VOWELS = "aeiouy";

function setFieldState(inputId, errorId, error) {
    $(`#${errorId}`).text(error || "");
    $(`#${inputId}`).toggleClass("is-invalid", Boolean(error)).toggleClass("is-valid", !error);
}

/** "Nguyễn Minh Tuấn" → ["nguyen", "minh", "tuan"] */
function getNameWords(name) {
    return String(name ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(word => word.length >= 2);
}

/**
 * Phần chữ trông như gõ bừa? (VD "aansfjsj", "qwrtzx", "aaaaaa")
 * - quá ít nguyên âm
 * - 4 phụ âm liền nhau trở lên (tiếng Việt nhiều nhất "ngh")
 * - 1 ký tự lặp 3 lần liền nhau
 */
function looksLikeGibberish(letters) {
    if (letters.length < 2) return true;
    const vowelCount = [...letters].filter(char => VOWELS.includes(char)).length;
    if (vowelCount / letters.length < 0.25) return true;
    if (/[^aeiouy]{4,}/.test(letters)) return true;
    if (/(.)\1\1/.test(letters)) return true;
    return false;
}

/**
 * Email hợp lệ: <tên>[số]@lgdisplay.com, VD nguyenminhtuan16@lgdisplay.com, tuan.nm@lgdisplay.com
 * Phần tên phải có ít nhất 1 chữ trong họ tên (nếu đã nhập họ tên).
 * @returns {string} lỗi, "" nếu hợp lệ
 */
function getEmailError(rawEmail, employeeName) {
    const email = String(rawEmail ?? "").trim().toLowerCase();
    if (!email) return "Vui lòng nhập email";

    const [local, domain, ...rest] = email.split("@");
    if (rest.length || domain !== EMAIL_DOMAIN) return `Email phải có đuôi @${EMAIL_DOMAIN}`;
    if (!/^[a-z]+([._-]?[a-z]+)*[0-9]{0,4}$/.test(local)) {
        return "Phần trước @ chỉ gồm chữ không dấu (có thể có . _ -) và tối đa 4 số ở cuối, VD nguyenminhtuan16";
    }

    const letters = local.replace(/[^a-z]/g, "");
    if (letters.length < 4) return "Phần trước @ quá ngắn, hãy dùng tên của bạn";

    const nameWords = getNameWords(employeeName);
    if (nameWords.length) {
        // Có họ tên → email phải chứa ít nhất 1 chữ trong họ tên
        if (!nameWords.some(word => letters.includes(word))) {
            return `Email nên là tên của bạn, VD ${nameWords.join("")}@${EMAIL_DOMAIN}`;
        }
    } else if (looksLikeGibberish(letters)) {
        return `Email phải là tên thật, VD nguyenminhtuan16@${EMAIL_DOMAIN}`;
    }

    // Phần chữ còn lại sau khi bỏ các chữ trong họ tên cũng không được là chữ gõ bừa
    const leftover = nameWords
        .slice()
        .sort((a, b) => b.length - a.length)
        .reduce((rest, word) => rest.replace(word, ""), letters);
    if (leftover.length >= 4 && looksLikeGibberish(leftover)) {
        return `Email có phần chữ không rõ nghĩa ("${leftover}"), hãy dùng tên của bạn`;
    }
    return "";
}

/** VH Code: "VH" + số (VD VH12345) */
function normalizeVhCode(value) {
    return String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

function getVhCodeError(value) {
    const code = normalizeVhCode(value);
    if (!code) return "Vui lòng nhập VH Code";
    if (!/^VH[0-9]+$/.test(code)) return "VH Code phải bắt đầu bằng VH, theo sau là số. VD VH12345";
    if (/^VH0+$/.test(code)) return "VH Code không hợp lệ";
    return "";
}

/** Số điện thoại: bỏ khoảng trắng / . / -, +84 → 0 */
function normalizePhone(value) {
    const digits = String(value ?? "").trim().replace(/[\s.\-()]/g, "");
    return digits.startsWith("+84") ? `0${digits.slice(3)}` : digits.startsWith("84") && digits.length === 11 ? `0${digits.slice(2)}` : digits;
}

function getPhoneError(value) {
    const phone = normalizePhone(value);
    if (!phone) return "Vui lòng nhập số điện thoại";
    if (!/^[0-9]+$/.test(phone)) return "Số điện thoại chỉ gồm chữ số";
    // Di động Việt Nam: 10 số, đầu 03 / 05 / 07 / 08 / 09
    if (!/^0[35789][0-9]{8}$/.test(phone)) return "Số di động phải có 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09";
    if (/^0([0-9])\1{8}$/.test(phone) || /(\d)\1{6,}/.test(phone)) return "Số điện thoại không hợp lệ";
    return "";
}

function validateForm() {
    let valid = true;

    // EMPLOYEE ID
    const emp = $("#employee_id").val().trim();

    const onlyValidChars = /^[a-z0-9]{10,255}$/.test(emp);
    const hasLetter = /[a-z]/.test(emp);
    const hasNumber = /[0-9]/.test(emp);

    if (touched.employee_id) {

        if (!onlyValidChars || !hasLetter || !hasNumber) {

            $("#error_employee_id").text(
                "10–255 ký tự, gồm chữ thường và số"
            );

            $("#employee_id")
                .addClass("is-invalid")
                .removeClass("is-valid");

            valid = false;

        } else {

            $("#error_employee_id").text("");

            $("#employee_id")
                .addClass("is-valid")
                .removeClass("is-invalid");
        }
    }


    const employeeName = $("#employee_name").val().trim();
    if (touched.employee_name) {
        if (employeeName === "") {
            $("#error_employee_name").text("Vui lòng nhập họ tên");
            $("#employee_name")
                .addClass("is-invalid")
                .removeClass("is-valid");
            valid = false;
        } else {
            $("#error_employee_name").text("");
            $("#employee_name")
                .addClass("is-valid")
                .removeClass("is-invalid");
        }
    }

    // VH CODE: "VH" + số, VD VH12345
    if (touched.vh_code) {
        const vhError = getVhCodeError($("#vh_code").val());
        setFieldState("vh_code", "error_vh_code", vhError);
        if (vhError) valid = false;
    }

    // SỐ ĐIỆN THOẠI: di động Việt Nam 10 số
    if (touched.phone_number) {
        const phoneError = getPhoneError($("#phone_number").val());
        setFieldState("phone_number", "error_phone_number", phoneError);
        if (phoneError) valid = false;
    }

    // DEPARTMENT
    const department = $("#department").val();

    if (touched.department) {

        if (department === "") {

            $("#errorDepartment").text(
                "Vui lòng chọn bộ phận"
            );

            $("#department")
                .addClass("is-invalid")
                .removeClass("is-valid");

            valid = false;

        } else {

            $("#errorDepartment").text("");

            $("#department")
                .addClass("is-valid")
                .removeClass("is-invalid");
        }
    }

    // EMAIL: tên thật (không phải chữ gõ bừa) + @lgdisplay.com
    if (touched.email) {
        const emailError = getEmailError($("#email").val(), employeeName);
        setFieldState("email", "errorEmail", emailError);
        if (emailError) valid = false;
    }

    // PASSWORD
    const password = $("#password").val();
    const okPassword =
        /^.{8,30}$/.test(password) &&
        /[A-Z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[!@#$%^&*(),.?":{}|<>]/.test(password);

    if (touched.password) {
        if (!okPassword) {
            $("#errorPassword").text("8–30 ký tự, gồm chữ hoa, số và ký tự đặc biệt");
            $("#password").addClass("is-invalid").removeClass("is-valid");
            valid = false;
        } else {
            $("#errorPassword").text("");
            $("#password").addClass("is-valid").removeClass("is-invalid");
        }
    }

    // CONFIRM PASSWORD
    const confirm = $("#passwordConfirm").val();
    if (touched.passwordConfirm) {
        if (confirm !== password || confirm === "") {
            $("#errorPasswordConfirm").text("Mật khẩu xác nhận không khớp");
            $("#passwordConfirm").addClass("is-invalid").removeClass("is-valid");
            valid = false;
        } else {
            $("#errorPasswordConfirm").text("");
            $("#passwordConfirm").addClass("is-valid").removeClass("is-invalid");
        }
    }

    $("#register-btn").prop("disabled", !valid);
    return valid;
}

function setupTouchEvents() {
    $("#employee_id, #employee_name, #vh_code, #phone_number, #email, #password, #passwordConfirm, #department").on("blur change", function () {
        const id = $(this).attr("id");
        touched[id] = true;
        validateForm();
    });

    $("input, select").on("input change", function () {
        validateForm();
    });

    // VH Code luôn viết hoa, số điện thoại bỏ khoảng trắng khi rời ô
    $("#vh_code").on("input", function () {
        const caret = this.selectionStart;
        this.value = this.value.toUpperCase();
        this.setSelectionRange(caret, caret);
    });
    $("#phone_number").on("blur", function () {
        if (!getPhoneError(this.value)) this.value = normalizePhone(this.value);
    });
}

async function registerNewUser() {
    Object.keys(touched).forEach(k => touched[k] = true);

    if (!validateForm()) {
        Swal.fire("Lỗi", "Vui lòng sửa các ô nhập chưa hợp lệ", "error");
        return;
    }

    const newUserData = {
        employee_id: $("#employee_id").val().trim(),
        employee_name: $("#employee_name").val().trim(),
        vh_code: normalizeVhCode($("#vh_code").val()),
        phone_number: normalizePhone($("#phone_number").val()),
        email: $("#email").val().trim().toLowerCase(),
        department: $("#department").val(),
        password: $("#password").val(),
        passwordConfirm: $("#passwordConfirm").val()
    };

    try {
        const res = await fetch(`${URL_LOCAL}/api/collections/${USERS}/records`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(newUserData)
        });

        const data = await res.json();
        if (!res.ok) {
            // Lỗi từng field từ PocketBase (VD trùng email / VH Code / ID nhân viên)
            const FIELD_LABELS = {
                employee_id: "ID nhân viên", employee_name: "Họ tên", vh_code: "VH Code",
                phone_number: "Số điện thoại", email: "Email", department: "Bộ phận",
                password: "Mật khẩu", passwordConfirm: "Xác nhận mật khẩu"
            };
            const details = Object.entries(data?.data || {})
                .map(([key, value]) => `${FIELD_LABELS[key] || key}: ${/unique/i.test(value?.code || "") ? "đã được dùng" : (value?.message || "không hợp lệ")}`);
            throw new Error(details.length ? details.join("; ") : (data.message || "Tạo tài khoản thất bại"));
        }

        Swal.fire({
            icon: "success",
            title: "Thành công",
            text: "Đăng ký tài khoản thành công",
            confirmButtonText: "OK"
        }).then((result) => {

            if (result.isConfirmed) {

                Swal.showLoading();

                setTimeout(() => {
                    window.location.href =
                        "login.html";
                }, 1000);
            }
        });
    } catch (error) {
        Swal.fire({
            icon: "error",
            title: "Lỗi",
            text: error.message,
            showConfirmButton: true

            // Ở đây có thể thêm tính năng, khi nhấn button "OK" thì sẽ reset toàn bộ các field input ở form
        });
    }
}

$(document).ready(function () {
    setupTouchEvents();
    validateForm();
});

$("#register-btn").on("click", function () {
    registerNewUser();
});