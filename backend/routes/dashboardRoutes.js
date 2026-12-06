

const express = require("express");
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const router = express.Router();


router.get(
    "/student",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;


            const coursesSql = `
                SELECT
                    courses.id AS course_id,
                    courses.title,
                    courses.description,
                    courses.price,
                    courses.thumbnail,
                    enrollments.enrolled_at,

                    COUNT(DISTINCT lessons.id) AS total_lessons,

                    COUNT(
                        DISTINCT CASE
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
                    courses.title,
                    courses.description,
                    courses.price,
                    courses.thumbnail,
                    enrollments.enrolled_at

                ORDER BY enrollments.enrolled_at DESC
            `;

            const [courses] = await db.query(coursesSql, [studentId]);


            const formattedCourses = courses.map((course) => {
                const totalLessons = Number(course.total_lessons);
                const completedLessons = Number(course.completed_lessons);

                const progressPercentage = totalLessons > 0
                    ? Math.round((completedLessons / totalLessons) * 100)
                    : 0;

                return {
                    ...course,
                    total_lessons: totalLessons,
                    completed_lessons: completedLessons,
                    remaining_lessons: totalLessons - completedLessons,
                    progress_percentage: progressPercentage
                };
            });

            const totalCourses = formattedCourses.length;

            const totalLessons = formattedCourses.reduce(
                (total, course) => total + course.total_lessons,
                0
            );

            const completedLessons = formattedCourses.reduce(
                (total, course) => total + course.completed_lessons,
                0
            );

            const remainingLessons = totalLessons - completedLessons;

            const overallProgress = totalLessons > 0
                ? Math.round((completedLessons / totalLessons) * 100)
                : 0;
            
            
            const lastViewedSql = `
                SELECT
                    lessons.id AS lesson_id,
                    lessons.title AS lesson_title,
                    chapters.id AS chapter_id,
                    chapters.title AS chapter_title,
                    courses.id AS course_id,
                    courses.title AS course_title,
                    lesson_progress.last_viewed_at

                FROM lesson_progress

                INNER JOIN lessons
                    ON lesson_progress.lesson_id = lessons.id

                INNER JOIN chapters
                    ON lessons.chapter_id = chapters.id

                INNER JOIN courses
                    ON chapters.course_id = courses.id

                INNER JOIN enrollments
                    ON enrollments.course_id = courses.id
                    AND enrollments.student_id = lesson_progress.student_id

                WHERE
                    lesson_progress.student_id = ?
                    AND lesson_progress.last_viewed_at IS NOT NULL

                ORDER BY lesson_progress.last_viewed_at DESC

                LIMIT 1
            `;

            const [lastViewedResults] = await db.query(
                lastViewedSql,
                [studentId]
            );

            const lastViewedLesson = lastViewedResults.length > 0
                ? lastViewedResults[0]
                : null;

            
            return res.status(200).json({
                status: "success",
                dashboard: {
                    summary: {
                        total_courses: totalCourses,
                        total_lessons: totalLessons,
                        completed_lessons: completedLessons,
                        remaining_lessons: remainingLessons,
                        overall_progress: overallProgress
                    },

                    last_viewed_lesson: lastViewedLesson,

                    courses: formattedCourses
                }
            });

        } catch (error) {
            console.error("Get student dashboard error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت اطلاعات داشبورد رخ داد."
            });
        }
    }
);


module.exports = router;

