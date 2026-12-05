
const express = require("express");
const db = require("../config/db");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");
const { rateLimit } = require("express-rate-limit");

const router = express.Router();

const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 دقیقه
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
        message: "تعداد درخواست‌های بازیابی رمز عبور بیش از حد مجاز است. لطفاً ۱۵ دقیقه دیگر تلاش کنید."
    }
});

// فراموشی رمز عبور
router.post("/forgot-password", forgotPasswordLimiter, async (req, res) => {
    try {
        const { email } = req.body;

        // Validate email
        if (!email || typeof email !== "string") {
            return res.status(400).json({
                message: "لطفاً ایمیل معتبر وارد کنید."
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(normalizedEmail)) {
            return res.status(400).json({
                message: "فرمت ایمیل معتبر نیست."
            });
        }

        // Find user
        const [users] = await db.execute(
            "SELECT id, email FROM users WHERE email = ?",
            [normalizedEmail]
        );

        // Same response for existing and non-existing emails
        const successResponse = {
            message: "اگر حساب کاربری با این ایمیل وجود داشته باشد، لینک بازیابی رمز عبور برای شما ارسال خواهد شد."
        };

        if (users.length === 0) {
            return res.status(200).json(successResponse);
        }

        const user = users[0];

        // Generate secure random token
        const resetToken = crypto.randomBytes(32).toString("hex");

        // Hash token before storing it
        const tokenHash = crypto
            .createHash("sha256")
            .update(resetToken)
            .digest("hex");

        // Token expiration: 15 minutes
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

        // Invalidate previous unused reset tokens
        await db.execute(
            `UPDATE password_resets
             SET used_at = CURRENT_TIMESTAMP
             WHERE user_id = ?
             AND used_at IS NULL`,
            [user.id]
        );

        // Store hashed token
        await db.execute(
            `INSERT INTO password_resets
             (user_id, token_hash, expires_at)
             VALUES (?, ?, ?)`,
            [user.id, tokenHash, expiresAt]
        );

        // Send password reset email
        const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${resetToken}`;

        if (process.env.NODE_ENV === "development") {
            // Development mode: display reset URL in terminal
            console.log("Password reset URL:", resetUrl);
        } else {
            try {
                const { sendPasswordResetEmail } = require("../services/emailService");

                await sendPasswordResetEmail({
                    to: user.email,
                    resetUrl
                });

            } catch (emailError) {

                // Invalidate the generated reset token
                await db.execute(
                    `UPDATE password_resets
                    SET used_at = CURRENT_TIMESTAMP
                    WHERE token_hash = ?
                    AND used_at IS NULL`,
                    [tokenHash]
                );

                throw emailError;
            }
        }


        return res.status(200).json(successResponse);

    } catch (error) {
        console.error("Forgot password error:", error);

        return res.status(500).json({
            message: "خطایی در پردازش درخواست بازیابی رمز عبور رخ داد."
        });
    }
});

// بازیابی رمز عبور
router.post("/reset-password", async (req, res) => {
    let connection;
    let transactionStarted = false;

    try {
        const { token, newPassword } = req.body;

        // Validate inputs
        if (
            typeof token !== "string" ||
            typeof newPassword !== "string" ||
            !token ||
            !newPassword
        ) {
            return res.status(400).json({
                message: "توکن و رمز عبور جدید الزامی هستند."
            });
        }

        if (!/^[a-f0-9]{64}$/i.test(token)) {
            return res.status(400).json({
                message: "لینک بازیابی نامعتبر یا منقضی شده است."
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                message: "رمز عبور جدید باید حداقل ۸ کاراکتر باشد."
            });
        }

        // Hash the received token
        const tokenHash = crypto
            .createHash("sha256")
            .update(token)
            .digest("hex");

        // Get a database connection
        connection = await db.getConnection();

        // Start transaction
        await connection.beginTransaction();
        transactionStarted = true;

        // Find a valid and unused reset token
        const [resetRecords] = await connection.execute(
            `SELECT id, user_id
             FROM password_resets
             WHERE token_hash = ?
             AND used_at IS NULL
             AND expires_at > CURRENT_TIMESTAMP
             LIMIT 1
             FOR UPDATE`,
            [tokenHash]
        );

        if (resetRecords.length === 0) {
            await connection.rollback();
            transactionStarted = false;

            return res.status(400).json({
                message: "لینک بازیابی نامعتبر یا منقضی شده است."
            });
        }

        const resetRecord = resetRecords[0];

        // Hash the new password
        const hashedPassword = await bcrypt.hash(newPassword, 10);

        // Update user password
        await connection.execute(
            "UPDATE users SET password = ? WHERE id = ?",
            [hashedPassword, resetRecord.user_id]
        );

        // Invalidate all unused reset tokens for this user
        await connection.execute(
            `UPDATE password_resets
             SET used_at = CURRENT_TIMESTAMP
             WHERE user_id = ?
             AND used_at IS NULL`,
            [resetRecord.user_id]
        );

        // Commit transaction
        await connection.commit();
        transactionStarted = false;

        return res.status(200).json({
            message: "رمز عبور شما با موفقیت تغییر کرد."
        });

    } catch (error) {
        if (connection && transactionStarted) {
            await connection.rollback();
        }

        console.error("Reset password error:", error);

        return res.status(500).json({
            message: "خطایی در تغییر رمز عبور رخ داد."
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});


// ثبت نام کاربر
router.post("/register", async (req, res) => {
    
    try {

        
        const body = req.body ?? {};

        if (
            typeof body.name !== "string" ||
            typeof body.email !== "string" ||
            typeof body.password !== "string"
        ) {
            return res.status(400).json({
                status: "error",
                message: "اطلاعات ورودی معتبر نیستند!"
            });
        }

        const name = body.name.trim();
        const email = body.email.trim();
        const password = body.password;


        // empty fields
        if (!name || !email || !password) {
            return res.status(400).json({
                status: "error",
                message: "تمام فیلدها الزامی هستند!"
            });
        }

        // email checker
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                status: "error",
                message: "لطفاً یک ایمیل معتبر وارد کنید!"
            });
        }

        // password checker
        if (password.length < 8) {
            return res.status(400).json({
                status: "error",
                message: "رمز عبور باید حداقل ۸ کاراکتر باشد!"
            });
        }


        const hashedPassword = await bcrypt.hash(password, 10);
        const sql = "INSERT INTO users (name, email, password) VALUES (?, ?, ?)";

        const [result] = await db.query(sql, [name, email, hashedPassword]);

        return res.status(201).json({
            status: "success",
            message: "ثبت‌نام با موفقیت انجام شد!",
            user: {
                id: result.insertId,
                name,
                email,
                role: "student"
            }
        });

    } catch (error) {

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                message: "این ایمیل قبلاً ثبت‌نام شده است!"
            });
        }
        
        console.error("Registration error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام ثبت‌نام رخ داد."
        });
    }

});

// ورود کاربر
router.post("/login", async (req, res) => {

    try {

        
        const body = req.body ?? {};

        if (
            typeof body.email !== "string" ||
            typeof body.password !== "string"
        ) {
            return res.status(400).json({
                status: "error",
                message: "ایمیل یا رمز عبور معتبر نیست!"
            });
        }

        const email = body.email.trim();
        const password = body.password;


        if (!email || !password) {
            return res.status(400).json({
                status: "error",
                message: "ایمیل و رمز عبور الزامی هستند!"
            });
        }

        const sql = "SELECT * FROM users WHERE email = ?";
        const [users] = await db.query(sql, [email]);

        if (users.length === 0) {
            return res.status(401).json({
                status: "error",
                message: "ایمیل یا رمز عبور اشتباه است!"
            });
        }

        const user = users[0];

        const isPasswordValid = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordValid) {
            return res.status(401).json({
                status: "error",
                message: "ایمیل یا رمز عبور اشتباه است!"
            });
        }

        const token = jwt.sign(
            {
                id: user.id,
                role: user.role
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "1h"
            }
        );

        return res.status(200).json({
            status: "success",
            message: "ورود با موفقیت انجام شد!",
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        console.error("Login error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام ورود رخ داد."
        });
    }

});

// پروفایل کاربر
router.get("/profile", authMiddleware, async (req, res) => {

    try {

        const sql = `
            SELECT id, name, email, role, created_at
            FROM users
            WHERE id = ?
        `;

        const [users] = await db.query(sql, [req.user.id]);

        if (users.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "کاربر موردنظر پیدا نشد."
            });
        }

        return res.status(200).json({
            status: "success",
            message: "اطلاعات پروفایل با موفقیت دریافت شد.",
            user: users[0]
        });

    } catch (error) {

        console.error("Get profile error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام دریافت اطلاعات پروفایل رخ داد."
        });

    }

});

// ویرایش نام و ایمیل کاربر
router.patch("/profile", authMiddleware, async (req, res) => {

    try {

        const body = req.body ?? {};

        if (
            typeof body.name !== "string" ||
            typeof body.email !== "string"
        ) {
            return res.status(400).json({
                status: "error",
                message: "نام یا ایمیل معتبر نیست!"
            });
        }

        const name = body.name.trim();
        const email = body.email.trim();

        if (!name || !email) {
            return res.status(400).json({
                status: "error",
                message: "نام و ایمیل الزامی هستند!"
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(email)) {
            return res.status(400).json({
                status: "error",
                message: "لطفاً یک ایمیل معتبر وارد کنید!"
            });
        }

        const sql = `
            UPDATE users
            SET name = ?, email = ?
            WHERE id = ?
        `;

        const [result] = await db.query(sql, [
            name,
            email,
            req.user.id
        ]);

        if (result.affectedRows === 0) {
            return res.status(404).json({
                status: "error",
                message: "کاربر موردنظر پیدا نشد."
            });
        }

        return res.status(200).json({
            status: "success",
            message: "پروفایل با موفقیت ویرایش شد."
        });

    } catch (error) {

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                status: "error",
                message: "این ایمیل قبلاً توسط کاربر دیگری ثبت شده است."
            });
        }

        console.error("Update profile error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام ویرایش پروفایل رخ داد."
        });

    }

});

// تغییر رمز عبور کاربر
router.patch("/change-password", authMiddleware, async (req, res) => {

    try {

        const body = req.body ?? {};

        if (
            typeof body.currentPassword !== "string" ||
            typeof body.newPassword !== "string"
        ) {
            return res.status(400).json({
                status: "error",
                message: "اطلاعات رمز عبور معتبر نیست!"
            });
        }

        const currentPassword = body.currentPassword;
        const newPassword = body.newPassword;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                status: "error",
                message: "رمز عبور فعلی و جدید الزامی هستند!"
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                status: "error",
                message: "رمز عبور جدید باید حداقل ۸ کاراکتر باشد!"
            });
        }

        const sql = `
            SELECT password
            FROM users
            WHERE id = ?
        `;

        const [users] = await db.query(sql, [req.user.id]);

        if (users.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "کاربر موردنظر پیدا نشد."
            });
        }

        const isPasswordValid = await bcrypt.compare(
            currentPassword,
            users[0].password
        );

        if (!isPasswordValid) {
            return res.status(401).json({
                status: "error",
                message: "رمز عبور فعلی اشتباه است!"
            });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({
                status: "error",
                message: "رمز عبور جدید نباید با رمز فعلی یکسان باشد."
            });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await db.query(
            "UPDATE users SET password = ? WHERE id = ?",
            [hashedPassword, req.user.id]
        );

        // باطل کردن تمام توکن‌های بازیابی رمز عبور استفاده نشده برای این کاربر
        await db.query(
            `UPDATE password_resets
            SET used_at = CURRENT_TIMESTAMP
            WHERE user_id = ?
            AND used_at IS NULL`,
            [req.user.id]
        );

        return res.status(200).json({
            status: "success",
            message: "رمز عبور با موفقیت تغییر کرد."
        });

    } catch (error) {

        console.error("Change password error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام تغییر رمز عبور رخ داد."
        });

    }

});

// پنل کاربری مدرس
router.get(
    "/teacher-panel",
    authMiddleware,
    roleMiddleware("teacher"),
    (req, res) => {
        return res.status(200).json({
            status: "success",
            message: "به پنل معلم خوش آمدید!",
            user: req.user
        });
    }
);

// پنل کاربری موسس
router.get(
    "/founder-panel",
    authMiddleware,
    roleMiddleware("founder"),
    (req, res) => {
        return res.status(200).json({
            status: "success",
            message: "به پنل مدیریت بنیان‌گذار خوش آمدید!",
            user: req.user
        });
    }
);

// گرفتن لیست کاربران
router.get(
    "/",
    authMiddleware,
    roleMiddleware("founder"),
    async (req, res) => {
        try {
            const sql = `
                SELECT id, name, email, role, created_at
                FROM users
                ORDER BY created_at DESC
            `;

            const [users] = await db.query(sql);

            return res.status(200).json({
                status: "success",
                message: "فهرست کاربران با موفقیت دریافت شد.",
                count: users.length,
                users
            });

        } catch (error) {
            console.error("Get users error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت فهرست کاربران رخ داد."
            });
        }
    }
);

// دریافت اطلاعات کاربران
router.get(
    "/:id",
    authMiddleware,
    roleMiddleware("founder"),
    async (req, res) => {
        try {
            const userId = req.params.id;

            const sql = `
                SELECT id, name, email, role, created_at
                FROM users
                WHERE id = ?
            `;

            const [users] = await db.query(sql, [userId]);

            if (users.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "کاربر موردنظر پیدا نشد."
                });
            }

            return res.status(200).json({
                status: "success",
                message: "اطلاعات کاربر با موفقیت دریافت شد.",
                user: users[0]
            });

        } catch (error) {
            console.error("Get user error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت اطلاعات کاربر رخ داد."
            });
        }
    }
);

// ویرایش کاربر
router.put(
    "/:id",
    authMiddleware,
    roleMiddleware("founder"),
    async (req, res) => {
        try {

            const body = req.body ?? {};

            if (
                typeof body.name !== "string" ||
                typeof body.email !== "string"
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "نام یا ایمیل معتبر نیست!"
                });
            }

            
            const userId = Number(req.params.id);
            const name = body.name.trim();
            const email = body.email.trim();


            if (!Number.isInteger(userId) || userId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه کاربر معتبر نیست!"
                });
            }

            if (!name || !email) {
                return res.status(400).json({
                    status: "error",
                    message: "نام و ایمیل الزامی هستند!"
                });
            }

            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

            if (!emailRegex.test(email)) {
                return res.status(400).json({
                    status: "error",
                    message: "لطفاً یک ایمیل معتبر وارد کنید!"
                });
            }

            const sql = `
                UPDATE users
                SET name = ?, email = ?
                WHERE id = ?
            `;

            const [result] = await db.query(sql, [
                name,
                email,
                userId
            ]);

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "کاربر موردنظر پیدا نشد."
                });
            }

            return res.status(200).json({
                status: "success",
                message: "اطلاعات کاربر با موفقیت ویرایش شد."
            });

        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    status: "error",
                    message: "این ایمیل قبلاً توسط کاربر دیگری ثبت شده است."
                });
            }

            console.error("Update user error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام ویرایش اطلاعات کاربر رخ داد."
            });
        }
    }
);

// حذف کاربر
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("founder"),
    async (req, res) => {
        let connection;
        let transactionStarted = false;
        try {
            const userId = Number(req.params.id);

            if (!Number.isInteger(userId) || userId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه کاربر معتبر نیست!"
                });
            }

            // do not let founder delete his account
            if (Number(userId) === Number(req.user.id)) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه حذف حساب کاربری خودتان را ندارید."
                });
            }

            connection = await db.getConnection();

            await connection.beginTransaction();

            transactionStarted = true;

            // do not let delete last founder
            const [users] = await connection.query(
                "SELECT role FROM users WHERE id = ? FOR UPDATE",
                [userId]
            );

            if (users.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "کاربر موردنظر پیدا نشد."
                });
            }

            if (users[0].role === "founder") {
                const [founders] = await connection.query(
                    "SELECT id FROM users WHERE role = 'founder' FOR UPDATE"
                );

                if (founders.length <= 1) {
                    return res.status(403).json({
                        status: "error",
                        message: "حذف آخرین حساب Founder مجاز نیست."
                    });
                }
            }

            const sql = "DELETE FROM users WHERE id = ?";

            const [result] = await connection.query(sql, [userId]);

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "کاربر موردنظر پیدا نشد."
                });
            }

            await connection.commit();
            transactionStarted = false;

            return res.status(200).json({
                status: "success",
                message: "کاربر با موفقیت حذف شد."
            });

        } catch (error) {
            console.error("Delete user error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام حذف کاربر رخ داد."
            });
        } finally {
            if (connection) {
                try {
                    if (transactionStarted) {
                        await connection.rollback();
                    }
                } catch (rollbackError) {
                    console.error("Rollback error:", rollbackError.message);
                } finally {
                    connection.release();
                }
            }
        }
    }
);

module.exports = router;
