

const gmailProvider = require("../emailProviders/gmailProvider");

const sendPasswordResetEmail = async ({ to, resetUrl }) => {
    try {
        if (!to || !resetUrl) {
            throw new Error("Recipient and reset URL are required.");
        }

        const html = `
            <div style="font-family: Arial, sans-serif; direction: rtl; text-align: right;">
                <h2>بازیابی رمز عبور</h2>

                <p>درخواست بازیابی رمز عبور برای حساب کاربری شما ثبت شده است.</p>

                <p>برای انتخاب رمز عبور جدید روی لینک زیر کلیک کنید:</p>

                <a href="${resetUrl}"
                   style="display: inline-block; padding: 12px 20px;
                   background-color: #2563eb; color: white;
                   text-decoration: none; border-radius: 6px;">
                    بازیابی رمز عبور
                </a>

                <p>این لینک فقط ۱۵ دقیقه اعتبار دارد.</p>

                <p>اگر شما این درخواست را ثبت نکرده‌اید، این ایمیل را نادیده بگیرید.</p>

                <hr>

                <p>تیم CodeStart Academy</p>
            </div>
        `;

        const result = await gmailProvider.sendEmail({
            to,
            subject: "بازیابی رمز عبور | CodeStart Academy",
            html
        });

        return result;

    } catch (error) {
        console.error("Password reset email error:", error.message);
        throw error;
    }
};

module.exports = {
    sendPasswordResetEmail
};


