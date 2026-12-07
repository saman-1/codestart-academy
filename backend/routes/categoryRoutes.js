
const express = require("express");
const router = express.Router();
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// دریافت فهرست دسته‌بندی‌ها
router.get("/", async (req, res) => {
    try {
        const [categories] = await db.query(
            `SELECT
                categories.id,
                categories.name,
                categories.slug,
                categories.description,
                categories.created_at,
                COUNT(courses.id) AS courses_count
            FROM categories
            LEFT JOIN courses
                ON categories.id = courses.category_id
            GROUP BY
                categories.id,
                categories.name,
                categories.slug,
                categories.description,
                categories.created_at
            ORDER BY categories.name ASC`
        );

        return res.status(200).json({
            message: "دسته‌بندی‌ها با موفقیت دریافت شدند.",
            categories
        });

    } catch (error) {
        console.error("Get Categories Error:", error);

        return res.status(500).json({
            message: "خطا در دریافت دسته‌بندی‌ها."
        });
    }
});

// ایجاد دسته‌بندی جدید
router.post("/", authMiddleware, roleMiddleware("founder"), async (req, res) => {
    try {
        const { name, slug, description } = req.body;

        if (
            typeof name !== "string" ||
            name.trim() === "" ||
            typeof slug !== "string" ||
            slug.trim() === ""
        ) {
            return res.status(400).json({
                message: "نام و شناسه دسته‌بندی الزامی هستند."
            });
        }

        if (name.trim().length > 100) {
            return res.status(400).json({
                message: "نام دسته‌بندی نباید بیشتر از ۱۰۰ کاراکتر باشد."
            });
        }

        if (slug.trim().length > 120) {
            return res.status(400).json({
                message: "Slug دسته‌بندی نباید بیشتر از ۱۲۰ کاراکتر باشد."
            });
        }

        if (!slugRegex.test(slug.trim())) {
            return res.status(400).json({
                message: "فرمت Slug معتبر نیست. فقط حروف انگلیسی کوچک، اعداد و خط تیره مجاز هستند."
            });
        }

        if (
            description !== undefined &&
            description !== null &&
            typeof description !== "string"
        ) {
            return res.status(400).json({
                message: "توضیحات دسته‌بندی باید یک متن معتبر باشد."
            });
        }

        const [result] = await db.query(
            `INSERT INTO categories (name, slug, description)
             VALUES (?, ?, ?)`,
            [
                name.trim(),
                slug.trim(),
                typeof description === "string"
                    ? description.trim() || null
                    : null
            ]
        );

        return res.status(201).json({
            message: "دسته‌بندی با موفقیت ایجاد شد.",
            categoryId: result.insertId
        });

    } catch (error) {
        console.error("Create Category Error:", error);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                message: "این Slug قبلاً ثبت شده است."
            });
        }

        return res.status(500).json({
            message: "خطا در ایجاد دسته‌بندی."
        });
    }
});

// دریافت جزئیات یک دسته‌بندی
router.get("/:id", async (req, res) => {
    try {
        const categoryId = Number(req.params.id);

        if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
            return res.status(400).json({
                message: "شناسه دسته‌بندی معتبر نیست."
            });
        }

        const [categories] = await db.query(
            `SELECT
                id,
                name,
                slug,
                description,
                created_at
            FROM categories
            WHERE id = ?`,
            [categoryId]
        );

        if (categories.length === 0) {
            return res.status(404).json({
                message: "دسته‌بندی موردنظر پیدا نشد."
            });
        }

        const [courses] = await db.query(
            `SELECT
                id,
                title,
                description,
                price,
                thumbnail,
                teacher_id,
                created_at
            FROM courses
            WHERE category_id = ?
            ORDER BY created_at DESC`,
            [categoryId]
        );

        return res.status(200).json({
            message: "اطلاعات دسته‌بندی با موفقیت دریافت شد.",
            category: {
                ...categories[0],
                courses_count: courses.length,
                courses
            }
        });

    } catch (error) {
        console.error("Get Category Error:", error);

        return res.status(500).json({
            message: "خطا در دریافت اطلاعات دسته‌بندی."
        });
    }
});

// ویرایش دسته‌بندی
router.put(
    "/:id",
    authMiddleware,
    roleMiddleware("founder"),
    async (req, res) => {
        try {
            const categoryId = Number(req.params.id);
            const { name, slug, description } = req.body;

            if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
                return res.status(400).json({
                    message: "شناسه دسته‌بندی معتبر نیست."
                });
            }

            if (
                typeof name !== "string" ||
                name.trim() === "" ||
                typeof slug !== "string" ||
                slug.trim() === ""
            ) {
                return res.status(400).json({
                    message: "نام و شناسه دسته‌بندی الزامی هستند."
                });
            }

            if (name.trim().length > 100) {
                return res.status(400).json({
                    message: "نام دسته‌بندی نباید بیشتر از ۱۰۰ کاراکتر باشد."
                });
            }

            if (slug.trim().length > 120) {
                return res.status(400).json({
                    message: "Slug دسته‌بندی نباید بیشتر از ۱۲۰ کاراکتر باشد."
                });
            }

            if (!slugRegex.test(slug.trim())) {
                return res.status(400).json({
                    message: "فرمت Slug معتبر نیست. فقط حروف انگلیسی کوچک، اعداد و خط تیره مجاز هستند."
                });
            }

            if (
                description !== undefined &&
                description !== null &&
                typeof description !== "string"
            ) {
                return res.status(400).json({
                    message: "توضیحات دسته‌بندی باید یک متن معتبر باشد."
                });
            }

            const [categories] = await db.query(
                "SELECT id, description FROM categories WHERE id = ?",
                [categoryId]
            );

            if (categories.length === 0) {
                return res.status(404).json({
                    message: "دسته‌بندی موردنظر پیدا نشد."
                });
            }

            await db.query(
                `UPDATE categories
                 SET name = ?, slug = ?, description = ?
                 WHERE id = ?`,
                [
                    name.trim(),
                    slug.trim(),
                    description === undefined
                        ? categories[0].description
                        : typeof description === "string"
                            ? description.trim() || null
                            : null,
                    categoryId
                ]
            );

            return res.status(200).json({
                message: "دسته‌بندی با موفقیت ویرایش شد."
            });

        } catch (error) {
            console.error("Update Category Error:", error);

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    message: "این Slug قبلاً ثبت شده است."
                });
            }

            return res.status(500).json({
                message: "خطا در ویرایش دسته‌بندی."
            });
        }
    }
);

// حذف دسته‌بندی
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("founder"),
    async (req, res) => {
        try {
            const categoryId = Number(req.params.id);

            if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
                return res.status(400).json({
                    message: "شناسه دسته‌بندی معتبر نیست."
                });
            }

            const [categories] = await db.query(
                "SELECT id FROM categories WHERE id = ?",
                [categoryId]
            );

            if (categories.length === 0) {
                return res.status(404).json({
                    message: "دسته‌بندی موردنظر پیدا نشد."
                });
            }

            await db.query(
                "DELETE FROM categories WHERE id = ?",
                [categoryId]
            );

            return res.status(200).json({
                message: "دسته‌بندی با موفقیت حذف شد."
            });

        } catch (error) {
            console.error("Delete Category Error:", error);

            return res.status(500).json({
                message: "خطا در حذف دسته‌بندی."
            });
        }
    }
);

module.exports = router;
