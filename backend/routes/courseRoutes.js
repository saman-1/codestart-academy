
const express = require("express");
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const router = express.Router();

// دریافت دوره‌های مدرس یا تمام دوره‌ها برای Founder
router.get(
    "/my-courses",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const userId = req.user.id;
            const userRole = req.user.role;

            let sql = `
                SELECT
                    courses.id,
                    courses.title,
                    courses.description,
                    courses.price,
                    courses.thumbnail,
                    courses.teacher_id,
                    users.name AS teacher_name,
                    courses.created_at,
                    courses.category_id,
                    categories.name AS category_name,
                    categories.slug AS category_slug
                FROM courses
                INNER JOIN users
                    ON courses.teacher_id = users.id
                LEFT JOIN categories
                    ON courses.category_id = categories.id
            `;

            let values = [];

            if (userRole !== "founder") {
                sql += " WHERE courses.teacher_id = ?";
                values.push(userId);
            }

            sql += " ORDER BY courses.created_at DESC";

            const [courses] = await db.query(sql, values);

            return res.status(200).json({
                status: "success",
                count: courses.length,
                courses
            });

        } catch (error) {
            console.error("Get my courses error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت دوره‌ها رخ داد."
            });
        }
    }
);


router.get("/", async (req, res) => {
    try {
        const {
            search,
            category_id,
            minPrice,
            maxPrice,
            sortBy = "created_at",
            order = "DESC",
            page = "1",
            limit = "10"
        } = req.query;

        // اعتبارسنجی شماره صفحه
        const pageNumber = Number(page);
        const limitNumber = Number(limit);

        if (
            !Number.isSafeInteger(pageNumber) ||
            pageNumber <= 0 ||
            !Number.isSafeInteger(limitNumber) ||
            limitNumber <= 0 ||
            limitNumber > 100
        ) {
            return res.status(400).json({
                status: "error",
                message: "شماره صفحه یا تعداد نتایج معتبر نیست."
            });
        }

        // اعتبارسنجی قیمت‌ها
        if (
            minPrice !== undefined &&
            (
                typeof minPrice !== "string" || minPrice.trim() === "" ||
                !Number.isFinite(Number(minPrice)) ||
                Number(minPrice) < 0
            )
        ) {
            return res.status(400).json({
                status: "error",
                message: "حداقل قیمت معتبر نیست."
            });
        }

        if (
            maxPrice !== undefined &&
            (
                typeof maxPrice !== "string" || maxPrice.trim() === "" ||
                !Number.isFinite(Number(maxPrice)) ||
                Number(maxPrice) < 0
            )
        ) {
            return res.status(400).json({
                status: "error",
                message: "حداکثر قیمت معتبر نیست."
            });
        }

        if (
            minPrice !== undefined &&
            maxPrice !== undefined &&
            Number(minPrice) > Number(maxPrice)
        ) {
            return res.status(400).json({
                status: "error",
                message: "حداقل قیمت نمی‌تواند بیشتر از حداکثر قیمت باشد."
            });
        }

        // اعتبارسنجی شناسه دسته‌بندی
        if (
            category_id !== undefined &&
            (
                typeof category_id !== "string" ||
                !/^[1-9]\d*$/.test(category_id) ||
                !Number.isSafeInteger(Number(category_id))
            )
        ) {
            return res.status(400).json({
                status: "error",
                message: "شناسه دسته‌بندی معتبر نیست."
            });
        }

        // ستون‌های مجاز برای مرتب‌سازی
        const allowedSortColumns = [
            "created_at",
            "price",
            "title"
        ];

        if (!allowedSortColumns.includes(sortBy)) {
            return res.status(400).json({
                status: "error",
                message: "فیلد مرتب‌سازی معتبر نیست."
            });
        }

        const sortOrder = order.toUpperCase();

        if (!["ASC", "DESC"].includes(sortOrder)) {
            return res.status(400).json({
                status: "error",
                message: "ترتیب مرتب‌سازی معتبر نیست."
            });
        }

        // ساخت شرط‌های جستجو و فیلتر
        let whereConditions = [];
        let values = [];

        if (search !== undefined) {
            if (typeof search !== "string") {
                return res.status(400).json({
                    status: "error",
                    message: "عبارت جستجو باید متنی باشد."
                });
            }

            const searchTerm = search.trim();

            if (searchTerm) {
                whereConditions.push(
                    "(courses.title LIKE ? OR courses.description LIKE ?)"
                );

                values.push(`%${searchTerm}%`, `%${searchTerm}%`);
            }
        }

        if (minPrice !== undefined) {
            whereConditions.push("courses.price >= ?");
            values.push(Number(minPrice));
        }

        if (maxPrice !== undefined) {
            whereConditions.push("courses.price <= ?");
            values.push(Number(maxPrice));
        }

        if (category_id !== undefined) {
            whereConditions.push("courses.category_id = ?");
            values.push(Number(category_id));
        }

        const whereClause = whereConditions.length
            ? `WHERE ${whereConditions.join(" AND ")}`
            : "";

        // دریافت تعداد کل دوره‌های منطبق
        const countSql = `
            SELECT COUNT(*) AS total
            FROM courses
            ${whereClause}
        `;

        const [countResult] = await db.query(countSql, values);

        const total = Number(countResult[0].total);

        // محاسبه صفحه‌بندی
        const offset = (pageNumber - 1) * limitNumber;

        if (!Number.isSafeInteger(offset)) {
            return res.status(400).json({
                status: "error",
                message: "شماره صفحه بیش از حد بزرگ است."
            });
        }

        // دریافت دوره‌ها
        const sql = `
            SELECT
                courses.id,
                courses.title,
                courses.description,
                courses.price,
                courses.thumbnail,
                courses.teacher_id,
                users.name AS teacher_name,
                courses.created_at,
                categories.name AS category_name,
                categories.slug AS category_slug
            FROM courses
            INNER JOIN users
                ON courses.teacher_id = users.id
            LEFT JOIN categories
                ON courses.category_id = categories.id
            ${whereClause}
            ORDER BY courses.${sortBy} ${sortOrder}, courses.id ASC
            LIMIT ? OFFSET ?
        `;

        const [courses] = await db.query(
            sql,
            [...values, limitNumber, offset]
        );

        return res.status(200).json({
            status: "success",
            pagination: {
                total,
                page: pageNumber,
                limit: limitNumber,
                total_pages: Math.ceil(total / limitNumber)
            },
            count: courses.length,
            courses
        });

    } catch (error) {
        console.error("Get courses error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام دریافت دوره‌ها رخ داد."
        });
    }
});


router.post(
    "/",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const title = req.body.title;
            const description = req.body.description;
            const price = req.body.price;
            const thumbnail = req.body.thumbnail;
            const teacherId = req.user.id;
            const categoryId = req.body.category_id ?? null;

            if (typeof title !== "string" || !title.trim()) {
                return res.status(400).json({
                    status: "error",
                    message: "عنوان دوره الزامی است."
                });
            }

            if (
                price === undefined ||
                price === null ||
                price === "" ||
                !Number.isFinite(Number(price)) ||
                Number(price) < 0
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "قیمت دوره باید یک عدد معتبر و غیرمنفی باشد."
                });
            }

            if (
                description !== undefined &&
                description !== null &&
                typeof description !== "string"
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "توضیحات دوره باید متنی باشد."
                });
            }

            if (
                thumbnail !== undefined &&
                thumbnail !== null &&
                typeof thumbnail !== "string"
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "آدرس تصویر دوره باید متنی باشد."
                });
            }

            // اعتبارسنجی شناسه دسته‌بندی
            if (
                categoryId !== null &&
                (!Number.isSafeInteger(categoryId) || categoryId <= 0)
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دسته‌بندی معتبر نیست."
                });
            }

            // بررسی وجود دسته‌بندی
            if (categoryId !== null) {
                const [categories] = await db.query(
                    "SELECT id FROM categories WHERE id = ?",
                    [categoryId]
                );

                if (categories.length === 0) {
                    return res.status(404).json({
                        status: "error",
                        message: "دسته‌بندی موردنظر پیدا نشد."
                    });
                }
            }

            const sql = `
                INSERT INTO courses
                (title, description, price, thumbnail, teacher_id, category_id)
                VALUES (?, ?, ?, ?, ?, ?)
            `;

            const values = [
                title.trim(),
                description?.trim() || null,
                Number(price),
                thumbnail?.trim() || null,
                teacherId,
                categoryId
            ];

            const [result] = await db.query(sql, values);

            return res.status(201).json({
                status: "success",
                message: "دوره با موفقیت ایجاد شد.",
                course: {
                    id: result.insertId,
                    title: title.trim(),
                    description: description?.trim() || null,
                    price: Number(price),
                    thumbnail: thumbnail?.trim() || null,
                    teacher_id: teacherId,
                    category_id: categoryId
                }
            });
        } catch (error) {
            console.error("Create course error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام ایجاد دوره رخ داد."
            });
        }

    } 
    
);


router.get("/:id", async (req, res) => {
    try {
        const courseId = req.params.id;

        const sql = `
            SELECT
                courses.id,
                courses.title,
                courses.description,
                courses.price,
                courses.thumbnail,
                courses.teacher_id,
                courses.category_id,
                users.name AS teacher_name,
                courses.created_at,
                categories.name AS category_name,
                categories.slug AS category_slug
            FROM courses
            INNER JOIN users
                ON courses.teacher_id = users.id
            LEFT JOIN categories
                ON courses.category_id = categories.id
            WHERE courses.id = ?
        `;

        const [courses] = await db.query(sql, [courseId]);

        if (courses.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "دوره‌ای با این شناسه پیدا نشد."
            });
        }

        return res.status(200).json({
            status: "success",
            course: {
                ...courses[0],
                category: courses[0].category_id === null
                    ? null
                    : {
                        id: courses[0].category_id,
                        name: courses[0].category_name,
                        slug: courses[0].category_slug
                    }
            }
        });

    } catch (error) {
        console.error("Get course by ID error:", error.message);

        return res.status(500).json({
            status: "error",
            message: "خطایی هنگام دریافت اطلاعات دوره رخ داد."
        });
    }
});


router.put(
    "/:id",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {

        try {

            const courseId = Number(req.params.id);

            if (!Number.isSafeInteger(courseId) || courseId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            const userId = req.user.id;
            const userRole = req.user.role;

            const sql = `
                SELECT id, teacher_id
                FROM courses
                WHERE id = ?
            `;

            const [courses] = await db.query(sql, [courseId]);

            if (courses.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "دوره‌ای با این شناسه پیدا نشد."
                });
            }

            if (
                userRole !== "founder" &&
                courses[0].teacher_id !== userId
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه ویرایش این دوره را ندارید."
                });
            }

            const title = req.body.title;
            const description = req.body.description;
            const price = req.body.price;
            const thumbnail = req.body.thumbnail;
            const categoryId = req.body.category_id ?? null;

            if (typeof title !== "string" || !title.trim()) {
                return res.status(400).json({
                    status: "error",
                    message: "عنوان دوره الزامی است."
                });
            }

            if (
                price === undefined ||
                price === null ||
                price === "" ||
                !Number.isFinite(Number(price)) ||
                Number(price) < 0
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "قیمت دوره باید یک عدد معتبر و غیرمنفی باشد."
                });
            }

            if (
                description !== undefined &&
                description !== null &&
                typeof description !== "string"
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "توضیحات دوره باید متنی باشد."
                });
            }

            if (
                thumbnail !== undefined &&
                thumbnail !== null &&
                typeof thumbnail !== "string"
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "آدرس تصویر دوره باید متنی باشد."
                });
            }

            // اعتبارسنجی شناسه دسته‌بندی
            if (
                categoryId !== null &&
                (!Number.isSafeInteger(categoryId) || categoryId <= 0)
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دسته‌بندی معتبر نیست."
                });
            }

            // بررسی وجود دسته‌بندی
            if (categoryId !== null) {
                const [categories] = await db.query(
                    "SELECT id FROM categories WHERE id = ?",
                    [categoryId]
                );

                if (categories.length === 0) {
                    return res.status(404).json({
                        status: "error",
                        message: "دسته‌بندی موردنظر پیدا نشد."
                    });
                }
            }

            const cleanDescription =
                description === undefined || description === null
                    ? null
                    : description.trim();

            const cleanThumbnail =
                thumbnail === undefined || thumbnail === null
                    ? null
                    : thumbnail.trim();


            const updateSql = `
                UPDATE courses
                SET
                    title = ?,
                    description = ?,
                    price = ?,
                    thumbnail = ?,
                    category_id = ?
                WHERE id = ?
            `;

            const values = [
                title.trim(),
                cleanDescription,
                Number(price),
                cleanThumbnail,
                categoryId,
                courseId
            ];


            const [result] = await db.query(updateSql, values);


            return res.status(200).json({
                status: "success",
                message: "دوره با موفقیت ویرایش شد."
            });

        } catch (error) {
            console.error("Update course error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام ویرایش دوره رخ داد."
            });
        }

    }
);

// حذف دوره توسط معلم یا موسس
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {

        try {

            const courseId = Number(req.params.id);

            if (!Number.isSafeInteger(courseId) || courseId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            const userId = req.user.id;
            const userRole = req.user.role;

            const sql = `
                SELECT id, teacher_id
                FROM courses
                WHERE id = ?
            `;

            const [courses] = await db.query(sql, [courseId]);

            if (courses.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "دوره‌ای با این شناسه پیدا نشد."
                });
            }

            if (
                userRole !== "founder" &&
                courses[0].teacher_id !== userId
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه حذف این دوره را ندارید."
                });
            }

            const deleteSql = `
                DELETE FROM courses
                WHERE id = ?
            `;

            const [result] = await db.query(deleteSql, [courseId]);

            return res.status(200).json({
                status: "success",
                message: "دوره با موفقیت حذف شد."
            });

        } catch (error) {
            console.error("Delete course error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام حذف دوره رخ داد."
            });
        }
    }
);

// دریافت فهرست دانشجویان ثبت‌نام‌شده در یک دوره
router.get(
    "/:id/students",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {

        try {
            const courseId = Number(req.params.id);
            const userId = req.user.id;
            const userRole = req.user.role;

            if (!Number.isInteger(courseId) || courseId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            // بررسی اینکه دوره وجود دارد و کاربر اجازه دسترسی به آن را دارد
            const [courses] = await db.query(
                "SELECT id, teacher_id FROM courses WHERE id = ?",
                [courseId]
            );

            if (courses.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "دوره‌ای با این شناسه پیدا نشد."
                });
            }

            // بررسی اینکه کاربر معلم دوره یا موسس است
            if (
                userRole !== "founder" &&
                Number(courses[0].teacher_id) !== Number(userId)
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه مشاهده دانشجویان این دوره را ندارید."
                });
            }

            // دریافت فهرست دانشجویان ثبت‌نام‌شده در دوره
            const sql = `
                SELECT
                    users.id,
                    users.name,
                    users.email,
                    enrollments.enrolled_at
                FROM enrollments
                INNER JOIN users
                    ON enrollments.student_id = users.id
                WHERE enrollments.course_id = ?
                ORDER BY enrollments.enrolled_at DESC
            `;

            const [students] = await db.query(sql, [courseId]);

            return res.status(200).json({
                status: "success",
                course_id: courseId,
                count: students.length,
                students
            });

            // ادامه کد را در مرحله بعد اضافه می‌کنیم

        } catch (error) {
            console.error("Get course students error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت فهرست دانشجویان رخ داد."
            });
        }
    }
);

module.exports = router;
