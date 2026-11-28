
const express = require("express");
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const router = express.Router();

// ثبت‌نام دانشجو در یک دوره
router.post(
    "/",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;
            const courseId = req.body.course_id;

            if (
                !Number.isInteger(Number(courseId)) ||
                Number(courseId) <= 0
            ) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه دوره معتبر نیست."
                });
            }

            const [courses] = await db.query(
                "SELECT id FROM courses WHERE id = ?",
                [Number(courseId)]
            );

            if (courses.length === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "دوره‌ای با این شناسه پیدا نشد."
                });
            }

            const [result] = await db.query(
                `INSERT INTO enrollments (student_id, course_id)
                VALUES (?, ?)`,
                [studentId, Number(courseId)]
            );

            return res.status(201).json({
                status: "success",
                message: "ثبت‌نام شما در دوره با موفقیت انجام شد.",
                enrollment: {
                    id: result.insertId,
                    student_id: studentId,
                    course_id: Number(courseId)
                }
            });

            // ادامه کد را در مرحله بعد اضافه می‌کنیم.

        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    status: "error",
                    message: "شما قبلاً در این دوره ثبت‌نام کرده‌اید."
                });
            }

            console.error("Enrollment error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام ثبت‌نام رخ داد."
            });
        }
    }
);

// دریافت لیست دوره‌های ثبت‌نام‌شده توسط دانشجو
router.get(
    "/my-courses",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const studentId = req.user.id;

            const sql = `
                SELECT
                    enrollments.id AS enrollment_id,
                    courses.id,
                    courses.title,
                    courses.description,
                    courses.price,
                    courses.thumbnail,
                    enrollments.enrolled_at
                FROM enrollments
                INNER JOIN courses
                    ON enrollments.course_id = courses.id
                WHERE enrollments.student_id = ?
                ORDER BY enrollments.enrolled_at DESC
            `;

            const [courses] = await db.query(sql, [studentId]);

            return res.status(200).json({
                status: "success",
                count: courses.length,
                courses
            });

        } catch (error) {
            console.error("Get enrolled courses error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام دریافت دوره‌های ثبت‌نام‌شده رخ داد."
            });
        }
    }
);

// لغو ثبت‌نام دانشجو از یک دوره
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("student"),
    async (req, res) => {
        try {
            const enrollmentId = Number(req.params.id);
            const studentId = req.user.id;

            if (!Number.isInteger(enrollmentId) || enrollmentId <= 0) {
                return res.status(400).json({
                    status: "error",
                    message: "شناسه ثبت‌نام معتبر نیست."
                });
            }

            const [result] = await db.query(
                `DELETE FROM enrollments
                 WHERE id = ? AND student_id = ?`,
                [enrollmentId, studentId]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    status: "error",
                    message: "ثبت‌نام موردنظر پیدا نشد."
                });
            }

            return res.status(200).json({
                status: "success",
                message: "ثبت‌نام شما با موفقیت لغو شد."
            });

        } catch (error) {
            console.error("Cancel enrollment error:", error.message);

            return res.status(500).json({
                status: "error",
                message: "خطایی هنگام لغو ثبت‌نام رخ داد."
            });
        }
    }
);

module.exports = router;