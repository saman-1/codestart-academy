
const express = require("express");
const router = express.Router();

const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// دریافت تمام درس‌های یک فصل
router.get("/chapter/:chapterId", authMiddleware, async (req, res) => {
    try {
        const chapterId = Number(req.params.chapterId);

        if (!Number.isSafeInteger(chapterId) || chapterId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "شناسه فصل معتبر نیست."
            });
        }

        const [chapters] = await db.query(
            "SELECT id, course_id FROM chapters WHERE id = ?",
            [chapterId]
        );

        if (chapters.length === 0) {
            return res.status(404).json({
                status: "error",
                message: "فصل موردنظر پیدا نشد."
            });
        }

        if (req.user.role === "student") {
            const [enrollments] = await db.query(
                `SELECT id
                FROM enrollments
                WHERE student_id = ? AND course_id = ?`,
                [req.user.id, chapters[0].course_id]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در این دوره ثبت‌نام نکرده‌اید."
                });
            }
        }

        const [lessons] = await db.query(
            `SELECT id, chapter_id, title, description,
                    video_url, file_url, sort_order,
                    created_at, updated_at
            FROM lessons
            WHERE chapter_id = ?
            ORDER BY sort_order ASC, id ASC`,
            [chapterId]
        );

        return res.status(200).json({
            status: "success",
            count: lessons.length,
            lessons
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            status: "error",
            message: "خطای داخلی سرور"
        });
    }
});

// دریافت اطلاعات یک درس
router.get("/:id", authMiddleware, async (req, res) => {
    try {
        const lessonId = Number(req.params.id);

        if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
            return res.status(400).json({
                status: "error",
                message: "شناسه درس معتبر نیست."
            });
        }

        const [lessons] = await db.query(
            `SELECT
                lessons.id,
                lessons.chapter_id,
                lessons.title,
                lessons.description,
                lessons.video_url,
                lessons.file_url,
                lessons.sort_order,
                lessons.created_at,
                lessons.updated_at,
                chapters.course_id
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

        const lesson = lessons[0];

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

        delete lesson.course_id;

        return res.status(200).json({
            status: "success",
            lesson
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            status: "error",
            message: "خطای داخلی سرور"
        });
    }
});

// ایجاد یک درس جدید
router.post(
    "/",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const {
                chapter_id,
                title,
                description,
                video_url,
                file_url,
                sort_order
            } = req.body;

            const chapterId = Number(chapter_id);
            const lessonTitle = title?.trim();

            if (!Number.isSafeInteger(chapterId) || chapterId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه فصل معتبر نیست."
                });
            }

            if (!lessonTitle) {
                return res.status(400).json({
                    status: "error",
                    message: "عنوان درس الزامی است."
                });
            }

            const order = sort_order === undefined ? 0 : Number(sort_order);

            if (!Number.isSafeInteger(order) || order < 0) {
                return res.status(400).json({
                    status: "error",
                    message: "ترتیب درس معتبر نیست."
                });
            }

            const [chapters] = await db.query(
                `SELECT chapters.id, courses.teacher_id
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
                    message: "شما اجازه مدیریت درس‌های این فصل را ندارید."
                });
            }

            const [result] = await db.query(
                `INSERT INTO lessons
                (chapter_id, title, description, video_url, file_url, sort_order)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    chapterId,
                    lessonTitle,
                    description || null,
                    video_url || null,
                    file_url || null,
                    order
                ]
            );

            return res.status(201).json({
                status: "success",
                message: "درس با موفقیت ایجاد شد.",
                lesson: {
                    id: result.insertId,
                    chapter_id: chapterId,
                    title: lessonTitle,
                    description: description || null,
                    video_url: video_url || null,
                    file_url: file_url || null,
                    sort_order: order
                }
            });

        } catch (error) {
            console.error(error);

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    status: "error",
                    message: "این شماره ترتیب قبلاً برای درس دیگری در این فصل ثبت شده است."
                });
            }

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

// ویرایش یک درس
router.put(
    "/:id",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const lessonId = Number(req.params.id);

            if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه درس معتبر نیست."
                });
            }

            const {
                title,
                description,
                video_url,
                file_url,
                sort_order
            } = req.body;

            const lessonTitle = title?.trim();

            if (!lessonTitle) {
                return res.status(400).json({
                    status: "error",
                    message: "عنوان درس الزامی است."
                });
            }

            const order = Number(sort_order);

            if (!Number.isSafeInteger(order) || order < 0) {
                return res.status(400).json({
                    status: "error",
                    message: "ترتیب درس معتبر نیست."
                });
            }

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

            if (
                req.user.role === "teacher" &&
                lessons[0].teacher_id !== req.user.id
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه ویرایش این درس را ندارید."
                });
            }

            await db.query(
                `UPDATE lessons
                SET title = ?,
                    description = ?,
                    video_url = ?,
                    file_url = ?,
                    sort_order = ?
                WHERE id = ?`,
                [
                    lessonTitle,
                    description || null,
                    video_url || null,
                    file_url || null,
                    order,
                    lessonId
                ]
            );

            return res.status(200).json({
                status: "success",
                message: "درس با موفقیت ویرایش شد."
            });

        } catch (error) {
            console.error(error);

            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    status: "error",
                    message: "این شماره ترتیب قبلاً برای درس دیگری در این فصل ثبت شده است."
                });
            }

            return res.status(500).json({
                status: "error",
                message: "خطای داخلی سرور"
            });
        }
    }
);

// حذف یک درس
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const lessonId = Number(req.params.id);

            if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه درس معتبر نیست."
                });
            }

            const [lessons] = await db.query(
                `SELECT lessons.id, courses.teacher_id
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

            if (
                req.user.role === "teacher" &&
                lessons[0].teacher_id !== req.user.id
            ) {
                return res.status(403).json({
                    status: "error",
                    message: "شما اجازه حذف این درس را ندارید."
                });
            }

            const [result] = await db.query(
                "DELETE FROM lessons WHERE id = ?",
                [lessonId]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "درس موردنظر پیدا نشد."
                });
            }

            return res.status(200).json({
                status: "success",
                message: "درس با موفقیت حذف شد.",
                deletedLessonId: lessonId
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
