
const express = require("express");
const router = express.Router();

const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// دریافت تمام فصل‌های یک دوره
router.get("/course/:courseId", authMiddleware, async (req, res) => {
    try {

        const courseId = Number(req.params.courseId);

        if (!Number.isSafeInteger(courseId) || courseId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "شناسه دوره معتبر نیست."
            });
        }

        const [courses] = await db.query(
            "SELECT id FROM courses WHERE id = ?",
            [courseId]
        );

        if (courses.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "دوره موردنظر پیدا نشد."
            });
        }

        if (req.user.role === "student") {
            const [enrollments] = await db.query(
                `SELECT id
                FROM enrollments
                WHERE student_id = ? AND course_id = ?`,
                [req.user.id, courseId]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در این دوره ثبت‌نام نکرده‌اید."
                });
            }
        }

        const [chapters] = await db.query(
            `SELECT id, course_id, title, description, sort_order,
                    created_at, updated_at
            FROM chapters
            WHERE course_id = ?
            ORDER BY sort_order ASC, id ASC`,
            [courseId]
        );

        return res.status(200).json({
            status: "success",
            count: chapters.length,
            chapters
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            status: "error",
            message: "خطای داخلی سرور"
        });
    }
});

// ایجاد یک فصل جدید
router.post(
    "/",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const { course_id, title, description, sort_order } = req.body;

            const courseId = Number(course_id);
            const chapterTitle = title?.trim();

            if (!Number.isSafeInteger(courseId) || courseId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            if (!chapterTitle) {
                return res.status(400).json({
                    status: "error",
                    message: "عنوان فصل الزامی است."
                });
            }

            const order = sort_order === undefined ? 0 : Number(sort_order);

            if (!Number.isSafeInteger(order) || order < 0) {
                return res.status(400).json({
                    status: "error",
                    message: "ترتیب فصل معتبر نیست."
                });
            }

            const [courses] = await db.query(
                "SELECT id, teacher_id FROM courses WHERE id = ?",
                [courseId]
            );

            if (courses.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "دوره موردنظر پیدا نشد."
                });
            }

            if (
                req.user.role === "teacher" &&
                courses[0].teacher_id !== req.user.id
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه مدیریت محتوای این دوره را ندارید."
                });
            }

            const [result] = await db.query(
                `INSERT INTO chapters
                (course_id, title, description, sort_order)
                VALUES (?, ?, ?, ?)`,
                [
                    courseId,
                    chapterTitle,
                    description || null,
                    order
                ]
            );

            return res.status(201).json({
                status: "success",
                message: "فصل با موفقیت ایجاد شد.",
                chapter: {
                    id: result.insertId,
                    course_id: courseId,
                    title: chapterTitle,
                    description: description || null,
                    sort_order: order
                }
            });

        } catch (error) {
            console.error(error);

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    status: "error",
                    message: "این شماره ترتیب قبلاً برای فصلی از این دوره ثبت شده است."
                });
            }

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

// ویرایش یک فصل
router.put(
    "/:id",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {

            const chapterId = Number(req.params.id);

            if (!Number.isSafeInteger(chapterId) || chapterId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه فصل معتبر نیست."
                });
            }

            const { title, description, sort_order } = req.body;

            const chapterTitle = title?.trim();

            if (!chapterTitle) {
                return res.status(400).json({
                    status: "error",
                    message: "عنوان فصل الزامی است."
                });
            }

            const order = Number(sort_order);

            if (!Number.isSafeInteger(order) || order < 0) {
                return res.status(400).json({
                    status: "error",
                    message: "ترتیب فصل معتبر نیست."
                });
            }

            const [chapters] = await db.query(
                `SELECT chapters.id, chapters.course_id, courses.teacher_id
                FROM chapters
                JOIN courses ON chapters.course_id = courses.id
                WHERE chapters.id = ?`,
                [chapterId]
            );

            if (chapters.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "فصل موردنظر پیدا نشد."
                });
            }

            if (
                req.user.role === "teacher" &&
                chapters[0].teacher_id !== req.user.id
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه ویرایش این فصل را ندارید."
                });
            }

            const [result] = await db.query(
                `UPDATE chapters
                SET title = ?,
                    description = ?,
                    sort_order = ?
                WHERE id = ?`,
                [
                    chapterTitle,
                    description || null,
                    order,
                    chapterId
                ]
            );

            return res.status(200).json({
                status: "success",
                message: "فصل با موفقیت ویرایش شد.",
                chapter: {
                    id: chapterId,
                    course_id: chapters[0].course_id,
                    title: chapterTitle,
                    description: description || null,
                    sort_order: order
                }
            });

        } catch (error) {
            console.error(error);

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    status: "error",
                    message: "این شماره ترتیب قبلاً برای فصل دیگری از این دوره ثبت شده است."
                });
            }

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

// حذف یک فصل و تمام درس‌های مربوط به آن
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {

            const chapterId = Number(req.params.id);

            if (!Number.isSafeInteger(chapterId) || chapterId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه فصل معتبر نیست."
                });
            }

            const [chapters] = await db.query(
                `SELECT chapters.id, chapters.course_id, courses.teacher_id
                FROM chapters
                JOIN courses ON chapters.course_id = courses.id
                WHERE chapters.id = ?`,
                [chapterId]
            );

            if (chapters.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "فصل موردنظر پیدا نشد."
                });
            }

            if (
                req.user.role === "teacher" &&
                chapters[0].teacher_id !== req.user.id
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه حذف این فصل را ندارید."
                });
            }

            const [result] = await db.query(
                "DELETE FROM chapters WHERE id = ?",
                [chapterId]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "فصل موردنظر پیدا نشد."
                });
            }

            return res.status(200).json({
                status: "success",
                message: "فصل و تمام درس‌های مربوط به آن با موفقیت حذف شدند.",
                deletedChapterId: chapterId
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
