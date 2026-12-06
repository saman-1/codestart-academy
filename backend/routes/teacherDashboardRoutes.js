

const express = require("express");
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const router = express.Router();

// دریافت اطلاعات داشبورد مدرس
router.get(
    "/",
    authMiddleware,
    roleMiddleware("teacher", "founder"),
    async (req, res) => {
        try {
            const teacherId = req.user.id;
            const userRole = req.user.role;

            // شرط دسترسی به دوره‌ها
            const courseCondition =
                userRole === "founder"
                    ? ""
                    : "WHERE courses.teacher_id = ?";

            const values =
                userRole === "founder"
                    ? []
                    : [teacherId];

            
            // شرط فیلتر دوره‌ها در کوئری‌های آمار
            const summaryCourseFilter =
                userRole === "founder"
                    ? ""
                    : "AND c.teacher_id = ?";

            // آمار کلی داشبورد
            const summarySql = `
                SELECT

                    (
                        SELECT COUNT(*)
                        FROM courses AS c
                        WHERE 1 = 1
                        ${summaryCourseFilter}
                    ) AS total_courses,

                    (
                        SELECT COUNT(DISTINCT e.student_id)
                        FROM enrollments AS e
                        INNER JOIN courses AS c
                            ON c.id = e.course_id
                        WHERE 1 = 1
                        ${summaryCourseFilter}
                    ) AS total_students,

                    (
                        SELECT COUNT(*)
                        FROM chapters AS ch
                        INNER JOIN courses AS c
                            ON c.id = ch.course_id
                        WHERE 1 = 1
                        ${summaryCourseFilter}
                    ) AS total_chapters,

                    (
                        SELECT COUNT(*)
                        FROM lessons AS l
                        INNER JOIN chapters AS ch
                            ON ch.id = l.chapter_id
                        INNER JOIN courses AS c
                            ON c.id = ch.course_id
                        WHERE 1 = 1
                        ${summaryCourseFilter}
                    ) AS total_lessons,

                    (
                        SELECT COUNT(*)
                        FROM lesson_progress AS lp
                        INNER JOIN lessons AS l
                            ON l.id = lp.lesson_id
                        INNER JOIN chapters AS ch
                            ON ch.id = l.chapter_id
                        INNER JOIN courses AS c
                            ON c.id = ch.course_id
                        WHERE lp.is_completed = 1
                        ${summaryCourseFilter}
                    ) AS total_lesson_completions
            `;

            const summaryValues =
                userRole === "founder"
                    ? []
                    : Array(5).fill(teacherId);

            const [summaryResults] = await db.query(
                summarySql,
                summaryValues
            );

            const summary = summaryResults[0];


            // دریافت اطلاعات دوره‌ها
            const coursesSql = `
                SELECT
                    courses.id AS course_id,
                    courses.title,
                    courses.price,

                    (
                        SELECT COUNT(*)
                        FROM chapters
                        WHERE chapters.course_id = courses.id
                    ) AS total_chapters,

                    (
                        SELECT COUNT(*)
                        FROM lessons
                        INNER JOIN chapters
                            ON chapters.id = lessons.chapter_id
                        WHERE chapters.course_id = courses.id
                    ) AS total_lessons,

                    (
                        SELECT COUNT(*)
                        FROM enrollments
                        WHERE enrollments.course_id = courses.id
                    ) AS total_enrollments,

                    (
                        SELECT COUNT(DISTINCT enrollments.student_id)
                        FROM enrollments
                        WHERE enrollments.course_id = courses.id
                    ) AS total_students,

                    (
                        SELECT COUNT(*)
                        FROM lesson_progress
                        INNER JOIN lessons
                            ON lessons.id = lesson_progress.lesson_id
                        INNER JOIN chapters
                            ON chapters.id = lessons.chapter_id
                        WHERE chapters.course_id = courses.id
                            AND lesson_progress.is_completed = 1
                    ) AS total_lesson_completions

                FROM courses

                ${courseCondition}

                ORDER BY courses.created_at DESC
            `;

            const [courses] = await db.query(
                coursesSql,
                values
            );

            // دریافت آخرین ثبت‌نام‌ها
            const recentEnrollmentsSql = `
                SELECT
                    users.id AS student_id,
                    users.name AS student_name,
                    users.email AS student_email,
                    courses.id AS course_id,
                    courses.title AS course_title,
                    enrollments.enrolled_at

                FROM enrollments

                INNER JOIN users
                    ON users.id = enrollments.student_id

                INNER JOIN courses
                    ON courses.id = enrollments.course_id

                ${courseCondition}

                ORDER BY enrollments.enrolled_at DESC

                LIMIT 10
            `;

            const [recentEnrollments] = await db.query(
                recentEnrollmentsSql,
                values
            );

            return res.status(200).json({
                status: "success",
                dashboard: {
                    summary: {
                        total_courses: Number(summary.total_courses),
                        total_students: Number(summary.total_students),
                        total_chapters: Number(summary.total_chapters),
                        total_lessons: Number(summary.total_lessons),
                        total_lesson_completions:
                            Number(summary.total_lesson_completions)
                    },
                    courses,
                    recent_enrollments: recentEnrollments
                }
            });

        } catch (error) {
            console.error(
                "Get teacher dashboard error:",
                error.message
            );

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت اطلاعات داشبورد مدرس رخ داد."
            });
        }
    }
);

module.exports = router;

