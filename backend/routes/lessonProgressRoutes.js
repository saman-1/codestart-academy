
const express = require("express");
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const router = express.Router();

// ثبت مشاهده یک درس توسط دانشجو
router.post(
    "/view/:lessonId",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;
            const lessonId = Number(req.params.lessonId);

            // اعتبارسنجی شناسه درس
            if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه درس معتبر نیست."
                });
            }

            // بررسی وجود درس و دریافت دوره مربوطه
            const [lessons] = await db.query(
                `SELECT
                    lessons.id,
                    chapters.course_id
                FROM lessons
                INNER JOIN chapters
                    ON lessons.chapter_id = chapters.id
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
                [studentId, courseId]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در این دوره ثبت‌نام نکرده‌اید."
                });
            }

            // ثبت یا به‌روزرسانی زمان مشاهده درس
            await db.query(
                `INSERT INTO lesson_progress
                    (student_id, lesson_id, last_viewed_at)
                VALUES (?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                    last_viewed_at = CURRENT_TIMESTAMP`,
                [studentId, lessonId]
            );

            return res.status(200).json({
                status: "success",
                message: "مشاهده درس با موفقیت ثبت شد."
            });

        } catch (error) {
            console.error("Lesson progress view error:", error);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام ثبت مشاهده درس رخ داد."
            });
        }
    }
);

// ثبت تکمیل یک درس توسط دانشجو
router.patch(
    "/complete/:lessonId",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;
            const lessonId = Number(req.params.lessonId);

            // اعتبارسنجی شناسه درس
            if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه درس معتبر نیست."
                });
            }

            // بررسی وجود درس و دریافت دوره مربوطه
            const [lessons] = await db.query(
                `SELECT
                    lessons.id,
                    chapters.course_id
                FROM lessons
                INNER JOIN chapters
                    ON lessons.chapter_id = chapters.id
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
                [studentId, courseId]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در این دوره ثبت‌نام نکرده‌اید."
                });
            }

            // ثبت یا به‌روزرسانی وضعیت تکمیل درس
            await db.query(
                `INSERT INTO lesson_progress
                    (student_id, lesson_id, is_completed, last_viewed_at, completed_at)
                VALUES (?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                    is_completed = 1,
                    last_viewed_at = CURRENT_TIMESTAMP,
                    completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP)`,
                [studentId, lessonId]
            );

            return res.status(200).json({
                status: "success",
                message: "درس با موفقیت تکمیل شد."
            });

        } catch (error) {
            console.error("Lesson progress complete error:", error);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام تکمیل درس رخ داد."
            });
        }
    }
);

// دریافت میزان پیشرفت دانشجو در یک دوره
router.get(
    "/course/:courseId",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;
            const courseId = Number(req.params.courseId);

            // اعتبارسنجی شناسه دوره
            if (!Number.isSafeInteger(courseId) || courseId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            // بررسی وجود دوره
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

            // بررسی ثبت‌نام دانشجو در دوره
            const [enrollments] = await db.query(
                `SELECT id
                FROM enrollments
                WHERE student_id = ? AND course_id = ?`,
                [studentId, courseId]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در این دوره ثبت‌نام نکرده‌اید."
                });
            }

            // محاسبه تعداد کل درس‌ها و درس‌های تکمیل‌شده
            const [progress] = await db.query(
                `SELECT
                    COUNT(lessons.id) AS total_lessons,
                    COUNT(
                        CASE
                            WHEN lesson_progress.is_completed = 1
                            THEN lessons.id
                        END
                    ) AS completed_lessons
                FROM chapters
                LEFT JOIN lessons
                    ON lessons.chapter_id = chapters.id
                LEFT JOIN lesson_progress
                    ON lesson_progress.lesson_id = lessons.id
                    AND lesson_progress.student_id = ?
                WHERE chapters.course_id = ?`,
                [studentId, courseId]
            );

            const totalLessons = Number(progress[0].total_lessons);
            const completedLessons = Number(progress[0].completed_lessons);

            const progressPercentage = totalLessons === 0
                ? 0
                : Number(
                    ((completedLessons / totalLessons) * 100).toFixed(2)
                );

            return res.status(200).json({
                status: "success",
                data: {
                    course_id: courseId,
                    total_lessons: totalLessons,
                    completed_lessons: completedLessons,
                    remaining_lessons: totalLessons - completedLessons,
                    progress_percentage: progressPercentage
                }
            });

        } catch (error) {
            console.error("Course progress error:", error);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام محاسبه پیشرفت دوره رخ داد."
            });
        }
    }
);

// دریافت پیشرفت تمام دوره‌های دانشجو
router.get(
    "/my-courses",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;

            const [courses] = await db.query(
                `SELECT
                    courses.id AS course_id,
                    courses.title AS course_title,

                    COUNT(lessons.id) AS total_lessons,

                    COUNT(
                        CASE
                            WHEN lesson_progress.is_completed = 1
                            THEN lessons.id
                        END
                    ) AS completed_lessons

                FROM enrollments

                INNER JOIN courses
                    ON enrollments.course_id = courses.id

                LEFT JOIN chapters
                    ON chapters.course_id = courses.id

                LEFT JOIN lessons
                    ON lessons.chapter_id = chapters.id

                LEFT JOIN lesson_progress
                    ON lesson_progress.lesson_id = lessons.id
                    AND lesson_progress.student_id = enrollments.student_id

                WHERE enrollments.student_id = ?

                GROUP BY
                    courses.id,
                    courses.title

                ORDER BY MAX(enrollments.enrolled_at) DESC`,
                [studentId]
            );

            const data = courses.map((course) => {
                const totalLessons = Number(course.total_lessons);
                const completedLessons = Number(course.completed_lessons);

                const remainingLessons = totalLessons - completedLessons;

                const progressPercentage = totalLessons === 0
                    ? 0
                    : Number(
                        ((completedLessons / totalLessons) * 100).toFixed(2)
                    );

                return {
                    course_id: course.course_id,
                    course_title: course.course_title,
                    total_lessons: totalLessons,
                    completed_lessons: completedLessons,
                    remaining_lessons: remainingLessons,
                    progress_percentage: progressPercentage
                };
            });

            return res.status(200).json({
                status: "success",
                count: data.length,
                data
            });

        } catch (error) {
            console.error("My courses progress error:", error);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت پیشرفت دوره‌ها رخ داد."
            });
        }
    }
);


// دریافت جزئیات پیشرفت درس‌های یک دوره
router.get(
    "/course/:courseId/lessons",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;
            const courseId = Number(req.params.courseId);

            // اعتبارسنجی شناسه دوره
            if (!Number.isSafeInteger(courseId) || courseId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            // بررسی وجود دوره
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

            // بررسی ثبت‌نام دانشجو
            const [enrollments] = await db.query(
                `SELECT id
                FROM enrollments
                WHERE student_id = ? AND course_id = ?`,
                [studentId, courseId]
            );

            if (enrollments.length === 0) {
                return res.status(403).json({
                    status: "error",
                    message: "شما در این دوره ثبت‌نام نکرده‌اید."
                });
            }

            // دریافت درس‌ها و وضعیت پیشرفت آن‌ها
            const [lessons] = await db.query(
                `SELECT
                    chapters.id AS chapter_id,
                    chapters.title AS chapter_title,
                    lessons.id AS lesson_id,
                    lessons.title AS lesson_title,
                    COALESCE(lesson_progress.is_completed, 0) AS is_completed,
                    lesson_progress.last_viewed_at,
                    lesson_progress.completed_at
                FROM chapters
                INNER JOIN lessons
                    ON lessons.chapter_id = chapters.id
                LEFT JOIN lesson_progress
                    ON lesson_progress.lesson_id = lessons.id
                    AND lesson_progress.student_id = ?
                WHERE chapters.course_id = ?
                ORDER BY
                    chapters.sort_order ASC,
                    chapters.id ASC,
                    lessons.sort_order ASC,
                    lessons.id ASC`,
                [studentId, courseId]
            );

            return res.status(200).json({
                status: "success",
                course_id: courseId,
                count: lessons.length,
                data: lessons
            });

        } catch (error) {
            console.error("Course lessons progress error:", error);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت جزئیات پیشرفت درس‌ها رخ داد."
            });
        }
    }
);


module.exports = router;
