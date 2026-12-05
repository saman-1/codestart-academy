

const express = require("express");
const router = express.Router();

const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// ثبت نظر یا سؤال توسط دانشجو
router.post(
    "/",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const { lesson_id, content } = req.body || {};

            const lessonId = Number(lesson_id);
            const commentContent = typeof content === "string" ? content.trim() : "";

            // اعتبارسنجی شناسه درس
            if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه درس معتبر نیست."
                });
            }

            // اعتبارسنجی متن نظر
            if (!commentContent) {
                return res.status(400).json({
                    status: "error",
                    message: "متن نظر الزامی است."
                });
            }

            if (commentContent.length > 5000) {
                return res.status(400).json({
                    status: "error",
                    message: "متن نظر نباید بیشتر از ۵۰۰۰ کاراکتر باشد."
                });
            }

            // بررسی وجود درس و دریافت دوره مربوطه
            const [lessons] = await db.query(
                `SELECT lessons.id, chapters.course_id
                FROM lessons
                JOIN chapters ON lessons.chapter_id = chapters.id
                WHERE lessons.id = ?`,
                [lessonId]
            );

            if (lessons.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "درس موردنظر پیدا نشد."
                });
            }

            const courseId = lessons[0].course_id;

            // بررسی ثبت‌نام دانشجو در دوره
            const [enrollments] = await db.query(
                `SELECT id
                FROM enrollments
                WHERE student_id = ? AND course_id = ?`,
                [req.user.id, courseId]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در دوره مربوط به این درس ثبت‌نام نکرده‌اید."
                });
            }

            // ثبت نظر در دیتابیس
            const [result] = await db.query(
                `INSERT INTO comments
                (lesson_id, user_id, content, status)
                VALUES (?, ?, ?, ?)`,
                [lessonId, req.user.id, commentContent, "pending"]
            );

            return res.status(201).json({
                status: "success",
                message: "نظر شما با موفقیت ثبت شد.",
                comment: {
                    id: result.insertId,
                    lesson_id: lessonId,
                    user_id: req.user.id,
                    content: commentContent,
                    status: "pending"
                }
            });

        } catch (error) {
            console.error(error);

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

// دریافت نظرات یک درس همراه با پاسخ‌ها
router.get("/lesson/:lessonId", authMiddleware, async (req, res) => {
    try {
        const lessonId = Number(req.params.lessonId);

        if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "شناسه درس معتبر نیست."
            });
        }

        const page = Number(req.query.page ?? 1);
        const limit = Number(req.query.limit ?? 10);

        if (
            !Number.isSafeInteger(page) ||
            page <= 0 ||
            !Number.isSafeInteger(limit) ||
            limit <= 0 ||
            limit > 50
        ) {
            return res.status(400).json({
                status: "error",
                message: "شماره صفحه یا تعداد نظرات معتبر نیست."
            });
        }

        // بررسی وجود درس و دریافت اطلاعات دوره
        const [lessons] = await db.query(
            `SELECT lessons.id, chapters.course_id, courses.teacher_id
            FROM lessons
            JOIN chapters ON lessons.chapter_id = chapters.id
            JOIN courses ON chapters.course_id = courses.id
            WHERE lessons.id = ?`,
            [lessonId]
        );

        if (lessons.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "درس موردنظر پیدا نشد."
            });
        }

        const lesson = lessons[0];

        // بررسی دسترسی کاربر
        if (req.user.role === "student") {
            const [enrollments] = await db.query(
                `SELECT id
                FROM enrollments
                WHERE student_id = ? AND course_id = ?`,
                [req.user.id, lesson.course_id]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در دوره مربوط به این درس ثبت‌نام نکرده‌اید."
                });
            }
        }

        if (
            req.user.role === "teacher" &&
            Number(lesson.teacher_id) !== Number(req.user.id)
        ) {
            return res.status(403).json({
                status: "error",
                message: "شما اجازه مشاهده نظرات این درس را ندارید."
            });
        }

        const offset = (page - 1) * limit;

        if (!Number.isSafeInteger(offset)) {
            return res.status(400).json({
                status: "error",
                message: "شماره صفحه بیش از حد مجاز است."
            });
        }

        // دریافت تعداد نظرات اصلی
        const [countResult] = await db.query(
            `SELECT COUNT(*) AS total
            FROM comments
            WHERE lesson_id = ? AND parent_id IS NULL AND status = 'published'`,
            [lessonId]
        );

        const total = Number(countResult[0].total);

        // دریافت نظرات اصلی
        const [comments] = await db.query(
            `SELECT
                comments.id,
                comments.lesson_id,
                comments.user_id,
                users.name AS user_name,
                comments.content,
                comments.created_at,
                comments.updated_at
            FROM comments
            JOIN users ON comments.user_id = users.id
            WHERE comments.lesson_id = ?
            AND comments.parent_id IS NULL
            AND comments.status = 'published'
            ORDER BY comments.created_at ASC, comments.id ASC
            LIMIT ? OFFSET ?`,
            [lessonId, limit, offset]
        );

        // دریافت پاسخ‌های نظرات
        let replies = [];

        if (comments.length > 0) {
            const commentIds = comments.map(comment => comment.id);
            const placeholders = commentIds.map(() => "?").join(", ");

            const [replyRows] = await db.query(
                `SELECT
                    comments.id,
                    comments.lesson_id,
                    comments.user_id,
                    users.name AS user_name,
                    comments.parent_id,
                    comments.content,
                    comments.created_at,
                    comments.updated_at
                FROM comments
                JOIN users ON comments.user_id = users.id
                WHERE comments.parent_id IN (${placeholders})
                AND comments.status = 'published'
                ORDER BY comments.created_at ASC, comments.id ASC`,
                commentIds
            );

            replies = replyRows;
        }

        // ساخت ساختار درختی
        const commentsWithReplies = comments.map(comment => ({
            ...comment,
            replies: replies.filter(
                reply => Number(reply.parent_id) === Number(comment.id)
            )
        }));

        return res.status(200).json({
            status: "success",
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            },
            comments: commentsWithReplies
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            status: "error",
            message: "خطای داخلی سرور"
        });
    }
});

// تغییر وضعیت نظر توسط مدرس یا بنیان‌گذار
router.patch(
    "/:commentId/status",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {

            // دریافت شناسه نظر و وضعیت جدید
            const commentId = Number(req.params.commentId);
            const { status } = req.body || {};

            // اعتبارسنجی شناسه نظر
            if (!Number.isSafeInteger(commentId) || commentId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه نظر معتبر نیست."
                });
            }

            // اعتبارسنجی وضعیت
            const allowedStatuses = ["published", "hidden"];

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    status: "error",
                    message: "وضعیت درخواستی معتبر نیست."
                });
            }

            // دریافت اطلاعات نظر و دوره مربوط به آن
            const [comments] = await db.query(
                `SELECT
                    comments.id,
                    courses.teacher_id
                FROM comments
                JOIN lessons ON comments.lesson_id = lessons.id
                JOIN chapters ON lessons.chapter_id = chapters.id
                JOIN courses ON chapters.course_id = courses.id
                WHERE comments.id = ?`,
                [commentId]
            );

            // بررسی وجود نظر
            if (comments.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "نظر موردنظر پیدا نشد."
                });
            }

            // بررسی مالکیت دوره توسط مدرس
            if (
                req.user.role === "teacher" &&
                Number(comments[0].teacher_id) !== Number(req.user.id)
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه مدیریت نظرات این دوره را ندارید."
                });
            }

            // تغییر وضعیت نظر در دیتابیس
            await db.query(
                `UPDATE comments
                SET status = ?
                WHERE id = ?`,
                [status, commentId]
            );

            // ارسال پاسخ موفق
            return res.status(200).json({
                status: "success",
                message: "وضعیت نظر با موفقیت تغییر کرد.",
                comment: {
                    id: commentId,
                    status: status
                }
            });

        } catch (error) {
            console.error(error);

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

// پاسخ مدرس به نظر دانشجو
router.post(
    "/:commentId/reply",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {

            // دریافت شناسه نظر و متن پاسخ
            const commentId = Number(req.params.commentId);
            const { content } = req.body || {};

            const replyContent = typeof content === "string" ? content.trim() : "";

            // اعتبارسنجی شناسه نظر
            if (!Number.isSafeInteger(commentId) || commentId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه نظر معتبر نیست."
                });
            }

            // اعتبارسنجی متن پاسخ
            if (!replyContent) {
                return res.status(400).json({
                    status: "error",
                    message: "متن پاسخ الزامی است."
                });
            }

            // محدودیت طول پاسخ
            if (replyContent.length > 5000) {
                return res.status(400).json({
                    status: "error",
                    message: "متن پاسخ نباید بیشتر از ۵۰۰۰ کاراکتر باشد."
                });
            }

            // دریافت اطلاعات نظر اصلی و دوره مربوط به آن
            const [comments] = await db.query(
                `SELECT
                    comments.id,
                    comments.lesson_id,
                    comments.parent_id,
                    comments.status,
                    courses.teacher_id
                FROM comments
                JOIN lessons ON comments.lesson_id = lessons.id
                JOIN chapters ON lessons.chapter_id = chapters.id
                JOIN courses ON chapters.course_id = courses.id
                WHERE comments.id = ?`,
                [commentId]
            );

            // بررسی وجود نظر
            if (comments.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "نظر موردنظر پیدا نشد."
                });
            }

            // جلوگیری از پاسخ به یک پاسخ دیگر
            if (comments[0].parent_id !== null) {
                return res.status(400).json({
                    status: "error",
                    message: "امکان پاسخ‌دادن به پاسخ‌های دیگر وجود ندارد."
                });
            }

            // بررسی مالکیت دوره توسط مدرس
            if (
                req.user.role === "teacher" &&
                Number(comments[0].teacher_id) !== Number(req.user.id)
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه پاسخ‌دادن به نظرات این دوره را ندارید."
                });
            }

            // بررسی وضعیت نظر اصلی
            if (comments[0].status !== "published") {
                return res.status(409).json({
                    status: "error",
                    message: "ابتدا باید نظر دانشجو را منتشر کنید."
                });
            }

            // ذخیره پاسخ مدرس در دیتابیس
            const [result] = await db.query(
                `INSERT INTO comments
                (lesson_id, user_id, parent_id, content, status)
                VALUES (?, ?, ?, ?, 'published')`,
                [
                    comments[0].lesson_id,
                    req.user.id,
                    commentId,
                    replyContent
                ]
            );

            return res.status(201).json({
                status: "success",
                message: "پاسخ شما با موفقیت ثبت شد.",
                reply: {
                    id: result.insertId,
                    lesson_id: comments[0].lesson_id,
                    user_id: req.user.id,
                    parent_id: commentId,
                    content: replyContent,
                    status: "published"
                }
            });

        } catch (error) {
            console.error(error);

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

module.exports = router;
