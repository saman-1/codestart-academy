
const db = require("./config/db");
const express = require("express");
const healthRoutes = require("./routes/healthRoutes");
const userRoutes = require("./routes/userRoutes");
const cors = require("cors");
const courseRoutes = require("./routes/courseRoutes");
const enrollmentRoutes = require("./routes/enrollmentRoutes");
const chapterRoutes = require("./routes/chapterRoutes");
const lessonRoutes = require("./routes/lessonRoutes");
const lessonProgressRoutes = require("./routes/lessonProgressRoutes");
const commentRoutes = require("./routes/commentRoutes");
const dashboardRoutes = require("./routes/dashboardRoutes");
const teacherDashboardRoutes = require("./routes/teacherDashboardRoutes");
const categoryRoutes = require("./routes/categoryRoutes");

if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not defined in .env");
}

const app = express();

const startServer = async () => {
    try {
        await db.query("SELECT 1");

        console.log("MySQL connected successfully!");

        app.listen(PORT, () => {
            console.log(`Server is running on http://localhost:${PORT}`);
        });

    } catch (error) {
        console.error("Database connection failed:", error.message);
        process.exit(1);
    }
};

const PORT = 3000;

app.use(cors());

app.use(express.json());

app.use((req, res, next) => {
    console.log(`${req.method} ${req.url}`);

    next();
});

app.use("/api", healthRoutes);

app.use("/api/users", userRoutes);

app.use("/api/courses", courseRoutes);

app.use("/api/enrollments", enrollmentRoutes);

app.use("/api/chapters", chapterRoutes);

app.use("/api/lessons", lessonRoutes);

app.use("/api/lesson-progress", lessonProgressRoutes);

app.use("/api/comments", commentRoutes);

app.use("/api/dashboard", dashboardRoutes);

app.use("/api/dashboard/teacher", teacherDashboardRoutes);

app.use("/api/categories", categoryRoutes);

app.get("/", (req, res) => {
    res.send("Welcome to CodeStart Academy - Version 2!");
});

startServer();